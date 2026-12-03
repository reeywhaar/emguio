import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { PickerButton } from "@app/components/PickerButton";

/** How far an open menu keeps from the window's edges. */
const EDGE = 8;

/** How far a menu's list keeps from its button. */
const GAP = 6;

/**
 * A button that opens a list beside it: below it, or above it when there is more room there. It
 * closes on a choice, on Escape, and on a press anywhere else, which does nothing else.
 */
export function Menu({
  name,
  label,
  plain = false,
  chevron,
  look,
  end = false,
  fit = false,
  title,
  disabled,
  className = "",
  children,
}: {
  /** What is being chosen, which a screen reader hears before the label. */
  name: string;
  label: ReactNode;
  /** Just the label, without a field around it: for a bar, not a form. */
  plain?: boolean;
  chevron?: boolean;
  /** A look of its own for the button, such as a button's. */
  look?: string;
  /** Opened along the button's right edge rather than its left: for a button at the right. */
  end?: boolean;
  /** At least as wide as the button: for a field. */
  fit?: boolean;
  title?: string;
  disabled?: boolean;
  /** The button's. */
  className?: string;
  /** The items, each given a way to close the menu once it has done its thing. */
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // Placed by the window rather than inside what holds the button, which may clip it, as a
  // dialog's body does; kept inside the window, and scrolled to the item chosen.
  useLayoutEffect(() => {
    const el = list.current;
    if (!open || !el || !anchor.current) return;
    const at = anchor.current.getBoundingClientRect();
    const room = document.documentElement;
    if (fit) el.style.minWidth = `max(14rem, ${at.width}px)`;
    const below = room.clientHeight - at.bottom - GAP - EDGE;
    const above = at.top - GAP - EDGE;
    const tall = el.scrollHeight + el.offsetHeight - el.clientHeight;
    const up = tall > below && above > below;
    el.style.maxHeight = `${Math.min(up ? above : below, room.clientHeight * 0.7)}px`;
    const { width, height } = el.getBoundingClientRect();
    el.style.top = `${up ? at.top - GAP - height : at.bottom + GAP}px`;
    const left = end ? at.right - width : at.left;
    el.style.left = `${Math.max(EDGE, Math.min(left, room.clientWidth - EDGE - width))}px`;
    el.querySelector("[aria-checked=true]")?.scrollIntoView?.({
      block: "nearest",
    });
  }, [open, end, fit]);

  useEffect(() => {
    if (!open) return;
    // Its own Escape, not the dialog's it may be in.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open]);

  return (
    // Flex, so the button is not set on a line of text: two lines in it would hang below the
    // first one's baseline and make the row taller.
    <div ref={anchor} className="relative flex min-w-0">
      <PickerButton
        name={name}
        plain={plain}
        chevron={chevron}
        look={look}
        title={title}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        className={className}
        onClick={() => setOpen((was) => !was)}
      >
        {label}
      </PickerButton>
      {open ? (
        // Over the whole page, under the list: a press outside lands here and nowhere else.
        <div
          data-veil
          aria-hidden="true"
          className="fixed inset-0 z-30"
          onClick={() => setOpen(false)}
        />
      ) : null}
      {open ? (
        <div
          ref={list}
          role="menu"
          className="fixed z-40 flex w-max max-w-[calc(100vw-2rem)] min-w-56 flex-col overflow-y-auto rounded-lg border border-line bg-bg p-1 shadow-lg"
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

/** Where a right click asked for a menu, in the window. */
export type Point = { x: number; y: number };

/**
 * A menu at the pointer, what a right click on something opens: the same items its button opens,
 * so either way reaches them. Kept inside the window, and closed as Menu closes: on a choice, on
 * Escape, on a press anywhere else.
 */
export function ContextMenu({
  at,
  label,
  onClose,
  children,
}: {
  at: Point;
  /** What it is the menu of, for a screen reader. */
  label: string;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const room = document.documentElement;
    el.style.left = `${Math.max(EDGE, Math.min(at.x, room.clientWidth - EDGE - width))}px`;
    el.style.top = `${Math.max(EDGE, Math.min(at.y, room.clientHeight - EDGE - height))}px`;
  }, [at]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);
  return (
    <>
      {/* A press outside lands here and nowhere else; so does another right click. */}
      <div
        data-veil
        aria-hidden="true"
        className="fixed inset-0 z-30"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={list}
        role="menu"
        aria-label={label}
        style={{ left: at.x, top: at.y }}
        className="fixed z-40 flex max-h-[70dvh] w-max max-w-[calc(100vw-2rem)] min-w-56 flex-col overflow-y-auto rounded-lg border border-line bg-bg p-1 shadow-lg"
      >
        {children(onClose)}
      </div>
    </>
  );
}

/** A line between groups of a menu's items. */
export function MenuSeparator() {
  return <div role="separator" className="-mx-1 my-1 h-px bg-line" />;
}

/** One line of a menu. */
export function MenuItem({
  danger,
  checked,
  depth = 0,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  danger?: boolean;
  /** Whether it is the one chosen, in a menu that is a choice. */
  checked?: boolean;
  /** How far in it sits, as a folder in a tree. */
  depth?: number;
}) {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      className={`cursor-default rounded-md px-3 py-1.5 text-left text-sm whitespace-nowrap select-none hover:bg-shade disabled:opacity-50 disabled:hover:bg-transparent ${
        danger ? "text-accent" : "text-fg"
      } ${checked ? "bg-shade font-medium" : ""}`}
      style={depth ? { paddingLeft: `${0.75 + depth * 0.875}rem` } : undefined}
      {...props}
    />
  );
}
