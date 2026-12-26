import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { RichText } from "@app/components/RichText";
import { editorIn, write } from "@app/test/editor";

async function open(start = "") {
  const on = {
    onChange: vi.fn(),
    onFiles: vi.fn(),
    onSubmit: vi.fn(),
    onEscape: vi.fn(),
  };
  render(<RichText name="Message" start={start} {...on} />);
  const body = await editorIn(screen);
  const run = vi.fn();
  body.ownerDocument.execCommand = run;
  return { ...on, body, run };
}

it("runs nothing of what it quotes", async () => {
  await open("<b>Hi</b>");
  const frame = screen.getByTitle("Message");
  expect(frame.getAttribute("srcdoc")).toContain("default-src 'none'");
  expect(frame.getAttribute("srcdoc")).not.toContain("script-src");
});

it("says what is written, and nothing for nothing", async () => {
  const { body, onChange } = await open();
  write(body, "<div>Hi</div>");
  expect(onChange).toHaveBeenLastCalledWith("<div>Hi</div>");
  write(body, "<div><br></div>");
  expect(onChange).toHaveBeenLastCalledWith("");
});

// A browser joining two lines writes out how one looked, a dark theme's color among it.
it("leaves out looks a browser adds, and keeps a message's own", async () => {
  const mine = await open("<div>Hi</div>");
  write(mine.body, '<div><span style="color:#eee">Hi</span></div>');
  expect(mine.onChange).toHaveBeenLastCalledWith("<div><span>Hi</span></div>");
  expect(mine.body.ownerDocument.documentElement.dataset.paper).toBeUndefined();
});

it("shows a message that brings its own looks on white, as it is", async () => {
  const { body, onChange } = await open('<p style="color:navy">Hi</p>');
  expect(body.ownerDocument.documentElement.dataset.paper).toBe("");
  write(body, '<p style="color:navy">Hi!</p>');
  expect(onChange).toHaveBeenLastCalledWith('<p style="color:navy">Hi!</p>');
});

it("formats from its buttons, and sends and closes from its keys", async () => {
  const { body, run, onSubmit, onEscape } = await open();
  fireEvent.click(screen.getByRole("button", { name: "Bold" }));
  expect(run).toHaveBeenLastCalledWith("bold", false, undefined);
  fireEvent.click(screen.getByRole("button", { name: "Bulleted list" }));
  expect(run).toHaveBeenLastCalledWith("insertUnorderedList", false, undefined);
  fireEvent.keyDown(body, { key: "Enter", metaKey: true });
  expect(onSubmit).toHaveBeenCalledOnce();
  fireEvent.keyDown(body, { key: "Escape" });
  expect(onEscape).toHaveBeenCalledOnce();
});

it("links the words selected, or puts the address in", async () => {
  const { body, run } = await open("<div>our site</div>");
  const doc = body.ownerDocument;
  const link = async (address: string) => {
    fireEvent.keyDown(body, { key: "k", metaKey: true });
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByRole("textbox", { name: "Address" }), {
      target: { value: address },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Add" }));
  };
  doc.getSelection()!.selectAllChildren(body.firstChild!);
  await link("example.com");
  expect(run).toHaveBeenLastCalledWith(
    "createLink",
    false,
    "https://example.com",
  );
  doc.getSelection()!.collapse(body.firstChild!, 0);
  await link("kim@example.com");
  expect(run).toHaveBeenLastCalledWith(
    "insertHTML",
    false,
    '<a href="mailto:kim@example.com">kim@example.com</a>&nbsp;',
  );
});
