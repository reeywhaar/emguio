import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MenuSelect } from "@app/components/Field";
import { Menu, MenuItem } from "@app/components/Menu";

const menu = (onMove = vi.fn(), onElsewhere = vi.fn()) =>
  render(
    <div>
      <p onClick={onElsewhere}>elsewhere</p>
      <Menu name="Folder" label="More">
        {(close) => (
          <MenuItem
            onClick={() => {
              close();
              onMove();
            }}
          >
            Move…
          </MenuItem>
        )}
      </Menu>
    </div>,
  );

describe("Menu", () => {
  it("opens on its button and closes on a choice", () => {
    const onMove = vi.fn();
    menu(onMove);
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Folder:\s*More$/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move…" }));
    expect(onMove).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  // What a press outside lands on is the page's cover, not what is under it.
  it("closes on Escape and on a press anywhere else, which reaches nothing", () => {
    const onElsewhere = vi.fn();
    menu(vi.fn(), onElsewhere);
    const button = screen.getByRole("button", { name: /More$/ });
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.click(button);
    const veil = document.querySelector("[data-veil]")!;
    expect(veil.className).toContain("fixed inset-0");
    fireEvent.click(veil);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.querySelector("[data-veil]")).toBeNull();
    expect(onElsewhere).not.toHaveBeenCalled();
  });

  // Escape is the menu's alone: a dialog around it stays open.
  it("keeps Escape from what it is in", () => {
    menu();
    fireEvent.click(screen.getByRole("button", { name: /More$/ }));
    expect(fireEvent.keyDown(document, { key: "Escape" })).toBe(false);
  });
});

describe("MenuSelect", () => {
  // A folder tree keeps its indents, which a native select drops.
  it("lists its options indented, the chosen one checked, and says a new choice", () => {
    const onChange = vi.fn();
    render(
      <MenuSelect
        name="Inside"
        value="b"
        onChange={onChange}
        options={[
          { value: "", label: "At the top" },
          { value: "a", label: "Illustration" },
          { value: "b", label: "BangBang", depth: 1 },
          { value: "c", label: "Hires Claim", depth: 2 },
        ]}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /^Inside:\s*BangBang$/ }),
    );
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "true",
      "false",
    ]);
    expect(items.map((i) => i.style.paddingLeft)).toEqual([
      "",
      "",
      "1.625rem",
      "2.5rem",
    ]);
    fireEvent.click(items[2]!);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Inside:/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Hires Claim" }));
    expect(onChange).toHaveBeenCalledWith("c");
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
