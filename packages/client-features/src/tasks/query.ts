import { ApiClientError } from "@personal-os/api-client";
import type { CompleteTaskInput, Task } from "@personal-os/domain";

/*
 * Task read and completion contract shared by the web and Expo clients (NOH-174).
 *
 * Renderer-neutral: no React or TanStack import. Each app spreads the plain query
 * options into its own `useQuery` and applies the returned cache plan with its own
 * QueryClient, so web (TanStack Query 5.83) and Expo (5.101) can differ in version.
 *
 * Server behavior this contract relies on (apps/api/src/task-service.ts `transition`,
 * route POST /v1/tasks/:id/complete):
 * - Completion is a compare-and-set on `expectedRevision`. The service rechecks the
 *   revision under a row lock, requires the Task to be `open`, increments the revision
 *   by exactly one and records one `task.completed` audit event in the same transaction.
 * - A duplicate completion (lost acknowledgement, double tap, retry) carrying the same
 *   `expectedRevision` fails with 409 `conflict` (details.currentRevision); without a
 *   revision it fails with 409 `task_lifecycle_conflict`. It never applies twice.
 * - Completing a completed or cancelled Task is 409 `task_lifecycle_conflict`.
 * - Completing a trashed, missing or another owner's Task is 404 `not_found`.
 * - Tasks have no recurrence; completion has no follow-on occurrence to replay.
 * - There is no operation receipt. A 409 cannot say whether this client's earlier
 *   request or another session completed the Task, so reconciliation rereads and reports
 *   the authoritative end state rather than claiming which writer applied it.
 */

/** Authenticated account and API server whose records a cached task read belongs to. */
export type TaskQueryScope = Readonly<{ accountId: string; origin: string }>;

/** Returns null until both the signed-in account and the server origin are known. */
export function taskQueryScope(input: {
  accountId: string | null | undefined;
  origin: string | null | undefined;
}): TaskQueryScope | null {
  if (!input.accountId || !input.origin) return null;
  return { accountId: input.accountId, origin: new URL(input.origin).origin };
}

export function sameTaskQueryScope(
  left: TaskQueryScope | null | undefined,
  right: TaskQueryScope | null | undefined,
): boolean {
  return !!left && !!right && left.accountId === right.accountId && left.origin === right.origin;
}

/**
 * Keys keep `"tasks"` first so existing `["tasks"]` prefix invalidation still reaches
 * scoped reads, and keep the kind second for callers that filter on `queryKey[1]`.
 */
export const taskQueryKeys = {
  root: ["tasks"] as const,
  details: () => ["tasks", "detail"] as const,
  detailScope: (scope: TaskQueryScope) =>
    ["tasks", "detail", { accountId: scope.accountId, origin: scope.origin }] as const,
  detail: (scope: TaskQueryScope, taskId: string) =>
    [...taskQueryKeys.detailScope(scope), taskId] as const,
};

/** True for a shared task key that belongs to `scope`; use it as a cache predicate. */
export function isTaskQueryKeyInScope(queryKey: readonly unknown[], scope: TaskQueryScope) {
  const keyScope = queryKey[2];
  return (
    queryKey[0] === "tasks" &&
    typeof keyScope === "object" &&
    keyScope !== null &&
    sameTaskQueryScope(keyScope as TaskQueryScope, scope)
  );
}

/** Raised when a response returns after its account or server stopped being current. */
export class TaskScopeChangedError extends Error {
  public constructor() {
    super("Your account changed before this task loaded.");
    this.name = "TaskScopeChangedError";
  }
}

export type TaskReadClient = { getTask(id: string): Promise<Task> };
export type TaskCompletionClient = TaskReadClient & {
  completeTask(id: string, input: CompleteTaskInput): Promise<Task>;
};

/** Detail reads always confirm with the server when a view mounts. */
export const TASK_DETAIL_STALE_TIME_MS = 0;

/**
 * Reads one Task for `scope`, refusing to resolve once `currentScope()` names another
 * account or server. The scoped key already isolates caches; the guard also keeps a
 * response from a replaced session out of the old scope's entry.
 */
export async function readTaskInScope(options: {
  client: TaskReadClient;
  currentScope: () => TaskQueryScope | null;
  scope: TaskQueryScope;
  taskId: string;
}): Promise<Task> {
  if (!sameTaskQueryScope(options.currentScope(), options.scope)) {
    throw new TaskScopeChangedError();
  }
  const task = await options.client.getTask(options.taskId);
  if (!sameTaskQueryScope(options.currentScope(), options.scope)) {
    throw new TaskScopeChangedError();
  }
  return task;
}

/**
 * Plain query options; spread into `useQuery` and add renderer-only flags locally.
 * Until the account, server and Task are known the key holds nulls and `enabled` is
 * false, so callers can always call `useQuery` and AND their own conditions in.
 */
