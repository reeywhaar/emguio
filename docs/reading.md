# Reading mail

## Only each folder's newest are kept, and everything else is read from the server

emguio keeps the least that lets a list open at once: each email config's mailboxes, with how
many messages each holds and how many are unread, and the headers of each one's newest messages
— the window: INBOX's newest 30, which is opened most, and every other folder's newest 10. No
body and no attachment is kept.

Everything else is asked for when somebody asks: an older page of a folder, a message, one of its
parts. It is slower than a copy, by a trip to the mail server, and there is no copy to grow, to
fall out of step or to leak.

The windows are constants, not settings.

## Read state is the server's

Whether a message is read lives on the server, and emguio follows it: reading a message here
marks it read there, as any mail client does, and marking it unread clears the flag there.

A sync only reads. It opens mailboxes with `EXAMINE` and fetches headers and bodies with
`BODY.PEEK`, so a sync never changes a flag. What is written is what somebody asks for, as a job:
a flag, a move, a delete. The mail server is told first, and a kept row and the folders' counts
only once it has taken it.

A job of its own rather than something reading does on the side: a GET that changes things is
one a prefetch, or a link from anywhere, can make on somebody's behalf.

The reading pane asks for it once per opening, as soon as it knows the message is unread — from its
row in the list, before the rest has arrived. A message marked unread again stays unread while it
is open; the next opening marks it read.

The pane draws who, what and when from that row too while the message is fetched, and every
action works from then: only a message opened from a link, before its folder's list, waits for
the server.

## Archive, Trash and spam are moves to the server's own folders

Each is a move job to the folder the server's `SPECIAL-USE` — or its name —
says is for it: Archive, or Gmail's All Mail where there is none, which on Gmail is what
archiving is; Trash; Junk, and from Junk back to INBOX. An action whose folder the server does
not have, or that the message is already in, is not offered. Any other folder is a move too.

Archive is the one a user may choose instead, on the mail account's card in Settings: for a
server that names none, or names one other than the one wanted. Saved with
`PUT /api/email-configs/{id}/archive` and nothing else about the account, so its sessions go on as
they are; a folder the server later drops goes back to the server's.

## Archiving, deleting or marking as spam can mark mail read first

Unread mail put away stays unread on the server, and every other client counts it. So a user can
choose to have it marked read as it goes: when it is archived, when it is deleted to Trash, and
when it is marked as spam, each on its own. The choice is the user's, in Settings under Reading, and each mail account can
follow it or choose for itself on its card: a newsletter account read as it is thrown away, a work
account left as it was.

The page applies it, not the mirror: a `seen` job, then the move, in the one request of jobs, so
the message is read on the server before it reaches the folder, and the folder counts it read from
the start. Deleting for good, where there is no Trash, has nothing to mark.

A folder is made from New, last in the folder list, which opens it once made, and from the folder
picker's New folder…, which then moves to it: a name, and where it goes — at the top of the user's
own folders, under the server's personal namespace (`INBOX.` on servers that keep everything under
INBOX), or inside another. `POST /api/email-configs/{id}/mailboxes` sends `CREATE` on the session
for changes, lists the folders again so the new one is kept like the rest, and answers with it;
the move then goes to it as to any other. A name holding the server's delimiter is refused rather
than read as nesting, which is what choosing where it goes is for, and so is one a sibling already
has.

Every folder has a menu beside its name above the list, a dropdown of commands rather than a
select, whose first line would be the folder's name. A right click on a folder in the folder list
opens the same menu at the pointer, for that folder. It marks all of the folder read, and a
folder of the user's own — none of the server's, which keep their names and places — is renamed
or moved there, in the same dialog, and deleted. Renaming is
`RENAME`, and so is moving, into another folder or to the top: what is inside goes with it. Here
the folder and those inside it are renamed in place before the folders are listed again, so each
keeps its id, and a link, a waiting job or the folder chosen to archive to goes on naming it.
Nothing goes inside itself. Deleting is `DELETE`, of an empty folder only, as the server sees it.
A folder that holds mail or other folders is deleted with them once asked: the confirmation says
what it holds, as last counted — "Delete Work, the folder inside it and the 20 messages in them?"
— and then each folder's mail goes to Trash, as deleting does, or for good from inside Trash, and
the folders are deleted, the deepest first. Counted empty and holding mail after all, it is asked
again with what the server says it holds. A folder of the server's own inside it keeps the rest
where they are.

