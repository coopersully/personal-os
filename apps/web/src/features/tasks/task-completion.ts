import {
  completeTaskCommand,
  reconcileTaskCompletion,
  sameTaskQueryScope,
  type TaskCompletionResult,
  type TaskDestinationOrigin,
  type TaskQueryScope,
  taskCompletionCachePlan,
  taskCompletionLoadingTitle,
  taskCompletionNotice,
} from "@personal-os/client-features/tasks";
import type { Task } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../api";
import { classifyMutationError } from "../../lib/feedback.js";
import { invalidateMaterial } from "../../lib/material-queries.js";
import { recordTaskMotion } from "./task-motion";
import { applyTaskCachePlan, useDiscardReplacedTaskScope, useTaskQueryScope } from "./task-query";

export type { TaskCompletionResult };

type Target = Pick<Task, "id" | "revision">;
type CompletionTransport = Pick<typeof api, "completeTask" | "getTask">;

const persistent = { duration: Number.POSITIVE_INFINITY };

/**
 * Completes a Task through the shared contract (completeTaskCommand + taskCompletionCachePlan)
 * with one Sonner toast from loading to the reconciled outcome. A completion whose result is
 * unknown is remembered, and the next attempt for that Task rereads before writing again.
 */
export function useTaskCompletion({
  origin = { view: "today" },
  transport = api,
}: {
  /** Where the completion started; a stale record's notice names that destination. */
  origin?: TaskDestinationOrigin;
  transport?: CompletionTransport;
} = {}) {
  const queryClient = useQueryClient();
  const { scope, currentScope } = useTaskQueryScope();
  useDiscardReplacedTaskScope(scope);
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const unresolved = useRef(new Map<string, { target: Target; cause: unknown }>());
  const live = (started: TaskQueryScope) => sameTaskQueryScope(currentScope(), started);

  async function complete(target: Target): Promise<TaskCompletionResult | null> {
    const started = scope;
    if (!started || lock.current) return null;
    lock.current = true;
    setPending(true);
    const prior = unresolved.current.get(target.id);
    const id = toast.loading(taskCompletionLoadingTitle(!!prior));
    let result: TaskCompletionResult;
    try {
      result = prior
        ? await reconcileTaskCompletion(transport, prior.target, prior.cause)
        : await completeTaskCommand(transport, target);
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
      if (result.kind === "completed")
        recordTaskMotion(queryClient, `task:${target.id}`, "complete");
      if (result.kind !== "rejected")
        await applyTaskCachePlan(queryClient, taskCompletionCachePlan(started, target.id, result));
      // Today's brief, agenda and commitment counts all read from these material queries.
      await invalidateMaterial(queryClient);
      present(result, id, target);
      return result;
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  function present(result: TaskCompletionResult, id: string | number, target: Target) {
    const notice = taskCompletionNotice(result, {
      taskId: target.id,
      origin,
      sentence: true,
      rejection: (error) => ({
        title: classifyMutationError(error, { action: "complete this task", safeToRetry: false })
          .message,
      }),
    });
    if (notice.tone === "dismiss") return void toast.dismiss(id);
    const action = notice.action;
    toast[notice.tone](notice.title, {
      id,
      ...(notice.persistent ? persistent : {}),
      ...(notice.description ? { description: notice.description } : {}),
      ...(action
        ? {
            action: {
              label: action.label,
              onClick: () =>
                void complete(
                  action.kind === "retry" && result.kind === "not_applied" ? result.task : target,
                ),
            },
          }
        : {}),
    });
  }

  return { complete, pending };
}
