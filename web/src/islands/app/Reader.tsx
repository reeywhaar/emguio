import { useEffect, useRef, useState } from "react";
import { useQuery, type InfiniteData } from "@tanstack/react-query";

import {
  getEmailConfigs,
  getEmailConfigsByIdMailboxesByMailboxMessagesByMessage,
  partURL,
} from "@app/api/actions/emailConfigs";
import { qk } from "@app/api/keys";
import { ApiError, messageOf } from "@app/api/transport";
import type {
  Address,
  Mailbox,
  Message,
  MessagePage,
  Part,
  ReadMessage,
} from "@app/api/types";
import { Button } from "@app/components/Button";
import { Dummy } from "@app/components/Dummy";
import { Tag } from "@app/components/Tag";
import {
  ForwardMark,
  Paperclip,
  ReplyAllMark,
  ReplyMark,
  WriteMark,
} from "@app/components/icons";
import { full, size } from "@app/format";
import { Actions } from "@app/islands/app/Actions";
import { Conversation } from "@app/islands/app/Conversation";
import {
  forwardOf,
  others,
  replyTo,
  rescheduled,
  resumed,
  write,
} from "@app/islands/app/drafts";
import { Frame } from "@app/islands/app/Frame";
import { usePending, withPending } from "@app/islands/app/pending";
import { useCached } from "@app/api/cached";
import { Link } from "@app/islands/app/Link";
import { labelOfMailbox } from "@app/islands/app/mailbox";
import { paths } from "@app/islands/app/route";
import { NewsletterTag, Unsubscribe } from "@app/islands/app/Unsubscribe";
import { CopyAddress } from "@app/islands/app/Address";
import { Subject, untitled } from "@app/islands/app/Subject";
import { SIDE_BY_SIDE, useMatches } from "@app/media";

