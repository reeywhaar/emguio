package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"

	"emguio/internal/config"
	"emguio/internal/ids"
	"emguio/internal/store"
)

func newServer(t *testing.T, files fstest.MapFS) *Server {
	t.Helper()
	s, _ := newServerStore(t, files)
	return s
}

func newServerStore(t *testing.T, files fstest.MapFS) (*Server, *store.Store) {
	t.Helper()
	spa, err := NewSPA(files)
	if err != nil {
		t.Fatal(err)
	}
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })

	u, _ := url.Parse("https://mail.example.com")
	cfg := &config.Config{PublicURL: u, Secure: true}
	return New(cfg, slog.New(slog.DiscardHandler), st, spa, nil, nil, nil), st
}

func do(t *testing.T, s *Server, method, path string, body string, hdr map[string]string) *http.Response {
	t.Helper()
	var r *http.Request
	if body == "" {
		r = httptest.NewRequest(method, path, nil)
		r.ContentLength = 0
	} else {
		r = httptest.NewRequest(method, path, strings.NewReader(body))
	}
	for k, v := range hdr {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w.Result()
}

func TestHealthzAnswers(t *testing.T) {
	s := newServer(t, nil)
	resp := do(t, s, "GET", "/healthz", "", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("healthz = %s", resp.Status)
	}
	var got map[string]any
	json.NewDecoder(resp.Body).Decode(&got)
	if got["ok"] != true {
		t.Errorf("body = %v", got)
	}
}

// Falling through to the SPA would reach a fetch as HTML it cannot parse.
func TestAnUnknownAPIPathIsJSONAndNotTheShell(t *testing.T) {
	s := newServer(t, fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte(`<div id="root">`)}})
	resp := do(t, s, "GET", "/api/nope", "", nil)
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %s", resp.Status)
	}
	if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("content type = %q", ct)
	}
	var got errorBody
	json.NewDecoder(resp.Body).Decode(&got)
	if got.Ok || got.Code != CodeNotFound || got.Message == "" {
		t.Errorf("body = %+v, want the refusal envelope with a sentence in it", got)
	}
}

// Its absence is a security property: the CSRF guard leans on it.
func TestNoCORSHeaderIsEverEmitted(t *testing.T) {
	s := newServer(t, fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte("hi")}})
	for _, path := range []string{"/healthz", "/api/nope", "/", "/settings", "/index.html"} {
		resp := do(t, s, "GET", path, "", nil)
		if v := resp.Header.Get("Access-Control-Allow-Origin"); v != "" {
			t.Errorf("%s emitted Access-Control-Allow-Origin: %q", path, v)
		}
	}
}

// A sibling subdomain is same-site, and gets the cookie: only this origin writes.
func TestACrossSiteWriteIsRefused(t *testing.T) {
	s := newServer(t, nil)
	for _, site := range []string{"cross-site", "same-site", "none"} {
		resp := do(t, s, "POST", "/api/auth/logout", "", map[string]string{"Sec-Fetch-Site": site})
		if resp.StatusCode != http.StatusForbidden {
			t.Errorf("%s: status = %s, want 403", site, resp.Status)
		}
	}
	for _, site := range []string{"same-origin", ""} {
		resp := do(t, s, "POST", "/api/auth/logout", "", map[string]string{"Sec-Fetch-Site": site})
		if resp.StatusCode == http.StatusForbidden {
			t.Errorf("%q: refused", site)
		}
	}
}

// No page of this origin is shown in another's frame.
func TestNothingIsFramed(t *testing.T) {
	s := newServer(t, nil)
	for _, path := range []string{"/login", "/api/auth/me", "/healthz"} {
		if v := do(t, s, "GET", path, "", nil).Header.Get("X-Frame-Options"); v != "DENY" {
			t.Errorf("%s: X-Frame-Options = %q", path, v)
		}
	}
}

// A live invitation is a way in, and the request log is read by more people than it should be.
func TestAnInvitationsTokenIsNotLogged(t *testing.T) {
	for path, want := range map[string]string{
		"/invite/abc123":                    "/invite/…",
		"/api/auth/invites/abc123":          "/api/auth/invites/…",
		"/api/auth/invites/abc123/accept":   "/api/auth/invites/…/accept",
		"/api/email-configs/ec_1/mailboxes": "/api/email-configs/ec_1/mailboxes",
	} {
		if got := loggedPath(path); got != want {
			t.Errorf("%s logged as %s, want %s", path, got, want)
		}
	}
}

