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
import { receivesDueAlert } from "./task-sharing-access.js";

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
  if (mode === "reserve") {
    // Follow the acceptance path's task-before-proposal order. A competing decline may
    // commit while we wait, so read eligibility again in a new statement under both locks.
    const locked = await reader
      .select({ id: reminders.id })
      .from(reminders)
      .where(and(inArray(reminders.id, ids), eq(reminders.kind, "task"), receivesDueAlert(userId)))
      .orderBy(reminders.id)
      .for("update");
    if (!locked.length) return [];
    await reader
      .select({ id: proposals.id })
      .from(proposals)
      .where(
        and(
          eq(proposals.userId, userId),
          eq(proposals.workspace, "tasks"),
          inArray(
            proposals.sourceId,
            locked.map((task) => task.id),
          ),
        ),
      )
      .orderBy(proposals.id)
      .for("update");
  }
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
  const rows = await reader
    .select({
      id: reminders.id,
      taskRevision: reminders.taskRevision,
      title: reminders.title,
      assigneeUserId: reminders.assigneeUserId,
      priority: reminders.priority,
      dueAt: reminders.dueAt,
      estimateMinutes: reminders.estimateMinutes,
    })
    .from(reminders)
    .innerJoin(users, eq(users.id, userId))
    .innerJoin(taskLists, eq(taskLists.id, reminders.taskListId))
    .leftJoin(taskProjects, eq(taskProjects.id, reminders.taskProjectId))
    .where(
      and(
        inArray(reminders.id, ids),
        // Personal tasks and current shared assignments follow the same audience as due alerts.
        receivesDueAlert(userId),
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
