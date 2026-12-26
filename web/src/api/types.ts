/** What the API returns. Field names are the server's, unchanged. */

export type Me = {
  id: string;
  username: string;
  created_at: number;
  /** Whether their seal key is open since the server started; none before they make one. */
  seal: "none" | "sealed" | "open";
};

/** Mail put into a folder from a file, in the background, and how far it has got. */
export type Import = {
  id: string;
  email_config: string;
  mailbox: string;
  /** The name the file was uploaded under. */
  file: string;
  state: "importing" | "done" | "failed" | "cancelled";
  /** How many the file holds; how many went in, were there already, and folders made. */
  total: number;
  imported: number;
  skipped: number;
  folders: number;
  error: string;
  created_at: number;
};

/** A download of mail asked for, and how far it has got. */
export type Export = {
  id: string;
  email_config: string;
  /** The folder exported, first of its subfolders when they went too. */
  mailbox: string;
  state: "ready" | "exporting" | "done" | "failed" | "deleted";
  /** How many there are as last counted, and how many have been written. */
  total: number;
  exported: number;
  error: string;
  /** The name it is saved under, and where it is downloaded from, once. */
  file: string;
  url: string;
};

/** One sign-in, as its user sees it. */
export type Session = {
  id: string;
  /** The one this page came with. */
  current: boolean;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  /** A guess at the browser and platform, from user_agent. */
  device: string;
  user_agent: string;
  /** Where it was last used from; empty for one from before this was kept. */
  ip: string;
};

/** How a server is secured: TLS from the first byte, or upgraded with STARTTLS. */
export type Security = "implicit" | "starttls";

export type Protocol = "imap";

export type Server = {
  host: string;
  port: number;
  tls: Security;
  /** Empty on an outgoing server that signs in as the incoming one does. */
  username: string;
};

export type EmailConfig = {
  id: string;
  /** Empty when the address is name enough. */
  name: string;
  email: string;
  /** Who mail sent from it is from, beside the address; empty sends the address alone. */
  sender_name: string;
  incoming: Server & { protocol: Protocol };
  outgoing: Server | null;
  created_at: number;
  updated_at: number;
  /** When its mail was last brought up to date, null before the first time. */
  synced_at: number | null;
  /** Why the latest try did not, in a sentence; empty when it did. */
  sync_error: string;
  /** How many messages are unread in the folders it notifies from. */
  unseen: number;
  /** The folder chosen to archive to; null for the one the server names. */
  archive_mailbox: string | null;
  /** How its new mail is told to the user's devices. */
  notify: Notify;
  /** How many minutes a digest gathers. */
  digest_every: number;
  /** Turned off: kept, but neither read nor told about. */
  off: boolean;
  /** Its mail marked read before it is archived, deleted or marked spam; null follows Reading. */
  read_on_archive: boolean | null;
  read_on_trash: boolean | null;
  read_on_junk: boolean | null;
};

/**
 * Whether mail is marked read before it is archived, before it is deleted, and before it is
 * marked spam, in every config that does not choose for itself.
 */
export type Reading = {
  read_on_archive: boolean;
  read_on_trash: boolean;
  read_on_junk: boolean;
};

/** Each message as it arrives, gathered into a digest, or not at all. */
export type Notify = "now" | "digest" | "off";

/** A whole email config as the form sends it. An empty password is the one already saved. */
export type EmailConfigDraft = {
  name: string;
  email: string;
  sender_name: string;
  incoming: Server & { protocol: Protocol; password: string };
  outgoing: (Server & { password: string }) | null;
};

/** One server's answer to a test. message is empty when it signed in. */
export type Check = { ok: boolean; message: string };

export type TestResult = { incoming: Check; outgoing: Check | null };

/** A mail domain's servers as looked up: a guess to check before saving. */
export type Settings =
  | {
      found: false;
      /** What was found signs in only with OAuth. */
      oauth_only?: boolean;
    }
  | {
      found: true;
      /** Where they were found: the provider's own settings, Mozilla's list, or DNS. */
      source: "provider" | "mozilla" | "dns";
      /** The domain they are for: the address's, or the provider its MX names. */
      domain: string;
      incoming: Server & { protocol: Protocol };
      outgoing: Server | null;
    };

/** What a mailbox is for, from the server's own flags or guessed from its name. */
export type SpecialUse =
  | "inbox"
  | "drafts"
  | "sent"
  | "archive"
  | "junk"
  | "trash"
  | "all"
  | "flagged"
  | "scheduled"
  | "other"
  | "";

export type Mailbox = {
  id: string;
  /** The server's name, and the same split into the tree it describes. */
  name: string;
  path: string[];
  special_use: SpecialUse;
  /** False for one that only holds others. */
  selectable: boolean;
  messages: number;
  unseen: number;
  /** Moves on with each message put in it, so a list can tell it changed when its counts did not. */
  uid_next: number;
  /** Whether its new mail is told to the user's devices. */
  notify: boolean;
};

export type Address = { name: string; email: string };

export type Message = {
  id: string;
  from: Address;
  to: Address[];
  subject: string;
  /** When it arrived, which is what the list is ordered by. */
  date: number;
  /** When the sender says it was sent, null when it says nothing. */
  sent: number | null;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  draft: boolean;
  has_attachments: boolean;
  /** Whether it says how to unsubscribe from its sender's mail. */
  newsletter: boolean;
  preview: string;
};

