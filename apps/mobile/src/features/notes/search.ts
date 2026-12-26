import { useSyncExternalStore } from "react";

/** What is typed in the header's search. The lists under it show the pages that match. */
let text = "";
const listeners = new Set<() => void>();
export function setNoteSearch(next: string) {
  if (next === text) return;
  text = next;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const read = () => text;
export const useNoteSearch = () => ({
  text: useSyncExternalStore(subscribe, read, read),
  change: setNoteSearch,
});