The server's own folders — those with a use, and those holding one, like Gmail's `[Gmail]` —
come first in a fixed order and stay there, with a wider gap after them. The user's follow, and
one is dragged up or down among the user's beside it, what is inside going along; a finger rests
on it first, since one that moves at once scrolls the list. Into another folder is a move, which
is the menu's. IMAP keeps no order, so the order is emguio's: a position per folder, set for all
of the user's beside it at once by `PUT /api/email-configs/{id}/mailboxes/order`. One never
placed comes after the placed ones, by name, and a folder moved elsewhere starts again among its
new neighbours. A rename on another client is a new folder here, with no place.

Deleting moves to Trash. In Trash, or on a server with none, it is a delete job, for good, and
asked about first.

Trash and Junk are emptied from a line under their search field, asked about first, in one
request rather than as jobs: it is done to the folder, as deleting one is, and nothing is drawn
before it is done. What goes is what the folder held when it was opened — `UID STORE` of
`\Deleted` and `UID EXPUNGE` of the UIDs below the UIDNEXT it opened with — so mail arriving
meanwhile stays. Without `UIDPLUS` the `EXPUNGE` is a plain one, which also takes what another
client marked deleted there; all of it was going.

Old mail is deleted from the same menu: whatever arrived more than 30 days ago, by the date the
server holds it from, found with `UID SEARCH BEFORE`. It goes where deleting a message sends it —
to Trash, read first where deleting is set to mark it read, and for good from Trash or on a
server with none — asked about first, in one request.

Marking a whole folder read, from its menu, is one request too, with nothing to ask first: a
`UID STORE` of `\Seen` to the UIDs below the UIDNEXT the folder opened with, so mail arriving
meanwhile stays unread. Spam and deleted mail that nobody means to open would otherwise count as
unread in every other client.

A move is `MOVE` where the server has it. Without it, it is `COPY`, `\Deleted` and an `EXPUNGE`
of those UIDs alone, which needs `UIDPLUS`: a plain `EXPUNGE` would also remove whatever another
client had marked deleted, so on a server with neither, moving and deleting fail. A star
is `\Flagged`, set and cleared like `\Seen`.

Gmail's keys work — `e` archive, `#` delete, `!` spam, `s` star, `u` read or unread — except
while a field has the keys.

## Every action is a job, done by emguio whether or not the page is still open

An action is `POST /api/jobs`, answered as soon as it is queued. It takes a list, up to 500, and
queues all of it or none: one job that cannot be refuses the request. emguio then does the jobs of each
email config in the order asked, on a session for changes — whether or not the page that asked is
still open, and across a restart, since a waiting job is a row. A try that could not reach the
mail server is tried again, after five seconds, then thirty, two minutes and ten; an answer that
refused, or the last try, fails the job.

Jobs that follow one another and do the same to messages of one mailbox — what a selection asks
for — are done together, up to 500: one `UID FETCH` of their flags, which tells the messages
still there from those gone and says which were unread, then one `UID STORE` of those whose flag
changes, one `UID MOVE`, or one `UID STORE` of `\Deleted` and one `UID EXPUNGE`. A hundred
messages archived cost the mail server two commands rather than two hundred. Anything else asked
in between ends the run, so nothing is done out of order. A refusal or a lost connection is every
job's in it; a message another client took away first fails alone.

A newer read or star on a message replaces one still waiting on it, so read then unread pressed
quickly is one `STORE` of the flag it ends with. A move or a delete is never dropped: where a
message goes is not undone by what was asked after.

A failed job keeps its sentence until a page has shown it and let it go; one nobody comes back for
is swept after a day. `GET /api/jobs` lists what waits and what failed, so a page opened later —
a reload, another tab — draws them too.

The only thing a closed tab can lose is a job not yet taken: the page asks before closing while
one is on its way, which is the moment between a press and its answer. While any wait, a corner
of the screen says how many.

Open pages are told once a run of jobs is over rather than after each job: every telling has
them read INBOX's list again, page by page, and a selection of a hundred would be a hundred
reads while it is worked on, on the session the jobs are done on. While jobs wait, a page reads
`GET /api/jobs` every two seconds, so a long run shows how far it has got. The mirror's look
after moves is asked for once at the end of the run too.

## Every action is drawn before it is done, over what the server said

Read, star, archive, delete, spam and move change the screen on the press — the button, the
list's row, the folders' counts — and the job goes after. What is drawn is two things: what the
server last said, kept as it said it, and the jobs not yet done, on their way or waiting,
applied over it as it is drawn. A done job is written into the first in the step that stops it
being drawn as waiting, so it never shows undone in between.

