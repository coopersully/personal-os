import { useEffect } from "react";
import { Platform } from "react-native";

/**
 * In a browser, asks before a refresh or a closed tab drops what was typed. For a form whose own
 * Close already asks; `useDirtyDismiss` covers both.
 */
export function useUnsavedWarning(unsaved: boolean) {
  useEffect(() => {
    if (Platform.OS !== "web" || !unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
}
