// Package mirror keeps what emguio keeps of each email config's mail — its mailboxes and INBOX's
// newest messages — in step with its server, one worker per config holding one IMAP session.
// Everything else is read from the server when somebody asks for it, on a second session.
//
// Only what somebody asks for is ever written: a message read or starred, moved, or deleted.
// Everything else opens mailboxes with EXAMINE and fetches with BODY.PEEK. See docs/reading.md.
package mirror

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"sync"
	"syscall"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"

	"emguio/internal/connect"
	"emguio/internal/store"
)

// How often each thing is looked at.
const (
	// Reconcile is how often the set of email configs is re-read, for one added or changed
	// without anybody saying so.
	Reconcile = 30 * time.Second
	// Quick is how often INBOX is looked at.
	Quick = time.Minute
	// Full is how often every mailbox is.
	Full = 5 * time.Minute
)

// errHungUp is a connection the server closed while it was waited on.
var errHungUp = fmt.Errorf("the server closed the connection: %w", io.EOF)

// passing are the failures a retry usually gets past: the connection dropped, refused for a
// moment, or slow. A config shows one only once shownAfter tries in a row have failed so; any
// other, a wrong password say, at once.
var passing = map[string]bool{"network": true, "timeout": true, "unknown": true}

const shownAfter = 3

// held is how long a session works before the server closing it is the server tidying up rather
// than a failure. A variable so a test need not wait it out.
var held = time.Minute

// backoff is how long a worker waits after a failure, growing with each one in a row.
var backoff = []time.Duration{30 * time.Second, time.Minute, 2 * time.Minute, 5 * time.Minute, 15 * time.Minute}

// Mirror runs the workers.
type Mirror struct {
	store *store.Store
	conn  *connect.Connector
	log   *slog.Logger

	mu       sync.Mutex
	workers  map[string]*worker
	fetchers map[string]*fetcher
	runners  map[string]chan struct{}
	kick     chan struct{}
	// threads are the conversations of the mailboxes last asked about, most recent last.
	threads []*keptThreads
	// orders are the order by date of the mailboxes last listed, most recent last.
	orders []*order
	// windowed are the mailboxes whose window a pass has chosen by date since this started: what
	// is kept of another was chosen before, maybe by an older rule.
	windowed map[string]bool
	// drafts wakes the draft writer, and drafting keeps it to one draft at a time.
	drafts   chan struct{}
	drafting sync.Mutex

	// life bounds the job runners, which outlive any one request: Run's end ends it.
	life    context.Context
	end     context.CancelFunc
	running sync.WaitGroup
}

func New(st *store.Store, conn *connect.Connector, log *slog.Logger) *Mirror {
	life, end := context.WithCancel(context.Background())
	return &Mirror{
		store:    st,
		conn:     conn,
		log:      log,
		workers:  map[string]*worker{},
		fetchers: map[string]*fetcher{},
		windowed: map[string]bool{},
		runners:  map[string]chan struct{}{},
		kick:     make(chan struct{}, 1),
		drafts:   make(chan struct{}, 1),
		life:     life,
		end:      end,
	}
}

// Run keeps one worker per email config until ctx ends, and returns once every worker, job
// runner and the draft writer has. Jobs left waiting by the last run are taken up again, and
// drafts left due.
func (m *Mirror) Run(ctx context.Context) {
	tick := time.NewTicker(Reconcile)
	defer tick.Stop()
	m.running.Add(1)
	go func() {
		defer m.running.Done()
		m.runDrafts()
	}()
	if configs, err := m.store.JobConfigs(ctx); err != nil {
		m.log.Error("mail actions left waiting could not be listed", "error", err.Error())
	} else {
		for _, id := range configs {
			m.Kick(id)
		}
	}
	for {
		m.reconcile(ctx)
		select {
		case <-ctx.Done():
			m.mu.Lock()
			for id, w := range m.workers {
				w.stop()
				delete(m.workers, id)
			}
			fetchers := m.fetchers
			m.fetchers = map[string]*fetcher{}
			m.mu.Unlock()
			m.end()
			m.running.Wait()
			for _, f := range fetchers {
				f.shut()
			}
			return
		case <-tick.C:
		case <-m.kick:
		}
	}
}

