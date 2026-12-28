import { useSyncExternalStore } from "react";
import { createListeners } from "../../lib/listeners";

/** What is typed in the header's search. The lists under it show the pages that match. */
let text = "";
const { notify, subscribe } = createListeners();
export function setNoteSearch(next: string) {
  if (next === text) return;
  text = next;
  notify();
}
const read = () => text;
export const useNoteSearch = () => ({
  text: useSyncExternalStore(subscribe, read, read),
  change: setNoteSearch,
});
