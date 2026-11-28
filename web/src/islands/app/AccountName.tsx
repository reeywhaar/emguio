import type { EmailConfig } from "@app/api/types";
import { labelOf } from "@app/islands/app/emailConfig";

/**
 * An account's name on one line: its first /, which the header breaks it at, drawn as a small faint
 * bullet with room around it, so it reads as a divider and not as part of a word. A screen reader
 * still hears the / that was typed.
 */
export function AccountName({ config }: { config: EmailConfig }) {
  const name = labelOf(config);
  const slash = config.name ? name.indexOf("/") : -1;
  if (slash <= 0 || slash === name.length - 1) return <>{name}</>;
  return (
    <>
      {name.slice(0, slash)}
      <span
        aria-hidden="true"
        className="mx-1 text-[0.8em] text-faint opacity-50"
      >
        •
      </span>
      <span className="sr-only">/</span>
      {name.slice(slash + 1)}
    </>
  );
}
