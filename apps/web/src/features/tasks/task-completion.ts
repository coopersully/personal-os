import {
  completeTaskCommand,
  reconcileTaskCompletion,
  sameTaskQueryScope,
  staleTaskDestinationRecovery,
  type TaskCompletionOutcome,
  type TaskQueryScope,
  taskCompletionCachePlan,
} from "@personal-os/client-features/tasks";
import type { Task } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../api";
import { classifyMutationError } from "../../lib/feedback.js";
import { invalidateMaterial } from "../../lib/material-queries.js";
import { applyTaskCachePlan, useDiscardReplacedTaskScope, useTaskQueryScope } from "./task-query";

/** The shared outcome, a definitive rejection, or a result that arrived for a replaced account. */
export type TaskCompletionResult =
  | TaskCompletionOutcome
  | { kind: "rejected"; error: unknown }
  | { kind: "abandoned" };

type Target = Pick<Task, "id" | "revision">;
type CompletionTransport = Pick<typeof api, "completeTask" | "getTask">;

const persistent = { duration: Number.POSITIVE_INFINITY };

/**
 * Completes a Task through the shared contract (completeTaskCommand + taskCompletionCachePlan)
 * with one Sonner toast from loading to the reconciled outcome. A completion whose result is
 * unknown is remembered, and the next attempt for that Task rereads before writing again.
 */
export function useTaskCompletion(transport: CompletionTransport = api) {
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
    const id = toast.loading(prior ? "Checking this task…" : "Completing task…");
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
    switch (result.kind) {
      case "completed":
        toast.success("Task completed.", {
          id,
          ...(result.confirmation === "reconciled"
            ? { description: "Confirmed after reconnecting." }
            : {}),
        });
        return;
      case "conflict":
        toast.error("This task changed elsewhere.", {
          id,
          ...persistent,
          description:
            result.task.lifecycle === "open"
              ? "It was edited somewhere else. Review the current version before completing it."
              : `It is already ${result.task.lifecycle}.`,
        });
        return;
      case "not_applied":
        toast.error("Couldn’t complete this task.", {
          id,
          ...persistent,
          description: "Nothing changed. Try again.",
          action: { label: "Retry", onClick: () => void complete(result.task) },
        });
        return;
      case "missing":
        toast.error(
          staleTaskDestinationRecovery(
            { kind: "task", id: target.id, origin: { view: "today" } },
            404,
          )?.notice ?? "This task is no longer available.",
          { id, ...persistent },
        );
        return;
      case "unknown":
        toast.error("Couldn’t confirm this completion.", {
          id,
          ...persistent,
          description: "Check again before trying another action.",
          action: { label: "Check again", onClick: () => void complete(target) },
        });
        return;
      case "rejected":
        toast.error(
          classifyMutationError(result.error, { action: "complete this task", safeToRetry: false })
            .message,
          { id, ...persistent },
        );
        return;
      default:
        toast.dismiss(id);
    }
  }

  return { complete, pending };
}
