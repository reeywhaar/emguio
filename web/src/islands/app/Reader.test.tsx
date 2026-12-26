import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@app/api/transport";
import { full, isoDay } from "@app/format";
import type {
  JobDraft,
  Mailbox,
  Message,
  Outgoing,
  ReadMessage,
} from "@app/api/types";
import { Compose } from "@app/islands/app/Compose";
import { Notice } from "@app/islands/app/Notice";
import { Reader, subjectLook } from "@app/islands/app/Reader";
import { editorIn, write } from "@app/test/editor";
import { mount } from "@app/test/harness";
import { later } from "@app/test/later";

const getMessage = vi.fn();
const getMailboxes = vi.fn();
const getConfigs = vi.fn();
const postJob = vi.fn();

const postSend = vi.fn();
const getHold = vi.fn();
const postDraft = vi.fn();
const getConversation = vi.fn();
const putDraft = vi.fn();
const deleteDraft = vi.fn();
const postUnsubscribe = vi.fn();
vi.mock("@app/api/actions/emailConfigs", () => ({
  getEmailConfigsByIdMailboxesByMailboxMessagesByMessage: (
    id: string,
    mailbox: string,
    message: string,
  ) => getMessage(id, mailbox, message),
  getEmailConfigsByIdMailboxes: (id: string) => getMailboxes(id),
  getEmailConfigs: () => getConfigs(),
  postEmailConfigsByIdSend: (id: string, body: unknown) => postSend(id, body),
  getEmailConfigsByIdHold: (id: string) => getHold(id),
  getEmailConfigsByIdMailboxesByMailboxMessagesByMessageConversation: (
    id: string,
    mailbox: string,
    message: string,
  ) => getConversation(id, mailbox, message),
  postEmailConfigsByIdDrafts: (id: string, body: unknown) =>
    postDraft(id, body),
  putEmailConfigsByIdDraftsByDraft: (
    id: string,
    draft: string,
    body: unknown,
  ) => putDraft(id, draft, body),
  deleteEmailConfigsByIdDraftsByDraft: (id: string, draft: string) =>
    deleteDraft(id, draft),
  postEmailConfigsByIdMailboxesByMailboxMessagesByMessageUnsubscribe: (
    id: string,
    mailbox: string,
    message: string,
  ) => postUnsubscribe(id, mailbox, message),
  partURL: (id: string, mailbox: string, message: string, section: string) =>
    `/parts/${id}/${mailbox}/${message}/${section}`,
}));
vi.mock("@app/api/actions/jobs", () => ({
  postJobs: (jobs: JobDraft[]) =>
    Promise.all(jobs.map((body) => postJob(body))),
  getJobs: async () => [],
  deleteJobsById: async () => undefined,
}));

/** The account the message is in. */
const workConfig = {
  id: "ec_1",
  name: "Work",
  email: "misha@example.com",
  sender_name: "Misha",
  incoming: {
    protocol: "imap",
    host: "imap.example.com",
    port: 993,
    tls: "implicit",
    username: "misha",
  },
  outgoing: {
    host: "smtp.example.com",
    port: 465,
    tls: "implicit",
    username: "",
  },
  created_at: 0,
  updated_at: 0,
  synced_at: null,
  sync_error: "",
  unseen: 0,
  archive_mailbox: null,
  notify: "now",
  digest_every: 60,
  off: false,
  read_on_archive: null,
  read_on_trash: null,
};

const box = (id: string, special_use: Mailbox["special_use"]): Mailbox => ({
  id,
  name: id,
  path: [id],
  special_use,
  selectable: true,
  messages: 1,
  unseen: 0,
  uid_next: 1,
  notify: true,
});
const archive = box("mb_archive", "archive");
const trash = box("mb_trash", "trash");
const junk = box("mb_junk", "junk");
const work = box("mb_work", "");
const drafts = box("mb_drafts", "drafts");
const scheduledBox = box("mb_scheduled", "scheduled");

const inbox: Mailbox = {
  id: "mb_inbox",
  name: "INBOX",
  path: ["INBOX"],
  special_use: "inbox",
  selectable: true,
  messages: 1,
  unseen: 0,
  uid_next: 1,
  notify: true,
};

/** The message as a list has it. */
const listed = (extra: Partial<Message> = {}): Message => ({
  id: "m_1",
  from: { name: "Alice", email: "alice@example.com" },
  to: [{ name: "", email: "misha@example.com" }],
  subject: "Quarterly numbers",
  date: 1790000000,
  sent: null,
  seen: false,
  flagged: false,
  answered: false,
  draft: false,
  has_attachments: true,
  newsletter: false,
  preview: "",
  ...extra,
});

