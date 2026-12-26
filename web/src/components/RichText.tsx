import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Button } from "@app/components/Button";
import { Dialog } from "@app/components/Dialog";
import { Field } from "@app/components/Field";
import {
  BoldMark,
  BulletsMark,
  ItalicMark,
  LinkMark,
  NumbersMark,
  PlainMark,
  QuoteMark,
  UnderlineMark,
} from "@app/components/icons";
import { TextField } from "@app/components/TextField";
import { dataURL, escaped, INLINE, linkTo, named, pasted } from "@app/html";

// default-src 'none' is what keeps a quoted message from running anything here. The sandbox cannot:
// Safari drops the listeners this page puts on a frame that may run no scripts.
const page = (html: string) =>
  `<!doctype html><html><head><meta charset="utf-8">` +
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; ` +
  `img-src 'self' ${window.location.origin} data:; style-src 'unsafe-inline'; font-src data:; ` +
  `base-uri 'none'; form-action 'none'">` +
  `<style>html{height:100%;overflow:auto;-webkit-text-size-adjust:100%;text-size-adjust:100%}` +
  `body{margin:0;padding:8px 12px;min-height:100%;box-sizing:border-box;outline:none;` +
  `font:16px/1.625 system-ui,sans-serif;overflow-wrap:anywhere}` +
  `html[data-paper]{background:#fff;color:#1f2329;color-scheme:light}` +
  `blockquote{margin:0 0 0 .8em;padding-left:.8em;border-left:2px solid rgb(128 128 128/.4)}` +
  `ul,ol{margin:0;padding-left:1.6em}pre{white-space:pre-wrap}img{max-width:100%;height:auto}` +
  `</style></head><body role="textbox" aria-multiline="true">${html || "<div><br></div>"}</body></html>`;

/** Looks a message brings with it. A quote and an image have some of their own here. */
const STYLED = "[style]:not(blockquote, img)";
const BROUGHT = `table, font, center, [bgcolor], ${STYLED}`;

/** What can be put in force where the cursor is, by the browser's name for it. */
type Command =
  | "bold"
  | "italic"
  | "underline"
  | "link"
  | "insertUnorderedList"
  | "insertOrderedList"
  | "quote";

const tools: { label: string; command: Command; mark: ReactNode }[] = [
  { label: "Bold", command: "bold", mark: <BoldMark /> },
  { label: "Italic", command: "italic", mark: <ItalicMark /> },
  { label: "Underline", command: "underline", mark: <UnderlineMark /> },
  { label: "Link", command: "link", mark: <LinkMark /> },
  {
    label: "Bulleted list",
    command: "insertUnorderedList",
    mark: <BulletsMark />,
  },
  {
    label: "Numbered list",
    command: "insertOrderedList",
    mark: <NumbersMark />,
  },
  { label: "Quote", command: "quote", mark: <QuoteMark /> },
];

/** What the cursor is inside of, by selector. */
function around(doc: Document, selector: string): Element | null {
  const n = doc.getSelection()?.anchorNode;
  const el =
    n?.nodeType === Node.ELEMENT_NODE ? (n as Element) : n?.parentElement;
  return el?.closest(selector) ?? null;
}

/**
 * Text written with formatting, as HTML, under a row of what can be done to it. It is a frame, as
 * the reading pane is: what it quotes a stranger wrote. See docs/sending.md.
 *
 * It holds what is written itself: start is what it opens on, and a change after is not taken.
 */
