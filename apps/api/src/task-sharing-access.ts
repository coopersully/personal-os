import { type Database, projectMembers, reminders, taskProjects } from "@personal-os/database";
import { and, eq, isNull, type SQL, sql } from "drizzle-orm";

type Reader = Pick<Database, "select">;

/**
 * The owner of a Project that `userId` belongs to as an active member, or null. This is the one
 * place a person reaches into another account's Tasks; every shared read and write starts here.
 */
export async function sharedProjectOwner(
  db: Reader,
  projectId: string,
  userId: string,
  lock?: "share",
): Promise<string | null> {
  const query = db
    .select({ ownerUserId: projectMembers.ownerUserId })
    .from(projectMembers)
    .innerJoin(
      taskProjects,
      and(
        eq(taskProjects.id, projectMembers.projectId),
        eq(taskProjects.userId, projectMembers.ownerUserId),
      ),
    )
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.memberUserId, userId),
        eq(projectMembers.state, "active"),
        isNull(taskProjects.deletedAt),
      ),
    )
    .limit(1);
  const [row] = await (lock ? query.for(lock, { of: projectMembers }) : query);
  return row?.ownerUserId ?? null;
}

/** Whether a Project currently has anyone besides its owner. */
export async function projectIsShared(db: Reader, projectId: string): Promise<boolean> {
  const [row] = await db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.state, "active")))
    .limit(1);
  return row !== undefined;
}

/** The single zone stays with a shared deadline when the private reservation ends. */
export function clearTaskReservation(when: SQL = sql`true`) {
  return {
    scheduledAt: sql`CASE WHEN ${when} THEN NULL ELSE ${reminders.scheduledAt} END`,
    taskWorkDay: sql`CASE WHEN ${when} THEN NULL ELSE ${reminders.taskWorkDay} END`,
    timezone: sql`CASE WHEN ${when} AND ${reminders.dueAt} IS NULL THEN NULL ELSE ${reminders.timezone} END`,
    status: sql`CASE WHEN ${when} AND ${reminders.status} = 'scheduled'
      THEN 'inbox' ELSE ${reminders.status} END`,
  };
}

/** Assignments belong to the Project. Only the owner's own timing follows a departing Task. */
export function detachTaskAssignment() {
  return {
    assigneeUserId: null,
    ...clearTaskReservation(sql`${reminders.assigneeUserId} <> ${reminders.userId}`),
  };
}

/** Match taskTimingForViewer before any schedule-dependent filtering, ranking or counting. */
export function visibleTaskSchedule(userId: string): SQL<Date | null> {
  return sql<Date | null>`CASE WHEN ${reminders.kind} = 'task'
    AND COALESCE(${reminders.assigneeUserId}, ${reminders.userId}) = ${userId}
    THEN ${reminders.scheduledAt} END`.mapWith(reminders.scheduledAt);
}

/** SQL: the planner's work day; null for anyone else, like reserved time. */
export function visibleTaskWorkDay(userId: string): SQL<string | null> {
  return sql<string | null>`CASE WHEN ${reminders.kind} = 'task'
    AND COALESCE(${reminders.assigneeUserId}, ${reminders.userId}) = ${userId}
    THEN ${reminders.taskWorkDay} END`.mapWith(reminders.taskWorkDay);
}

/** SQL: the Project ids `userId` is an active member of (not the ones they own). */
export function memberProjectIds(userId: string): SQL {
  return sql`(SELECT ${projectMembers.projectId} FROM ${projectMembers}
    WHERE ${projectMembers.memberUserId} = ${userId} AND ${projectMembers.state} = 'active')`;
}

/** Shared due alerts follow the assignee, even while the former recipient can still edit. */
export function receivesDueAlert(userId: string): SQL {
  return sql`(
    (${reminders.userId} = ${userId} AND (
      ${reminders.assigneeUserId} = ${userId} OR
      (${reminders.assigneeUserId} IS NULL AND NOT EXISTS (
        SELECT 1 FROM ${projectMembers}
        WHERE ${projectMembers.projectId} = ${reminders.taskProjectId}
          AND ${projectMembers.state} = 'active'
      ))
    )) OR (
      ${reminders.kind} = 'task' AND ${reminders.assigneeUserId} = ${userId}
      AND EXISTS (
        SELECT 1 FROM ${projectMembers}
        JOIN ${taskProjects} ON ${taskProjects.id} = ${projectMembers.projectId}
        WHERE ${projectMembers.projectId} = ${reminders.taskProjectId}
          AND ${projectMembers.ownerUserId} = ${reminders.userId}
          AND ${projectMembers.memberUserId} = ${userId}
          AND ${projectMembers.state} = 'active' AND ${taskProjects.deletedAt} IS NULL
      )
    )
  )`;
}