// Reconcile asks Run to re-read the email configs now, because one was added, changed or
// removed.
func (m *Mirror) Reconcile() {
	select {
	case m.kick <- struct{}{}:
	default:
	}
}

// Refresh asks an email config's worker to look at every mailbox now.
func (m *Mirror) Refresh(id string) {
	m.mu.Lock()
	w := m.workers[id]
	m.mu.Unlock()
	if w == nil {
		m.Reconcile()
		return
	}
	w.poke()
}

// reconcile starts a worker for every config without one, and restarts any whose config changed
// since it started: it would otherwise go on signing in with what was saved before.
func (m *Mirror) reconcile(ctx context.Context) {
	targets, err := m.store.SyncTargets(ctx)
	if err != nil {
		if ctx.Err() == nil {
			m.log.Error("mail sync could not list the mail accounts", "error", err.Error())
		}
		return
	}
	want := map[string]store.SyncTarget{}
	for _, t := range targets {
		want[t.ID] = t
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	for id, w := range m.workers {
		t, ok := want[id]
		switch {
		case !ok:
			m.log.Info("mail sync stopped: the account was removed or turned off", who(w.target)...)
		case !t.UpdatedAt.Equal(w.target.UpdatedAt):
			m.log.Info("mail sync restarting: the account's settings changed", who(w.target)...)
		default:
			continue
		}
		w.stop()
		delete(m.workers, id)
	}
	for id, t := range want {
		if m.workers[id] == nil {
			m.workers[id] = m.start(ctx, t)
		}
	}
}

type worker struct {
	target store.SyncTarget
	cancel context.CancelFunc
	done   chan struct{}
	wake   chan struct{}
}

func (w *worker) poke() {
	select {
	case w.wake <- struct{}{}:
	default:
	}
}

func (w *worker) stop() {
	w.cancel()
	<-w.done
}

func (m *Mirror) start(parent context.Context, t store.SyncTarget) *worker {
	ctx, cancel := context.WithCancel(parent)
	w := &worker{target: t, cancel: cancel, done: make(chan struct{}), wake: make(chan struct{}, 1)}
	go func() {
		defer close(w.done)
		m.work(ctx, w)
	}()
	return w
}

// work holds a session open for as long as it lasts, and opens another after a pause when it
// does not: a server restarting, a network dropping, a password changed elsewhere.
func (m *Mirror) work(ctx context.Context, w *worker) {
	failures := 0
	for {
		began := time.Now()
		synced, err := m.session(ctx, w)
		if ctx.Err() != nil {
			return
		}
		if synced {
			failures = 0
		}
		// How long the connection worked, which says how long a server keeps one.
		var lasted time.Duration
		if synced {
			lasted = time.Since(began)
		}
		// Servers close a connection held open long enough. One that worked a while is opened
		// again at once, and is no failure to show.
		if _, class := explain(err); synced && class == "network" && lasted >= held {
			m.log.Info("mail sync reconnecting: the server closed the connection", append(who(w.target),
				"after", lasted.Round(time.Second))...)
			continue
		}
		wait := backoff[min(failures, len(backoff)-1)]
		failures++
		m.failed(ctx, w.target, err, wait, failures, lasted)
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		case <-w.wake:
		}
	}
}

