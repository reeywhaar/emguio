import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { SchemeSwitch } from "@app/components/SchemeSwitch";

beforeAll(async () => {
  document.head.innerHTML =
    '<meta name="theme-color" data-scheme="light" content="#fff">' +
    '<meta name="theme-color" data-scheme="dark" content="#000">';
  // @ts-expect-error: plain JavaScript, outside the bundle, which draws what is chosen.
  await import("../../public/scheme.js");
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  dispatchEvent(new CustomEvent("schemechange", { detail: "system" }));
});

describe("the scheme switch", () => {
  it("follows the system until a scheme is chosen, and keeps the one chosen", () => {
    render(<SchemeSwitch />);
    const group = screen.getByRole("group", { name: "Color scheme" });
    const pressed = () =>
      [...group.querySelectorAll("[aria-pressed=true]")].map((b) =>
        b.getAttribute("aria-label"),
      );
    expect(pressed()).toEqual(["System"]);
    expect(document.documentElement.dataset.scheme).toBe("light");

    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(document.documentElement.dataset.scheme).toBe("dark");
    expect(localStorage.getItem("scheme")).toBe("dark");
    expect(pressed()).toEqual(["Dark"]);

    fireEvent.click(screen.getByRole("button", { name: "System" }));
    expect(document.documentElement.dataset.scheme).toBe("light");
    expect(localStorage.getItem("scheme")).toBeNull();
  });

  it("moves to the next scheme from the one icon a phone shows", () => {
    localStorage.setItem("scheme", "light");
    render(<SchemeSwitch />);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Color scheme: Light. Switch to Dark",
      }),
    );
    expect(document.documentElement.dataset.scheme).toBe("dark");
  });

  it("loads again in an iOS home-screen app, whose status bar is colored only then", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    render(<SchemeSwitch />);
    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(reload).not.toHaveBeenCalled();

    vi.stubGlobal("navigator", { standalone: true });
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it("colors the browser's bars as the scheme chosen", () => {
    const [light, dark] = document.querySelectorAll("meta");
    render(<SchemeSwitch />);
    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect([light!.media, dark!.media]).toEqual(["not all", "all"]);
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect([light!.media, dark!.media]).toEqual(["all", "not all"]);
  });
});
