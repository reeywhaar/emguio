import type { ReactNode, SelectHTMLAttributes } from "react";

import { ChevronMark } from "@app/components/icons";
import { Menu, MenuItem } from "@app/components/Menu";
import { fieldLook, fieldSizes } from "@app/components/TextField";

/** A control and the label that names it, which is also what a click on the words focuses. */
export function Field({
  label,
  hint,
  named = false,
  className = "",
  children,
}: {
  label: string;
  hint?: string;
  /**
   * The control says its name itself, as a menu's button does, and is not wrapped in a label: a
   * label would take a press anywhere in its open list for one on the button.
   */
  named?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const Wrap = named ? "div" : "label";
  // The hint outside the label, or a screen reader names the field by its hint as well.
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <Wrap className="flex flex-col gap-1">
        <span
          aria-hidden={named || undefined}
          className="caps text-sm text-muted"
        >
          {label}
        </span>
        {children}
      </Wrap>
      {hint ? <span className="text-xs text-faint">{hint}</span> : null}
    </div>
  );
}

// Mobile Safari replaces a select's min-height with its own unless it has a height.
const selectHeights = {
  field: "h-10",
  bar: "h-8",
} as const;

/**
 * The platform's own select, dressed as a field, with the chevron every picker here has rather
 * than each platform's own. Width belongs to the caller.
 */
export function Select({
  size = "field",
  className = "",
  ...props
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & {
  size?: keyof typeof fieldSizes;
}) {
  return (
    <span className={`relative flex ${className}`}>
      <select
        className={`${fieldLook} ${fieldSizes[size]} ${selectHeights[size]} peer w-full min-w-0 appearance-none pr-8`}
        {...props}
      />
      <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center peer-disabled:opacity-50">
        <ChevronMark />
      </span>
    </span>
  );
}

export type MenuOption = {
  value: string;
  label: string;
  /** How far in it sits, as a folder in a tree. */
  depth?: number;
};

/**
 * A select drawn as a menu, for a list the platform's own cannot show: its options indented, as a
 * folder tree is, and as long as it likes, scrolled. Width belongs to the caller.
 */
export function MenuSelect({
  name,
  value,
  options,
  onChange,
  size = "field",
  disabled,
  className = "",
}: {
  /** What is being chosen, which a screen reader hears before the choice. */
  name: string;
  value: string;
  options: MenuOption[];
  onChange: (value: string) => void;
  size?: keyof typeof fieldSizes;
  disabled?: boolean;
  className?: string;
}) {
  const chosen = options.find((o) => o.value === value);
  return (
    <Menu
      name={name}
      fit
      look={`${fieldLook} ${fieldSizes[size]} flex w-full min-w-0 items-center gap-2 text-left`}
      disabled={disabled}
      className={className}
      label={
        <span className="min-w-0 flex-1 truncate">{chosen?.label ?? ""}</span>
      }
    >
      {(close) =>
        options.map((o) => (
          <MenuItem
            key={o.value}
            checked={o.value === value}
            depth={o.depth}
            onClick={() => {
              close();
              if (o.value !== value) onChange(o.value);
            }}
          >
            {o.label}
          </MenuItem>
        ))
      }
    </Menu>
  );
}
