export function isDesktopShell() {
  return "__TAURI_INTERNALS__" in window;
}

/**
 * Applies the document classes the web UI reads before first paint. The Expo web target and
 * the Tauri shell call this once before rendering {@link WebRoot}.
 */
export function prepareWebDocument() {
  const desktop = isDesktopShell();
  const root = document.documentElement;
  root.classList.toggle("desktop", desktop);
  const systemTheme = window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
  root.classList.toggle("dark", systemTheme === "dark");
  root.style.colorScheme = systemTheme;
  if (desktop && window.location.hash === "#ritual") root.classList.add("ritual-window");
  if (desktop && window.location.hash === "#pet") root.classList.add("pet-window");
}
