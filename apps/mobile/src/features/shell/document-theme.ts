import { useEffect } from "react";

/**
 * Keeps the document's `dark` class and `color-scheme` on the system setting. nohmi follows the
 * system's light or dark choice and has no in-app theme picker (docs/design/brand-kit.md).
 */
export function useDocumentTheme() {
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = media?.matches ? "dark" : "light";
      root.classList.toggle("dark", resolved === "dark");
      root.style.colorScheme = resolved;
    };
    apply();
    if (typeof media?.addEventListener !== "function") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);
}
