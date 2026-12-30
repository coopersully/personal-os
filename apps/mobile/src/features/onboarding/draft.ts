import { useSyncExternalStore } from "react";
import { createListeners } from "../../lib/listeners";

/** What was typed before there was an account. Never a password, and never written down. */
export type Draft = { invite: string; name: string; email: string };
const blank: Draft = { invite: "", name: "", email: "" };
let draft = blank;
/** How many questions the account that was just made has answered already. */
let answered = 0;
const { notify, subscribe } = createListeners();

export const useDraft = () =>
  useSyncExternalStore(
    subscribe,
    () => draft,
    () => draft,
  );
export function writeDraft(change: Partial<Draft>) {
  draft = { ...draft, ...change };
  notify();
}
/** An account is being made. Said first, so no other page shows between it and its setup. */
export function makingAccount(questions: number) {
  answered = questions;
  notify();
}
export function forgetDraft() {
  draft = blank;
  notify();
}
export const answeredBefore = () => answered;
/** A new account is on its way to its first setup. */
export const useJustMade = () =>
  useSyncExternalStore(
    subscribe,
    () => answered > 0,
    () => false,
  );
/** Setup is open, or there is no new account after all. */
export function setupOpened() {
  if (!answered) return;
  answered = 0;
  notify();
}
