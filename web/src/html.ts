/** HTML as a message is written in, made from what is typed, quoted and pasted. */

import { ApiError } from "@app/api/transport";
import { stamp } from "@app/format";

/** Plain text as a line of HTML text. Spaces HTML would run together or drop are kept. */
export const escaped = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/^ | (?= )/g, "&nbsp;");

/** Plain text as the editor holds it: each line a block, and what stands under ">" a quote. */
export function htmlOf(text: string): string {
  return text ? blocks(text.replace(/\n$/, "").split("\n")) : "";
}

function blocks(lines: string[]): string {
  let out = "";
  for (let i = 0; i < lines.length;) {
    const under: string[] = [];
    while (lines[i]?.startsWith(">")) {
      under.push(lines[i++]!.replace(/^> ?/, ""));
    }
    out += under.length
      ? quote(blocks(under))
      : `<div>${escaped(lines[i++]!) || "<br>"}</div>`;
  }
  return out;
}

export const quote = (html: string) =>
  `<blockquote type="cite">${html}</blockquote>`;

/** Images a message can hold in place: what the server sends on, and most clients show. */
export const INLINE = /^image\/(png|jpeg|gif|webp)$/;

const kept = new Set(
  "B STRONG I EM U S A UL OL LI BLOCKQUOTE BR DIV P PRE CODE H1 H2 H3 H4 H5 H6 HR TABLE THEAD TBODY TR TD TH IMG".split(
    " ",
  ),
);
const dropped = new Set("SCRIPT STYLE HEAD TITLE TEMPLATE NOSCRIPT".split(" "));

/**
 * What was copied from elsewhere, down to its structure: bold, italic, links, lists, quotes and
 * tables, with none of its fonts and colors, which are another page's.
 */
export function pasted(html: string): string {
  const from = new DOMParser().parseFromString(html, "text/html");
  const to = from.createElement("div");
  copy(from.body, to);
  return to.innerHTML;
}

function copy(from: Node, to: Element) {
  const doc = to.ownerDocument;
  for (const n of from.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) {
      to.append(n.textContent ?? "");
      continue;
    }
    if (!(n instanceof HTMLElement) || dropped.has(n.tagName)) continue;
    const { fontWeight, fontStyle, textDecoration } = n.style;
    let into = to;
    const wrap = (tag: string) => {
      const el = doc.createElement(tag);
      into.append(el);
      into = el;
      return el;
    };
    // Google Docs puts everything it copies in a <b> that says it is not bold.
    const plain = n.tagName === "B" && fontWeight === "normal";
    const href = n.getAttribute("href") ?? "";
    const src = n.getAttribute("src") ?? "";
    if (n.tagName === "A") {
      if (/^(https?|mailto):/i.test(href)) wrap("a").setAttribute("href", href);
    } else if (n.tagName === "IMG") {
      if (!/^data:image\/(png|jpeg|gif|webp);base64,/.test(src)) continue;
      wrap("img").setAttribute("src", src);
    } else if (kept.has(n.tagName) && !plain) {
      const el = wrap(n.tagName);
      for (const span of ["colspan", "rowspan"]) {
        const v = n.getAttribute(span);
        if (v) el.setAttribute(span, v);
      }
    } else if (!plain) {
      if (Number(fontWeight) >= 600 || fontWeight === "bold") wrap("b");
      if (fontStyle === "italic") wrap("i");
      if (textDecoration.includes("underline")) wrap("u");
    }
    copy(n, into);
  }
}

/** Where a link typed by hand goes: an address or a site, with or without its scheme. */
export function linkTo(typed: string): string {
  const s = typed.trim();
  if (!s || /^(https?|mailto):/i.test(s)) return s;
  return /^[^\s/]+@[^\s/]+$/.test(s) ? `mailto:${s}` : `https://${s}`;
}

/** Kept once fetched: the message they come from can be moved or deleted while this is written. */
const images = new Map<string, Promise<string>>();

/** The HTML with the images of the message it quotes in it, rather than at their own addresses. */
export async function embedded(html: string): Promise<string> {
  if (!html.includes("/api/email-configs/")) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  await Promise.all(
    [...doc.images].map(async (img) => {
      const src = img.getAttribute("src") ?? "";
      if (!src.startsWith("/api/email-configs/")) return;
      let data = images.get(src);
      if (!data) {
        data = fetched(src);
        images.set(src, data);
        data.catch(() => images.delete(src));
      }
      img.setAttribute("src", await data);
    }),
  );
  return doc.body.innerHTML;
}

async function fetched(src: string): Promise<string> {
  const res = await fetch(src).catch(() => null);
  if (!res?.ok) {
    throw new ApiError(
      res?.status ?? 0,
      "gone",
      "An image it quotes could not be read from the mail server. Try again, or delete it from the message.",
    );
  }
  return dataURL(await res.blob());
}

/** A pasted image is "image.png", whatever it shows: it is named for when it was pasted instead. */
export function named(file: File): File {
  const generic = /^image(\.\w+)$/.exec(file.name);
  if (!generic) return file;
  return new File([file], `image-${stamp(new Date())}${generic[1]}`, {
    type: file.type,
  });
}

/** A file as a data: address. */
export function dataURL(f: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(f);
  });
}
