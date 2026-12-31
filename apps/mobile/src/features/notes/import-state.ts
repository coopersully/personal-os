import { createListeners } from "../../lib/listeners";
import type { ImportState } from "./import-run";

// Kept here and not in the page, so leaving the page doesn't stop it.
let state: ImportState = { at: "idle" };
let turn = 0;
const { notify, subscribe } = createListeners();
export const importNow = { subscribe, get: () => state };
export const tellImport = (next: ImportState) => {
  state = next;
  notify();
};
/** Ends what is going on. Signing out does too: the rest must not go to whoever signs in next. */
export const resetImport = () => {
  turn += 1;
  tellImport({ at: "idle" });
};
/** Whether an import that starts now is still the one going on. */
export const importTurn = () => {
  const mine = turn;
  return () => turn === mine;
};
