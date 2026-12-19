/**
 * The color scheme: the system's, or light or dark whatever the system says. Kept in this
 * browser, and drawn by public/scheme.js, which this tells of a choice made while it is open.
 */

export type Scheme = "system" | "light" | "dark";

const key = "scheme";

export function readScheme(): Scheme {
  try {
    const s = localStorage.getItem(key);
    return s === "light" || s === "dark" ? s : "system";
  } catch {
    return "system";
  }
}

export function setScheme(scheme: Scheme) {
  try {
    if (scheme === "system") localStorage.removeItem(key);
    else localStorage.setItem(key, scheme);
  } catch {
    // Storage refused, as in a private window: the choice holds until the page is left.
  }
  dispatchEvent(new CustomEvent("schemechange", { detail: scheme }));
  // An iOS home-screen app colors its status bar as the page loads, and only then.
  if ((navigator as { standalone?: boolean }).standalone) location.reload();
}