// A DELETE legitimately carries no body.
func TestAWriteMustDeclareJSONOnlyWhenItHasABody(t *testing.T) {
	s := newServer(t, nil)

	resp := do(t, s, "POST", "/api/auth/login", `{}`, map[string]string{"Content-Type": "text/plain"})
	if resp.StatusCode != http.StatusUnsupportedMediaType {
		t.Errorf("text/plain body = %s, want 415", resp.Status)
	}

	resp = do(t, s, "POST", "/api/auth/logout", "", nil)
	if resp.StatusCode == http.StatusUnsupportedMediaType {
		t.Error("a bodiless write was refused for not declaring a content type")
	}
}

func TestAContentTypeWithParametersIsStillJSON(t *testing.T) {
	s := newServer(t, nil)
	resp := do(t, s, "POST", "/api/auth/login", `{}`, map[string]string{
		"Content-Type": "application/json; charset=utf-8",
	})
	if resp.StatusCode == http.StatusUnsupportedMediaType {
		t.Error("refused application/json because it carried a charset")
	}
}

// A misspelled field is a refusal saying so rather than a silently ignored intention.
func TestAnUnknownFieldIsRefused(t *testing.T) {
	s := newServer(t, nil)
	resp := do(t, s, "POST", "/api/auth/login", `{"user":"misha","password":"a good password"}`,
		map[string]string{"Content-Type": "application/json"})
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("status = %s, want 400", resp.Status)
	}
	var got errorBody
	json.NewDecoder(resp.Body).Decode(&got)
	if got.Code != CodeInvalid || !strings.Contains(got.Message, "user") {
		t.Errorf("body = %+v, want a refusal naming the field", got)
	}
}

// Tests must pass with no bundle, which keeps the image's two stages independent.
func TestAMissingBundleIsThePlaceholder(t *testing.T) {
	s := newServer(t, nil)
	resp := do(t, s, "GET", "/login", "", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %s", resp.Status)
	}
	body, _ := io.ReadAll(resp.Body)
	if !strings.Contains(string(body), "has not been built") {
		t.Errorf("placeholder does not say why it is there: %q", string(body))
	}
}

// A refresh on any route but / would otherwise 404.
func TestARouteWithNoFileGetsItsShell(t *testing.T) {
	s, st := newServerStore(t, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("app")},
		"login.html": &fstest.MapFile{Data: []byte("login")},
	})
	c := signIn(t, s, st)
	for path, want := range map[string]string{
		"/":           "app",
		"/settings":   "app",
		"/invite/abc": "login",
		"/index.html": "app",
		// A message, by what its server calls it: a link to it is a route, not a file.
		"/c/" + ids.New(ids.EmailConfig, 1) + "/" + ids.New(ids.Mailbox, 1) + "/" + ids.Message(1700000000, 4521): "app",
	} {
		resp := c.do("GET", path, "")
		body, _ := io.ReadAll(resp.Body)
		if string(body) != want {
			t.Errorf("%s served %q, want %q", path, string(body), want)
		}
	}
}

// The shell would otherwise draw the whole interface for somebody who never signed in, and
// every panel in it would then fail.
func TestTheApplicationShellIsNotServedToAStranger(t *testing.T) {
	s := newServer(t, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("app")},
		"login.html": &fstest.MapFile{Data: []byte("login")},
	})
	for _, path := range []string{"/", "/settings"} {
		resp := do(t, s, "GET", path, "", nil)
		if resp.StatusCode != http.StatusFound {
			t.Errorf("%s = %s, want a redirect", path, resp.Status)
			continue
		}
		if to := resp.Header.Get("Location"); to != "/login" {
			t.Errorf("%s redirected to %q", path, to)
		}
		if cc := resp.Header.Get("Cache-Control"); cc != "no-store" {
			t.Errorf("%s redirect is cacheable: %q", path, cc)
		}
	}
}

// Redirecting these would leave nowhere to sign in, and an invitation is how a user starts.
func TestTheSignInPageAndInvitationsAreReachableSignedOut(t *testing.T) {
	s := newServer(t, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("app")},
		"login.html": &fstest.MapFile{Data: []byte("login")},
	})
	for _, path := range []string{"/login", "/invite/abc"} {
		resp := do(t, s, "GET", path, "", nil)
		body, _ := io.ReadAll(resp.Body)
		if resp.StatusCode != http.StatusOK || string(body) != "login" {
			t.Errorf("%s = %s %q", path, resp.Status, string(body))
		}
	}
}

// Otherwise the sign-in page has no stylesheet, and the redirect is to an unstyled one.
func TestTheBundleIsServedToAStranger(t *testing.T) {
	s := newServer(t, fstest.MapFS{
		"login.html":         &fstest.MapFile{Data: []byte("login")},
		"assets/login-x.css": &fstest.MapFile{Data: []byte("body{}")},
		"favicon.svg":        &fstest.MapFile{Data: []byte("<svg/>")},
	})
	for _, path := range []string{"/assets/login-x.css", "/favicon.svg"} {
		if resp := do(t, s, "GET", path, "", nil); resp.StatusCode != http.StatusOK {
			t.Errorf("%s = %s", path, resp.Status)
		}
	}
}

