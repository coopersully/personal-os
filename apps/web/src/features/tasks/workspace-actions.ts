import { ApiClientError } from "@personal-os/api-client";
import { type TaskQueryScope, taskQueryKeys } from "@personal-os/client-features/tasks";
import type { Reminder, Task, TaskWorkspaceItem, TaskWorkspacePage } from "@personal-os/domain";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { api } from "../../api";
import { classifyMutationError, type MutationFeedbackState } from "../../lib/feedback.js";

export type WorkspaceAction = "complete" | "reopen" | "trash" | "restore";
export const workspaceActionLabels: Record<WorkspaceAction, string> = {
  complete: "Complete",
  reopen: "Reopen",
  trash: "Move to Trash",
  restore: "Restore",
};
// Mutation variables can outlive a row. Retain only the revision and action guards.
export type BatchTarget = Pick<TaskWorkspaceItem, "readOnly" | "deletedAt"> &
  (
    | { kind: "task"; record: Pick<Task, "id" | "projectId" | "revision" | "lifecycle"> }
    | { kind: "reminder"; record: Pick<Reminder, "id" | "updatedAt" | "completedAt"> }
  );

export function batchTarget(item: TaskWorkspaceItem): BatchTarget {
  const { deletedAt, readOnly } = item;
  const { id } = item.record;
  return item.kind === "task"
    ? {
        kind: "task",
        deletedAt,
        readOnly,
        record: {
          id,
          projectId: item.record.projectId,
          revision: item.record.revision,
          lifecycle: item.record.lifecycle,
        },
      }
    : {
        kind: "reminder",
        deletedAt,
        readOnly,
        record: { id, updatedAt: item.record.updatedAt, completedAt: item.record.completedAt },
      };
}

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

/** A 403 or 404 may mean Project membership ended. A lost response affects only one row.
 * In both cases a fresh read must supply the next actionable revision. */
export function quarantineWorkspaceItems(
  client: QueryClient,
  scope: TaskQueryScope,
  item: BatchTarget,
  reason: "unavailable" | "uncertain",
) {
  const projectId = reason === "unavailable" && item.kind === "task" ? item.record.projectId : null;
  const keys = new Set([itemKey(item)]);
  const matches = (row: BatchTarget) =>
    keys.has(itemKey(row)) ||
    Boolean(projectId && row.kind === "task" && row.record.projectId === projectId);
  const views = { queryKey: ["tasks", "workspace", scope] };
  void client.cancelQueries(views);
  client.setQueriesData<InfiniteData<TaskWorkspacePage>>(views, (data) => {
    if (!data) return;
    const removed = new Set<string>();
    for (const page of data.pages) {
      for (const row of page.items) {
        if (matches(row)) {
          keys.add(itemKey(row));
          removed.add(itemKey(row));
        }
      }
    }
    if (!removed.size) return;
    return {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        items: page.items.filter((row) => !removed.has(itemKey(row))),
        total: Math.max(0, page.total - removed.size),
      })),
    };
  });
  if (item.kind === "task") {
    const details = taskQueryKeys.detailScope(scope);
    // An in-flight off-page detail may belong to this Project even when its ID is unknown.
    // Cancel those reads before invalidation can reuse a pre-denial response.
    if (projectId) void client.cancelQueries({ queryKey: details });
    client.removeQueries({
      queryKey: details,
      predicate: ({ queryKey, state: { data } }) =>
        keys.has(`task:${queryKey[3]}`) ||
        Boolean(
          projectId &&
            data &&
            typeof data === "object" &&
            "projectId" in data &&
            data.projectId === projectId,
        ),
    });
  } else {
    client.removeQueries({
      queryKey: ["reminders", "inspect", scope, item.record.id],
      exact: true,
    });
  }
  return { keys, matches };
}

/** Explicit, bounded, revision-guarded operations, not an atomic bulk endpoint. */
export async function runWorkspaceBatch(
  items: BatchTarget[],
  action: WorkspaceAction,
  transport: ActionTransport = api,
  guard?: {
    current: () => boolean;
    quarantine: (item: BatchTarget, reason: "unavailable" | "uncertain") => void;
  },
) {
  if (items.length > 100 || !availableActions(items).includes(action))
    throw new Error("This action is not available for the selected items.");
  const succeeded: string[] = [];
  const failed: { key: string; kind: MutationFeedbackState["kind"]; message: string }[] = [];
  const deniedProjects = new Set<string>();
  const unavailable: string[] = [];
  for (const item of items) {
    if (guard && !guard.current()) break;
    const projectId = item.kind === "task" ? item.record.projectId : null;
    if (projectId && deniedProjects.has(projectId)) {
      unavailable.push(itemKey(item));
      continue;
    }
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
          if (projectId) deniedProjects.add(projectId);
          guard?.quarantine(item, "unavailable");
          continue;
        }
      }
      const { kind, message } = classifyMutationError(error, {
        action: `${workspaceActionLabels[action].toLowerCase()} this item`,
        safeToRetry: false,
      });
      if (kind === "uncertain") guard?.quarantine(item, "uncertain");
      failed.push({ key: itemKey(item), kind, message });
    }
  }
  return { succeeded, failed, unavailable };
}

export type BatchResult = Awaited<ReturnType<typeof runWorkspaceBatch>>;

export function batchSummary({ succeeded, failed, unavailable }: BatchResult) {
  const uncertain = failed.filter(({ kind }) => kind === "uncertain").length;
  const unchanged = failed.length - uncertain;
  return [
    `${succeeded.length} updated`,
    unchanged && `${unchanged} not changed`,
    uncertain && `${uncertain} unconfirmed`,
    unavailable.length && `${unavailable.length} unavailable`,
  ]
    .filter(Boolean)
    .join(", ");
}
