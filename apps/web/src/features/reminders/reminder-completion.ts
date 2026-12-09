import { sameTaskQueryScope, type TaskQueryScope } from "@personal-os/client-features/tasks";
import type { Reminder } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../api";
import { classifyMutationError } from "../../lib/feedback.js";
import { invalidateMaterial } from "../../lib/material-queries.js";
import { useTaskQueryScope } from "../tasks/task-query";

type ReminderCompletionTransport = Pick<typeof api, "completeReminder" | "getReminder">;

/**
 * Completes or reopens a Reminder through its own API with one Sonner toast from loading to the
 * confirmed result. Every write carries the reminder's `updatedAt`, so an edit made elsewhere is
 * never overwritten: a fresh read guards the first write, and Undo guards with the `updatedAt`
 * that write returned. A result for a replaced account never reaches the next account's toasts.
 */
export function useReminderCompletion({
  transport = api,
}: {
  transport?: ReminderCompletionTransport;
} = {}) {
  const queryClient = useQueryClient();
  const { scope, currentScope } = useTaskQueryScope();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const live = (started: TaskQueryScope) => sameTaskQueryScope(currentScope(), started);

  /**
   * Sets a reminder's completion. With `expectedUpdatedAt` (Undo) the write guards on that exact
   * version; without it the reminder is read first. Resolves whether the change was confirmed.
   */
  async function setCompleted(
    recordId: string,
    done: boolean,
    {
      expectedUpdatedAt,
      offerUndo = true,
    }: { expectedUpdatedAt?: string; offerUndo?: boolean } = {},
  ): Promise<boolean> {
    const started = scope;
    if (!started || lock.current) return false;
    lock.current = true;
    setPending(true);
    const id = toast.loading(done ? "Completing reminder…" : "Reopening reminder…");
    try {
      let saved: Reminder;
      try {
        const expected = expectedUpdatedAt ?? (await transport.getReminder(recordId)).updatedAt;
        if (!live(started)) {
          toast.dismiss(id);
          return false;
        }
        saved = await transport.completeReminder(recordId, done, expected);
      } catch (error) {
        if (!live(started)) {
          toast.dismiss(id);
          return false;
        }
        toast.error(
          classifyMutationError(error, {
            action: done ? "complete this reminder" : "reopen this reminder",
            safeToRetry: false,
          }).message,
          { id },
        );
        return false;
      }
      if (!live(started)) {
        toast.dismiss(id);
        return false;
      }
      await invalidateMaterial(queryClient);
      toast.success(done ? "Reminder completed." : "Reminder reopened.", {
        id,
        ...(offerUndo
          ? {
              action: {
                label: "Undo",
                onClick: () =>
                  void setCompleted(recordId, !done, {
                    expectedUpdatedAt: saved.updatedAt,
                    offerUndo: false,
                  }),
              },
            }
          : {}),
      });
      return true;
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return { pending, setCompleted };
}
