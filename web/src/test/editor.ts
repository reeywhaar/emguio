import { fireEvent, waitFor } from "@testing-library/react";

/** The message being written in a compose window, once its frame has loaded. */
export async function editorIn(within: {
  getByTitle: (title: string) => HTMLElement;
}): Promise<HTMLElement> {
  return waitFor(() => {
    const frame = within.getByTitle("Message") as HTMLIFrameElement;
    const body = frame.contentDocument?.body;
    if (!body?.hasAttribute("contenteditable")) throw new Error("not loaded");
    return body;
  });
}

/** What typing leaves in it: jsdom edits nothing itself. */
export function write(body: HTMLElement, html: string) {
  body.innerHTML = html;
  fireEvent.input(body);
}
