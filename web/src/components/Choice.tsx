import type { ReactNode } from "react";

/** One setting: what it is, a line on what it does where the title does not say, and its control. */
export function Choice({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm">{title}</p>
        {note ? <p className="text-xs text-muted">{note}</p> : null}
      </div>
      {children}
    </div>
  );
}
