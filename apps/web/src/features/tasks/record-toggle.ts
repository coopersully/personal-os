import { useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../api";
import { classifyMutationError } from "../../lib/feedback.js";
import { useReminderCompletion } from "../reminders/reminder-completion";
import { useTaskCompletion } from "./task-completion";

export type RecordToggle = { kind: "task" | "reminder"; recordId: string; done: boolean };

/**
 * Checks or unchecks a Task or Reminder in place from a surface that only knows its id (Today's
 * glance rows). Tasks go through the shared completion contract with Undo on an acknowledged
 * completion or reopen; reminders go through the Reminders completion hook. Each write reads the current
 * revision first, so it never overwrites an edit made elsewhere. Resolves whether it applied.
 */
export function useTaskOrReminderToggle() {
  const completion = useTaskCompletion({ offerUndo: true });
  const reminders = useReminderCompletion();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);

  async function readTask(recordId: string) {
    try {
      return await api.getTask(recordId);
    } catch (error) {
      if (!completion.isCurrent()) return null;
      toast.error(
        classifyMutationError(error, { action: "load this task", safeToRetry: true }).message,
      );
      return null;
    }
  }

  async function toggle({ kind, recordId, done }: RecordToggle): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      if (kind === "reminder") return await reminders.setCompleted(recordId, done);
      if (!completion.isCurrent()) return false;
      const task = await readTask(recordId);
      if (!task || !completion.isCurrent()) return false;
      // Unchecking offers a ten-second Undo that completes the revision the reopen returned.
      if (!done) return await completion.reopen(task, { offerUndo: true });
      const result = await completion.complete(task);
      return result?.kind === "completed";
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return { pending: busy || completion.pending || reminders.pending, toggle };
}
