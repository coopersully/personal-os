import { useSyncExternalStore } from "react";
import { toast } from "sonner-native";

/** How long a reversible result keeps its Undo action (docs/design/feedback.md, "Undo"). */
export const UNDO_WINDOW_MS = 10_000;

export type ToastId = string | number;
/** Sonner's per-toast options, minus the title, which `actionToast` owns. */
export type ActionToastOptions = NonNullable<Parameters<typeof toast.success>[1]>;
/** A bare string is the description shown beneath the title. */
type Detail = string | ActionToastOptions;

function options(detail: Detail): ActionToastOptions {
  return typeof detail === "string" ? { description: detail } : detail;
}

/**
 * The only way Expo screens emit action feedback (AGENTS.md, "Frontend Feedback: Sonner Required").
 * The title names the action in a few words on one line; the smaller description beneath it carries
 * the outcome and next step. Update one toast from `loading` to its result by passing the returned
 * id back as `{ id }`.
 */
export function actionToast(title: string) {
  const emit =
    (show: (message: string, data?: ActionToastOptions) => ToastId) =>
    (detail?: Detail): ToastId =>
      // Leave the options argument off entirely when there are none, as a direct call would.
      detail === undefined ? show(title) : show(title, options(detail));
  return {
    loading: emit(toast.loading),
    success: emit(toast.success),
    info: emit(toast.info),
    error: emit(toast.error),
    /** A neutral notice with no outcome icon. */
    message: emit(toast),
    /**
     * A confirmed change with a faithful inverse: success plus a ten-second Undo. `undo` restores
     * the captured prior state and reports its own result through another `actionToast`.
     */
    undoable(detail: Detail, undo: () => void): ToastId {
      const shown = options(detail);
      const id = toast.success(title, {
        ...shown,
        duration: UNDO_WINDOW_MS,
        action: { label: "Undo", onClick: undo },
      });
      // An updated loading toast keeps the id it was given.
      return shown.id ?? id;
    },
  };
}

let kept = 0;
const keepers = new Set<() => void>();
const tellKeepers = (change: number) => {
  kept += change;
  for (const keeper of keepers) keeper();
};

/**
 * Keeps the notices on screen from being replaced by newer ones, for an Undo that has no other
 * place. Newer notices show beside it until the returned function is called.
 */
export function keepNotices(): () => void {
  let over = false;
  tellKeepers(1);
  return () => {
    if (over) return;
    over = true;
    tellKeepers(-1);
  };
}
const subscribeKept = (listener: () => void) => {
  keepers.add(listener);
  return () => void keepers.delete(listener);
};
const isKept = () => kept > 0;
export const useNoticesKept = () => useSyncExternalStore(subscribeKept, isKept, isKept);

/** Dismiss one toast, or every toast when `id` is omitted. */
export function dismissToast(id?: ToastId) {
  return toast.dismiss(id);
}

/**
 * How an Undo attempt ended. `changed` means a newer revision exists, so restoring the captured
 * state would overwrite someone else's edit; nothing is written.
 */
export type UndoOutcome = "undone" | "changed" | "refused" | "failed";

/**
 * Confirm a reversible change and run its inverse at most once from the ten-second Undo action
 * (docs/design/feedback.md, "Undo"). `revert` writes the captured prior state against the saved
 * revision; `current` reports whether the same signed-in session is still showing it.
 */
export function confirmWithUndo(
  title: string,
  detail: Detail,
  { revert, current }: { revert: () => Promise<UndoOutcome>; current: () => boolean },
): ToastId {
  let used = false;
  const id = actionToast(title).undoable(detail, () => {
    if (used || !current()) return;
    used = true;
    const undo = actionToast("Undo");
    // Sonner merges an update into the existing toast, so clear the spent Undo button explicitly.
    const spent = { id, action: undefined };
    undo.loading({ ...spent, description: "Restoring the previous version…" });
    void revert()
      .catch((): UndoOutcome => "failed")
      .then((outcome) => {
        if (!current()) return void dismissToast(id);
        if (outcome === "undone") undo.success({ ...spent, description: "Change undone." });
        else
          undo.error({
            ...spent,
            description:
              outcome === "changed"
                ? "It changed again since. Nothing was undone."
                : outcome === "refused"
                  ? "This change couldn’t be undone. Nothing was changed."
                  : "Couldn’t confirm the undo. Check it before trying again.",
          });
      });
  });
  return id;
}