// session signs in and passes over the mailboxes until something fails. It reports whether it
// got through a pass, which is what tells a flaky connection from a wrong password.
func (m *Mirror) session(ctx context.Context, w *worker) (bool, error) {
	s, err := m.open(ctx, w.target)
	if err != nil {
		return false, err
	}
	defer s.client.Close()

	notifying, err := s.notify()
	if err != nil {
		return false, err
	}
	m.log.Info("mail sync connected", append(who(w.target),
		"idle", s.idles(), "notify", notifying)...)
	// With IDLE the server says when INBOX moves, and the timer is only for every other
	// mailbox's counts; without it, INBOX is looked at every minute.
	idles := s.idles()
	every := Quick
	if idles {
		every = Full
	}
	tick := time.NewTicker(every)
	defer tick.Stop()
	full, lastFull, synced, asked := true, time.Time{}, false, false
	var named []string
	for {
		began := time.Now()
		done := m.store.Working(w.target.UserID, w.target.ID)
		changed, err := s.pass(ctx, full, named)
		done()
		if err != nil {
			return synced, err
		}
		took := time.Since(began).Round(time.Millisecond)
		if !synced {
			m.log.Info("mail sync brought every folder up to date", append(who(w.target), "took", took)...)
		} else {
			m.log.Debug("mail sync looked again", append(who(w.target),
				"every_folder", full, "folders", len(named), "changed", changed, "took", took)...)
		}
		if full {
			lastFull = began
		}
		if err := m.store.SetSyncState(ctx, w.target.ID, ""); err != nil {
			return synced, err
		}
		// The first pass of a session always says so, which is what clears a failure shown
		// from before; so does one somebody asked for, who is waiting to see it done.
		if changed || !synced || asked {
			m.store.Notify(w.target.UserID)
		}
		synced = true
		why, err := s.wait(ctx, tick.C, w.wake)
		named, asked = nil, why == poked
		switch {
		case why == ended:
			return true, nil
		case err != nil:
			return true, err
		case why == poked:
			full = true
		case why == told:
			var lost bool
			named, full, lost = s.news.take()
			if lost {
				if _, err := s.notify(); err != nil {
					return true, err
				}
			}
		default:
			// A tick comes a moment before Full has passed since the last full pass began.
			full = time.Since(lastFull) >= Full-every/2
		}
	}
}

// Why a session stopped waiting.
const (
	ticked = iota
	poked
	// arrived is INBOX moving, said by the server under IDLE.
	arrived
	// told is another mailbox moving, said by the server under NOTIFY.
	told
	ended
)

// idles is whether the server can say when a mailbox moves, rather than be asked.
func (s *session) idles() bool {
	caps := s.client.Caps()
	return caps.Has(imap.CapIdle) || caps.Has(imap.CapIMAP4rev2)
}

// wait waits between passes for the timer or a poke, and on a server with IDLE, in INBOX, for
// the server to say INBOX moved: new mail is looked at as it arrives rather than up to a minute
// later. INBOX is examined, never selected, so waiting there changes nothing.
func (s *session) wait(ctx context.Context, tick <-chan time.Time, wake <-chan struct{}) (int, error) {
	var (
		idle  *imapclient.IdleCommand
		moved chan struct{}
	)
	if s.idles() {
		moved = s.moved
		data, err := s.client.Select("INBOX", &imap.SelectOptions{ReadOnly: true}).Wait()
		if err != nil {
			return ticked, err
		}
		// What was said before this wait, the pass just made has seen, unless it came after the
		// pass read INBOX: then INBOX is not as the pass found it, and is looked at again.
		select {
		case <-s.moved:
		default:
		}
		if saw := s.saw; saw != nil && (data.NumMessages != saw.Messages || uint32(data.UIDNext) != saw.UIDNext) {
			var now miscount
			now.status.messages, now.status.uidNext = saw.Messages, saw.UIDNext
			now.selected.messages, now.selected.uidNext = data.NumMessages, uint32(data.UIDNext)
			// The same difference again, after the pass it sent for found INBOX as before, is a
			// server counting INBOX two ways, not mail arriving: looked at again for it, INBOX
			// would be looked at a thousand times a second. It is waited on under IDLE instead.
			if now != s.miscounted {
				s.miscounted = now
				s.unselect()
				return arrived, nil
			}
			if !s.warned {
				s.warned = true
				s.m.log.Warn("mail server counts INBOX one way when it is opened and another when asked",
					append(who(s.target), "opened_messages", data.NumMessages, "asked_messages", saw.Messages,
						"opened_uid_next", uint32(data.UIDNext), "asked_uid_next", saw.UIDNext)...)
			}
		} else {
			s.miscounted = miscount{}
		}
		if idle, err = s.client.Idle(); err != nil {
			return ticked, err
		}
	}
	why := ticked
	select {
	case <-ctx.Done():
		return ended, nil
	case <-s.client.Closed():
		return why, errHungUp
	case <-tick:
	case <-wake:
		why = poked
	case <-moved:
		why = arrived
	case <-s.news.ready:
		why = told
	}
	if idle == nil {
		return why, nil
	}
	if err := idle.Close(); err != nil {
		return why, err
	}
	if err := idle.Wait(); err != nil {
		return why, err
	}
	s.unselect()
	return why, nil
}

