import { useEffect, useRef, useState } from "react";
import type { InfiniteData } from "@tanstack/react-query";

import { useCached } from "@app/api/cached";
import { qk } from "@app/api/keys";
import type { Mailbox, MessagePage } from "@app/api/types";
import { Button, buttonLook } from "@app/components/Button";
import {
  ArchiveMark,
  Cross,
  MoreMark,
  InboxMark,
  MailMark,
  SpamMark,
  StarMark,
  TrashMark,
} from "@app/components/icons";
import { Action, MovePicker } from "@app/islands/app/Actions";
import { useBulk } from "@app/islands/app/bulk";
import { Menu, MenuItem } from "@app/components/Menu";
import { useExportMail } from "@app/islands/app/Exports";
import { ImportDialog } from "@app/islands/app/ImportDialog";
import { listWithPending, usePending } from "@app/islands/app/pending";

/**
 * The folder's header while messages are being selected: how many, all or none, and what can be
 * done to all of them at once — the reading pane's actions, each one request of jobs.
 */
export function Selection({
  config,
  mailbox,
  q,
  boxes,
  selected,
  change,
  done,
}: {
  config: string;
  mailbox: Mailbox;
  /** What the folder is searched for: the rows to select are what was found. */
  q: string;
  boxes: Mailbox[];
  selected: Set<string>;
  change: (next: Set<string>) => void;
  done: () => void;
}) {
  const pending = usePending(config);
  const listed = useCached<InfiniteData<MessagePage>>(
    qk.messages(config, mailbox.id, q),
  );
  // The list as drawn: a message on its way out is not there to select.
  const rows = listWithPending(
    listed?.pages.flatMap((p) => p.messages) ?? [],
    mailbox.id,
    pending,
  );
  const chosen = rows.filter((m) => selected.has(m.id));
  const all = rows.length > 0 && chosen.length === rows.length;
  const none = chosen.length === 0;
  const exportMail = useExportMail(config);
  const [importing, setImporting] = useState({ open: false, opened: 0 });
  // The rows moved away had focus.
  const allBox = useRef<HTMLInputElement | null>(null);
  const { act, forever, unread, unstarred, moveTo } = useBulk({
    config,
    mailbox,
    boxes,
    messages: chosen,
    after: () => {
      change(new Set());
      allBox.current?.focus();
    },
  });

  const latest = useRef({ act, none, done });
  latest.current = { act, none, done };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const now = latest.current;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el?.closest("input:not([type=checkbox]), textarea, select")) return;
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        now.done();
        return;
      }
      if (now.none) return;
      const run = {
        e: now.act.archive,
        "#": now.act.remove,
        "!": now.act.spam ?? now.act.notSpam,
        s: now.act.star,
        u: now.act.seen,
      }[e.key];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
      <Button
        size="bar"
        aria-label="Done selecting"
        title="Done (Esc)"
        onClick={done}
      >
        <Cross />
      </Button>
      <label className="flex items-center gap-2 px-1 text-sm">
        <input
          type="checkbox"
          aria-label="Select all"
          checked={all}
          ref={(el) => {
            allBox.current = el;
            if (el) el.indeterminate = !all && !none;
          }}
          onChange={() =>
            change(all ? new Set() : new Set(rows.map((m) => m.id)))
          }
        />
        <span>{chosen.length}</span>
        <span className="sr-only"> selected</span>
      </label>
      <span className="flex-1" />
      {act.archive ? (
        <Action
          label="Archive"
          keyName="e"
          disabled={none}
          onClick={act.archive}
        >
          <ArchiveMark />
        </Action>
      ) : null}
      <Action
        label={forever ? "Delete forever…" : "Delete"}
        keyName="#"
        disabled={none}
        onClick={act.remove}
      >
        <TrashMark />
      </Action>
      {act.spam ? (
        <Action label="Spam" keyName="!" disabled={none} onClick={act.spam}>
          <SpamMark />
        </Action>
      ) : null}
      {act.notSpam ? (
        <Action
          label="Not spam"
          keyName="!"
          disabled={none}
          onClick={act.notSpam}
        >
          <InboxMark />
        </Action>
      ) : null}
      <Action
        label={unstarred || none ? "Star" : "Unstar"}
        keyName="s"
        disabled={none}
        onClick={act.star}
      >
        <StarMark filled={!none && !unstarred} />
      </Action>
      <Action
        label={unread || none ? "Mark as read" : "Mark as unread"}
        keyName="u"
        disabled={none}
        onClick={act.seen}
      >
        <MailMark open={!unread && !none} />
      </Action>
      <MovePicker
        config={config}
        boxes={boxes}
        current={mailbox}
        disabled={none}
        onMove={moveTo}
        onTransfer={(dest) => moveTo(dest, true)}
      />
      {/* What is done seldom, in a menu rather than as more icons. */}
      <Menu
        name="More"
        title="More"
        chevron={false}
        end
        look={buttonLook("quiet", "bar")}
        label={<MoreMark />}
      >
        {(close) => (
          <>
            {(["mbox", "eml"] as const).map((format) => (
              <MenuItem
                key={format}
                disabled={none}
                onClick={() => {
                  close();
                  exportMail.mutate({
                    mailbox: mailbox.id,
                    format,
                    messages: chosen.map((m) => m.id),
                    subfolders: false,
                  });
                }}
              >
                Export selected as {format}
              </MenuItem>
            ))}
            <MenuItem
              onClick={() => {
                close();
                setImporting((x) => ({ open: true, opened: x.opened + 1 }));
              }}
            >
              Import mail…
            </MenuItem>
          </>
        )}
      </Menu>
      {importing.opened > 0 ? (
        <ImportDialog
          key={importing.opened}
          config={config}
          folder={mailbox}
          open={importing.open}
          onClose={() => setImporting((x) => ({ ...x, open: false }))}
        />
      ) : null}
    </div>
  );
}
