import { configure } from "@testing-library/react";

import { Watcher } from "@app/test/view";

// The first render in a file is cold, and on a busy machine it passed testing-library's one
// second to wait for something that was on its way. A wait that will end is not a failure.
configure({ asyncUtilTimeout: 5000 });

/**
 * jsdom has no modal dialog, and Dialog calls showModal and close. Only what it needs: open
 * flipped, and close firing its event. Focus trapping and the top layer are a browser's to show.
 */
function showModal(this: HTMLDialogElement) {
  this.open = true;
}

function close(this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event("close"));
}

if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal ??= showModal;
  HTMLDialogElement.prototype.close ??= close;
}

// Nor a frame's srcdoc, which it leaves empty: written in as the frame loads, before anybody asks.
if (typeof document !== "undefined") {
  document.addEventListener(
    "load",
    ({ target }) => {
      if (!(target instanceof HTMLIFrameElement)) return;
      const doc = target.contentDocument;
      if (!target.srcdoc || !doc || doc.body?.hasChildNodes()) return;
      doc.open();
      doc.write(target.srcdoc);
      doc.close();
    },
    true,
  );
}

// Nor pointer capture, which a drag asks for and a test has no pointer to give.
if (typeof HTMLElement !== "undefined") {
  HTMLElement.prototype.setPointerCapture ??= () => {};
}

/** Nor matchMedia: widths in rem are answered against innerWidth, and nothing else matches. */
function matchMedia(query: string): MediaQueryList {
  const rem = /\(min-width:\s*([\d.]+)rem\)/.exec(query);
  return {
    matches: rem ? window.innerWidth >= Number(rem[1]) * 16 : false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  };
}

if (typeof window !== "undefined") window.matchMedia ??= matchMedia;

globalThis.IntersectionObserver ??=
  Watcher as unknown as typeof IntersectionObserver;
