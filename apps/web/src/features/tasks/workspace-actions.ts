import { ApiClientError } from "@personal-os/api-client";
import { type TaskQueryScope, taskQueryKeys } from "@personal-os/client-features/tasks";
import type { TaskWorkspaceItem, TaskWorkspacePage } from "@personal-os/domain";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { api } from "../../api";
import { classifyMutationError } from "../../lib/feedback.js";

export type WorkspaceAction = "complete" | "reopen" | "trash" | "restore";
export const workspaceActionLabels: Record<WorkspaceAction, string> = {
  complete: "Complete",
  reopen: "Reopen",
  trash: "Move to Trash",
  restore: "Restore",
};
// Mutation variables can outlive a row. Retain only the revision and action guards.
export function batchTarget(item: TaskWorkspaceItem) {
  const { deletedAt, readOnly } = item;
  const { id } = item.record;
  return item.kind === "task"
    ? ({
        kind: "task",
        deletedAt,
        readOnly,
        record: { id, revision: item.record.revision, lifecycle: item.record.lifecycle },
      } as const)
    : ({
        kind: "reminder",
        deletedAt,
        readOnly,
        record: { id, updatedAt: item.record.updatedAt, completedAt: item.record.completedAt },
      } as const);
}
export type BatchTarget = ReturnType<typeof batchTarget>;

export const itemKey = (item: BatchTarget) => `${item.kind}:${item.record.id}`;

export function availableActions(items: BatchTarget[]): WorkspaceAction[] {
  if (!items.length || items.some((item) => item.readOnly)) return [];
  if (items.every((item) => item.deletedAt !== null)) return ["restore"];
  if (items.some((item) => item.deletedAt !== null)) return [];
  const open = (item: BatchTarget) =>
    item.kind === "task" ? item.record.lifecycle === "open" : item.record.completedAt === null;
  return [
    ...(items.every(open) ? ["complete" as const] : []),
    ...(items.every((item) => !open(item)) ? ["reopen" as const] : []),
    "trash",
  ];
}

type ActionTransport = Pick<
  typeof api,
  | "completeTask"
  | "reopenTask"
  | "trashTask"
  | "restoreTask"
  | "completeReminder"
  | "trashReminder"
  | "restoreReminder"
>;

/** Cancel pre-denial reads before removing the stale row from every cached workspace view. */
export function removeUnavailableItem(
  client: QueryClient,
  scope: TaskQueryScope,
  item: BatchTarget,
) {
  const views = { queryKey: ["tasks", "workspace", scope] };
  void client.cancelQueries(views);
  client.setQueriesData<InfiniteData<TaskWorkspacePage>>(views, (data) => {
    if (!data?.pages.some((page) => page.items.some((row) => itemKey(row) === itemKey(item))))
      return undefined;
    return {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        items: page.items.filter((row) => itemKey(row) !== itemKey(item)),
        total: Math.max(0, page.total - 1),
      })),
    };
  });
  const queryKey =
    item.kind === "task"
      ? taskQueryKeys.detail(scope, item.record.id)
      : ["reminders", "inspect", scope, item.record.id];
  client.removeQueries({ queryKey, exact: true });
}

/** Explicit, bounded, revision-guarded operations, not an atomic bulk endpoint. */
export async function runWorkspaceBatch(
  items: BatchTarget[],
  action: WorkspaceAction,
  transport: ActionTransport = api,
  guard?: { current: () => boolean; unavailable: (item: BatchTarget) => void },
) {
  if (items.length > 100 || !availableActions(items).includes(action))
    throw new Error("This action is not available for the selected items.");
  const succeeded: string[] = [];
  const failed: { key: string; message: string }[] = [];
  const unavailable: string[] = [];
  for (const item of items) {
    if (guard && !guard.current()) break;
    try {
      if (item.kind === "task") {
        const input = { expectedRevision: item.record.revision };
        if (action === "complete") await transport.completeTask(item.record.id, input);
        else if (action === "reopen") await transport.reopenTask(item.record.id, input);
        else if (action === "trash") await transport.trashTask(item.record.id, input);
        else await transport.restoreTask(item.record.id, input);
      } else {
        const { id, updatedAt } = item.record;
        if (action === "complete" || action === "reopen")
          await transport.completeReminder(id, action === "complete", updatedAt);
        else if (action === "trash") await transport.trashReminder(id, updatedAt);
        else await transport.restoreReminder(id, updatedAt);
      }
      succeeded.push(itemKey(item));
    } catch (error) {
      if (guard && !guard.current()) break;
      if (error instanceof ApiClientError) {
        // Let the session's mutation cache reject an expired login and clear private data.
        if (error.status === 401) throw error;
        if (error.status === 403 || error.status === 404) {
          unavailable.push(itemKey(item));
          guard?.unavailable(item);
          continue;
        }
      }
      failed.push({
        key: itemKey(item),
        message: classifyMutationError(error, {
          action: `${workspaceActionLabels[action].toLowerCase()} this item`,
          safeToRetry: false,
        }).message,
      });
    }
  }
  return { succeeded, failed, unavailable };
}