So a failure has nothing to undo. The failed job stops being pending, and the screen is what the
server said, with every job asked after it still drawn; a pile of jobs with a failure at its end
loses only that one, and the notice says why. And a list read back while jobs wait is drawn with
them still applied, rather than showing the messages they were asked on as though nothing had
been done.

After a move or a delete the pane goes on to the message below it in the list, or else the one
above, or else back to the folder. Where the message is open in the list's place, on a phone, it
is always back to the folder. The mirror is asked for a look once the run is over: the
window has places to fill, and the counts are the server's to confirm.

## Work underway is said under the folders

The line under the folders, or on a phone under the list, says "Updating…", and its button turns,
while anything is underway for
the account on its mail server: a look asked for, jobs asked for and not yet done, a folder
being emptied or marked read, and whatever the server says it is at work on — a look over the
folders, a job, a change asked of it. The last comes over the event stream, as the accounts
being worked on, sent whole whenever that changes; a change on its own says nothing about what
the mail server is doing, and a press that takes a moment to answer would otherwise look like
nothing happened. While the stream is down, none is.

## A selection is acted on in one request

The button beside the folder's name gives each of the list's rows a checkbox, in a column of its
own that selects; the rest of a row still opens the message, and the selection stays. A
Shift-click takes every row from the last one clicked. The folder's header becomes the selection's: how many,
all or none, and the same actions as the reading pane, with the same keys. Escape, or the cross,
goes back to opening messages.

An action on a selection is one request, a job for each message, drawn like any other and done
together on the server.

A right click on a message opens a menu of the same actions at the pointer, done to that message,
or to all of the selection when it is one of it: archive, delete, spam, star, read, Move to… —
which turns the menu into the folder button's list, with New folder… and Another account… — and
exporting. The selection's buttons and the menu run the same code, so the two never differ.
Star and read follow the selection: a single unstarred or unread message makes the button star
or mark read, and only the messages that need it are asked about. Deleting from Trash, or on a
server with none, asks first how many go for good.

## Mail is dragged onto a folder with a mouse, and not with a finger

A row of the list dragged onto a folder down the side is moved there: the one row, or every
selected one when it is one of them. The jobs are the same a move to that folder asks for, the
settings for marking read included when the folder is the one archiving or deleting moves to.
A folder lights up while it would take what is dragged: one of the account's own that holds
mail, other than the one it came from.

The browser's drag and drop, and only where `(pointer: fine)` matches. A finger on the list is
scrolling it, and a phone has no folders beside the list to drop on: there, a move is the
folder picker. The folders' own dragging into order is pointer events, a finger's too, and the two
do not meet.

## A message moves to another account as a transfer

The move picker holds this account's folders; with another account to move to, it ends with
"Another account…", a dialog of the user's other accounts, each with its folders under its name:
a list of every folder of every account would bury the few of this one. Each server holds only
its own mail, so a move there is emguio carrying it: a `transfer` job per
message, which reads the whole message from this server, appends it to the other with its flags
and the date it arrived, and then deletes it from this one for good, the copy having arrived.
Before appending, it looks there for the message's `Message-ID`: a try that stopped after the
copy finds it and only deletes it here. So a stop at any point leaves a message in one place or
both, never neither.

The messages asked together from one folder to one other are one transfer, and go one at a time,
each its own try: a large one is read and written once, and the most memory a transfer takes is
its largest message. A message gone from here meanwhile is passed over. A refusal — a day's
uploads used up, a mailbox full, a server without UIDPLUS, which cannot delete one message alone
— stops the transfer, since the next message would be refused the same; a lost connection is
tried again, as any job is. Like any job it is done whether or not the page is open, and across
a restart.

Its messages leave the list as soon as it is asked, as a move's do. A card in the bottom-right
corner says where they are going and how far it has got, and cancels it: what has moved stays
moved, the message under way finishes, and the rest stay. The waiting jobs of a cancelled or
stopped transfer end with that as their error, so they stop being drawn as done and those
messages are back in the list, in every tab. It then says how it ended: done, cancelled, or
stopped with the server's sentence, which waits to be read, with Try again. Tried again, the
messages it left go as if asked now, after anything asked since, and the card counts on from what
had moved. One of fewer than ten messages that
finishes within two seconds has no card: the list shows they went.

## Mail is exported as mbox or eml, streamed as it is read

