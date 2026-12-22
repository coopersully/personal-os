import { useState } from "react";

export function readFlag(key: string) {
  try {
    return window.localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

export function saveFlag(key: string, value: boolean) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // A restricted browser keeps the in-memory state.
  }
}

/** One device-local layout choice, such as a folded sidebar. */
export function usePersistedFlag(key: string) {
  const [value, setValue] = useState(() => readFlag(key));
  const toggle = () =>
    setValue((current) => {
      saveFlag(key, !current);
      return !current;
    });
  return [value, toggle] as const;
}