const read = (extra: Partial<ReadMessage> = {}): ReadMessage => ({
  ...listed(),
  cc: [{ name: "Bob", email: "bob@example.com" }],
  mailbox: "mb_inbox",
  reply_to: [],
  bcc: [],
  text: "The numbers are in.",
  html_text: "",
  html: "",
  held_images: 0,
  unsubscribe: null,
  parts: [
    {
      section: "2",
      name: "q3.pdf",
      type: "application/pdf",
      size: 12800,
      listed: true,
    },
    {
      section: "1.2",
      name: "logo.png",
      type: "image/png",
      size: 300,
      listed: false,
    },
  ],
  ...extra,
});

let taken = 0;
beforeEach(() => {
  window.history.pushState({}, "", "/c/ec_1/mb_inbox/m_1");
  getMailboxes.mockResolvedValue([inbox, archive, trash, junk, work]);
  getConfigs.mockResolvedValue([workConfig]);
  getMessage.mockResolvedValue(read());
  getHold.mockResolvedValue({ latest: null });
  getConversation.mockResolvedValue({ messages: [], earlier: 0 });
  // The server takes every job at once, and does it later.
  postJob.mockImplementation(async (body: JobDraft) => ({
    ...body,
    id: `j_${++taken}`,
    error: "",
    created_at: 0,
  }));
});
afterEach(() => vi.clearAllMocks());

const open = (mailbox = inbox) =>
  mount(
    <>
      <Reader config="ec_1" mailbox={mailbox} message="m_1" />
      <Compose />
      <Notice />
    </>,
  );

/** A button, once the message and the folders it can go to have arrived. */
const ready = async (name: string) => {
  const button = await screen.findByRole<HTMLButtonElement>("button", { name });
  await waitFor(() => expect(button.disabled).toBe(false));
  return button;
};

/** Every job asked for, in order. */
const asked = (): JobDraft[] => postJob.mock.calls.map((c) => c[0]);

/** The move button's menu, opened. */
const moveMenu = () => {
  fireEvent.click(screen.getByRole("button", { name: "Move to folder:" }));
  return within(screen.getByRole("menu"));
};

/** What a menu offers, by name. */
const offered = (menu: ReturnType<typeof moveMenu>) =>
  menu.getAllByRole("menuitem").map((item) => item.textContent);

