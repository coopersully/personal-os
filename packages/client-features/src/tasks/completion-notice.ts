import { staleTaskDestinationRecovery, type TaskDestinationOrigin } from "./destination.js";
import type { TaskCompletionOutcome } from "./query.js";

/**
 * Task completion feedback copy (NOH-148). One mapping from a completion outcome to the single
 * Sonner toast both apps show, so web and Expo say the same thing. Renderer-neutral: callers
 * turn a notice into a `toast.success`/`toast.error` call and wire each action to their own
 * handler. Titles carry no terminal punctuation unless `sentence` is set, matching each host's
 * toast convention (web toasts end in a period; Expo action titles do not).
 */

/** The shared outcome, a definitive rejection, or a result that arrived for a replaced account. */
export type TaskCompletionResult =
  | TaskCompletionOutcome
  | { kind: "rejected"; error: unknown }
  | { kind: "abandoned" };

export type TaskCompletionNoticeAction =
  /** Reopen the exact revision this client completed. Expo offers it for ten seconds. */
  | { kind: "undo"; label: "Undo" }
  /** The write did not apply; completing again at the reread revision is safe. */
  | { kind: "retry"; label: "Retry" }
  /** The result is unknown; the next attempt rereads before writing. */
  | { kind: "check-again"; label: "Check again" };

export type TaskCompletionNotice =
  | { tone: "dismiss" }
  | {
      tone: "success" | "error";
      title: string;
      description?: string;
      action?: TaskCompletionNoticeAction;
      /** The toast should stay until dismissed: the person has something to decide. */
      persistent: boolean;
    };

export type TaskCompletionNoticeOptions = {
  /** The completed Task's id, for the stale-record notice. */
  taskId: string;
  /** Where the completion was started; the stale notice is the destination's notice. */
  origin: TaskDestinationOrigin;
  /** Offer Undo on an acknowledged completion (Expo's ten-second Undo rule). */
  offerUndo?: boolean;
  /** End shared titles with a period (web toast convention). */
  sentence?: boolean;
  /** Host wording for a definitive rejection, from its own error classifier. */
  rejection: (error: unknown) => { title: string; description?: string };
};

/** The loading title; a remembered unknown result rereads instead of writing again. */
export function taskCompletionLoadingTitle(rechecking: boolean) {
  return rechecking ? "Checking this task…" : "Completing task…";
}

export function taskCompletionNotice(
  result: TaskCompletionResult,
  options: TaskCompletionNoticeOptions,
): TaskCompletionNotice {
  const title = (text: string) => (options.sentence ? `${text}.` : text);
  switch (result.kind) {
    case "completed":
      // A reread cannot say which session applied the completion, so only this client's
      // acknowledged write offers Undo.
      if (result.confirmation === "reconciled")
        return {
          tone: "success",
          title: title("Task completed"),
          description: "Confirmed after reconnecting.",
          persistent: false,
        };
      return {
        tone: "success",
        title: title("Task completed"),
        ...(options.offerUndo ? { action: { kind: "undo", label: "Undo" } as const } : {}),
        persistent: false,
      };
    case "conflict":
      return {
        tone: "error",
        title: title("This task changed elsewhere"),
        description:
          result.task.lifecycle === "open"
            ? "It was edited somewhere else. Review the current version before completing it."
            : `It is already ${result.task.lifecycle}.`,
        persistent: true,
      };
    case "not_applied":
      return {
        tone: "error",
        title: title("Couldn’t complete this task"),
        description: "Nothing changed. Try again.",
        action: { kind: "retry", label: "Retry" },
        persistent: true,
      };
    case "missing":
      return {
        tone: "error",
        title:
          staleTaskDestinationRecovery(
            { kind: "task", id: options.taskId, origin: options.origin },
            404,
          )?.notice ?? "This task is no longer available.",
        persistent: true,
      };
    case "unknown":
      return {
        tone: "error",
        title: title("Couldn’t confirm this completion"),
        description: "Check again before trying another action.",
        action: { kind: "check-again", label: "Check again" },
        persistent: true,
      };
    case "rejected":
      return { tone: "error", ...options.rejection(result.error), persistent: true };
    default:
      return { tone: "dismiss" };
  }
}
