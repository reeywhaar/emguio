import type { JobDraft, Mailbox, Message } from "@app/api/types";
import { useConfirm } from "@app/components/Confirm";
import {
  moveJobs,
  targets,
  useArchiveTo,
  useReadOn,
} from "@app/islands/app/Actions";
import { useAsk } from "@app/islands/app/ask";

/**
 * What can be done to some messages of one folder at once, each a request of jobs: a selection's
 * actions, and a message's context menu's. after is told once they have been asked to move away.
 */
export function useBulk({
  config,
  mailbox,
  boxes,
  messages,
  after,
}: {
  config: string;
  mailbox: Mailbox;
  boxes: Mailbox[];
  messages: Message[];
  after?: () => void;
}) {
  const ask = useAsk(config);
  const confirm = useConfirm();
  const to = targets(boxes, mailbox, useArchiveTo(config));
  const readOn = useReadOn(config);

  const job = (
    m: Message,
    what: Pick<JobDraft, "kind"> & Partial<JobDraft>,
  ) => ({
    email_config: config,
    mailbox: mailbox.id,
    message: m.id,
    value: false,
    target: "",
    seen: m.seen,
    label: m.subject,
    ...what,
  });
  const moveTo = (dest: Mailbox | null, elsewhere = false, read = false) => {
    ask(
      dest
        ? moveJobs(config, mailbox, messages, dest, { elsewhere, read })
        : messages.map((m) => job(m, { kind: "delete" })),
    );
    after?.();
  };
  const remove = async () => {
    if (to.trash) return moveTo(to.trash, false, readOn.trash);
    const n = messages.length;
    const yes = await confirm({
      title:
        n === 1
          ? "Delete this message for good?"
          : `Delete ${n} messages for good?`,
      message:
        mailbox.special_use === "trash"
          ? "They are removed from the server and cannot be brought back."
          : "This server has no Trash folder, so they cannot be brought back.",
      confirm: "Delete forever",
      danger: true,
    });
    if (yes) moveTo(null);
  };
  // Read if any is unread, else unread; starred if any is not, else not: what a mixed set most
  // likely means.
  const unread = messages.some((m) => !m.seen);
  const unstarred = messages.some((m) => !m.flagged);
  return {
    act: {
      archive: to.archive
        ? () => moveTo(to.archive!, false, readOn.archive)
        : undefined,
      remove,
      spam: to.spam ? () => moveTo(to.spam!, false, readOn.junk) : undefined,
      notSpam: to.notSpam ? () => moveTo(to.notSpam!) : undefined,
      star: () =>
        ask(
          messages
            .filter((m) => !unstarred || !m.flagged)
            .map((m) => job(m, { kind: "flagged", value: unstarred })),
        ),
      seen: () =>
        ask(
          messages
            .filter((m) => !unread || !m.seen)
            .map((m) => job(m, { kind: "seen", value: unread })),
        ),
    },
    /** Deleting is for good: there is no Trash to move to. */
    forever: !to.trash,
    unread,
    unstarred,
    moveTo,
  };
}
