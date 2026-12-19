// The color scheme a page is drawn in: the one chosen in this browser, or else the system's.
//
// Plain JavaScript in <head>, outside the bundle, so it runs before the first paint and a chosen
// scheme does not flash the other in. src/scheme.ts keeps the choice and says when it changes.

(() => {
  const system = matchMedia("(prefers-color-scheme: dark)");
  // chosen as the switch says it, or as kept.
  const apply = (chosen) => {
    if (chosen === undefined) {
      try {
        chosen = localStorage.getItem("scheme");
      } catch {
        // Storage refused: the system's.
      }
    }
    const scheme =
      chosen === "light" || chosen === "dark"
        ? chosen
        : system.matches
          ? "dark"
          : "light";
    document.documentElement.dataset.scheme = scheme;
    // The browser's own bars, in the color its tag names for this scheme.
    for (const meta of document.querySelectorAll("meta[name=theme-color]")) {
      meta.media = meta.dataset.scheme === scheme ? "all" : "not all";
    }
  };
  apply();
  system.addEventListener("change", () => apply());
  addEventListener("schemechange", (e) => apply(e.detail));
  addEventListener("storage", (e) => {
    if (e.key === "scheme") apply();
  });
})();