A folder's menu has Export as mbox and Export as eml, and so does the More menu at the end of a
selection's buttons, for what is selected: seldom used, so in a menu rather than as more icons. A
folder goes with its subfolders. Nothing is asked: the download starts at the press, and a card in
the corner, beside a move's, says how far it has got. It is always a zip, `Archive.zip`: mail
compresses well, which is time saved over a slow line, and a zip holds the folders as a tree.
Inside it, mail is in one of two forms:

- **mbox**, which every mail app imports: one file of messages one after another, mboxrd, so a
  line that begins with `From ` is escaped by a `>` in a way that is always undone. Read,
  replied, flagged and draft go in `Status` and `X-Status`, as mutt and Thunderbird read them,
  and when it arrived in the `From ` line. A folder is `Archive.mbox`; its subfolders are in an
  `Archive/` directory beside it, `2025.mbox` and the rest, its mail and theirs kept apart as mail
  apps keep them.
- **eml**: one file per message, exactly as the server holds it, named for when it arrived and its
  UID so the files sort by date — `Archive/2026-11-21-090500-4521.eml` — and subfolders as
  directories. An eml has nowhere to keep read or flagged.

Nothing is held whole. The file is written as the download goes: each folder's messages are
read a hundred at a time, what is said around them first, then each one's text passed through
from the mail server as it comes. The most memory an export takes is the zip's buffers, whatever
the size of the mail. It reads on a connection of its own, so the folder lists and messages of
the same account do not wait behind it.

An export is asked for, then downloaded from an address of its own, once: the browser saves it as
it comes. A server that stops answering partway cuts the download short, so the browser marks it
failed rather than keeping half a file as whole.

When it is done, the card says the file is downloaded, with Delete downloaded and Cancel. Delete
downloaded deletes what went into the file, and only that, from the folder and its subfolders:
mail that arrived since stays. It goes to Trash, as deleting does, at the press; from Trash it is
deleted for good, which asks first. A folder exported whole goes too, its subfolders first, once
each is empty: one that mail came into since stays, with the folders it is in, and so do Inbox and
the server's own. A selection's folder stays. emguio cannot know the file was saved, so the
deleting waits for somebody to say so. Cancel lets the card go. An export is held for an hour.

## Mail is imported from mbox, eml, or a zip of them, in the background

A folder's menu has Import mail…, and so does a selection's More menu. One file is imported at a
time; a folder of eml files is zipped first, which makes it one. The file is uploaded, with
how much has gone, and written to disk as it comes; then it is imported in the background with a
card in the corner, beside a move's to another account: how far it has got, a way to cancel, and
how it ended.

- An **mbox** or an **eml** goes into the folder.
- A **zip** is a tree inside it: `Name.mbox` and the `.eml` files in a directory go into the
  folder of that name, made where it is not there yet. Directories named `Name.sbd`, as
  Thunderbird keeps them, and Mail's `Name.mbox/mbox`, are read the same way. When everything in
  the zip is under one name, as an export's is, that name is the folder imported into: an export
  of Archive imported into Old Archive fills Old Archive, its subfolders inside.

A message the folder has already, by its `Message-ID`, is passed over, so an import stopped
partway is run again without doubling what went in. Read, replied, flagged and draft come from
`Status` and `X-Status`, which are not put on the server; a message without them, an eml, is read,
as an archive is. When it arrived comes from the mbox's `From ` line, or an eml's name as an
export writes it, or else its `Date`. Mail imported with its old date is not new mail, and tells
no device.

Nothing is held whole here either. A server needs a message's size before its text, so each is
read twice from the file on disk: once to measure it, its lines ended with CRLF and its escaping
undone, and once to send it. An mbox inside a zip is written out to a file of its own first,
since a compressed one cannot be read from the middle. A server with no folders inside folders
imports a zip's top folder only when it has no others.

## A message is named by what the server calls it

Most messages have no row here to name them by, so a message's id is the server's own:
`{uidvalidity}-{uid}`, under its mailbox's `mb_` id — `/c/ec_…/mb_…/1700000000-4521`. IMAP
allows both only as positive 32-bit numbers, so the id is digits and a dash on every server. A
dash rather than a dot: a path ending in a dot and digits reads as a file to whatever serves it,
this server's own bundle included.

A server that renumbers a mailbox changes its UIDVALIDITY, and a link from before answers
`gone` rather than opening whatever has that UID now. A message moved to another folder has
another UID there, and its old link is gone too.

## One worker per email config, holding one connection

