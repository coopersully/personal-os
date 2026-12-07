import {
  completeTaskCommand,
  reconcileTaskCompletion,
  sameTaskQueryScope,
  type TaskCachePlan,
  type TaskCompletionResult,
  type TaskDestinationOrigin,
  type TaskQueryScope,
  taskCompletionCachePlan,
  taskCompletionLoadingTitle,
  taskCompletionNotice,
  taskQueryKeys,
} from "@personal-os/client-features/tasks";
import type { Task } from "@personal-os/domain";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner-native";
import { refreshDueAlerts } from "../notifications/events";
import { errorMessage, refreshTaskReads, useTaskApi } from "./data";
import { applyTaskCachePlan, useDiscardReplacedTaskScope, useTaskQueryScope } from "./task-query";

/**
 * Applies a shared cache plan; the task root is reread the way every other Tasks action
 * rereads it, so a slow navigation count never holds the completion toast open.
 */
async function applyCompletionPlan(client: QueryClient, plan: TaskCachePlan) {
  const isRoot = (key: readonly unknown[]) => key.length === 1 && key[0] === taskQueryKeys.root[0];
  const root = plan.invalidate.some(isRoot);
  await applyTaskCachePlan(client, {
    ...plan,
    invalidate: plan.invalidate.filter((key) => !isRoot(key)),
  });
  if (root) await refreshTaskReads(client);
}

export type { TaskCompletionResult };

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
 * with one Sonner toast from loading (or the row's own animation) to the outcome. A completion whose result is
 * unknown is remembered, and the next attempt for that Task rereads before writing again.
 */
export function useTaskCompletion({
  origin,
  animated = false,
}: {
  origin: TaskDestinationOrigin;
  /** The row animates its own check, so a first attempt shows no loading toast. */
  animated?: boolean;
}) {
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
      await applyCompletionPlan(client, {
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
    // On an animated row the check and haptic are the pending feedback, so a first attempt there
    // gets one result toast; a retry of an unknown result (which rereads first) always shows one.
    const id = animated && !prior ? undefined : toast.loading(taskCompletionLoadingTitle(!!prior));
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
        if (id !== undefined) toast.dismiss(id);
        return { kind: "abandoned" };
      }
      if (result.kind === "unknown")
        unresolved.current.set(target.id, { target: prior?.target ?? target, cause: result.error });
      else unresolved.current.delete(target.id);
      if (result.kind !== "rejected")
        await applyCompletionPlan(client, taskCompletionCachePlan(started, target.id, result));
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
    id: string | number | undefined,
    started: TaskQueryScope,
    target: Target,
  ) {
    const notice = taskCompletionNotice(result, {
      taskId: target.id,
      origin,
      offerUndo: true,
      rejection: (error) => ({
        title: "Couldn’t complete this task",
        description: errorMessage(error),
      }),
    });
    if (notice.tone === "dismiss") return void (id !== undefined && toast.dismiss(id));
    let used = false;
    const run = () => {
      if (notice.action?.kind === "undo" && result.kind === "completed") {
        // Undo reopens that exact revision; a newer change makes the reopen a conflict.
        if (used) return;
        used = true;
        void undo(started, result.task);
      } else if (notice.action?.kind === "retry" && result.kind === "not_applied")
        void complete(result.task);
      else void complete(target);
    };
    toast[notice.tone](notice.title, {
      ...(id !== undefined ? { id } : {}),
      ...(notice.description ? { description: notice.description } : {}),
      ...(notice.action?.kind === "undo" ? { duration: TASK_COMPLETION_UNDO_MS } : {}),
      ...(notice.action ? { action: { label: notice.action.label, onClick: run } } : {}),
    });
  }

  return { complete, pending };
}