export type MessagePage = { messages: Message[]; next_cursor?: string };

/**
 * The conversation a message is in, oldest first: what the server threads it with in its folder,
 * and the other side from Sent, or from INBOX for one in Sent. Empty where the server has no
 * THREAD.
 */
export type Conversation = {
  messages: (Message & { mailbox: string })[];
  /** How many of the folder's messages in it are older than any shown. */
  earlier: number;
};

/** What a message's flags are on the server now. */
export type Flags = Pick<
  Message,
  "id" | "seen" | "flagged" | "answered" | "draft"
>;

/** A part of a message that is not its text. */
export type Part = {
  /** Where the server holds it, and what it is fetched by: "2", "1.3". */
  section: string;
  name: string;
  type: string;
  size: number;
  /** False for an image the HTML shows in place. */
  listed: boolean;
};

/** A message whole, for the reading pane. */
export type ReadMessage = Message & {
  cc: Address[];
  mailbox: string;
  /** Where its sender asks replies to go. */
  reply_to: Address[];
  /** There only as its sender keeps it, in a draft. */
  bcc: Address[];
  text: string;
  /** The HTML as text, for a message with no text of its own: what a reply quotes. */
  html_text: string;
  /** Sanitized, and still a stranger's: shown only in a sandboxed frame. Empty for none. */
  html: string;
  /**
   * How many images from elsewhere are held back, which they are in Junk: each a blank image
   * until somebody asks, with the address it loads from in data-src. Elsewhere they load at
   * once, through the proxy, and this is 0.
   */
  held_images: number;
  parts: Part[];
  /**
   * How its sender says to stop their mail, null when they do not: their page, and whether a
   * press here does it instead.
   */
  unsubscribe: { link: string; one_click: boolean } | null;
};

/** Something asked to be done to a message, as the server is asked it. */
export type JobDraft = {
  email_config: string;
  mailbox: string;
  message: string;
  kind: "seen" | "flagged" | "move" | "delete" | "transfer";
  /** Set or cleared, for seen and flagged. */
  value: boolean;
  /** The mailbox a move goes to, of another account for a transfer; empty otherwise. */
  target: string;
  /** Whether the message was read when asked, as drawn then: what its folders' counts move by. */
  seen: boolean;
};

/** A job the server has taken: waiting to be done, or failed with the sentence that says why. */
export type Job = JobDraft & {
  id: string;
  /** The transfer a transfer job is one message of. */
  transfer: string;
  /** Empty while it waits. */
  error: string;
  created_at: number;
};

/** A move of messages to another of the user's accounts, and how far it has got. */
export type Transfer = {
  id: string;
  email_config: string;
  mailbox: string;
  /** The account and folder the messages go to. */
  target_config: string;
  target: string;
  total: number;
  moved: number;
  state: "moving" | "done" | "cancelled" | "stopped";
  /** The sentence a server stopped it with. */
  error: string;
  created_at: number;
};

/** A message to send, as the server is asked it. */
export type Outgoing = {
  /** As typed: addresses apart by commas, each with a name or without. */
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  /** As written; the server makes the text version, or sends that alone where it says all. */
  html: string;
  /** Files from this device, base64. */
  attachments: { name: string; type: string; data: string }[];
  /** The message it answers: threaded under it, and marked answered. */
  reply: { mailbox: string; message: string } | null;
  /**
   * A message on the mail server some of whose parts go with this one, by section: the one it
   * forwards, or the draft it was opened from.
   */
  carry: { mailbox: string; message: string; parts: string[] } | null;
  /** A draft on the mail server this was opened from, which it replaces. */
  draft: { mailbox: string; message: string } | null;
  /** The draft kept in emguio that this is, and the attachments it holds that go with it. */
  draft_id: string | null;
  parts: string[];
  /** When the outgoing server is to send it, Unix seconds; 0 or none is now. */
  send_at?: number;
  /** A message in Scheduled this goes in place of, cancelled first. */
  cancels?: { mailbox: string; message: string } | null;
  /** The window closing: the draft is written to the mail server now. */
  close?: boolean;
};

/** A draft kept in emguio until it is written to the mail server's Drafts. */
export type KeptDraft = {
  id: string;
  /** The attachments it holds, in order: those it held, then those carried, then new files. */
  parts: Held[];
  /** Why the mail server did not take it, the last time it was tried. */
  problem: string;
};

export type Held = { id: string; name: string; type: string; size: number };

/** A draft whose window closed: in Drafts now, or kept and put there once the server takes it. */
export type ClosedDraft = { closed: boolean; problem?: string };

/** A browser that shows the user's notifications. */
export type Device = {
  id: string;
  /** The browser's own name for itself, for it to know its row; empty when it gave none. */
  client_id: string;
  label: string;
  created_at: number;
  /** When its push service last took a notification, null before the first. */
  last_ok_at: number | null;
  failure_count: number;
  last_error: string;
};

/** Hours of every day nothing is sent, on a 24-hour clock in an IANA time zone. */
export type Quiet = { from: string; until: string; zone: string };

/** How all of the user's notifications come. */
export type PushSettings = { silent: boolean; quiet: Quiet | null };

/** A browser's push subscription, handed over to be told. */
export type Subscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  client_id: string;
};