export function RichText({
  name,
  start,
  focus = false,
  onChange,
  onFiles,
  onSubmit,
  onEscape,
}: {
  name: string;
  start: string;
  /** Takes the cursor once it is drawn, at its start. */
  focus?: boolean;
  /** Empty when there is nothing in it. */
  onChange: (html: string) => void;
  /** Files pasted or dropped that it has no place for. */
  onFiles: (files: File[]) => void;
  /** Cmd+Enter, or Ctrl+Enter. */
  onSubmit: () => void;
  onEscape: () => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [source] = useState(() => page(start));
  const [marks, setMarks] = useState<Partial<Record<Command, boolean>>>({});
  const [linking, setLinking] = useState(false);
  const [asked, setAsked] = useState(0);
  // The words a link is asked for, and the link they are in: the dialog takes the selection.
  const at = useRef<{ range: Range | null; link: HTMLAnchorElement | null }>({
    range: null,
    link: null,
  });
  const on = useRef({ onChange, onFiles, onSubmit, onEscape });
  on.current = { onChange, onFiles, onSubmit, onEscape };

  const docOf = () => ref.current?.contentDocument ?? null;

  const look = useCallback(() => {
    const doc = docOf();
    if (!doc) return;
    const is = (command: string) => doc.queryCommandState?.(command) ?? false;
    setMarks({
      bold: is("bold"),
      italic: is("italic"),
      underline: is("underline"),
      insertUnorderedList: is("insertUnorderedList"),
      insertOrderedList: is("insertOrderedList"),
      quote: around(doc, "blockquote") !== null,
      link: around(doc, "a") !== null,
    });
  }, []);

  const run = useCallback(
    (command: string, value?: string) => {
      const doc = docOf();
      if (!doc) return;
      doc.body.focus();
      doc.execCommand(command, false, value);
      look();
    },
    [look],
  );

  const quote = () => {
    const doc = docOf();
    if (!doc) return;
    if (around(doc, "blockquote")) run("outdent");
    else run("formatBlock", "blockquote");
  };

  const askLink = useCallback(() => {
    const doc = docOf();
    const chosen = doc?.getSelection();
    if (!doc || !chosen) return;
    const link = around(doc, "a") as HTMLAnchorElement | null;
    const range = chosen.rangeCount ? chosen.getRangeAt(0).cloneRange() : null;
    if (link) range?.selectNodeContents(link);
    at.current = { range, link };
    setAsked((n) => n + 1);
    setLinking(true);
  }, []);

  /** Links what was selected, or puts the address itself in; empty takes a link off. */
  const link = (href: string) => {
    setLinking(false);
    const doc = docOf();
    const { range, link: was } = at.current;
    if (!doc) return;
    doc.body.focus();
    if (range) {
      doc.getSelection()?.removeAllRanges();
      doc.getSelection()?.addRange(range);
    }
    if (!href) {
      if (was) run("unlink");
    } else if (!range || range.collapsed) {
      const says = escaped(href.replace(/^mailto:/i, ""));
      run("insertHTML", `<a href="${escaped(href)}">${says}</a>&nbsp;`);
    } else {
      run("createLink", href);
    }
  };

  /** Images go in place, and what else there is beside the message. */
  const take = async (files: File[]) => {
    const rest = files.filter((f) => !INLINE.test(f.type));
    if (rest.length) on.current.onFiles(rest.map(named));
    for (const f of files.filter((x) => INLINE.test(x.type)).map(named)) {
      const src = await dataURL(f);
      run(
        "insertHTML",
        `<img src="${src}" alt="${escaped(f.name)}" style="max-width:100%;height:auto">`,
      );
    }
  };

  const loaded = () => {
    const frame = ref.current;
    const doc = docOf();
    // Once a page, however often it says it has loaded.
    if (!frame || !doc?.body || doc.body.hasAttribute("contenteditable")) {
      return;
    }
    const { body } = doc;

    // A message that brings its own looks is written for a white page.
    const paper = body.querySelector(BROUGHT) !== null;
    if (paper) doc.documentElement.dataset.paper = "";
    dress(frame);

    const html = () => {
      if (!body.textContent?.trim() && !body.querySelector("img, hr, table")) {
        return "";
      }
      if (paper) return body.innerHTML;
      // Any look here is a browser's doing: joining two lines, it writes out how one was drawn,
      // the theme's color with it.
      const copy = body.cloneNode(true) as HTMLElement;
      for (const el of copy.querySelectorAll(STYLED)) {
        el.removeAttribute("style");
      }
      return copy.innerHTML;
    };

    body.setAttribute("aria-label", name);
    body.setAttribute("contenteditable", "true");
    doc.execCommand?.("defaultParagraphSeparator", false, "div");
    doc.execCommand?.("styleWithCSS", false, "false");
    doc.addEventListener("selectionchange", look);
    body.addEventListener("input", () => on.current.onChange(html()));
    body.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === "Escape") on.current.onEscape();
      else if (e.key === "Enter" && mod) on.current.onSubmit();
      else if (e.key.toLowerCase() === "k" && mod) askLink();
      else return;
      e.preventDefault();
    });
    body.addEventListener("paste", (e) => {
      const { clipboardData: data } = e;
      if (!data) return;
      e.preventDefault();
      const files = [...data.files];
      const text = data.getData("text/plain");
      const rich = data.getData("text/html");
      // Text that comes with a picture of itself, as from a spreadsheet, is what was copied.
      if (files.length && !text) void take(files);
      else if (rich) run("insertHTML", pasted(rich));
      else if (text) run("insertText", text);
    });
    // Left to itself the frame would open the file in place of the message.
    body.addEventListener("dragover", (e) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    });
    body.addEventListener("drop", (e) => {
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      void take(files);
    });
    if (focus) body.focus();
  };

  // The page's colors, which the frame does not inherit, as the theme changes under it.
  useEffect(() => {
    const watch = new MutationObserver(() => {
      if (ref.current) dress(ref.current);
    });
    watch.observe(document.documentElement, {
      attributeFilter: ["data-scheme"],
    });
    return () => watch.disconnect();
  }, []);

  return (
    <div className="flex min-h-40 flex-1 flex-col overflow-hidden rounded-md bg-control focus-within:ring-1 focus-within:ring-brand">
      <div
        role="toolbar"
        aria-label="Formatting"
        className="flex shrink-0 flex-wrap gap-0.5 border-b border-line p-1"
      >
        {tools.map(({ label, command, mark }) => (
          <Tool
            key={command}
            label={label}
            pressed={marks[command] ?? false}
            onPress={() => {
              if (command === "link") askLink();
              else if (command === "quote") quote();
              else run(command);
            }}
          >
            {mark}
          </Tool>
        ))}
        <Tool label="Clear formatting" onPress={() => run("removeFormat")}>
          <PlainMark />
        </Tool>
      </div>
      <iframe
        ref={ref}
        title={name}
        sandbox="allow-same-origin allow-scripts"
        srcDoc={source}
        onLoad={loaded}
        className="block min-h-0 w-px min-w-full flex-1 border-0 text-fg"
      />
      {asked > 0 ? (
        <LinkDialog
          key={asked}
          open={linking}
          href={at.current.link?.getAttribute("href") ?? ""}
          onClose={() => setLinking(false)}
          onLink={link}
        />
      ) : null}
    </div>
  );
}

