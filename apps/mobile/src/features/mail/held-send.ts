import type { MailDraft } from "@personal-os/domain";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import {
  actionToast,
  dismissToast,
  keepNotices,
  SEND_WINDOW_MS,
} from "../../components/action-toast";
import { senderName } from "./logic";

/** Drafts on their way out, so no screen offers one as unsent mail meanwhile. */
let held: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const mark = (id: string, on: boolean) => {
  const next = new Set(held);
  if (on) next.add(id);
  else next.delete(id);
  held = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const snapshot = () => held;
export const useHeldSends = () => useSyncExternalStore(subscribe, snapshot, snapshot);

/** Who a message goes to, in a few words. */
export function sendingTo(draft: Pick<MailDraft, "to">) {
  const [first, ...rest] = draft.to;
  if (!first) return "";
  return `${senderName(first)}${rest.length ? ` and ${rest.length} more` : ""}`;
}

/**
 * Holds a message the person just sent for ten seconds, with Undo. Until `send` runs nothing has
 * left: it is a saved draft, so Undo, or an app that stops, leaves it in Drafts. Leaving the app
 * sends it at once, because a paused app may never reach the ten seconds. `current` is false once
 * another session is signed in, when nothing is sent.
 */
export function holdSend(
  draft: Pick<MailDraft, "id" | "to">,
  send: () => Promise<unknown>,
  current: () => boolean,
  /** Where the message is after Undo. */
  kept = "Your message is in Drafts.",
) {
  let settled = false;
  mark(draft.id, true);
  const release = keepNotices();
  const settle = () => {
    if (settled) return false;
    settled = true;
    clearTimeout(timer);
    leaving.remove();
    release();
    return current();
  };
  const go = () => {
    const live = settle();
    dismissToast(id);
    const over = () => mark(draft.id, false);
    if (live) void send().then(over, over);
    else over();
  };
  const timer = setTimeout(go, SEND_WINDOW_MS);
  const leaving = AppState.addEventListener("change", (state) => {
    if (state === "background" && !settled) go();
  });
  const id = actionToast(`Sending to ${sendingTo(draft)}`).message({
    description: "It goes out in 10 seconds.",
    // The timer ends it, so the toast never leaves before the message does.
    duration: SEND_WINDOW_MS + 1_000,
    action: {
      label: "Undo",
      onClick: () => {
        if (settled) return;
        const live = settle();
        mark(draft.id, false);
        if (!live) return void dismissToast(id);
        actionToast("Not sent").unseen({
          id,
          action: undefined,
          description: kept,
        });
      },
    },
  });
}