describe("the reading pane", () => {
  it("unsubscribes from a newsletter in one click, saying so while it does", async () => {
    getMessage.mockResolvedValue(
      read({
        newsletter: true,
        unsubscribe: { link: "https://news.example.com/u", one_click: true },
      }),
    );
    const answer = later<void>();
    postUnsubscribe.mockReturnValue(answer.promise);
    open();
    await screen.findByText("Newsletter");
    fireEvent.click(await ready("Unsubscribe"));
    const pending = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Unsubscribing",
    });
    expect(pending.disabled).toBe(true);
    expect(postUnsubscribe).toHaveBeenCalledWith("ec_1", inbox.id, "m_1");
    answer.give();
    await screen.findByText("Unsubscribed");
    expect(screen.queryByRole("button", { name: /^Unsubscrib/ })).toBeNull();
  });

  it("says why an unsubscribe failed, and offers the sender's page", async () => {
    getMessage.mockResolvedValue(
      read({
        newsletter: true,
        unsubscribe: { link: "https://news.example.com/u", one_click: true },
      }),
    );
    postUnsubscribe.mockRejectedValue(
      new ApiError(
        502,
        "unreachable",
        "The sender's server answered 404 Not Found. Try their page instead.",
      ),
    );
    open();
    fireEvent.click(await ready("Unsubscribe"));
    await screen.findByText(/answered 404 Not Found/);
    const page = screen.getByRole<HTMLAnchorElement>("link", {
      name: "Open their page",
    });
    expect(page.href).toBe("https://news.example.com/u");
    expect(page.target).toBe("_blank");
    await ready("Unsubscribe");
  });

  it("opens the sender's page where one click is not offered", async () => {
    getMessage.mockResolvedValue(
      read({
        newsletter: true,
        unsubscribe: { link: "https://news.example.com/u", one_click: false },
      }),
    );
    open();
    const page = await screen.findByRole<HTMLAnchorElement>("link", {
      name: "Unsubscribe",
    });
    expect([page.href, page.target, page.rel]).toEqual([
      "https://news.example.com/u",
      "_blank",
      "noreferrer noopener",
    ]);
    expect(screen.queryByRole("button", { name: "Unsubscribe" })).toBeNull();
  });

  it("offers no unsubscribing for a letter", async () => {
    open();
    await screen.findByText("q3.pdf");
    expect(screen.queryByText("Newsletter")).toBeNull();
    expect(screen.queryByText("Unsubscribe")).toBeNull();
  });

  it("says who, to whom, and what", async () => {
    open();
    await screen.findByRole("heading", { name: "Quarterly numbers" });
    screen.getByText("Alice");
    screen.getByRole("button", { name: "Copy alice@example.com" });
    screen.getByRole("button", { name: "Copy misha@example.com" });
    screen.getByText("Bob");
    screen.getByText("The numbers are in.");
    expect(screen.queryByText(/</)).toBeNull();
  });

  it("copies an address at a press, and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    open();
    fireEvent.click(
      await screen.findByRole("button", { name: "Copy alice@example.com" }),
    );
    expect(writeText).toHaveBeenCalledWith("alice@example.com");
    await waitFor(() =>
      expect(screen.getAllByText("Copied").length).toBeGreaterThan(0),
    );
  });

  // Nothing stands in for a missing subject on the screen; a screen reader is told.
  it("leaves out a subject a message does not have", async () => {
    getMessage.mockResolvedValue(read({ subject: "Re: Re: Re: No Subject" }));
    open();
    const heading = await screen.findByRole("heading", { name: "No subject" });
    expect(heading.className).toContain("sr-only");
    expect(screen.queryByText(/Re: Re/)).toBeNull();
  });

  // Wide, who sent it shares the buttons' row, the list being beside; on a phone that row is the
  // way back to the list, and who sent it comes under it.
  it("puts who sent it beside the buttons, or on a phone the way back", async () => {
    const { unmount } = open();
    await screen.findByText("Alice");
    expect(screen.queryByRole("link", { name: /^← / })).toBeNull();
    unmount();

    const wide = window.innerWidth;
    window.innerWidth = 390;
    try {
      open();
      await screen.findByText("Alice");
      screen.getByRole("link", { name: "← Inbox" });
    } finally {
      window.innerWidth = wide;
    }
  });

  it("lists the attachments and not the images shown in place", async () => {
    open();
    const list = await screen.findByRole("list", { name: "Attachments" });
    const links = within(list).getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("/parts/ec_1/mb_inbox/m_1/2");
    within(links[0]!).getByText("q3.pdf");
    within(links[0]!).getByText("13 KB");
    // A PDF opens in a tab; anything else downloads.
    expect(links[0]!.getAttribute("target")).toBe("_blank");
    expect(links[0]!.hasAttribute("download")).toBe(false);
  });

  it("downloads an attachment the browser would not just show", async () => {
    getMessage.mockResolvedValue(
      read({
        parts: [
          {
            section: "2",
            name: "page.html",
            type: "text/html",
            size: 25,
            listed: true,
          },
        ],
      }),
    );
    open();
    const list = await screen.findByRole("list", { name: "Attachments" });
    const link = within(list).getByRole("link");
    expect(link.getAttribute("download")).toBe("page.html");
    expect(link.hasAttribute("target")).toBe(false);
  });

  it("shows HTML in a frame that runs nothing and loads nothing from elsewhere", async () => {
    getMessage.mockResolvedValue(read({ html: "<p>Rich</p>" }));
    open();
    const frame = await screen.findByTitle<HTMLIFrameElement>("Message");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
    const doc = frame.getAttribute("srcdoc")!;
    expect(doc).toContain("<p>Rich</p>");
    expect(doc).toContain(
      `default-src 'none'; img-src 'self' ${window.location.origin} data:;`,
    );
  });

  it("gives HTML the margin plain text has", async () => {
    getMessage.mockResolvedValue(read({ html: "<p>Rich</p>" }));
    open();
    const frame = await screen.findByTitle<HTMLIFrameElement>("Message");
    expect(frame.getAttribute("srcdoc")).toContain("padding:8px");
  });

  it("asks before loading images from elsewhere", async () => {
    getMessage.mockResolvedValue(
      read({
        html: '<p>Rich <img src="data:image/gif;base64,R0lGOD" data-src="/api/proxy?u=x"></p>',
        held_images: 3,
        unsubscribe: null,
      }),
    );
    open();
    await screen.findByText("3 images from the internet are not shown.");
    expect(getMessage).toHaveBeenCalledWith("ec_1", "mb_inbox", "m_1");
    fireEvent.click(screen.getByRole("button", { name: "Show images" }));
    await waitFor(() =>
      expect(
        screen.queryByText(/images from the internet are not shown/),
      ).toBeNull(),
    );
    expect(getMessage).toHaveBeenCalledTimes(1);
  });

  it("says only that a message gone from the server is not found", async () => {
    getMessage.mockRejectedValue(
      new ApiError(404, "gone", "This message is no longer on the server."),
    );
    open();
    await screen.findByText("Message not found");
    expect(screen.queryByText(/no longer on the server/)).toBeNull();
    expect(screen.queryByTitle("Move to folder")).toBeNull();
  });

  it("says what the server said when the message cannot be had", async () => {
    getMessage.mockRejectedValue(
      new ApiError(
        503,
        "unreachable",
        "The server cannot be reached right now.",
      ),
    );
    open();
    await screen.findByText("The server cannot be reached right now.");
  });

  it("leaves a message that is read as it is", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    open();
    await screen.findByRole("heading", { name: "Quarterly numbers" });
    screen.getByRole("button", { name: "Mark as unread" });
    expect(postJob).not.toHaveBeenCalled();
  });

  it("marks an unread message read when it opens", async () => {
    open();
    await waitFor(() =>
      expect(asked()).toEqual([
        expect.objectContaining({
          email_config: "ec_1",
          mailbox: "mb_inbox",
          message: "m_1",
          kind: "seen",
          value: true,
        }),
      ]),
    );
    await ready("Mark as unread");
  });

  // Marked unread, it stays unread while it is open.
  it("marks it unread on asking, once and for good", async () => {
    open();
    fireEvent.click(await ready("Mark as unread"));
    await ready("Mark as read");
    expect(asked().map((j) => [j.kind, j.value])).toEqual([
      ["seen", true],
      ["seen", false],
    ]);
  });

  // Opened read, it is not read again when it is marked unread while open.
  it("leaves a message opened read unread when asked", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    open();
    fireEvent.click(await ready("Mark as unread"));
    await ready("Mark as read");
    expect(asked().map((j) => [j.kind, j.value])).toEqual([["seen", false]]);
  });

  // Archive, Trash and spam are each a move, to the folder the server says is for it; then the
  // message has left this folder, and so has the pane.
  it("archives to the server's archive and goes back to the list", async () => {
    open();
    fireEvent.click(await ready("Archive"));
    await waitFor(() =>
      expect(asked()).toContainEqual(
        expect.objectContaining({ kind: "move", target: "mb_archive" }),
      ),
    );
    await waitFor(() =>
      expect(window.location.pathname).toBe("/c/ec_1/mb_inbox"),
    );
  });

  // The account's own choice: marked unread again, it is read on the server before it moves.
  it("marks a message read before deleting it, where its account chooses so", async () => {
    getConfigs.mockResolvedValue([{ ...workConfig, read_on_trash: true }]);
    open();
    fireEvent.click(await ready("Mark as unread"));
    await ready("Mark as read");
    postJob.mockClear();
    fireEvent.click(await ready("Delete"));
    await waitFor(() =>
      expect(asked().map((j) => [j.kind, j.value, j.target, j.seen])).toEqual([
        ["seen", true, "", false],
        ["move", false, "mb_trash", true],
      ]),
    );
  });

  it("deletes to Trash, and offers spam", async () => {
    open();
    fireEvent.click(await ready("Delete"));
    await waitFor(() =>
      expect(asked()).toContainEqual(
        expect.objectContaining({ kind: "move", target: "mb_trash" }),
      ),
    );
    screen.getByRole("button", { name: "Spam" });
    expect(asked().some((j) => j.kind === "delete")).toBe(false);
  });

  // In Trash there is nowhere further to put it, and that cannot be taken back.
  it("in Trash, deletes for good only after asking", async () => {
    open(trash);
    fireEvent.click(await ready("Delete forever…"));
    const dialog = await screen.findByRole("dialog");
    expect(asked().some((j) => j.kind === "delete")).toBe(false);
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete forever" }),
    );
    await waitFor(() =>
      expect(asked()).toContainEqual(
        expect.objectContaining({ kind: "delete", mailbox: "mb_trash" }),
      ),
    );
  });

  it("in Junk, takes it back to the inbox rather than to spam", async () => {
    open(junk);
    fireEvent.click(await ready("Not spam"));
    await waitFor(() =>
      expect(asked()).toContainEqual(
        expect.objectContaining({
          kind: "move",
          mailbox: "mb_junk",
          target: "mb_inbox",
        }),
      ),
    );
    expect(screen.queryByRole("button", { name: "Spam" })).toBeNull();
  });

  // Drawn on the press, and still drawn while the server has it waiting.
  it("stars it, and it stays starred while the server has the job", async () => {
    open();
    const star = await ready("Star");
    expect(star.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(star);
    await waitFor(() => expect(star.getAttribute("aria-pressed")).toBe("true"));
    await waitFor(() =>
      expect(asked()).toContainEqual(
        expect.objectContaining({ kind: "flagged", value: true }),
      ),
    );
    await waitFor(() => expect(postJob).toHaveBeenCalledTimes(2));
    expect(star.getAttribute("aria-pressed")).toBe("true");
  });

  it("moves it to any other folder", async () => {
    open();
    await ready("Archive");
    const menu = moveMenu();
    expect(offered(menu)).not.toContain("mb_inbox");
    fireEvent.click(menu.getByRole("menuitem", { name: "mb_work" }));
    await waitFor(() =>
      expect(asked()).toContainEqual(
        expect.objectContaining({ kind: "move", target: "mb_work" }),
      ),
    );
  });

  // Another account's folders are in a dialog, each account's under its name, and a move there is
  // a transfer. The picker itself holds this account's alone.
  it("moves it to another account's folder", async () => {
    getConfigs.mockResolvedValue([
      workConfig,
      { ...workConfig, id: "ec_2", name: "Personal" },
    ]);
    getMailboxes.mockImplementation(async (id: string) =>
      id === "ec_2"
        ? [box("mb_their_inbox", "inbox"), box("mb_their_archive", "archive")]
        : [inbox, archive, trash, junk, work],
    );
    open();
    await ready("Archive");
    const menu = moveMenu();
    await menu.findByRole("menuitem", { name: "Another account…" });
    expect(offered(menu)).not.toContain("mb_their_archive");
    fireEvent.click(menu.getByRole("menuitem", { name: "Another account…" }));
    const dialog = within(await screen.findByRole("dialog"));
    dialog.getByRole("heading", { name: "Move to another account" });
    const theirs = within(
      await dialog.findByRole("list", { name: "Personal" }),
    );
    fireEvent.click(theirs.getByRole("button", { name: "mb_their_archive" }));
    await waitFor(() =>
      expect(asked()).toContainEqual(
        expect.objectContaining({
          kind: "transfer",
          mailbox: "mb_inbox",
          target: "mb_their_archive",
        }),
      ),
    );
  });

  // With no other account, there is nowhere else to offer.
  it("offers another account only when there is one", async () => {
    open();
    await ready("Archive");
    expect(offered(moveMenu())).not.toContain("Another account…");
  });

  // Gmail's keys, and not while a field has them.
  it("answers Gmail's keys", async () => {
    open();
    await ready("Archive");
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "e" });
    field.remove();
    expect(asked().some((j) => j.kind === "move")).toBe(false);
    fireEvent.keyDown(document.body, { key: "e" });
    await waitFor(() =>
      expect(asked()).toContainEqual(
        expect.objectContaining({ kind: "move", target: "mb_archive" }),
      ),
    );
  });

  // Not taken by the server: drawn back as it was, and said.
  it("takes a star back and says why when the server will not take it", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    postJob.mockRejectedValue(
      new ApiError(503, "unreachable", "emguio cannot be reached right now."),
    );
    open();
    const star = await ready("Star");
    fireEvent.click(star);
    await waitFor(() =>
      expect(star.getAttribute("aria-pressed")).toBe("false"),
    );
    within(await screen.findByRole("alert")).getByText(
      "“Quarterly numbers” was not starred: emguio cannot be reached right now.",
    );
  });

  it("says so when a move it already drew is not taken", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    postJob.mockRejectedValue(
      new ApiError(503, "unreachable", "emguio cannot be reached right now."),
    );
    open();
    fireEvent.click(await ready("Archive"));
    within(await screen.findByRole("alert")).getByText(
      "“Quarterly numbers” was not moved: emguio cannot be reached right now.",
    );
  });

  // A reply opens with who and what filled in, and is threaded under the message; what is
  // written above the quote is what goes, and the window closes once the server has it.
  it("replies, threaded under the message", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    postSend.mockResolvedValue({ message_id: "<r@example.com>" });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    const dialog = within(await screen.findByRole("dialog"));
    dialog.getByRole("heading", { name: "Reply" });
    expect(
      dialog.getByRole<HTMLInputElement>("textbox", { name: "To" }).value,
    ).toBe("Alice <alice@example.com>");
    expect(
      dialog.getByRole<HTMLInputElement>("textbox", { name: "Subject" }).value,
    ).toBe("Re: Quarterly numbers");
    const body = await editorIn(dialog);
    expect(body.innerHTML).toContain("<div>The numbers are in.</div>");
    write(body, body.innerHTML.replace("<br>", "Thanks!"));
    fireEvent.click(dialog.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(postSend).toHaveBeenCalledTimes(1));
    const [config, sent] = postSend.mock.calls[0] as [string, Outgoing];
    expect(config).toBe("ec_1");
    expect(sent).toMatchObject({
      to: "Alice <alice@example.com>",
      subject: "Re: Quarterly numbers",
      reply: { mailbox: "mb_inbox", message: "m_1" },
      carry: null,
      draft: null,
      attachments: [],
    });
    expect(sent.html).toMatch(
      /^<div>Thanks!<\/div><div><br><\/div><div>On .*, Alice &lt;alice@example.com&gt; wrote:<\/div><blockquote type="cite"><div>The numbers are in.<\/div><\/blockquote>$/,
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    screen.getByText("Sent.");
  });

  // Offered where the outgoing server holds mail: a time picked, up to the latest it holds, goes
  // with the message, and the window says when it goes.
  it("schedules a reply to be sent later", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    postSend.mockResolvedValue({ message_id: "<r@example.com>" });
    const week = Math.floor(Date.now() / 1000) + 7 * 86400;
    getHold.mockResolvedValue({ latest: week });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send later" }));
    const picker = within(
      (await screen.findByRole("heading", { name: "Send later" })).closest(
        "dialog",
      )!,
    );
    const at = new Date();
    at.setDate(at.getDate() + 1);
    at.setHours(9, 30, 0, 0);
    fireEvent.change(picker.getByRole("combobox", { name: "Date" }), {
      target: { value: isoDay(at) },
    });
    fireEvent.change(picker.getByRole("combobox", { name: "Hour" }), {
      target: { value: "9" },
    });
    fireEvent.change(picker.getByRole("combobox", { name: "Minute" }), {
      target: { value: "30" },
    });
    fireEvent.click(picker.getByRole("button", { name: "Schedule" }));

    await waitFor(() => expect(postSend).toHaveBeenCalledTimes(1));
    const [, body] = postSend.mock.calls[0] as [string, Outgoing];
    expect(body.send_at).toBe(at.getTime() / 1000);
    await screen.findByText(`Scheduled for ${full(at.getTime() / 1000)}.`);
  });

  it("offers no later sending where the server holds no mail", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    getHold.mockResolvedValue({ latest: null });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    await screen.findByRole("button", { name: "Send" });
    await waitFor(() => expect(getHold).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Send later" })).toBeNull();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  // In Scheduled a message is mail still to go: cancelling, asked first, is the one action, as
  // moving it anywhere would cancel it too.
  it("cancels a scheduled message, once asked", async () => {
    getMailboxes.mockResolvedValue([inbox, scheduledBox, trash, work]);
    getMessage.mockResolvedValue(read({ mailbox: "mb_scheduled", seen: true }));
    open(scheduledBox);
    const cancel = await ready("Cancel sending…");
    for (const name of ["Archive", "Delete", "Star", "Reply"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(
      screen.queryByRole("button", { name: "Move to folder:" }),
    ).toBeNull();
    fireEvent.click(cancel);
    const ask = within(await screen.findByRole("dialog"));
    ask.getByText("It is deleted from Scheduled and never sent.");
    fireEvent.click(ask.getByRole("button", { name: "Cancel sending" }));
    await waitFor(() =>
      expect(asked()).toEqual([
        expect.objectContaining({
          kind: "delete",
          mailbox: "mb_scheduled",
          message: "m_1",
        }),
      ]),
    );
  });

  // Edited, it is sent in place of itself: the old one is cancelled as the new one goes.
  it("edits a scheduled message, which goes in place of the old one", async () => {
    getMailboxes.mockResolvedValue([inbox, scheduledBox, trash, work]);
    const at = Math.floor(Date.now() / 1000) + 86400;
    getMessage.mockResolvedValue(
      read({ mailbox: "mb_scheduled", seen: true, date: at }),
    );
    postSend.mockResolvedValue({ message_id: "<e@example.com>" });
    open(scheduledBox);
    fireEvent.click(await ready("Edit"));
    const dialog = within(await screen.findByRole("dialog"));
    dialog.getByText(
      `Scheduled for ${full(at)}. Sending this, or scheduling it again, takes its place.`,
    );
    dialog.getByRole("heading", { name: "Scheduled message" });
    fireEvent.click(dialog.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(postSend).toHaveBeenCalledTimes(1));
    const [, body] = postSend.mock.calls[0] as [string, Outgoing];
    expect(body).toMatchObject({
      cancels: { mailbox: "mb_scheduled", message: "m_1" },
      draft: null,
      send_at: 0,
    });
  });

  // A forward carries the message's attachments; a refusal is said in the window, and what was
  // written stays to be sent again.
  // A pasted screenshot goes in the message, named for when; a file it has no place for is attached.
  it("puts a pasted image in the message, and attaches another file", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    open();
    await screen.findByRole("button", { name: "Reply" });
    fireEvent.keyDown(document.body, { key: "r" });
    const dialog = within(await screen.findByRole("dialog"));
    const body = await editorIn(dialog);
    const run = vi.fn();
    body.ownerDocument.execCommand = run;
    const paste = (files: File[], text = "") =>
      fireEvent.paste(body, {
        clipboardData: {
          files,
          getData: (type: string) => (type === "text/plain" ? text : ""),
        },
      });
    paste([new File(["png"], "image.png", { type: "image/png" })]);
    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        "insertHTML",
        false,
        expect.stringMatching(
          /^<img src="data:image\/png;base64,cG5n" alt="image-\d{4}-\d\d-\d\d-\d{6}\.png"/,
        ),
      ),
    );
    paste([new File(["pdf"], "menu.pdf", { type: "application/pdf" })]);
    within(await dialog.findByRole("list", { name: "Attachments" })).getByText(
      "menu.pdf",
    );
    // A spreadsheet copies a picture of its cells beside them.
    paste([new File(["png"], "cells.png", { type: "image/png" })], "1\t2");
    expect(run).toHaveBeenLastCalledWith("insertText", false, "1\t2");

    fireEvent.click(dialog.getByRole("button", { name: "Discard" }));
    const sure = await screen.findAllByRole("button", { name: "Discard" });
    fireEvent.click(sure[sure.length - 1]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("forwards with its attachments, and keeps the window when the server says no", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    postSend.mockRejectedValue(
      new ApiError(
        502,
        "unreachable",
        "smtp.example.com:465 refused the message: No such user here",
      ),
    );
    open();
    await screen.findByRole("button", { name: "Forward" });
    fireEvent.keyDown(document.body, { key: "f" });
    const dialog = within(await screen.findByRole("dialog"));
    dialog.getByRole("heading", { name: "Forward" });
    within(dialog.getByRole("list", { name: "Attachments" })).getByText(
      "q3.pdf",
    );
    fireEvent.change(dialog.getByRole("textbox", { name: "To" }), {
      target: { value: "nobody@example.com" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Send" }));
    await dialog.findByText(/refused the message: No such user here/);
    expect((postSend.mock.calls[0] as [string, Outgoing])[1].carry).toEqual({
      mailbox: "mb_inbox",
      message: "m_1",
      parts: ["2"],
    });
    expect(
      dialog.getByRole<HTMLInputElement>("textbox", { name: "To" }).value,
    ).toBe("nobody@example.com");
  });
});

/** What each save of a draft asked emguio to keep: the first, then the rest. */
const saved = (): Outgoing[] => [
  ...postDraft.mock.calls.map((c) => (c as [string, Outgoing])[1]),
  ...putDraft.mock.calls.map((c) => (c as [string, string, Outgoing])[2]),
];

const q3 = {
  id: "dp_q3",
  name: "q3.pdf",
  type: "application/pdf",
  size: 12800,
};

describe("drafts", () => {
  // Closing has it put in Drafts; nothing asks.
  it("puts a reply in Drafts on closing", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    postDraft.mockResolvedValue({ closed: true });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    const dialog = within(await screen.findByRole("dialog"));
    write(await editorIn(dialog), "<div>Thanks!</div>");
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    screen.getByText("Saved to Drafts.");
    expect(saved()).toEqual([
      expect.objectContaining({
        reply: { mailbox: "mb_inbox", message: "m_1" },
        draft_id: null,
        close: true,
      }),
    ]);
  });

  // The first save keeps it in emguio with what it carries; the next ones name what it holds,
  // and the message sent is that draft.
  it("keeps it in emguio as it is written, and sends it from there", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      getMessage.mockResolvedValue(read({ seen: true }));
      postDraft.mockResolvedValue({ id: "d_1", parts: [q3], problem: "" });
      putDraft.mockResolvedValue({ id: "d_1", parts: [q3], problem: "" });
      postSend.mockResolvedValue({ message_id: "<f@example.com>" });
      open();
      await screen.findByRole("button", { name: "Forward" });
      fireEvent.keyDown(document.body, { key: "f" });
      const dialog = within(await screen.findByRole("dialog"));
      const to = dialog.getByRole("textbox", { name: "To" });
      fireEvent.change(to, { target: { value: "kim@example.com" } });
      expect(postDraft).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2000);
      await dialog.findByText("Saved");
      expect(saved()[0]).toMatchObject({
        to: "kim@example.com",
        draft_id: null,
        carry: { mailbox: "mb_inbox", message: "m_1", parts: ["2"] },
        close: false,
      });

      fireEvent.change(to, {
        target: { value: "kim@example.com, robin@example.com" },
      });
      expect(dialog.queryByText("Saved")).toBeNull();
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(saved()).toHaveLength(2));
      expect(putDraft.mock.calls[0]![1]).toBe("d_1");
      expect(saved()[1]).toMatchObject({
        draft_id: "d_1",
        parts: ["dp_q3"],
        carry: null,
      });
      await dialog.findByText("Saved");

      fireEvent.click(dialog.getByRole("button", { name: "Send" }));
      await waitFor(() => expect(postSend).toHaveBeenCalledTimes(1));
      expect((postSend.mock.calls[0] as [string, Outgoing])[1]).toMatchObject({
        draft_id: "d_1",
        parts: ["dp_q3"],
        carry: null,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  // emguio keeps what the mail server would not take yet, and says so.
  it("closes, saying so, when the mail server takes it later", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    postDraft.mockResolvedValue({
      closed: false,
      problem: "imap.example.com cannot be reached.",
    });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    const dialog = within(await screen.findByRole("dialog"));
    write(await editorIn(dialog), "<div>Thanks!</div>");
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    screen.getByText(
      "Saved. It goes in Drafts once the mail server takes it: imap.example.com cannot be reached.",
    );
  });

  it("opens a draft again as it was, and deletes it when it is discarded", async () => {
    getMailboxes.mockResolvedValue([inbox, drafts]);
    getMessage.mockResolvedValue(
      read({
        seen: true,
        mailbox: "mb_drafts",
        bcc: [{ name: "", email: "secret@example.com" }],
      }),
    );
    open(drafts);
    fireEvent.click(await screen.findByRole("button", { name: "Edit draft" }));
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    const dialog = within(await screen.findByRole("dialog"));
    dialog.getByRole("heading", { name: "Draft" });
    expect(
      dialog.getByRole<HTMLInputElement>("textbox", { name: "Bcc" }).value,
    ).toBe("secret@example.com");
    within(dialog.getByRole("list", { name: "Attachments" })).getByText(
      "q3.pdf",
    );

    fireEvent.click(dialog.getByRole("button", { name: "Discard" }));
    screen.getByText("Discard this draft?");
    const sure = screen.getAllByRole("button", { name: "Discard" });
    fireEvent.click(sure[sure.length - 1]!);
    await waitFor(() =>
      expect(asked()).toContainEqual(
        expect.objectContaining({
          kind: "delete",
          mailbox: "mb_drafts",
          message: "m_1",
        }),
      ),
    );
    expect(saved()).toEqual([]);
    expect(deleteDraft).not.toHaveBeenCalled();
  });

  // A draft kept in emguio goes from there, and its copy from the mail server.
  it("discards a draft kept in emguio, and its copy in Drafts", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      getMessage.mockResolvedValue(read({ seen: true }));
      postDraft.mockResolvedValue({ id: "d_1", parts: [], problem: "" });
      deleteDraft.mockResolvedValue({
        kept: { mailbox: "mb_drafts", message: "9-100" },
      });
      open();
      fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
      const dialog = within(await screen.findByRole("dialog"));
      write(await editorIn(dialog), "<div>Thanks!</div>");
      await vi.advanceTimersByTimeAsync(2000);
      await dialog.findByText("Saved");
      fireEvent.click(dialog.getByRole("button", { name: "Discard" }));
      const sure = screen.getAllByRole("button", { name: "Discard" });
      fireEvent.click(sure[sure.length - 1]!);
      await waitFor(() =>
        expect(asked()).toContainEqual(
          expect.objectContaining({
            kind: "delete",
            mailbox: "mb_drafts",
            message: "9-100",
          }),
        ),
      );
      expect(deleteDraft).toHaveBeenCalledWith("ec_1", "d_1");
    } finally {
      vi.useRealTimers();
    }
  });

  // Without a Drafts folder, closing asks, as it did before there were drafts.
  it("asks before closing where there is nowhere to keep it", async () => {
    getMessage.mockResolvedValue(read({ seen: true }));
    postDraft.mockRejectedValue(
      new ApiError(
        409,
        "conflict",
        "This mail account has no Drafts folder to keep drafts in.",
      ),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    const dialog = within(await screen.findByRole("dialog"));
    write(await editorIn(dialog), "<div>Thanks!</div>");
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await screen.findByText("Discard this message?");
    expect(saved()).toHaveLength(1);
  });
});

describe("a conversation", () => {
  // Oldest first, the open message marked, and one's own replies from Sent among them; another
  // reads in place, and opens from there.
  it("shows the conversation the message is in, and reads another in place", async () => {
    getConversation.mockResolvedValue({
      messages: [
        {
          ...listed({
            id: "m_0",
            from: { name: "Misha", email: "misha@example.com" },
            preview: "Any news?",
            seen: true,
          }),
          mailbox: "mb_sent",
        },
        { ...listed(), mailbox: "mb_inbox" },
      ],
      earlier: 0,
    });
    getMessage.mockImplementation(
      async (_c: string, _mb: string, id: string) =>
        id === "m_0"
          ? read({
              id: "m_0",
              mailbox: "mb_sent",
              text: "Any news on the numbers?",
            })
          : read(),
    );
    open();
    const talk = within(
      await screen.findByRole("region", { name: "Conversation" }),
    );
    const lines = talk.getAllByRole("listitem");
    expect(lines.map((li) => li.getAttribute("aria-current"))).toEqual([
      null,
      "true",
    ]);
    // Opening it reads it, which its line says at once.
    await waitFor(() =>
      expect(talk.getAllByRole("listitem")[1]!.textContent).not.toContain(
        "Unread.",
      ),
    );
    const mine = talk.getByRole("button", { name: /^You/ });
    expect(mine.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(mine);
    await talk.findByText("Any news on the numbers?");
    expect(
      talk
        .getByRole("link", { name: "Open this message" })
        .getAttribute("href"),
    ).toBe("/c/ec_1/mb_sent/m_0");
    expect(getMessage).toHaveBeenCalledWith("ec_1", "mb_sent", "m_0");
  });

  it("shows nothing for a message on its own", async () => {
    open();
    await screen.findByRole("heading", { name: "Quarterly numbers" });
    await waitFor(() => expect(getConversation).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "Conversation" })).toBeNull();
  });
});

// A long subject takes fewer lines over the message: smaller, and cut past that.
describe("a subject", () => {
  it("is smaller the longer it is, and cut at three lines past that", () => {
    expect(subjectLook("Lunch?")).toBe("text-xl");
    expect(subjectLook("Quarterly numbers, first look at the draft")).toBe(
      "text-lg",
    );
    expect(
      subjectLook(
        "Новая тарификация билайн, Мотив, Казахстан и Украина с 1 октября 2026",
      ),
    ).toBe("text-base line-clamp-3");
  });
});
