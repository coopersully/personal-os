import type { User } from "@personal-os/domain";
import { useEffect } from "react";

/**
 * Applies the account's theme to the document, as the web shell does: the `dark` class and
 * `color-scheme` follow an explicit choice, or the system setting while it is `system`.
 */
export function useDocumentTheme(theme: User["theme"]) {
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = theme === "system" ? (media?.matches ? "dark" : "light") : theme;
      root.classList.toggle("dark", resolved === "dark");
      root.style.colorScheme = resolved;
    };
    apply();
    if (theme !== "system" || typeof media?.addEventListener !== "function") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
}
