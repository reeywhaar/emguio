import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { getEmailConfigsByIdMailboxes } from "@app/api/actions/emailConfigs";
import { qk } from "@app/api/keys";
import type { Mailbox, Message } from "@app/api/types";
import {
  ContextMenu,
  MenuItem,
  MenuSeparator,
  type Point,
} from "@app/components/Menu";
import { MoveDialog } from "@app/islands/app/Actions";
import { useBulk } from "@app/islands/app/bulk";
import { useExportMail } from "@app/islands/app/Exports";
import { go, paths } from "@app/islands/app/route";

/** An item's press: the menu closes, then it does what it does. */
const run = (close: () => void, what: () => unknown) => () => {
  close();
  void what();
};

/**
 * What a right click on a message opens, or on one of a selection, for all of it: what its
 * buttons do, Move to… in a dialog since a menu cannot hold the folder select, and exporting.
 * See docs/reading.md.
 */
export function MessageContextMenu({
  config,
  mailbox,
  q,
  messages,
  open,
  at,
  onClose,
  onMoved,
}: {
  config: string;
  mailbox: Mailbox;
  q: string;
  messages: Message[];
  /** The message open beside the list, which a move of it closes. */
  open: string | null;
  /** Where it was asked for; null once closed, while what it opened stays open. */
  at: Point | null;
  onClose: () => void;
  /** Told once they are asked to move away. */
  onMoved?: () => void;
}) {
  const boxes = useQuery({
    queryKey: qk.mailboxes(config),
    queryFn: () => getEmailConfigsByIdMailboxes(config),
  });
  const [moving, setMoving] = useState(false);
  const exportMail = useExportMail(config);
  const { act, forever, unread, unstarred, moveTo } = useBulk({
    config,
    mailbox,
    boxes: boxes.data ?? [],
    messages,
    after: () => {
      if (open && messages.some((m) => m.id === open)) {
        go(paths.mail(config, mailbox.id, undefined, q));
      }
      onMoved?.();
    },
  });
  const one = messages.length === 1;
  return (
    <>
      {at && messages.length > 0 ? (
        <ContextMenu
          at={at}
          label={one ? "Message" : `${messages.length} messages`}
          onClose={onClose}
        >
          {(close) => (
            <>
              {act.archive ? (
                <MenuItem onClick={run(close, act.archive)}>Archive</MenuItem>
              ) : null}
              <MenuItem danger={forever} onClick={run(close, act.remove)}>
                {forever ? "Delete forever…" : "Delete"}
              </MenuItem>
              {act.spam ? (
                <MenuItem onClick={run(close, act.spam)}>Spam</MenuItem>
              ) : null}
              {act.notSpam ? (
                <MenuItem onClick={run(close, act.notSpam)}>Not spam</MenuItem>
              ) : null}
              <MenuItem onClick={run(close, act.star)}>
                {unstarred ? "Star" : "Unstar"}
              </MenuItem>
              <MenuItem onClick={run(close, act.seen)}>
                {unread ? "Mark as read" : "Mark as unread"}
              </MenuItem>
              <MenuItem
                disabled={!boxes.data}
                onClick={run(close, () => setMoving(true))}
              >
                Move to…
              </MenuItem>
              <MenuSeparator />
              {(["mbox", "eml"] as const).map((format) => (
                <MenuItem
                  key={format}
                  onClick={run(close, () =>
                    exportMail.mutate({
                      mailbox: mailbox.id,
                      format,
                      messages: messages.map((m) => m.id),
                      subfolders: false,
                    }),
                  )}
                >
                  {one ? `Export as ${format}` : `Export selected as ${format}`}
                </MenuItem>
              ))}
            </>
          )}
        </ContextMenu>
      ) : null}
      {boxes.data ? (
        <MoveDialog
          config={config}
          boxes={boxes.data}
          current={mailbox}
          open={moving}
          onClose={() => setMoving(false)}
          onMove={(dest) => {
            setMoving(false);
            moveTo(dest);
          }}
          onTransfer={(dest) => {
            setMoving(false);
            moveTo(dest, true);
          }}
        />
      ) : null}
    </>
  );
}
