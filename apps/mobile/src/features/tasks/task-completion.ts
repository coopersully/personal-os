import {
  completeTaskCommand,
  reconcileTaskCompletion,
  sameTaskQueryScope,
  staleTaskDestinationRecovery,
  type TaskCompletionOutcome,
  type TaskDestinationOrigin,
  type TaskQueryScope,
  taskCompletionCachePlan,
  taskQueryKeys,
} from "@personal-os/client-features/tasks";
import type { Task } from "@personal-os/domain";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner-native";
import { refreshDueAlerts } from "../notifications/events";
import { errorMessage, useTaskApi } from "./data";
import { applyTaskCachePlan, useDiscardReplacedTaskScope, useTaskQueryScope } from "./task-query";

/** The shared outcome, a definitive rejection, or a result that arrived for a replaced account. */
export type TaskCompletionResult =
  | TaskCompletionOutcome
  | { kind: "rejected"; error: unknown }
  | { kind: "abandoned" };

type Target = Pick<Task, "id" | "revision">;

/** Undo stays available for ten seconds, per the Expo feedback rules. */
export const TASK_COMPLETION_UNDO_MS = 10_000;

/** Today's task projections for one account; counts live under the shared `["tasks"]` root. */
const todayKeys = (accountId: string) => [
  ["today", accountId, "tasks"],
  ["today", accountId, "overdue"],
  ["today", accountId, "brief"],
];

async function refreshProjections(client: QueryClient, scope: TaskQueryScope) {
  refreshDueAlerts();
  await Promise.all(
    todayKeys(scope.accountId).map((queryKey) => client.invalidateQueries({ queryKey })),
  );
}

/**
 * Completes a Task through the shared contract (completeTaskCommand + taskCompletionCachePlan)
 * with one Sonner toast from loading to the reconciled outcome. A completion whose result is
 * unknown is remembered, and the next attempt for that Task rereads before writing again.
 */
export function useTaskCompletion({ origin }: { origin: TaskDestinationOrigin }) {
  const api = useTaskApi();
  const client = useQueryClient();
  const { scope, currentScope } = useTaskQueryScope();
  useDiscardReplacedTaskScope(scope);
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const unresolved = useRef(new Map<string, { target: Target; cause: unknown }>());

  const live = (started: TaskQueryScope) => sameTaskQueryScope(currentScope(), started);

  async function undo(started: TaskQueryScope, task: Task) {
    if (!live(started)) return;
    const id = toast.loading("Reopening task…");
    try {
      const reopened = await api.reopenTask(task.id, { expectedRevision: task.revision });
      if (!live(started)) return void toast.dismiss(id);
      await applyTaskCachePlan(client, {
        set: { queryKey: taskQueryKeys.detail(started, task.id), task: reopened },
        remove: [],
        invalidate: [taskQueryKeys.root],
      });
      toast.success("Task reopened", { id });
    } catch (error) {
      if (!live(started)) return void toast.dismiss(id);
      toast.error("Couldn’t reopen this task", { id, description: errorMessage(error) });
    } finally {
      if (live(started)) await refreshProjections(client, started);
    }
  }

  async function complete(target: Target): Promise<TaskCompletionResult | null> {
    const started = scope;
    if (!started || lock.current) return null;
    lock.current = true;
    setPending(true);
    const prior = unresolved.current.get(target.id);
    const id = toast.loading(prior ? "Checking this task…" : "Completing task…");
    let result: TaskCompletionResult;
    try {
      result = prior
        ? await reconcileTaskCompletion(api, prior.target, prior.cause)
        : await completeTaskCommand(api, target);
    } catch (error) {
      result = { kind: "rejected", error };
    }
    try {
      // A response for a replaced account never reaches the next account's cache or toasts.
      if (!live(started)) {
        toast.dismiss(id);
        return { kind: "abandoned" };
      }
      if (result.kind === "unknown")
        unresolved.current.set(target.id, { target: prior?.target ?? target, cause: result.error });
      else unresolved.current.delete(target.id);
      if (result.kind !== "rejected")
        await applyTaskCachePlan(client, taskCompletionCachePlan(started, target.id, result));
      await refreshProjections(client, started);
      present(result, id, started, target);
      return result;
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  function present(
    result: TaskCompletionResult,
    id: string | number,
    started: TaskQueryScope,
    target: Target,
  ) {
    switch (result.kind) {
      case "completed": {
        // A reread cannot say which session applied the completion, so only this client's
        // acknowledged write offers Undo. Undo reopens that exact revision; a newer change
        // makes the reopen a conflict instead of overwriting it.
        if (result.confirmation === "reconciled") {
          toast.success("Task completed", { id, description: "Confirmed after reconnecting." });
          return;
        }
        let used = false;
        toast.success("Task completed", {
          id,
          duration: TASK_COMPLETION_UNDO_MS,
          action: {
            label: "Undo",
            onClick: () => {
              if (used) return;
              used = true;
              void undo(started, result.task);
            },
          },
        });
        return;
      }
      case "conflict":
        toast.error("This task changed elsewhere", {
          id,
          description:
            result.task.lifecycle === "open"
              ? "It was edited on another device. Review the current version before completing it."
              : `It is already ${result.task.lifecycle}.`,
        });
        return;
      case "not_applied":
        toast.error("Couldn’t complete this task", {
          id,
          description: "Nothing changed. Try again.",
          action: { label: "Retry", onClick: () => void complete(result.task) },
        });
        return;
      case "missing":
        toast.error(
          staleTaskDestinationRecovery({ kind: "task", id: target.id, origin }, 404)?.notice ??
            "This task is no longer available.",
          { id },
        );
        return;
      case "unknown":
        toast.error("Couldn’t confirm this completion", {
          id,
          description: "Check again before trying another action.",
          action: { label: "Check again", onClick: () => void complete(target) },
        });
        return;
      case "rejected":
        toast.error("Couldn’t complete this task", { id, description: errorMessage(result.error) });
        return;
      default:
        toast.dismiss(id);
    }
  }

  return { complete, pending };
}