The mirror starts a worker for every email config and keeps it signed in. A connection that
drops is opened again after a pause that grows with each failure in a row — thirty seconds up to
fifteen minutes — and a pass that gets through resets it. Except one the server closes after it
has worked for a minute or more: servers close a connection held open long enough, Yandex often,
so that one is opened again at once, logged at `info`, and is not a failure the config shows. A
worker waiting on the server sees it close the connection the moment it does, not at its next look. A config that is edited gets a new
worker, so it never goes on signing in with what was saved before.

The latest failure is the config's `sync_error`, in a sentence, shown above the list and cleared
by the next pass that works. One a retry usually gets past — the connection dropped, turned away
or too slow — is shown only once three tries in a row have failed so; any other, a wrong password
or a host that does not exist, at once. Every one is logged, with how many in a row and how long
the connection had worked.

## INBOX as it changes, every folder every five minutes

A quick pass brings INBOX's window up to date; a full pass, every five minutes, also lists the
mailboxes and brings every one's counts, with `STATUS`, and window up to date. Fetch new mail, saving a config, and a run of
jobs that moved mail ask for a full pass now. A pass is said on the event stream when it moved
something, and always when it was asked for: the button turns until `synced_at` moves, so a
look that found nothing still ends. Mail that comes into a list is lit for a moment: new mail,
an older page reached by scrolling, and the first rows when they replace the stand-ins.

Between passes the worker waits in INBOX with `IDLE`, examined rather than selected, so waiting
there changes nothing. Whatever the server says unasked — mail arriving or leaving, a flag
another client changed — ends the wait with a quick pass, so new mail is in the list as it
arrives rather than up to a minute later. go-imap sends `IDLE` again before a server's
inactivity timeout. On a server without `IDLE`, INBOX is looked at every minute instead.

Mail that arrives while a pass is under way is said before anybody waits for it. So the wait,
opening INBOX, compares its count and `UIDNEXT` with what the pass found, and looks again when
they differ rather than waiting for the next message to say so. The same difference again, right
after the look it sent for, is a server counting INBOX one way when it is opened and another when
asked, not mail: the worker waits with `IDLE` anyway and logs it once a connection, rather than
looking again a thousand times a second.

A window is opened on every pass that looks at its folder rather than only when `STATUS` has
moved: a flag changed elsewhere — a star — moves no number `STATUS` reports, and a window's flags
cost one short `FETCH`. A message that left the window, by being expunged or by newer mail pushing it
out, is dropped; one that entered it has its header fetched.

## Every folder as it changes, on a server with NOTIFY

On a server with `NOTIFY` (RFC 5465) — Dovecot has it — the worker asks, once per connection, to
be told about every mailbox in the personal namespace and not only the one it waits in:
`NOTIFY SET (SELECTED (MessageNew MessageExpunge FlagChange)) (PERSONAL (MessageNew MessageExpunge
FlagChange MailboxName))`. A mailbox that moves is then said with a `STATUS` in the middle of the
wait, and the worker asks that mailbox for its counts and nothing more. One made, renamed or
deleted is said with a `LIST`, and the mailboxes are listed again. Mail another client or a
server's filter puts in a folder is in the sidebar within a second, rather than at the next full
pass.

A change of flags elsewhere is asked for first, which some servers will not say without
CONDSTORE; refused, the worker asks for the rest, and refused again it waits as it would without
NOTIFY. A server that gives up saying (`NOTIFICATIONOVERFLOW`) is asked again, after a full pass
for what it stopped saying. The full pass every five minutes stays, for whatever a server did
not say. go-imap has NOTIFY only on its main branch so far, which emguio follows.

## UIDVALIDITY changing drops the window

A new UIDVALIDITY is the server saying every UID in the mailbox now names something else. No
kept row can be matched to anything, so all of them go and the window is filled again.

## Pointing a config at another account drops what is kept

Another incoming host or another username is another mailbox store, and what was kept from the
old one is not this config's mail any more. A new port or security setting is the same server,
and what is kept stays.

## A list is in the order mail arrived, read a page at a time

A list is newest first by when each message arrived at the server, its internal date, and by UID
within a second. Not by UID alone: a message moved in from another folder gets the next UID there
but keeps the date it first arrived on, and by UID old mail moved into a folder would be at its
top.

The order is the server's `UID SORT (ARRIVAL)` (RFC 5256) where it has `SORT`: the folder's UIDs in
order, in one answer. Dovecot and Cyrus have it; Gmail and Yandex do not. Elsewhere emguio asks for
every message's date, `UID FETCH 1:… (UID INTERNALDATE)`, a few dozen bytes each, and sorts them.
Either way the order is kept in memory, for the last sixteen folders asked about, while each holds
what it held: the same UIDVALIDITY, `UIDNEXT` and count. A dated one is brought up to date rather
than read again: the dates of what arrived since, and one `UID SEARCH` of what is there when the
count says something left.

