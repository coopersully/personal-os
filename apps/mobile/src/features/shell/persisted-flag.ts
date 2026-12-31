import { useState } from "react";
import { readFlag, saveFlag } from "./flag-store";

export { readFlag, saveFlag };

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