// A bookmark from before, or a tab left open through a sign-in in another one.
func TestSignedInTheSignInPageSendsYouToTheApplication(t *testing.T) {
	s, st := newServerStore(t, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("app")},
		"login.html": &fstest.MapFile{Data: []byte("login")},
	})
	c := signIn(t, s, st)

	resp := c.do("GET", "/login", "")
	if resp.StatusCode != http.StatusFound || resp.Header.Get("Location") != "/" {
		t.Errorf("/login signed in = %s to %q", resp.Status, resp.Header.Get("Location"))
	}

	// Not /invite, which is how somebody joins on a machine already signed in as somebody else.
	if resp := c.do("GET", "/invite/abc", ""); resp.StatusCode != http.StatusOK {
		t.Errorf("/invite signed in = %s, want the page", resp.Status)
	}
}

// A missing file is a miss, not a navigation: a browser asking for an icon handed the
// application shell looks like a rendering problem rather than a build one.
func TestAMissingFileIsNotTheShell(t *testing.T) {
	s, st := newServerStore(t, fstest.MapFS{
		"index.html":  &fstest.MapFile{Data: []byte("app")},
		"login.html":  &fstest.MapFile{Data: []byte("login")},
		"favicon.svg": &fstest.MapFile{Data: []byte("<svg/>")},
	})
	c := signIn(t, s, st)

	if resp := c.do("GET", "/favicon.svg", ""); resp.StatusCode != http.StatusOK {
		t.Errorf("the favicon that is there = %s", resp.Status)
	}
	for _, path := range []string{"/favicon.ico", "/assets/gone.css", "/apple-touch-icon.png"} {
		resp := c.do("GET", path, "")
		if resp.StatusCode != http.StatusNotFound {
			t.Errorf("%s = %s, want 404", path, resp.Status)
		}
	}
}

// Nothing a browser asks for by name should need a session to be told it is not there.
func TestAMissingFileIsNotSentToSignIn(t *testing.T) {
	s := newServer(t, fstest.MapFS{"login.html": &fstest.MapFile{Data: []byte("login")}})
	resp := do(t, s, "GET", "/favicon.ico", "", nil)
	if resp.StatusCode != http.StatusNotFound {
		t.Errorf("signed out = %s, want 404 rather than a redirect", resp.Status)
	}
}

// Every request is a line: who asked, for what, and how it was answered. Never the query, which
// holds what somebody searched for; never the health check or the bundle's files.
func TestARequestIsLoggedWithWhoAskedAndTheAnswer(t *testing.T) {
	s, st := newServerStore(t, fstest.MapFS{"index.html": {Data: []byte("<!doctype html>")}, "app.js": {Data: []byte("x")}})
	var logged bytes.Buffer
	s.log = slog.New(slog.NewJSONHandler(&logged, nil))
	c := signIn(t, s, st)
	logged.Reset()

	c.do("GET", "/api/email-configs?q=secret", "")
	c.do("GET", "/healthz", "")
	c.do("GET", "/app.js", "")
	var line map[string]any
	lines := strings.Split(strings.TrimSpace(logged.String()), "\n")
	if len(lines) != 1 {
		t.Fatalf("logged %d lines: %s", len(lines), logged.String())
	}
	if err := json.Unmarshal([]byte(lines[0]), &line); err != nil {
		t.Fatal(err)
	}
	if line["msg"] != "request answered" || line["ip"] != "192.0.2.1" || line["path"] != "/api/email-configs" || line["status"] != float64(200) ||
		!strings.HasPrefix(fmt.Sprint(line["user"]), "u_") {
		t.Errorf("line = %v", line)
	}
	if strings.Contains(logged.String(), "secret") {
		t.Error("the query was logged")
	}
}

// A worker is checked for a new version at its one address, so it is never held as immutable;
// a manifest of the wrong type is not read as one.
func TestTheWorkerAndTheManifestAreServedAsWhatTheyAre(t *testing.T) {
	s := newServer(t, fstest.MapFS{
		"sw.js":                &fstest.MapFile{Data: []byte("self")},
		"manifest.webmanifest": &fstest.MapFile{Data: []byte("{}")},
	})
	for path, want := range map[string]string{
		"/sw.js":                "text/javascript; charset=utf-8",
		"/manifest.webmanifest": "application/manifest+json; charset=utf-8",
	} {
		resp := do(t, s, "GET", path, "", nil)
		if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != want {
			t.Errorf("%s = %s %q", path, resp.Status, resp.Header.Get("Content-Type"))
		}
		if cc := resp.Header.Get("Cache-Control"); cc != "no-cache" {
			t.Errorf("%s is cached as %q", path, cc)
		}
	}
}