// Once signs in, makes one full pass, and signs out. What a worker does on a timer,
// done now and only once — for tests, and for a pass somebody is waiting on.
func (m *Mirror) Once(ctx context.Context, t store.SyncTarget) error {
	s, err := m.open(ctx, t)
	if err != nil {
		m.failed(ctx, t, err, 0, shownAfter, 0)
		return err
	}
	defer s.client.Close()
	if _, err := s.pass(ctx, true, nil); err != nil {
		m.failed(ctx, t, err, 0, shownAfter, 0)
		return err
	}
	s.client.Logout().Wait()
	if err := m.store.SetSyncState(ctx, t.ID, ""); err != nil {
		return err
	}
	m.store.Notify(t.UserID)
	return nil
}

func (m *Mirror) open(ctx context.Context, t store.SyncTarget) (*session, error) {
	logins, err := m.store.TargetLogins(ctx, t)
	if err != nil {
		return nil, err
	}
	in := logins.Incoming
	server := connect.Server{Host: in.Host, Port: in.Port, TLS: in.TLS, Username: in.Username, Password: in.Password}
	heard := newNews()
	moved := make(chan struct{}, 1)
	say := func() {
		select {
		case moved <- struct{}{}:
		default:
		}
	}
	client, err := m.conn.OpenIMAPTelling(ctx, server, &imapclient.UnilateralDataHandler{
		Mailbox: func(*imapclient.UnilateralDataMailbox) { say() },
		Expunge: func(uint32) { say() },
		Fetch: func(msg *imapclient.FetchMessageData) {
			msg.Collect()
			say()
		},
		Status:               func(data *imap.StatusData) { heard.moved(data.Mailbox) },
		List:                 func(*imap.ListData) { heard.listed() },
		NotificationOverflow: heard.overflowed,
	})
	if err != nil {
		return nil, err
	}
	return &session{m: m, target: t, host: in.Host, client: client, moved: moved, news: heard}, nil
}

// who is what a log line says about whose mail it is about: the user, their account and its
// server.
func who(t store.SyncTarget) []any {
	return []any{"user", t.UserID, "email_config", t.ID, "host", t.Host}
}

// useOf is what a folder is for, for a log: the server's own use, or the user's own folder. Not
// its name, which is the user's to keep.
func useOf(mb *store.Mailbox) string {
	if mb.SpecialUse == "" {
		return "own"
	}
	return mb.SpecialUse
}

// failed logs why the latest attempt did not work, with when it is tried again (retry, none for a
// look that is not), how many have failed in a row, and how long the connection had worked
// (after, none when it never did). The config shows it in a sentence, a passing one only once it
// has lasted.
func (m *Mirror) failed(ctx context.Context, t store.SyncTarget, err error, retry time.Duration, inRow int, after time.Duration) {
	if err == nil || ctx.Err() != nil {
		return
	}
	sentence, class := explain(err)
	attrs := append(who(t), "why", sentence, "error", err.Error(), "in_a_row", inRow)
	if after > 0 {
		attrs = append(attrs, "after", after.Round(time.Second))
	}
	if retry > 0 {
		attrs = append(attrs, "retry_in", retry.String())
	}
	// One nothing here explains is one somebody should read.
	level := slog.LevelWarn
	if class == "unknown" {
		level = slog.LevelError
	}
	m.log.Log(ctx, level, "mail sync failed", attrs...)
	if passing[class] && inRow < shownAfter {
		return
	}
	if err := m.store.SetSyncState(ctx, t.ID, sentence); err != nil {
		m.log.Error("mail sync could not record why it failed", append(who(t), "error", err.Error())...)
		return
	}
	m.store.Notify(t.UserID)
}

func explain(err error) (sentence, class string) {
	var f *connect.Failure
	var refusal *imap.Error
	switch {
	case errors.As(err, &f):
		return f.Sentence, f.Class
	case errors.As(err, &refusal):
		return fmt.Sprintf("The server refused: %s", connect.Said(refusal.Text)), "refused"
	case errors.Is(err, store.ErrInvalid), errors.Is(err, store.ErrNotFound):
		return err.Error(), "config"
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, net.ErrClosed),
		errors.Is(err, syscall.ECONNRESET):
		return "The server closed the connection. It will be tried again.", "network"
	default:
		return "The connection to the server was lost. It will be tried again.", "unknown"
	}
}
