import { readInScope } from "@personal-os/client-features/query";
import {
  completeTaskCommand,
  reconcileTaskCompletion,
  type TaskCompletionResult,
  type TaskDestinationOrigin,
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
import { applyTaskCachePlan, useDiscardReplacedTaskScope, useTaskQueryScope } from "./task-query";

export type { TaskCompletionResult };

type Target = Pick<Task, "id" | "revision">;
type CompletionTransport = Pick<typeof api, "completeTask" | "getTask"> &
  Partial<Pick<typeof api, "reopenTask">>;

const persistent = { duration: Number.POSITIVE_INFINITY };
/** How long a reopen's Undo stays offered (the ten-second Undo rule). */
const reopenUndoDuration = 10_000;

/**
 * Completes a Task through the shared contract (completeTaskCommand + taskCompletionCachePlan)
 * with one Sonner toast from loading to the reconciled outcome. A completion whose result is
 * unknown is remembered, and the next attempt for that Task rereads before writing again.
 */
export function useTaskCompletion({
  offerUndo = false,
  origin = { view: "today" },
  transport = api,
}: {
  /**
   * Offer Undo on this client's acknowledged completion. Undo reopens the exact revision the
   * completion returned, so an edit made elsewhere in between is never overwritten.
   */
  offerUndo?: boolean;
  /** Where the completion started; a stale record's notice names that destination. */
  origin?: TaskDestinationOrigin;
  transport?: CompletionTransport;
} = {}) {
  const queryClient = useQueryClient();
  const { scope, currentScope, isCurrent } = useTaskQueryScope();
  useDiscardReplacedTaskScope(scope);
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const unresolved = useRef(new Map<string, { target: Target; cause: unknown }>());

  async function complete(target: Target): Promise<TaskCompletionResult | null> {
    const started = scope;
    if (!started || !isCurrent() || lock.current) return null;
    lock.current = true;
    setPending(true);
    const prior = unresolved.current.get(target.id);
    const id = toast.loading(taskCompletionLoadingTitle(!!prior));
    let result: TaskCompletionResult;
    try {
      const guarded = {
        completeTask: transport.completeTask,
        getTask: (taskId: string) =>
          readInScope({ scope: started, currentScope, read: () => transport.getTask(taskId) }),
      };
      result = prior
        ? await reconcileTaskCompletion(guarded, prior.target, prior.cause)
        : await completeTaskCommand(guarded, target);
    } catch (error) {
      result = { kind: "rejected", error };
    }
    try {
      // A response for a replaced account never reaches the next account's cache or toasts.
      if (!isCurrent()) {
        toast.dismiss(id);
        return { kind: "abandoned" };
      }
      if (result.kind === "unknown")
        unresolved.current.set(target.id, { target: prior?.target ?? target, cause: result.error });
      else unresolved.current.delete(target.id);
      if (result.kind !== "rejected")
        await applyTaskCachePlan(queryClient, taskCompletionCachePlan(started, target.id, result), {
          scope: started,
          currentScope,
        });
      // Today's glance, agenda and task lists all read from these material queries.
      if (isCurrent()) await invalidateMaterial(queryClient);
      if (!isCurrent()) {
        toast.dismiss(id);
        return { kind: "abandoned" };
      }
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
      offerUndo: offerUndo && transport.reopenTask !== undefined,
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
                action.kind === "undo" && result.kind === "completed"
                  ? void reopen(result.task)
                  : void complete(
                      action.kind === "retry" && result.kind === "not_applied"
                        ? result.task
                        : target,
                    ),
            },
          }
        : {}),
    });
  }

  /**
   * Reopens the exact revision a completion returned (or a freshly read one), so an edit made
   * elsewhere in between is never overwritten. A result for a replaced account is dropped. With
   * `offerUndo`, the result offers a ten-second Undo that completes the revision the reopen
   * returned. A completion's own Undo calls reopen without it, so the chain is bounded at two
   * steps: reopen, Undo (complete), Undo (reopen), and nothing further.
   */
  async function reopen(
    completed: Target,
    { offerUndo: undoReopen = false }: { offerUndo?: boolean } = {},
  ): Promise<boolean> {
    const started = scope;
    const reopenTask = transport.reopenTask;
    if (!started || !isCurrent() || !reopenTask || lock.current) return false;
    lock.current = true;
    setPending(true);
    const id = toast.loading("Reopening task…");
    try {
      let failure: unknown = null;
      let reopened: Target | null = null;
      try {
        reopened = await reopenTask(completed.id, { expectedRevision: completed.revision });
      } catch (error) {
        failure = error ?? new Error("Reopen failed");
      }
      if (!isCurrent()) {
        toast.dismiss(id);
        return false;
      }
      if (failure) {
        toast.error(
          classifyMutationError(failure, { action: "reopen this task", safeToRetry: false })
            .message,
          { id, ...persistent },
        );
        return false;
      }
      // Material invalidation includes every ["tasks"] read as well as Today's glance.
      await invalidateMaterial(queryClient);
      if (!isCurrent()) {
        toast.dismiss(id);
        return false;
      }
      const undoTarget = undoReopen ? reopened : null;
      toast.success("Task reopened.", {
        id,
        ...(undoTarget
          ? {
              duration: reopenUndoDuration,
              action: { label: "Undo", onClick: () => void complete(undoTarget) },
            }
          : {}),
      });
      return true;
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return { complete, pending, reopen, isCurrent };
}