/** One message, and what can be done to it. Opening it marks it read, here and on the server. */
export function Reader({
  config,
  mailbox,
  message,
  q = "",
}: {
  config: string;
  mailbox: Mailbox;
  message: string;
  /** What the folder was searched for, if the message was opened from what it found. */
  q?: string;
}) {
  // Images the server held back, in Junk, wait to be asked for, each message afresh. Asking swaps
  // them in where they stand, without fetching the message again.
  const [images, setImages] = useState(false);
  const read = useQuery({
    queryKey: qk.message(config, mailbox.id, message),
    queryFn: () =>
      getEmailConfigsByIdMailboxesByMailboxMessagesByMessage(
        config,
        mailbox.id,
        message,
      ),
  });
  // As the server said, with the actions pressed on it and not yet answered drawn over it.
  const pending = usePending(config);
  const m = read.data && withPending(read.data, mailbox.id, pending);
  // What the list already knows of it — who, what, when, and its flags — drawn while the rest
  // is fetched, so the headers show and the actions work from the moment it is opened.
  const listed = useCached<InfiniteData<MessagePage>>(
    qk.messages(config, mailbox.id, q),
  );
  const row = listed?.pages
    .flatMap((p) => p.messages)
    .find((x) => x.id === message);
  const known: Message | undefined =
    m ?? (row && withPending(row, mailbox.id, pending));
  // Wide, who sent it shares the buttons' row; narrow, that row is the way back, and who sent it
  // comes under it.
  const wide = useMatches(SIDE_BY_SIDE);
  const sender = known ? (
    <div className="flex min-w-0 flex-col gap-0.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {known.from.name || !known.from.email ? (
          <span className="font-medium">
            {known.from.name || "(no sender)"}
          </span>
        ) : null}
        {known.from.email ? <CopyAddress email={known.from.email} /> : null}
        {known.newsletter || m?.unsubscribe ? <NewsletterTag /> : null}
      </div>
      <time
        dateTime={new Date(known.date * 1000).toISOString()}
        className="text-xs text-muted"
      >
        {full(known.date)}
      </time>
    </div>
  ) : null;
  const back = (
    <Link
      href={paths.mail(config, mailbox.id, undefined, q)}
      className="text-sm text-muted"
    >
      ← {labelOfMailbox(mailbox)}
    </Link>
  );

  // Nothing to read or act on, as when no message is chosen; on a phone, still the way back.
  if (read.error instanceof ApiError && read.error.code === "gone") {
    return (
      <article aria-label="Message" className="flex min-w-0 flex-1 flex-col">
        {wide ? null : (
          <div className="flex h-12 shrink-0 items-center border-b border-line px-2">
            {back}
          </div>
        )}
        <div className="flex flex-1 items-center justify-center">
          <p className="text-sm text-faint">Message not found</p>
        </div>
      </article>
    );
  }

  return (
    <article
      aria-label="Message"
      // HTML scrolls in its frame and the pane holds still around it, one scroll on the screen;
      // a plain message has no frame, and the pane is its scroll.
      className={`relative flex min-w-0 flex-1 flex-col overflow-x-hidden bg-bg ${m?.html ? "overflow-y-hidden" : "overflow-y-auto"}`}
    >
      <div className="flex shrink-0 flex-col gap-2 border-b border-line p-2">
        <Actions
          config={config}
          mailbox={mailbox}
          message={message}
          q={q}
          m={known}
          back={
            wide ? (
              // In the buttons' row, where it takes what they leave, or goes under them.
              <div className="min-w-0 flex-[1_1_16rem]">{sender}</div>
            ) : (
              back
            )
          }
        />
        {wide ? null : sender}
        {known ? (
          <>
            {/* None, or only a placeholder: nothing to read, though a screen reader is told. */}
            {untitled(known.subject) ? (
              <h2 className="sr-only">No subject</h2>
            ) : (
              <h2
                className={`-mt-1 font-semibold break-words ${subjectLook(known.subject)}`}
                title={known.subject}
              >
                <Subject subject={known.subject} />
              </h2>
            )}
            {known.to.length || m?.cc.length || m?.bcc.length ? (
              <div className="mt-1.5 flex flex-col gap-2">
                <People label="To" people={known.to} />
                <People label="Cc" people={m?.cc ?? []} />
                <People label="Bcc" people={m?.bcc ?? []} />
              </div>
            ) : null}
            {mailbox.special_use === "drafts" ||
            mailbox.special_use === "scheduled" ? null : (
              <Conversation
                config={config}
                mailbox={mailbox}
                message={message}
              />
            )}
          </>
        ) : read.error ? null : (
          <div className="flex flex-col gap-2">
            <Dummy className="h-6 w-2/3" />
            <Dummy className="h-4 w-1/2" />
            <Dummy className="h-4 w-1/3" />
          </div>
        )}
        {read.error ? (
          <p className="text-sm text-accent">{messageOf(read.error)}</p>
        ) : null}
      </div>

      {!m && !read.error ? (
        <div className="flex flex-col gap-2 p-2">
          <Dummy className="h-4 w-full" />
          <Dummy className="h-4 w-5/6" />
          <Dummy className="h-4 w-2/3" />
        </div>
      ) : null}

      {m ? (
        <>
          <Attachments
            config={config}
            mailbox={mailbox.id}
            message={m.id}
            parts={m.parts}
          />
          {m.held_images > 0 && !images ? (
            <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line bg-fill p-2 text-sm">
              <span className="text-muted">
                {m.held_images === 1
                  ? "1 image from the internet is not shown."
                  : `${m.held_images} images from the internet are not shown.`}
              </span>
              <Button size="bar" onClick={() => setImages(true)}>
                Show images
              </Button>
            </div>
          ) : null}
          {m.html ? (
            <Frame html={m.html} images={images} />
          ) : (
            <pre className="shrink-0 p-2 font-sans text-sm whitespace-pre-wrap break-words">
              {m.text}
            </pre>
          )}
          {mailbox.special_use === "drafts" ? (
            <div className="sticky bottom-0 mt-auto flex shrink-0 gap-2 border-t border-line bg-bg p-2 pb-[max(0.5rem,var(--home-bar))]">
              <Button size="bar" onClick={() => write(resumed(m, config))}>
                <WriteMark />
                Edit draft
              </Button>
            </div>
          ) : mailbox.special_use === "scheduled" ? (
            <div className="sticky bottom-0 mt-auto flex shrink-0 gap-2 border-t border-line bg-bg p-2 pb-[max(0.5rem,var(--home-bar))]">
              <Button size="bar" onClick={() => write(rescheduled(m, config))}>
                <WriteMark />
                Edit
              </Button>
            </div>
          ) : (
            <Replies config={config} mailbox={mailbox.id} m={m} />
          )}
        </>
      ) : null}
    </article>
  );
}