export function taskDetailQueryOptions(options: {
  client: TaskReadClient;
  currentScope: () => TaskQueryScope | null;
  scope: TaskQueryScope | null;
  taskId: string | null | undefined;
}) {
  const { client, currentScope, scope } = options;
  const taskId = options.taskId ?? null;
  return {
    queryKey: [
      ...taskQueryKeys.details(),
      scope ? { accountId: scope.accountId, origin: scope.origin } : null,
      taskId,
    ] as const,
    queryFn: async () => {
      if (!scope || !taskId) throw new TaskScopeChangedError();
      return readTaskInScope({ client, currentScope, scope, taskId });
    },
    enabled: !!scope && !!taskId,
    staleTime: TASK_DETAIL_STALE_TIME_MS,
  };
}

/**
 * Result of a completion after any needed reconciliation.
 * - `completed`: the authoritative Task is completed. `acknowledged` came from the
 *   completion response; `reconciled` was confirmed by rereading after a lost or
 *   conflicting acknowledgement. Do not send another completion.
 * - `conflict`: the Task changed elsewhere (edited, reopened or cancelled) and is not
 *   completed. Show `task` and let the person decide again.
 * - `not_applied`: the reread shows the same open revision, so the request did not
 *   apply. Retrying with `task.revision` is safe.
 * - `missing`: the Task is trashed, deleted or no longer accessible.
 * - `unknown`: neither the completion nor the reread reached the server. Reconcile
 *   (reread) before offering another completion.
 */
export type TaskCompletionOutcome =
  | { kind: "completed"; confirmation: "acknowledged" | "reconciled"; task: Task }
  | { kind: "conflict"; task: Task }
  | { kind: "not_applied"; error: unknown; task: Task }
  | { kind: "missing"; error: unknown }
  | { kind: "unknown"; error: unknown };

type CompletionTarget = Pick<Task, "id" | "revision">;

const status = (error: unknown) => (error instanceof ApiClientError ? error.status : null);

/** Errors after which the completion may or may not have committed. */
function mayHaveApplied(error: unknown) {
  const code = status(error);
  return code === null || code === 409 || code >= 500;
}

/** Rereads the authoritative Task after an unacknowledged or conflicting completion. */
export async function reconcileTaskCompletion(
  client: TaskReadClient,
  target: CompletionTarget,
  cause: unknown,
): Promise<TaskCompletionOutcome> {
  let task: Task;
  try {
    task = await client.getTask(target.id);
  } catch (error) {
    if (status(error) === 404) return { kind: "missing", error };
    return { kind: "unknown", error };
  }
  if (task.lifecycle === "completed")
    return { kind: "completed", confirmation: "reconciled", task };
  if (task.lifecycle === "open" && task.revision === target.revision && status(cause) !== 409) {
    return { kind: "not_applied", error: cause, task };
  }
  return { kind: "conflict", task };
}

/**
 * Completes a Task at the revision the person saw. Definitive rejections that cannot
 * have applied (400, 401, 403, 422, 429) are rethrown for the caller's error feedback.
 */
export async function completeTaskCommand(
  client: TaskCompletionClient,
  target: CompletionTarget,
): Promise<TaskCompletionOutcome> {
  try {
    const task = await client.completeTask(target.id, { expectedRevision: target.revision });
    return { kind: "completed", confirmation: "acknowledged", task };
  } catch (error) {
    if (status(error) === 404) return { kind: "missing", error };
    if (!mayHaveApplied(error)) throw error;
    return reconcileTaskCompletion(client, target, error);
  }
}

export type TaskCachePlan = {
  /** Authoritative record to write at its scoped detail key. */
  set: { queryKey: readonly unknown[]; task: Task } | null;
  /** Scoped detail entries to drop because the record is gone. */
  remove: readonly (readonly unknown[])[];
  /** Prefixes to invalidate: lists, workspace views and counts under `["tasks"]`. */
  invalidate: readonly (readonly unknown[])[];
};

/**
 * Cache changes after a completion outcome. Callers add their own projections, such as
 * Today task cards, to `invalidate` and apply the plan with their QueryClient.
 */
export function taskCompletionCachePlan(
  scope: TaskQueryScope,
  taskId: string,
  outcome: TaskCompletionOutcome,
): TaskCachePlan {
  const detail = taskQueryKeys.detail(scope, taskId);
  if (outcome.kind === "missing") {
    return { set: null, remove: [detail], invalidate: [taskQueryKeys.root] };
  }
  if (outcome.kind === "unknown") {
    return { set: null, remove: [], invalidate: [detail, taskQueryKeys.root] };
  }
  return {
    set: { queryKey: detail, task: outcome.task },
    remove: [],
    invalidate: [taskQueryKeys.root],
  };
}
