import { useSyncExternalStore } from "react";
import { toast } from "sonner-native";
import {
  announce,
  beginWork,
  clearPageProblem,
  currentWork,
  endWork,
  type FeedbackAction,
  type FeedbackId,
  type Problem,
  showInField,
  showInForm,
  showOnPage,
  takeWaiting,
  workUnseen,
} from "./feedback-store";

/** Work that no button shows says so once it has taken this long. */
export const unseenWorkMs = 1_000;

/** How long a problem waits for the page it is about to open. */
export const openingPageMs = 1_000;

/** How long a message waits before it is sent. Other notices keep `AppToaster`'s times. */
export const SEND_WINDOW_MS = 10_000;

export type ToastId = FeedbackId;
/** Sonner's per-toast options, minus the title, which `actionToast` owns. */
export type ActionToastOptions = NonNullable<Parameters<typeof toast.success>[1]>;
/** A bare string is the description shown beneath the title. */
type Detail = string | ActionToastOptions;

function options(detail: Detail): ActionToastOptions {
  return typeof detail === "string" ? { description: detail } : detail;
}
function problem(title: string, tone: Problem["tone"], id: ToastId, detail?: Detail): Problem {
  const { description, action } = detail === undefined ? {} : options(detail);
  return {
    id,
    title,
    tone,
    description,
    action:
      action && typeof action === "object" && "onClick" in action
        ? (action as FeedbackAction)
        : undefined,
  };
}
let lastProblem = 0;

/**
 * The only way Expo screens report what happened. It is not always a toast: the method names what
 * is being said, and that decides where it shows (docs/design/feedback.md, "Five questions").
 *
 * - `loading`: work has started. The button that was pressed says so. Pass the returned id to the
 *   result, or to `dismissToast`, to end it. Work from a menu or a swipe has no button to say so,
 *   and is a toast once it takes longer than a second.
 * - `success`: it worked, and the page already shows it. Nothing appears and a screen reader hears
 *   it. With an action such as Undo it is a toast.
 * - `unseen`: it worked somewhere the person can’t see, such as a copied link. A toast.
 * - `undoable`, `info`, `message`: a toast.
 * - `error`: it did not work. Above the form's button when a form was submitted, else a toast.
 * - `field`: one field is wrong. Under the field with that label.
 * - `problem`: it stays wrong until something is done. An alert on the page, until `dismissToast`.
 */
export function actionToast(title: string) {
  const emit = (
    show: (message: string, data?: ActionToastOptions) => ToastId,
    tone?: Problem["tone"],
  ) => {
    return (detail?: Detail): ToastId => {
      const id = detail === undefined ? undefined : options(detail).id;
      const press = endWork(id);
      clearPageProblem(id ?? "");
      if (tone) {
        const said = problem(title, tone, id ?? `form-${++lastProblem}`, detail);
        if (showInForm(press?.form, said)) return said.id;
      }
      // Leave the options argument off entirely when there are none, as a direct call would.
      return detail === undefined ? show(title) : show(title, options(detail));
    };
  };
  return {
    loading(detail?: Detail): ToastId {
      const id = detail === undefined ? undefined : options(detail).id;
      // The notice whose button started this has been used.
      if (id !== undefined) toast.dismiss(id);
      const begun = beginWork(title, id);
      const mine = currentWork(begun);
      setTimeout(() => {
        if (currentWork(begun) === mine && workUnseen(begun)) toast.loading(title, { id: begun });
      }, unseenWorkMs);
      return begun;
    },
    success(detail?: Detail): ToastId | undefined {
      const shown = detail === undefined ? undefined : options(detail);
      if (shown?.action) return emit(toast.success)(shown);
      if (shown?.id !== undefined) dismissToast(shown.id);
      announce(title);
      return shown?.id;
    },
    unseen: emit(toast.success),
    info: emit(toast.info, "info"),
    error: emit(toast.error, "error"),
    field(label: string | undefined): void {
      if (!label || !showInField(label, title)) emit(toast.error, "error")();
    },
    /** A neutral notice with no outcome icon. */
    message: emit(toast),
    problem(detail: ActionToastOptions & { id: ToastId }): void {
      endWork(detail.id);
      const said = problem(title, "error", detail.id, detail);
      if (showOnPage(said)) return;
      // The page may still be opening. Without one by then, a toast says it.
      setTimeout(() => {
        if (takeWaiting(said)) toast.error(title, detail);
      }, openingPageMs);
    },
    /**
     * A confirmed change with a faithful inverse: success plus Undo. `undo` restores the captured
     * prior state and reports its own result through another `actionToast`.
     */
    undoable(detail: Detail, undo: () => void): ToastId {
      const shown = options(detail);
      endWork(shown.id);
      const id = toast.success(title, { ...shown, action: { label: "Undo", onClick: undo } });
      return shown.id ?? id;
    },
  };
}

/** A form's last message, when the form closed before anyone could read it. */
export function partingToast({ id, title, tone, description, action }: Problem) {
  toast[tone](title, { id, ...(description && { description }), ...(action && { action }) });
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

/** End the work and take back the notice under `id`, or every notice when `id` is omitted. */
export function dismissToast(id?: ToastId) {
  endWork(id);
  clearPageProblem(id);
  return toast.dismiss(id);
}

/**
 * How an Undo attempt ended. `changed` means a newer revision exists, so restoring the captured
 * state would overwrite someone else's edit; nothing is written.
 */
export type UndoOutcome = "undone" | "changed" | "refused" | "failed";

/**
 * Confirm a reversible change and run its inverse at most once from the Undo action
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
    actionToast("Undoing…").loading({ id });
    void revert()
      .catch((): UndoOutcome => "failed")
      .then((outcome) => {
        if (!current()) return void dismissToast(id);
        if (outcome === "undone") actionToast("Change undone").success({ id });
        else
          actionToast(
            outcome === "changed"
              ? "It changed again since. Nothing was undone."
              : outcome === "refused"
                ? "This change couldn’t be undone. Nothing was changed."
                : "Couldn’t confirm the undo. Check it before trying again.",
            // Sonner merges into the existing toast, so clear the spent Undo button explicitly.
          ).error({ id, action: undefined });
      });
  });
  return id;
}