/**
 * Reply, reply all and forward, with Gmail's keys r, a and f; and on the right, for a newsletter,
 * unsubscribing.
 */
function Replies({
  config,
  mailbox,
  m,
}: {
  config: string;
  mailbox: string;
  m: ReadMessage;
}) {
  const configs = useQuery({
    queryKey: qk.emailConfigs,
    queryFn: getEmailConfigs,
  });
  const self = configs.data?.find((c) => c.id === config)?.email ?? "";
  const answer = {
    r: () => write(replyTo(m, config, self, false)),
    a: others(m, self)
      ? () => write(replyTo(m, config, self, true))
      : undefined,
    f: () => write(forwardOf(m, config)),
  };

  const latest = useRef(answer);
  latest.current = answer;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el?.closest("input, textarea, select, [contenteditable='true']")) {
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      const run = latest.current[e.key as "r" | "a" | "f"];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="sticky bottom-0 mt-auto flex shrink-0 flex-wrap gap-2 border-t border-line bg-bg p-2 pb-[max(0.5rem,var(--home-bar))]">
      <Button size="bar" title="Reply (r)" onClick={answer.r}>
        <ReplyMark />
        Reply
      </Button>
      {answer.a ? (
        <Button size="bar" title="Reply all (a)" onClick={answer.a}>
          <ReplyAllMark />
          Reply all
        </Button>
      ) : null}
      <Button size="bar" title="Forward (f)" onClick={answer.f}>
        <ForwardMark />
        Forward
      </Button>
      {m.unsubscribe ? (
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Unsubscribe
            key={m.id}
            config={config}
            mailbox={mailbox}
            message={m.id}
            how={m.unsubscribe}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Who a message went to, each by name with their address beside it, to copy. */
function People({ label, people }: { label: string; people: Address[] }) {
  if (people.length === 0) return null;
  return (
    <div className="flex items-start gap-x-2 text-sm text-muted">
      <span className="flex shrink-0">
        <Tag size="badge">{label}:</Tag>
      </span>
      {/* Wrapped, the people line up under each other rather than under the label. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        {people.map((p, i) => (
          <span
            key={i}
            className="inline-flex max-w-full min-w-0 items-center gap-x-1.5"
          >
            {p.name ? <span>{p.name}</span> : null}
            {p.email ? <CopyAddress email={p.email} /> : null}
          </span>
        ))}
      </div>
    </div>
  );
}

/** What opens in a tab rather than downloading: what the server serves inline, see internal/api/read.go. */
const opens = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "application/pdf",
]);

function Attachments({
  config,
  mailbox,
  message,
  parts,
}: {
  config: string;
  mailbox: string;
  message: string;
  parts: Part[];
}) {
  const listed = parts.filter((p) => p.listed);
  if (listed.length === 0) return null;
  return (
    <ul
      aria-label="Attachments"
      className="flex shrink-0 flex-wrap gap-2 border-b border-line p-2"
    >
      {listed.map((p) => (
        <li key={p.section}>
          <a
            href={partURL(config, mailbox, message, p.section)}
            {...(opens.has(p.type)
              ? { target: "_blank", rel: "noopener" }
              : { download: p.name })}
            className="inline-flex items-center gap-1.5 rounded-md bg-control px-2.5 py-1 text-sm hover:bg-control-hover"
          >
            <Paperclip className="shrink-0 text-muted" />
            <span className="max-w-56 truncate">{p.name}</span>
            <span className="text-xs text-muted">{size(p.size)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * A subject's size by its length: a longer one smaller, so it takes fewer lines over the message,
 * down to the body's own size; past that, cut at three lines, the whole of it in its title.
 */
export function subjectLook(subject: string): string {
  if (subject.length <= 30) return "text-xl";
  if (subject.length <= 60) return "text-lg";
  return "text-base line-clamp-3";
}