A folder opens on its window, from here: its newest in that order. A pass works the order out for
every folder once after emguio starts, so a window kept from before, chosen by an older rule, is
put right; after that only for a folder whose `UIDNEXT` or count moved, or whose window is short.
Otherwise the newest are the ones it keeps. Past the window, and all of a folder not looked at yet, is read from the server,
fifty at a time. Each page goes on from the last message shown, named by its UID and its date, so
mail arriving or leaving between two pages does not shift the second, and a message gone since is
placed by its date. `SORT` says no dates, so there that one case dates the folder after all.

The next page is asked for while the end of the list is still 200px below what shows of it, so
scrolling down rarely reaches it. Until it arrives, the end is rows shaped like messages. A list
whose every row shown was moved away by a selection is not empty while the server has more: its
end comes into view, and the next page loads.

A next page asked for while the whole list is being read again waits for that read rather than
cutting it short, and is then asked for from what the read brought.

A list shows the server's internal date — when the message arrived. The `Date` header is the
sender's claim, which spam and misconfigured clients get wrong; it is kept beside it, as `sent`.

## A folder is searched on the mail server

Nothing is kept here to search, so a search is the server's `UID SEARCH` in the folder open,
INBOX included: `?q=` on the folder's list, paged like it, fifty at a time and in its order, each
run asking which UIDs match and going on past the last shown. A server's own index — Gmail's,
Fastmail's, Dovecot's FTS — answers fast; one without searches every message and takes as long.
One folder at a time because `SEARCH` is: across folders would be a search of each.

What is typed is a few words. Every word has to be in the message, as `TEXT` — its headers or its
body; quotes keep words together. `from:`, `to:` and `subject:` narrow a word to that header,
`to:` taking Cc too; `is:unread`, `is:read` and `is:starred` are the flags. Anything else with a
colon, a link say, is a word. A query that is not ASCII goes with `CHARSET UTF-8`.

The search is in the address, `/c/ec_…/mb_…?q=…`, and stays there when a result is opened, so
the results stay beside it, and a reload or Back lands on them. The field sits above the list;
Enter searches, Escape or the cross goes back to the whole folder, and `/` reaches it from
anywhere but a field. Actions on results, one or a selection, are what they are anywhere.

Unread only, the envelope beside Select, is `is:unread` put in the query and taken out again: the
field shows the rest, and each stays as the other changes. A message read meanwhile leaves the
list when it is next read from the server.

## A conversation is the server's THREAD, with its other side from Sent

