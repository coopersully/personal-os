import {
  type Database,
  workspaceScheduleProposals as proposals,
  reminders,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import type { WeekTaskPicks } from "@personal-os/domain";
import { and, eq, inArray, isNull, notExists, or, sql } from "drizzle-orm";

type Reader = Pick<Database, "select">;

/** C8 supplies a revision for the whole prerequisite set, including the empty set. */
export type TaskReadiness = (
  reader: Reader,
  userId: string,
  taskIds: readonly string[],
  /** In reserve mode lock prerequisite revisions against changes until this transaction ends. */
  mode: "read" | "reserve",
) => Promise<ReadonlyMap<string, { state: "ready" | "blocked" | "unknown"; revision: number }>>;

/** The same eligibility gates apply when picks are saved and when Calendar asks for them. */
export async function eligibleWeekTasks(
  reader: Reader,
  userId: string,
  weekOf: string,
  ids: string[],
  readiness?: TaskReadiness,
  mode: "read" | "reserve" = "read",
) {
  if (!ids.length) return [];
  // Scope a declined proposal to its source revision and the person's seven local dates.
  const localDate = sql`((${proposals.proposal}->>'scheduledAt')::timestamptz AT TIME ZONE ${users.planningTimezone})::date`;
  const declined = reader
    .select({ id: proposals.id })
    .from(proposals)
    .where(
      and(
        eq(proposals.userId, userId),
        eq(proposals.workspace, "tasks"),
        eq(proposals.sourceId, reminders.id),
        eq(proposals.status, "declined"),
        sql`${proposals.proposal}->>'expectedSourceRevision' = ${reminders.taskRevision}::text`,
        sql`${localDate} BETWEEN ${weekOf}::date AND ${weekOf}::date + 6`,
      ),
    );
  const eligible = reader
    .select({
      id: reminders.id,
      taskRevision: reminders.taskRevision,
      title: reminders.title,
      priority: reminders.priority,
      dueAt: reminders.dueAt,
      estimateMinutes: reminders.estimateMinutes,
    })
    .from(reminders)
    .innerJoin(users, eq(users.id, reminders.userId))
    .innerJoin(taskLists, eq(taskLists.id, reminders.taskListId))
    .leftJoin(taskProjects, eq(taskProjects.id, reminders.taskProjectId))
    .where(
      and(
        inArray(reminders.id, ids),
        // Weekly planning is owner-scoped. An owner cannot plan someone else's assignment.
        eq(reminders.userId, userId),
        or(isNull(reminders.assigneeUserId), eq(reminders.assigneeUserId, userId)),
        eq(reminders.kind, "task"),
        eq(reminders.taskLifecycle, "open"),
        isNull(reminders.deletedAt),
        isNull(reminders.scheduledAt),
        eq(taskLists.availability, "active"),
        isNull(taskLists.deletedAt),
        or(
          isNull(reminders.taskProjectId),
          and(
            eq(taskProjects.availability, "active"),
            eq(taskProjects.lifecycle, "open"),
            isNull(taskProjects.deletedAt),
          ),
        ),
        notExists(declined),
      ),
    );
  const rows = await (mode === "reserve" ? eligible.for("update", { of: reminders }) : eligible);
  if (!rows.length) return [];
  const dependencies = await readiness?.(
    reader,
    userId,
    rows.map((row) => row.id),
    mode,
  );
  return rows.flatMap((row) => {
    const check = dependencies?.get(row.id);
    if (row.taskRevision === null || (readiness && check?.state !== "ready")) return [];
    // Legacy personal picks remain visible for manual planning until C8 is wired.
    return [{ ...row, taskRevision: row.taskRevision, readinessRevision: check?.revision ?? null }];
  });
}

export type PickPreview = Pick<WeekTaskPicks, "weekOf" | "pickId" | "pickRevision"> &
  Pick<WeekTaskPicks["picks"][number], "taskId" | "taskRevision" | "readinessRevision">;
