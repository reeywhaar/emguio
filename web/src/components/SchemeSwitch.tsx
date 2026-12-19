import { useState } from "react";

import { MoonMark, SunMark, YinYangMark } from "@app/components/icons";
import { readScheme, setScheme, type Scheme } from "@app/scheme";

const options: { value: Scheme; label: string; icon: typeof SunMark }[] = [
  { value: "system", label: "System", icon: YinYangMark },
  { value: "light", label: "Light", icon: SunMark },
  { value: "dark", label: "Dark", icon: MoonMark },
];

/**
 * The color scheme: the system's, light or dark, as three icons side by side. On a phone, where
 * the header is short of room, one icon, the scheme now, that moves to the next when pressed.
 */
export function SchemeSwitch() {
  const [scheme, set] = useState(readScheme);
  const choose = (s: Scheme) => {
    setScheme(s);
    set(s);
  };
  const at = options.findIndex((o) => o.value === scheme);
  const now = options[at]!;
  const next = options[(at + 1) % options.length]!;
  return (
    <>
      <div
        role="group"
        aria-label="Color scheme"
        className="hidden shrink-0 items-center rounded-md bg-fill p-0.5 sm:flex"
      >
        {options.map(({ value, label, icon: Glyph }) => (
          <button
            key={value}
            type="button"
            aria-label={label}
            aria-pressed={scheme === value}
            title={label}
            onClick={() => choose(value)}
            className="rounded p-1.5 text-sm text-muted hover:text-fg aria-pressed:bg-bg aria-pressed:text-fg aria-pressed:shadow-sm"
          >
            <Glyph />
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-label={`Color scheme: ${now.label}. Switch to ${next.label}`}
        title={`${now.label}. Switch to ${next.label}`}
        onClick={() => choose(next.value)}
        className="inline-flex min-h-8 shrink-0 items-center rounded-md px-2 text-sm text-muted hover:bg-fill hover:text-fg sm:hidden"
      >
        <now.icon />
      </button>
    </>
  );
}
