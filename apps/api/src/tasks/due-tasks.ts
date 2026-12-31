import { type Database, reminders, taskLists, taskProjects } from "@personal-os/database";
import { taskWorkspaceQuerySchema } from "@personal-os/domain";
import { and, eq, isNull, sql } from "drizzle-orm";
import { receivesDueAlert } from "./sharing-access.js";
import type { createTaskWorkspaceService } from "./workspace-service.js";

/** A person's open tasks and reminders whose time came in between, as the Tasks lists show them. */
export function createDueTasks(
  workspace: Pick<ReturnType<typeof createTaskWorkspaceService>, "list">,
) {
  return async (userId: string, after: Date, until: Date) => {
    const found: { id: string; dueAt: string }[] = [];
    let cursor: string | null | undefined;
    do {
      const page = await workspace.list(
        userId,
        taskWorkspaceQuerySchema.parse({
          view: "all",
          status: "open",
          due: "dated",
          dueAfter: after.toISOString(),
          dueBefore: until.toISOString(),
          sort: "date",
          limit: 100,
          ...(cursor ? { cursor } : {}),
        }),
      );
      for (const { readOnly, record } of page.items)
        if (!readOnly && record.dueAt) found.push({ id: record.id, dueAt: record.dueAt });
      cursor = page.nextCursor;
    } while (cursor);
    return found;
  };
}

/** Whether one that was found is still open, at that time, and this person's to be told of. */
export async function stillDue(
  db: Pick<Database, "select">,
  userId: string,
  id: string,
  dueAt: string,
): Promise<boolean> {
  const [record] = await db
    .select({ id: reminders.id })
    .from(reminders)
    .leftJoin(taskLists, eq(taskLists.id, reminders.taskListId))
    .leftJoin(taskProjects, eq(taskProjects.id, reminders.taskProjectId))
    .where(
      and(
        eq(reminders.id, id),
        receivesDueAlert(userId),
        isNull(reminders.deletedAt),
        isNull(reminders.completedAt),
        sql`date_trunc('milliseconds', ${reminders.dueAt}) = ${dueAt}::timestamptz`,
        sql`(${reminders.kind} <> 'task' OR (${reminders.taskLifecycle} = 'open'
          AND ${taskLists.availability} = 'active' AND ${taskLists.deletedAt} IS NULL
          AND (${reminders.taskProjectId} IS NULL OR (${taskProjects.availability} = 'active'
            AND ${taskProjects.lifecycle} = 'open' AND ${taskProjects.deletedAt} IS NULL))))`,
      ),
    );
  return !!record;
}