/** The frame's text in the color, and its page in the scheme, of where it stands. */
function dress(frame: HTMLIFrameElement) {
  const root = frame.contentDocument?.documentElement;
  if (!root || root.dataset.paper !== undefined) return;
  const { color, colorScheme } = getComputedStyle(frame);
  root.style.color = color;
  root.style.colorScheme = colorScheme;
}

function Tool({
  label,
  pressed,
  onPress,
  children,
}: {
  label: string;
  /** Unset for what is done once rather than put in force. */
  pressed?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      // The cursor stays in the message.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPress}
      className="rounded p-2 text-muted hover:bg-control-hover hover:text-fg aria-pressed:bg-control-hover aria-pressed:text-fg"
    >
      {children}
    </button>
  );
}

function LinkDialog({
  open,
  href,
  onClose,
  onLink,
}: {
  open: boolean;
  /** Where it goes already. */
  href: string;
  onClose: () => void;
  onLink: (href: string) => void;
}) {
  const [to, setTo] = useState(href);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Link"
      footer={
        <>
          {href ? (
            <Button className="mr-auto" onClick={() => onLink("")}>
              Remove link
            </Button>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="solid"
            disabled={!to.trim()}
            onClick={() => onLink(linkTo(to))}
          >
            {href ? "Save" : "Add"}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (to.trim()) onLink(linkTo(to));
        }}
      >
        <Field label="Address">
          <TextField
            data-autofocus
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            inputMode="url"
            placeholder="example.com"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
      </form>
    </Dialog>
  );
}