Nothing is kept here to thread by either, so conversations are the server's `UID THREAD
REFERENCES`: by References and In-Reply-To, then by subject for what has neither. Dovecot,
Cyrus — Fastmail — and most servers of their kind have it; Gmail does not, and there a message
stands on its own. `THREAD` answers for the whole folder at once, so its answer is kept in
memory, for the last eight folders asked about, while each holds what it held: the same
UIDVALIDITY, `UIDNEXT` and count.

The list stays a message a row. Once a page of it shows, it asks
`GET …/mailboxes/{mailbox}/threads?messages=…` how many messages each row's conversation holds
in the folder, and draws the number left of the date: the list never waits for it, the window
included. Opening a message asks for `GET …/messages/{message}/conversation`, shown under the
subject oldest first, with the open message marked. The rest open in place, as their text, and
from there in full; past six, the earlier ones wait to be asked for, and past a hundred in the
folder, the oldest are not shown. Drafts have none.

`THREAD` is one folder's, and one's own replies are in Sent. So a conversation is searched for
there too, with `UID SEARCH` by Message-ID: what answers one of its messages, in In-Reply-To or
References, and what one of them answers. For a message in Sent the other side is INBOX. A
message filed in both shows once. When a folder's counts move, its rows' numbers and every
conversation open are read again.

## What a special mailbox is for comes from the server, then from its name

`SPECIAL-USE` flags name Sent, Drafts, Trash, Junk and Archive where the server has them. Where
it does not, a mailbox called Sent, Sent Items, Отправленные and the like is taken to be one —
once each, and never over a mailbox the server did flag.

A folder flagged with anything but a use emguio knows and the flags that say where it sits in the
tree (`\HasChildren`, `\Marked`, `\Subscribed` and the like) is the server's own too, kept for a
use emguio has none for, like a `\Templates`: a folder of the user's carries no such flag. So is
one called Outbox, Templates or Template, or Исходящие or Шаблоны, which Yandex keeps without
flagging. Such a folder sorts among the server's own and is not offered to rename, move, delete or
archive to; the server would refuse.

`\Scheduled` (RFC 9979) names the mail the server holds to send later, which mailio shows. It has
no usual name, so a server that does not flag it has none. It comes after Sent, and is not offered
to archive or move to: the server refuses mail put there. A message opened there offers Edit and
Cancel sending, not the actions of other folders, since moving one out of it cancels it too.

## Text is read in the charset it declares

Nearly all mail is UTF-8. What declares another charset — GBK and ISO-2022-JP are still sent —
is read in it with go-message's decoders rather than the few the standard library knows,
headers and bodies alike, and nothing more is done for it. Mailbox names arrive decoded from IMAP's modified UTF-7.
Whatever is still not valid UTF-8 is replaced before it is stored, because a single stray byte
must not take a list down with it.

## The interface is told about what is kept, and asks for the rest

The mirror tells the store when a user's kept mail moved, and the store tells that user's open
tabs over `/api/events`. The event carries nothing; the tab refetches the mailboxes and INBOX's
list. A list read from the server, a search, and the open message, are not refetched on every
event: each would be a trip to the mail server on every change. A list or a search is read again
once its folder's counts, read on that event, are not what they were — the server changed what
is in it, mail another client moved into Trash say, and the list would otherwise disagree with the
number beside its folder. Its `UIDNEXT` counts too: a draft saved again replaces one, and leaves
the numbers as they were. Fetch new mail asks for them again.

Events are at least a second apart. Changes closer together than that are one event, sent when
the second is up: INBOX's list past its window is read from the mail server, and a burst of
changes would be a burst of those reads.

## A list's preview is read with its headers

With each run of headers, the first 2 KB of every message's first text part — plain text if
there is one, else HTML — is fetched with `BODY.PEEK` and turned into a line: transfer encoding
and charset undone, wherever the fetch cut it off, tags dropped, quoted lines skipped. One fetch
per distinct part rather than per message, because in a run most messages keep their text in
the same place.

A message that gives no line from that — an HTML part whose first kilobytes are its head and
styles, or a plain part that is empty beside an HTML one — is read once more, 32 KB of the same
part or the next one. Opening the message replaces a kept preview with one made from all of its
text.

## A message is opened without its attachments

On a session of its own, so opening a message never waits behind a pass, nor behind a long run of
jobs, which have another session for changes: jobs, drafts and filing in Sent. Each is opened on
demand, closed after five idle minutes, and serves one request at a time.

A session keeps the folder it last used open for the next request, and a server answers from the
folder as it was opened: Dovecot and Zoho do not have a message that arrived since until the
folder is opened again. So a request about a message past the UIDNEXT the folder was opened with
opens it again first, or mail opened the moment it arrives would be `404 gone`.

Opening is two requests: the headers and `BODYSTRUCTURE`, the server's description of every part
— its type, name, size and section — and then the text alone, its plain and HTML parts by
section. The list of attachments comes from the description; an attachment's bytes come only
when somebody downloads it, so a message with a large one opens as fast as one without.

Both are fetched with `BODY.PEEK` after checking that the mailbox's UIDVALIDITY is still the one
the message's id names. Neither changes anything; marking the message read is its own job.
One the server no longer has is a `404 gone`, and asks the mirror for a look, so it leaves the
list too. The pane then says only "Message not found".

A filename arrives as the server passes it on: decoded from encoded words by the client, and
from RFC 2231 — `filename*=utf-8'ru'%D0%9E…`, which Thunderbird writes any non-ASCII name in —
here.
An attachment's size in the list is the server's, in its transfer encoding, scaled back: about
three quarters for base64.

## A part is fetched alone, by its section

An attachment, or an image the message carries, is fetched by its IMAP section —
`BODY.PEEK[2.MIME]` and `BODY.PEEK[2]` — rather than with the rest of the message, so an image
costs its own bytes. A UID under one UIDVALIDITY names one message for good and a message never
changes, so a part is served `immutable` and the browser keeps it.

## HTML from a message passes two walls

The first is the server: bluemonday keeps formatting, tables, the presentational attributes
newsletters lay themselves out with, links and images, and inline styles only for properties that
cannot name a URL. No script, no event handler, no form, no frame, no `<style>` sheet. Then every
image source is rewritten: a carried image (`cid:`) points at its part here, and a remote one at
the image proxy.

The second is the browser: the HTML is shown only in an `<iframe sandbox>` without
`allow-scripts`, whose own CSP lets images come from this origin and nowhere else. Either wall
alone stops a script; both are kept because the first is code that can have a bug and the
second is a browser that can be old.

The frame fills the space under the headers and scrolls itself while the headers stay above it:
mail lays itself out to fill a page. Its page has the margin a plain message has. Mail laid out
with margins of its own has them inside that; a message that is a few lines of HTML, as phones
and webmail send, would otherwise touch the edge. Around HTML the pane
does not scroll, and the application is pinned to the window rather than as tall as it, so there
is one scroll on the screen; a plain message, which has no frame, scrolls the pane instead. A frame as tall as
its content, left to the pane to scroll, cannot be scrolled on a phone, because Mobile Safari does
not hand a touch on a frame to the pane around it.

The same browser widens a frame to what it holds, whatever width it is given. So the frame sits
in a box that clips it, and the pane never scrolls sideways; and the mail is fitted to the box's
width, measured outside the frame, rather than to the frame's own, which only says how wide the
mail already is.

Mail laid out wider than that — a 600px table is the norm — is scaled down until it fits,
rather than cut off or scrolled sideways, and fitted again as images arrive and the pane changes
width. The frame is scaled, not the page inside it zoomed: Mobile Safari sizes zoomed text as if
it were not zoomed, keeps the zoomed line height, and the lines overlap. Its own enlarging of
small text is turned off in the frame too, so the mail wraps as it was laid out. Whatever is still wider, for the moment before a fit, scrolls sideways inside the frame,
under headers that stay where they are. It is always on white: mail is written for a white page.

Without `<style>` sheets a newsletter that depends on them looks plainer than it should. Allowing
them safely means rewriting their `url()`s too, and that is not done.

## Remote images load through the proxy, except in Junk

An image from elsewhere tells its sender that the message was opened, and when: a tracking pixel
has an address of its own for each recipient. The proxy hides the rest — where the reader is,
what they read with — and only the opening is left. That is accepted, as Gmail accepts it, and
images load with the message.

Except in Junk, where loading an image also tells a spammer the address is read. There each is a
blank image until somebody asks — the reading pane says how many — with the proxy's address for
it in `data-src`, and asking swaps the addresses in where they stand, without fetching the
message again.

The proxy fetches only addresses it signed itself, with a key made at each start and never
stored, so it relays the images in messages and nothing else. The signature makes the address the
same in every message until the next start, with nothing stored, and it is served `immutable`: a
logo in every newsletter is fetched once; a message read before a restart is read again for its
images to load. It dials through the same screen as every mail server, accepts only what is an
image by its own bytes rather than by the header, and relays at most 10 MB.

The frame's CSP names this origin as well as `'self'`: Firefox does not count a `srcdoc` frame's
inherited origin as `'self'`, and with that alone blocks every image in it.

## A newsletter says how to unsubscribe, and one click does it here

A message is a newsletter when its `List-Unsubscribe` header (RFC 2369) names a web address. The
header is fetched with each message a list shows, in the same command as its envelope, so a list
row and the reading pane both mark it. A `mailto:` address there is not used: unsubscribing is by
web address alone.

Unsubscribe is at the right of the reading pane's bottom bar, beside Reply and Forward. With
`List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058) and an https address, it does it
here: emguio's server sends that POST, says it is working until the sender
answers, and then says it worked, or what the sender answered and a link to their page. Without
it, Unsubscribe opens the sender's page in a new tab, where they ask what they ask. Gmail and
Yahoo have required one click from bulk senders since 2024, so most newsletters offer it. Nothing
is kept of it afterwards.

The POST goes to the address the message names on the mail server, read again when Unsubscribe is
pressed rather than taken from the request, so emguio sends it nowhere a page could choose. It
dials through the same screen as the image proxy and every mail server: a message naming an
address inside the network gets nothing from it. It carries no cookie and nothing of the user's,
and at most ten a minute are sent for one.

## A part is served so that it cannot act as a page here

An attachment is the sender's file. It is served with `nosniff` and a sandbox CSP, as a download
unless it is a plain image — PNG, JPEG, GIF, WebP or AVIF — or a PDF, so an HTML or SVG
attachment can never run as a page of this origin. Those open in a new tab: a browser draws an
image and shows a PDF only in its own viewer, which reaches nothing of this origin, and Chromium's
viewer shows one under the sandbox CSP as well.
