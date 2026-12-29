import {
  auditEvents,
  type Database,
  reminders,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import {
  type CancelTaskInput,
  type CompleteTaskInput,
  type CreateTaskInput,
  dateIn,
  idSchema,
  localDayRange,
  type MoveTaskInput,
  nextTaskDeadline,
  nextTaskOccurrence,
  type ReopenTaskInput,
  type RestoreTaskInput,
  type SkipTaskInput,
  skipTaskDate,
  type Task,
  type TaskListQuery,
  type TaskMovePreview,
  type TaskMovePreviewInput,
  type TaskSeriesContent,
  type TrashTaskInput,
  taskDeadlineIntent,
  taskSeriesContentSchema,
  type UpdateTaskInput,
  unskipTaskDate,
} from "@personal-os/domain";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { auditValues } from "../audit.js";
import { requireDatabaseRecord } from "../database.js";
import { sha256Json } from "../digest.js";
import { AppError, isUniqueViolation } from "../errors.js";
import { createdAtCursorCondition, decodeCursor, encodeCursor } from "../pagination.js";
import { auditSnapshot, serializeTask } from "../serialization.js";
import type { Principal } from "../types.js";
import { readActiveReminderPreferences } from "./active-reminder-preferences.js";
import { lockLists, moveToken, moveTokenMatches } from "./move.js";
import {
  detachTaskAssignment,
  memberProjectIds,
  projectIsShared,
  receivesDueAlert,
  sharedProjectOwner,
  visibleTaskSchedule,
  visibleTaskWorkDay,
} from "./sharing-access.js";

type MutationContext = {
  principal: Principal;
  requestId: string;
};

type TaskServiceOptions = {
  db: Database;
  movePreviewSecret: string;
  now: () => Date;
};

type TaskRow = typeof reminders.$inferSelect;
type ListRow = typeof taskLists.$inferSelect;
type ProjectRow = typeof taskProjects.$inferSelect;
type DbTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

type TaskViewCursor = {
  group: number;
  id: string;
  orderedAt: Date;
};

// Version 1 could have used another planner's slot for the Today group and order.
// Version 2 had no group for work days.
const taskViewCursorVersion = 3;
const taskViewCursorPayloadSchema = z.object({
  group: z.number().int().min(0).max(3),
  id: idSchema,
  orderedAt: z.iso.datetime(),
  version: z.literal(taskViewCursorVersion),
});

type TaskViewOrdering = {
  direction: "asc" | "desc";
  group: SQL<number>;
  grouped: boolean;
  orderedAt: SQL<Date>;
};

function encodeTaskViewCursor(value: TaskViewCursor): string {
  return Buffer.from(
    JSON.stringify({
      group: value.group,
      id: value.id,
      orderedAt: value.orderedAt.toISOString(),
      version: taskViewCursorVersion,
    }),
    "utf8",
  ).toString("base64url");
}

function decodeTaskViewCursor(value: string): TaskViewCursor {
  try {
    const parsed = taskViewCursorPayloadSchema.parse(
      JSON.parse(Buffer.from(value, "base64url").toString("utf8")),
    );
    return {
      group: parsed.group,
      id: parsed.id,
      orderedAt: new Date(parsed.orderedAt),
    };
  } catch {
    throw new AppError("invalid_request", "The pagination cursor is invalid.");
  }
}

type LockedTaskHierarchy = {
  destinationList: ListRow | null;
  destinationProject: ProjectRow | null;
  sourceList: ListRow;
  sourceProject: ProjectRow | null;
  task: TaskRow;
};

/** Everything a move preview showed and its token signs. */
type SignedTaskMove = {
  destinationListId: string;
  destinationListRevision: number;
  destinationProjectId: string | null;
  destinationProjectRevision: number | null;
  detachedProjectId: string | null;
  sourceListId: string;
  sourceListRevision: number;
  sourceProjectId: string | null;
  sourceProjectRevision: number | null;
  taskId: string;
  taskRevision: number;
};

export function createTaskService({ db, movePreviewSecret, now }: TaskServiceOptions) {
  function taskAuditState(row: TaskRow, viewerId: string): Record<string, unknown> {
    return auditSnapshot(serializeTask(row, viewerId)) ?? {};
  }

  function projectedLegacyStatus(
    lifecycle: NonNullable<TaskRow["taskLifecycle"]>,
    scheduledAt: Date | null,
  ): TaskRow["status"] {
    if (lifecycle === "completed") return "completed";
    if (lifecycle === "cancelled") return "cancelled";
    return scheduledAt ? "scheduled" : "inbox";
  }

  function updatedTimezone(before: TaskRow, input: UpdateTaskInput, viewerId: string) {
    if (!before.taskProjectId) return input.timezone;
    if (input.dueAt === null && input.scheduledAt === null) return null;
    // A deadline editor can clear the shared date, but cannot choose a private
    // zone for someone else's remaining reservation. Clients may echo null here.
    if (
      before.dueAt &&
      input.dueAt === null &&
      (before.assigneeUserId ?? before.userId) !== viewerId
    ) {
      return before.scheduledAt ? undefined : null;
    }
    // A newly shared deadline cannot inherit the planner's private zone. Conversely,
    // a reservation edit cannot replace the zone of an unchanged shared deadline.
    if (!before.dueAt && input.dueAt) return input.timezone ?? null;
    if (
      before.dueAt &&
      input.scheduledAt !== undefined &&
      (input.dueAt === undefined ||
        (input.dueAt && Date.parse(input.dueAt) === before.dueAt.getTime()))
    ) {
      return undefined;
    }
    if (input.scheduledAt === null && !input.dueAt && !before.dueAt) return null;
    return input.timezone;
  }

  function revisionConflict(currentRevision: number | null): AppError {
    return new AppError("conflict", "The Task changed while the mutation was applied.", {
      currentRevision,
    });
  }

  function requireAgentRevision(context: MutationContext, expectedRevision?: number): void {
    if (context.principal.actorType === "agent" && expectedRevision === undefined) {
      throw new AppError(
        "invalid_request",
        "Agent Task mutations require expectedRevision from the current Task.",
      );
    }
  }

  function assertExpectedRevision(row: TaskRow, expectedRevision?: number): void {
    if (expectedRevision !== undefined && row.taskRevision !== expectedRevision) {
      throw revisionConflict(row.taskRevision);
    }
  }

  function assertCanonicalTask(row: TaskRow): asserts row is TaskRow & {
    taskLifecycle: NonNullable<TaskRow["taskLifecycle"]>;
    taskListId: string;
    taskRevision: number;
  } {
    if (row.taskListId === null || row.taskLifecycle === null || row.taskRevision === null) {
      throw new AppError("internal_error", "The stored Task is missing canonical fields.");
    }
  }

  function createFingerprint(input: CreateTaskInput, listId: string): string {
    return sha256Json({
      ...(input.activeReminder === undefined ? {} : { activeReminder: input.activeReminder }),
      dueAt: input.dueAt,
      estimateMinutes: input.estimateMinutes,
      lifecycle: input.lifecycle,
      listId,
      notes: input.notes,
      priority: input.priority,
      projectId: input.projectId ?? null,
      scheduledAt: input.scheduledAt,
      tags: input.tags,
      timezone: input.timezone,
      title: input.title,
      why: input.why,
      // Absent unless set, so retries from clients that predate work days keep their key.
      ...(input.workDay ? { workDay: input.workDay } : {}),
      ...(input.recurrence ? { recurrence: input.recurrence } : {}),
    });
  }

  /**
   * A Task the person owns, or one in a Project shared with them. Every later lock and write
   * uses the row's own `userId`, so a shared Task stays in its owner's account.
   */
  async function findTask(
    userId: string,
    id: string,
    deleted: boolean,
    dueAlert = false,
  ): Promise<TaskRow> {
    const found = (
      await db
        .select()
        .from(reminders)
        .where(
          and(
            eq(reminders.id, id),
            eq(reminders.kind, "task"),
            dueAlert ? receivesDueAlert(userId) : undefined,
            deleted ? isNotNull(reminders.deletedAt) : isNull(reminders.deletedAt),
          ),
        )
        .limit(1)
    )[0];
    const row =
      found &&
      (found.userId === userId ||
        (found.taskProjectId !== null &&
          (await sharedProjectOwner(db, found.taskProjectId, userId)) === found.userId))
        ? found
        : undefined;
    if (!row) {
      throw new AppError(
        "not_found",
        deleted ? "The trashed Task was not found." : "The Task was not found.",
      );
    }
    assertCanonicalTask(row);
    return row;
  }

  async function lockProjects(
    transaction: DbTransaction,
    userId: string,
    ids: string[],
  ): Promise<ProjectRow[]> {
    if (ids.length === 0) return [];
    return transaction
      .select()
      .from(taskProjects)
      .where(
        and(
          inArray(taskProjects.id, [...new Set(ids)].sort()),
          eq(taskProjects.userId, userId),
          isNull(taskProjects.deletedAt),
        ),
      )
      .orderBy(taskProjects.id)
      .for("update");
  }

  async function lockTask(
    transaction: DbTransaction,
    observed: TaskRow,
    viewerId: string,
    deleted: boolean,
  ): Promise<TaskRow> {
    const { userId, id, taskProjectId } = observed;
    // Removing a guest need not change the Task revision. After the hierarchy
    // waits, lock membership before the Task, in the same order as removal.
    if (
      userId !== viewerId &&
      (!taskProjectId ||
        (await sharedProjectOwner(transaction, taskProjectId, viewerId, "share")) !== userId)
    ) {
      throw new AppError(
        "not_found",
        deleted ? "The trashed Task was not found." : "The Task was not found.",
      );
    }
    const row = (
      await transaction
        .select()
        .from(reminders)
        .where(
          and(
            eq(reminders.id, id),
            eq(reminders.userId, userId),
            userId !== viewerId && taskProjectId
              ? eq(reminders.taskProjectId, taskProjectId)
              : undefined,
            eq(reminders.kind, "task"),
            deleted ? isNotNull(reminders.deletedAt) : isNull(reminders.deletedAt),
          ),
        )
        .for("update")
    )[0];
    if (!row) {
      throw new AppError(
        "not_found",
        deleted ? "The trashed Task was not found." : "The Task was not found.",
      );
    }
    assertCanonicalTask(row);
    return row;
  }

  async function lockHierarchy(
    transaction: DbTransaction,
    observed: TaskRow,
    options: {
      viewerId: string;
      deleted: boolean;
      destinationListId?: string;
      destinationProjectId?: string | null;
    },
  ): Promise<LockedTaskHierarchy> {
    assertCanonicalTask(observed);
    const lists = await lockLists(transaction, observed.userId, [
      observed.taskListId,
      ...(options.destinationListId ? [options.destinationListId] : []),
    ]);
    const projects = await lockProjects(
      transaction,
      observed.userId,
      [observed.taskProjectId, options.destinationProjectId].filter(
        (value): value is string => typeof value === "string",
      ),
    );
    const task = await lockTask(transaction, observed, options.viewerId, options.deleted);
    if (
      task.taskRevision !== observed.taskRevision ||
      task.taskListId !== observed.taskListId ||
      task.taskProjectId !== observed.taskProjectId ||
      task.taskLifecycle !== observed.taskLifecycle ||
      task.deletedAt?.toISOString() !== observed.deletedAt?.toISOString()
    ) {
      throw revisionConflict(task.taskRevision);
    }
    const sourceList = lists.find((list) => list.id === task.taskListId);
    if (!sourceList) throw new AppError("not_found", "The source task List was not found.");
    const sourceProject = task.taskProjectId
      ? (projects.find((project) => project.id === task.taskProjectId) ?? null)
      : null;
    if (task.taskProjectId && !sourceProject) {
      throw new AppError("not_found", "The source task Project was not found.");
    }
    return {
      destinationList: options.destinationListId
        ? (lists.find((list) => list.id === options.destinationListId) ?? null)
        : null,
      destinationProject:
        typeof options.destinationProjectId === "string"
          ? (projects.find((project) => project.id === options.destinationProjectId) ?? null)
          : null,
      sourceList,
      sourceProject,
      task,
    };
  }

  function assertActiveDestinationList(list: ListRow | null, restoring = false): ListRow {
    if (list?.availability !== "active") {
      throw new AppError(
        restoring ? "conflict" : "not_found",
        "The destination task List is unavailable.",
        { code: "task_destination_unavailable" },
      );
    }
    return list;
  }

  function assertActiveDestinationProject(
    project: ProjectRow | null,
    destinationListId: string,
    restoring = false,
  ): ProjectRow {
    if (
      !project ||
      project.listId !== destinationListId ||
      project.availability !== "active" ||
      project.lifecycle !== "open"
    ) {
      throw new AppError(
        restoring ? "conflict" : "not_found",
        "The destination task Project is unavailable.",
        { code: "task_destination_unavailable" },
      );
    }
    return project;
  }

  async function requireSharedCreatorAccess(
    transaction: DbTransaction,
    projectId: string,
    ownerId: string,
    viewerId: string,
  ) {
    if ((await sharedProjectOwner(transaction, projectId, viewerId, "share")) !== ownerId) {
      throw new AppError("not_found", "The destination task Project was not found.");
    }
  }

  async function resolveExistingReplay(
    transaction: DbTransaction,
    input: CreateTaskInput,
    userId: string,
    viewerId: string,
  ): Promise<Task | null> {
    if (!input.idempotencyKey) return null;
    const existing = (
      await transaction
        .select()
        .from(reminders)
        .where(
          and(
            eq(reminders.userId, userId),
            eq(reminders.kind, "task"),
            eq(reminders.taskCreateIdempotencyKey, input.idempotencyKey),
          ),
        )
        .limit(1)
    )[0];
    if (!existing) return null;

    // A key identifies an earlier write, not current access. Recheck the original
    // member and lock the Task in that Project before consulting its creation audit.
    let replay = existing;
    if (userId !== viewerId) {
      if (
        !input.projectId ||
        existing.taskProjectId !== input.projectId ||
        existing.createdByUserId !== viewerId
      ) {
        throw new AppError("not_found", "The Task was not found.");
      }
      await requireSharedCreatorAccess(transaction, input.projectId, userId, viewerId);
      const [current] = await transaction
        .select()
        .from(reminders)
        .where(
          and(
            eq(reminders.id, existing.id),
            eq(reminders.userId, userId),
            eq(reminders.taskProjectId, input.projectId),
            eq(reminders.createdByUserId, viewerId),
            isNull(reminders.deletedAt),
          ),
        )
        .for("share");
      if (!current) throw new AppError("not_found", "The Task was not found.");
      replay = current;
    }

    let originalListId = input.listId;
    if (!originalListId) {
      const creation = (
        await transaction
          .select({ after: auditEvents.after })
          .from(auditEvents)
          .where(
            and(
              eq(auditEvents.userId, viewerId),
              eq(auditEvents.entityType, "task"),
              eq(auditEvents.entityId, replay.id),
              eq(auditEvents.action, "task.created"),
            ),
          )
          .limit(1)
      )[0];
      const after = creation?.after;
      if (
        typeof after !== "object" ||
        after === null ||
        !("listId" in after) ||
        typeof after.listId !== "string"
      ) {
        throw new AppError(
          "internal_error",
          "The original Task destination could not be reconstructed for idempotency replay.",
        );
      }
      originalListId = after.listId;
    }

    if (replay.taskCreateIdempotencyFingerprint !== createFingerprint(input, originalListId)) {
      throw new AppError("conflict", "That idempotency key was used for another Task.", {
        code: "task_idempotency_mismatch",
      });
    }
    return serializeTask(replay, viewerId);
  }

  async function transition(
    id: string,
    input: CompleteTaskInput | CancelTaskInput | ReopenTaskInput,
    context: MutationContext,
    target: "completed" | "cancelled" | "open",
    confirm?: (tx: DbTransaction, after: Task) => Promise<void>,
    beforeComplete?: (tx: DbTransaction) => Promise<void>,
  ): Promise<Task> {
    return (await transitionRow(id, input, context, target, { beforeComplete, confirm })).task;
  }

  /** A skipped occurrence is a cancelled one whose date the rule leaves out. */
  function wasSkipped(row: TaskRow): boolean {
    return (
      row.taskLifecycle === "cancelled" &&
      row.taskOccurrenceDate !== null &&
      !!row.taskRecurrence?.skippedDates.includes(row.taskOccurrenceDate)
    );
  }

  async function transitionRow(
    id: string,
    input: CompleteTaskInput | CancelTaskInput | ReopenTaskInput | SkipTaskInput,
    context: MutationContext,
    target: "completed" | "cancelled" | "open",
    {
      beforeComplete,
      confirm,
      skip = false,
    }: {
      beforeComplete?: ((tx: DbTransaction) => Promise<void>) | undefined;
      confirm?: ((tx: DbTransaction, after: Task) => Promise<void>) | undefined;
      /** Leave this occurrence out of its series and add the next one. */
      skip?: boolean;
    } = {},
  ): Promise<{ next: Task | null; task: Task }> {
    requireAgentRevision(context, input.expectedRevision);
    const observed = await findTask(context.principal.userId, id, false);
    assertExpectedRevision(observed, input.expectedRevision);
    return db.transaction(async (transaction) => {
      const { task: before } = await lockHierarchy(transaction, observed, {
        viewerId: context.principal.userId,
        deleted: false,
      });
      assertExpectedRevision(before, input.expectedRevision);
      const { taskOccurrenceDate: occurrenceDate, taskRecurrence: rule } = before;
      if (skip && !(rule && occurrenceDate)) {
        throw new AppError("invalid_request", "Only a repeating Task has an occurrence to skip.");
      }
      if (target === "open" ? before.taskLifecycle === "open" : before.taskLifecycle !== "open") {
        throw new AppError(
          "conflict",
          target === "open"
            ? "Only a completed or cancelled Task can be reopened."
            : `Only an open Task can be ${skip ? "skipped" : target}.`,
          { code: "task_lifecycle_conflict", currentRevision: before.taskRevision },
        );
      }
      // A completion review must see the locked task while it is still open.
      if (target === "completed") await beforeComplete?.(transaction);
      const changedAt = now();
      const undoSkip = target === "open" && wasSkipped(before);
      const after = requireDatabaseRecord(
        (
          await transaction
            .update(reminders)
            .set({
              ...(skip && rule && occurrenceDate
                ? { taskRecurrence: skipTaskDate(rule, occurrenceDate) }
                : {}),
              ...(undoSkip && rule && occurrenceDate
                ? { taskRecurrence: unskipTaskDate(rule, occurrenceDate) }
                : {}),
              completedAt: target === "completed" ? changedAt : null,
              completedByUserId: target === "completed" ? context.principal.userId : null,
              status: projectedLegacyStatus(target, before.scheduledAt),
              taskCancelledAt: target === "cancelled" ? changedAt : null,
              taskLifecycle: target,
              taskRevision: (before.taskRevision as number) + 1,
              updatedAt: changedAt,
            })
            .where(
              and(
                eq(reminders.id, before.id),
                eq(reminders.userId, before.userId),
                eq(reminders.kind, "task"),
                eq(reminders.taskRevision, before.taskRevision as number),
                isNull(reminders.deletedAt),
              ),
            )
            .returning()
        )[0],
        "The Task transition could not be applied.",
      );
      const next =
        target === "completed" || skip
          ? await createNextOccurrence(transaction, after, changedAt, context)
          : null;
      if (undoSkip && occurrenceDate) {
        await removeUntouchedSuccessor(transaction, after, context);
      }
      await transaction.insert(auditEvents).values(
        auditValues({
          action: target === "open" ? "task.reopened" : skip ? "task.skipped" : `task.${target}`,
          after: taskAuditState(after, context.principal.userId),
          before: taskAuditState(before, context.principal.userId),
          entityId: after.id,
          entityType: "task",
          ...context,
        }),
      );
      await confirm?.(transaction, serializeTask(after, context.principal.userId));
      return {
        next: next && serializeTask(next, context.principal.userId),
        task: serializeTask(after, context.principal.userId),
      };
    });
  }

  /**
   * The occurrences its series added after this one. A repeat made shorter can plan the next one
   * for an earlier date than this one had, so they are told apart by when they were added.
   */
  function addedAfter(row: TaskRow) {
    return and(
      eq(reminders.taskSeriesId, row.taskSeriesId ?? row.id),
      ne(reminders.id, row.id),
      gt(reminders.createdAt, row.createdAt),
    );
  }

  /**
   * Undoing a skip takes back the occurrence the skip added, but only while nobody has changed it.
   * An edited one stays beside the reopened Task. The row is deleted rather than trashed so its
   * date is free when the reopened Task is completed or skipped again.
   */
  async function removeUntouchedSuccessor(
    transaction: DbTransaction,
    reopened: TaskRow,
    context: MutationContext,
  ): Promise<void> {
    const [successor] = await transaction
      .select()
      .from(reminders)
      .where(
        and(
          eq(reminders.userId, reopened.userId),
          addedAfter(reopened),
          isNull(reminders.deletedAt),
        ),
      )
      .orderBy(asc(reminders.taskOccurrenceDate))
      .limit(1)
      .for("update");
    if (successor?.taskLifecycle !== "open" || successor.taskRevision !== 1) return;
    await transaction.delete(reminders).where(eq(reminders.id, successor.id));
    await transaction.insert(auditEvents).values(
      auditValues({
        action: "task.occurrence_removed",
        after: null,
        before: taskAuditState(successor, context.principal.userId),
        entityId: successor.id,
        entityType: "task",
        ...context,
      }),
    );
  }

  function ownContent(row: TaskRow): TaskSeriesContent {
    return {
      activeReminder: row.activeReminder,
      dueAt: row.dueAt?.toISOString() ?? null,
      estimateMinutes: row.estimateMinutes,
      notes: row.notes,
      priority: row.priority,
      tags: row.tags,
      timezone: row.timezone,
      title: row.title,
      why: row.taskWhy,
    };
  }

  /** The details a Task hands to its next occurrence. */
  function seriesContent(row: TaskRow): TaskSeriesContent {
    return row.taskSeriesContent ?? ownContent(row);
  }

  /**
   * What later occurrences keep after an edit. Editing just this one holds on to the details the
   * series had; editing the series carries the same change into them. Clients resend unchanged
   * fields, so only real differences count. The zone belongs to the deadline: a reservation can
   * change it without touching the series.
   */
  function seriesContentAfter(
    before: TaskRow,
    after: TaskRow,
    input: UpdateTaskInput,
  ): TaskSeriesContent | null {
    if (!before.taskRecurrence || !after.taskRecurrence) return null;
    const previous = ownContent(before);
    const current = ownContent(after);
    const changed = taskSeriesContentSchema
      .keyof()
      .options.filter(
        (key) =>
          key !== "timezone" && JSON.stringify(previous[key]) !== JSON.stringify(current[key]),
      );
    if (changed.length === 0) return before.taskSeriesContent;
    if (input.applyTo !== "series") return seriesContent(before);
    if (!before.taskSeriesContent) return null;
    return {
      ...before.taskSeriesContent,
      ...Object.fromEntries(changed.map((key) => [key, current[key]])),
      ...(changed.includes("dueAt") ? { timezone: current.timezone } : {}),
    };
  }

  /**
   * Completing or skipping an occurrence adds the next one in the same transaction. A later one
   * that is still open is the next one, so completing, reopening and completing again never adds a
   * second, even on another day. The series and occurrence date are also unique per owner. Reserved
   * time, alerts already sent, completion state and edits made to just this one are not carried over.
   */
  async function createNextOccurrence(
    transaction: DbTransaction,
    completed: TaskRow,
    changedAt: Date,
    context: MutationContext,
  ): Promise<TaskRow | null> {
    const rule = completed.taskRecurrence;
    if (!rule) return null;
    const seriesId = completed.taskSeriesId ?? completed.id;
    const [following] = await transaction
      .select()
      .from(reminders)
      .where(
        and(
          eq(reminders.userId, completed.userId),
          addedAfter(completed),
          eq(reminders.taskLifecycle, "open"),
          isNull(reminders.deletedAt),
        ),
      )
      .orderBy(asc(reminders.taskOccurrenceDate))
      .limit(1);
    if (following) return following;
    const finishedAhead =
      rule.basis === "completion"
        ? await transaction
            .select({ date: reminders.taskOccurrenceDate })
            .from(reminders)
            .where(
              and(
                eq(reminders.userId, completed.userId),
                or(eq(reminders.taskSeriesId, seriesId), eq(reminders.id, seriesId)),
                eq(reminders.taskLifecycle, "completed"),
                gt(reminders.taskOccurrenceDate, dateIn(rule.timeZone, changedAt)),
              ),
            )
        : [];
    const next = nextTaskOccurrence(
      rule,
      completed.taskOccurrenceDate,
      changedAt,
      finishedAhead.flatMap(({ date }) => date ?? []),
    );
    if (!next) return null;
    const content = seriesContent(completed);
    const dueAt = content.dueAt ? new Date(content.dueAt) : null;
    // First transition of a legacy row captures its last known intent before resolving the next date.
    let deadline = completed.taskDeadlineIntent;
    if (!deadline && dueAt) {
      const current = taskDeadlineIntent(dueAt, completed.taskOccurrenceDate, rule.timeZone);
      if (current) deadline = { ...current, inferred: true };
    }
    const created = (
      await transaction
        .insert(reminders)
        .values({
          activeReminder: content.activeReminder,
          assigneeUserId: completed.assigneeUserId,
          createdByUserId: completed.createdByUserId,
          dueAt: nextTaskDeadline(dueAt, completed.taskOccurrenceDate, next.date, rule, deadline),
          taskDeadlineIntent: deadline,
          estimateMinutes: content.estimateMinutes,
          kind: "task",
          notes: content.notes,
          priority: content.priority,
          status: projectedLegacyStatus("open", null),
          tags: content.tags,
          taskLifecycle: "open",
          taskListId: completed.taskListId,
          taskOccurrenceDate: next.date,
          taskProjectId: completed.taskProjectId,
          taskRecurrence: rule,
          taskRevision: 1,
          taskSeriesId: seriesId,
          taskWhy: content.why,
          taskWorkDay: next.date,
          timezone: content.timezone,
          title: content.title,
          userId: completed.userId,
        })
        .onConflictDoNothing({
          target: [reminders.userId, reminders.taskSeriesId, reminders.taskOccurrenceDate],
          where: sql`${reminders.taskSeriesId} is not null`,
        })
        .returning()
    )[0];
    // That date already came and was finished, cancelled or trashed.
    if (!created) return null;
    await transaction.insert(auditEvents).values(
      auditValues({
        action: "task.created",
        after: taskAuditState(created, context.principal.userId),
        before: null,
        entityId: created.id,
        entityType: "task",
        ...context,
      }),
    );
    return created;
  }

  /**
   * Members never move a shared Task out of its Project, and the owner moves one out only when
   * they added it: anyone else's Task belongs to the shared work.
   */
  async function assertMayMove(row: TaskRow, context: MutationContext): Promise<void> {
    if (row.userId !== context.principal.userId) {
      throw new AppError("forbidden", "Only the Project's owner can move its Tasks.", {
        code: "shared_task_move_forbidden",
      });
    }
    if (
      row.taskProjectId !== null &&
      row.createdByUserId !== null &&
      row.createdByUserId !== context.principal.userId &&
      (await projectIsShared(db, row.taskProjectId))
    ) {
      throw new AppError("forbidden", "Only the person who added this Task can move it.", {
        code: "shared_task_move_forbidden",
      });
    }
  }

  return {
    /**
     * `confirm`, where a method takes it, runs inside the same transaction after the change, so a
     * caller's own record of it (such as a Tasks agent card) commits or rolls back with it.
     */
    async cancel(
      id: string,
      input: CancelTaskInput,
      context: MutationContext,
      confirm?: (tx: DbTransaction, after: Task) => Promise<void>,
    ): Promise<Task> {
      return transition(id, input, context, "cancelled", confirm);
    },

    /** Skips one occurrence of a repeating Task and adds the next. Reopening it undoes the skip. */
    async skip(
      id: string,
      input: SkipTaskInput,
      context: MutationContext,
    ): Promise<{ next: Task | null; task: Task }> {
      return transitionRow(id, input, context, "cancelled", { skip: true });
    },

    async complete(
      id: string,
      input: CompleteTaskInput,
      context: MutationContext,
      confirm?: (tx: DbTransaction, after: Task) => Promise<void>,
      beforeComplete?: (tx: DbTransaction) => Promise<void>,
    ): Promise<Task> {
      return transition(id, input, context, "completed", confirm, beforeComplete);
    },

    /**
     * A replay of an earlier create with the same idempotency key returns the existing Task and
     * does not run `confirm` again: the first create and its `confirm` committed together, so the
     * caller's record already exists (or neither does and this call is not a replay).
     */
    async create(
      input: CreateTaskInput,
      context: MutationContext,
      confirm?: (tx: DbTransaction, after: Task) => Promise<void>,
    ): Promise<Task> {
      if (context.principal.actorType === "agent" && !input.idempotencyKey) {
        throw new AppError("invalid_request", "Agent Task creates require an idempotency key.");
      }
      // A Task added to a shared Project lives in the Project owner's account.
      const sharedOwner =
        input.projectId &&
        !(
          await db
            .select({ id: taskProjects.id })
            .from(taskProjects)
            .where(
              and(
                eq(taskProjects.id, input.projectId),
                eq(taskProjects.userId, context.principal.userId),
              ),
            )
            .limit(1)
        )[0]
          ? await sharedProjectOwner(db, input.projectId, context.principal.userId)
          : null;
      const tenantUserId = sharedOwner ?? context.principal.userId;
      try {
        return await db.transaction(async (transaction) => {
          if (input.idempotencyKey) {
            const lockKey = `task-create:${tenantUserId}:${input.idempotencyKey}`;
            await transaction.execute(
              sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
            );
          }
          const existingReplay = await resolveExistingReplay(
            transaction,
            input,
            tenantUserId,
            context.principal.userId,
          );
          if (existingReplay) return existingReplay;
          // A matching retry of a legacy scheduled create only reads the current Task.
          if (sharedOwner && (input.scheduledAt || input.workDay)) {
            throw new AppError(
              "forbidden",
              "Only the person this Task is assigned to can plan it.",
              {
                code: "task_plan_not_assignee",
              },
            );
          }

          const observedProject = input.projectId
            ? (
                await transaction
                  .select({ listId: taskProjects.listId })
                  .from(taskProjects)
                  .where(
                    and(
                      eq(taskProjects.id, input.projectId),
                      eq(taskProjects.userId, tenantUserId),
                      isNull(taskProjects.deletedAt),
                    ),
                  )
                  .limit(1)
              )[0]
            : undefined;
          if (
            sharedOwner &&
            input.listId !== undefined &&
            input.listId !== observedProject?.listId
          ) {
            throw new AppError("invalid_request", "A shared Project's Task stays in its List.");
          }
          if (input.projectId && !observedProject) {
            throw new AppError("not_found", "The destination task Project was not found.");
          }
          const observedListId =
            input.listId ??
            observedProject?.listId ??
            (
              await transaction
                .select({ id: taskLists.id })
                .from(taskLists)
                .where(
                  and(
                    eq(taskLists.userId, context.principal.userId),
                    eq(taskLists.kind, "inbox"),
                    isNull(taskLists.deletedAt),
                  ),
                )
                .limit(1)
            )[0]?.id;
          if (!observedListId) {
            throw new AppError("not_found", "The destination task List was not found.");
          }
          const fingerprint = createFingerprint(input, observedListId);
          const destination = assertActiveDestinationList(
            (await lockLists(transaction, tenantUserId, [observedListId]))[0] ?? null,
          );
          const project = input.projectId
            ? assertActiveDestinationProject(
                (await lockProjects(transaction, tenantUserId, [input.projectId]))[0] ?? null,
                destination.id,
              )
            : null;
          if (sharedOwner && project) {
            await requireSharedCreatorAccess(
              transaction,
              project.id,
              sharedOwner,
              context.principal.userId,
            );
          }
          const activeReminder =
            input.activeReminder ??
            (await readActiveReminderPreferences(transaction, context.principal.userId))
              .defaultTaskActiveReminder;
          const changedAt = now();
          const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
          const created = requireDatabaseRecord(
            (
              await transaction
                .insert(reminders)
                .values({
                  activeReminder,
                  completedAt: input.lifecycle === "completed" ? changedAt : null,
                  dueAt: input.dueAt ? new Date(input.dueAt) : null,
                  estimateMinutes: input.estimateMinutes,
                  kind: "task",
                  notes: input.notes,
                  priority: input.priority,
                  scheduledAt,
                  status: projectedLegacyStatus(input.lifecycle, scheduledAt),
                  tags: input.tags,
                  taskCancelledAt: input.lifecycle === "cancelled" ? changedAt : null,
                  taskCreateIdempotencyFingerprint: input.idempotencyKey ? fingerprint : null,
                  taskCreateIdempotencyKey: input.idempotencyKey ?? null,
                  taskLifecycle: input.lifecycle,
                  taskListId: destination.id,
                  taskProjectId: project?.id ?? null,
                  taskRevision: 1,
                  taskWhy: input.why,
                  taskWorkDay: input.workDay ?? null,
                  taskDeadlineIntent:
                    input.recurrence && input.dueAt
                      ? taskDeadlineIntent(
                          new Date(input.dueAt),
                          input.recurrence.startsOn,
                          input.recurrence.timeZone,
                        )
                      : null,
                  taskRecurrence: input.recurrence ?? null,
                  taskOccurrenceDate: input.recurrence?.startsOn ?? null,
                  timezone: input.timezone,
                  title: input.title,
                  createdByUserId: context.principal.userId,
                  completedByUserId:
                    input.lifecycle === "completed" ? context.principal.userId : null,
                  userId: tenantUserId,
                })
                .returning()
            )[0],
            "The Task could not be created.",
          );
          await transaction.insert(auditEvents).values(
            auditValues({
              action: "task.created",
              after: taskAuditState(created, context.principal.userId),
              before: null,
              entityId: created.id,
              entityType: "task",
              ...context,
            }),
          );
          const task = serializeTask(created, context.principal.userId);
          await confirm?.(transaction, task);
          return task;
        });
      } catch (error) {
        if (isUniqueViolation(error, "reminders_task_create_idempotency_idx")) {
          return db.transaction(async (transaction) => {
            if (input.idempotencyKey) {
              const lockKey = `task-create:${tenantUserId}:${input.idempotencyKey}`;
              await transaction.execute(
                sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
              );
            }
            const replay = await resolveExistingReplay(
              transaction,
              input,
              tenantUserId,
              context.principal.userId,
            );
            if (replay) return replay;
            throw new AppError("conflict", "The Task could not be created because it conflicts.");
          });
        }
        throw error;
      }
    },

    async get(id: string, userId: string, dueAlert = false): Promise<Task> {
      return serializeTask(await findTask(userId, id, false, dueAlert), userId);
    },

    async list(
      userId: string,
      query: TaskListQuery,
      dueAlerts = false,
      /** Whose midnight "today" and "upcoming" turn on; the owner's planning zone by default. */
      timeZone?: string,
    ): Promise<{ items: Task[]; nextCursor: string | null }> {
      // A shared Project's Tasks are read from its owner's account; personal planning views
      // show your own Tasks not handed to someone else, plus shared Tasks handed to you.
      const sharedOwner = query.projectId
        ? await sharedProjectOwner(db, query.projectId, userId)
        : null;
      const tenantUserId = sharedOwner ?? userId;
      const personal =
        !sharedOwner &&
        query.listId === undefined &&
        query.projectId === undefined &&
        (query.view === "today" || query.view === "upcoming" || query.view === "scheduled");
      const activeOwnLists = inArray(
        reminders.taskListId,
        db
          .select({ id: taskLists.id })
          .from(taskLists)
          .where(
            and(
              eq(taskLists.userId, tenantUserId),
              eq(taskLists.availability, "active"),
              isNull(taskLists.deletedAt),
            ),
          ),
      );
      const assignedToMeElsewhere = and(
        eq(reminders.assigneeUserId, userId),
        ne(reminders.userId, userId),
        sql`${reminders.taskProjectId} IN ${memberProjectIds(userId)}`,
      );
      const conditions = [
        dueAlerts
          ? receivesDueAlert(userId)
          : personal
            ? (or(
                and(
                  eq(reminders.userId, userId),
                  or(isNull(reminders.assigneeUserId), eq(reminders.assigneeUserId, userId)),
                ),
                assignedToMeElsewhere,
              ) as SQL)
            : eq(reminders.userId, tenantUserId),
        eq(reminders.kind, "task"),
      ];
      conditions.push(
        query.view === "trash" ? isNotNull(reminders.deletedAt) : isNull(reminders.deletedAt),
      );
      if (query.view !== "trash" && query.listId === undefined) {
        conditions.push(
          personal || dueAlerts
            ? (or(activeOwnLists, assignedToMeElsewhere) as SQL)
            : activeOwnLists,
        );
      }
      if (query.lifecycle) conditions.push(eq(reminders.taskLifecycle, query.lifecycle));
      if (query.listId) conditions.push(eq(reminders.taskListId, query.listId));
      if (query.projectId) {
        const projectConditions = [
          eq(taskProjects.id, query.projectId),
          eq(taskProjects.userId, tenantUserId),
          isNull(taskProjects.deletedAt),
        ];
        if (!query.includeUnavailableProject) {
          projectConditions.push(
            eq(taskProjects.availability, "active"),
            eq(taskProjects.lifecycle, "open"),
            inArray(
              taskProjects.listId,
              db
                .select({ id: taskLists.id })
                .from(taskLists)
                .where(
                  and(
                    eq(taskLists.userId, tenantUserId),
                    eq(taskLists.availability, "active"),
                    isNull(taskLists.deletedAt),
                  ),
                ),
            ),
          );
        }
        conditions.push(
          eq(reminders.taskProjectId, query.projectId),
          inArray(
            reminders.taskProjectId,
            db
              .select({ id: taskProjects.id })
              .from(taskProjects)
              .where(and(...projectConditions)),
          ),
        );
      }
      if (query.dueAfter) conditions.push(gte(reminders.dueAt, new Date(query.dueAfter)));
      if (query.dueBefore) conditions.push(lte(reminders.dueAt, new Date(query.dueBefore)));
      const scheduled = visibleTaskSchedule(userId);
      const workDay = visibleTaskWorkDay(userId);
      if (query.scheduledAfter) {
        conditions.push(gte(scheduled, new Date(query.scheduledAfter)));
      }
      if (query.scheduledBefore) {
        conditions.push(lte(scheduled, new Date(query.scheduledBefore)));
      }
      if (query.query) {
        const escapedQuery = query.query
          .replaceAll("\\", "\\\\")
          .replaceAll("%", "\\%")
          .replaceAll("_", "\\_");
        const pattern = `%${escapedQuery}%`;
        const search = or(
          sql`${reminders.title} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${reminders.notes} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${reminders.taskWhy} ILIKE ${pattern} ESCAPE '\\'`,
        );
        if (search) conditions.push(search);
      }
      let ordering: TaskViewOrdering | null = null;
      if (query.view === "scheduled") {
        conditions.push(eq(reminders.taskLifecycle, "open"), isNotNull(scheduled));
        ordering = {
          direction: "asc",
          group: sql<number>`CAST(0 AS integer)`,
          grouped: false,
          orderedAt: sql<Date>`${scheduled}`,
        };
      } else if (query.view === "completed") {
        conditions.push(eq(reminders.taskLifecycle, "completed"));
        ordering = {
          direction: "desc",
          group: sql<number>`CAST(0 AS integer)`,
          grouped: false,
          orderedAt: sql<Date>`${reminders.completedAt}`,
        };
      } else if (query.view === "cancelled") {
        conditions.push(eq(reminders.taskLifecycle, "cancelled"));
        ordering = {
          direction: "desc",
          group: sql<number>`CAST(0 AS integer)`,
          grouped: false,
          orderedAt: sql<Date>`${reminders.taskCancelledAt}`,
        };
      } else if (query.view === "today" || query.view === "upcoming") {
        const user = (
          await db
            .select({ planningTimezone: users.planningTimezone })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1)
        )[0];
        if (!user) throw new AppError("not_found", "The Task owner was not found.");
        const zone = timeZone ?? user.planningTimezone;
        const range = localDayRange(now(), zone);
        const planningFrom = new Date(range.from);
        const planningTo = new Date(range.to);
        // As in the task workspace, a Task is on Today from its work day on and Upcoming before it.
        const today = dateIn(zone, now());
        const workingToday = sql`${workDay} <= ${today}::date`;
        const workingLater = sql`${workDay} > ${today}::date`;
        const timing =
          query.view === "today"
            ? or(
                lt(reminders.dueAt, planningTo),
                and(gte(scheduled, planningFrom), lt(scheduled, planningTo)),
                workingToday,
              )
            : or(gte(reminders.dueAt, planningTo), gte(scheduled, planningTo), workingLater);
        conditions.push(eq(reminders.taskLifecycle, "open"));
        if (timing) conditions.push(timing);
        ordering =
          query.view === "today"
            ? {
                direction: "asc",
                group: sql<number>`CASE
                  WHEN ${reminders.dueAt} < ${planningFrom} THEN 0
                  WHEN ${scheduled} >= ${planningFrom}
                    AND ${scheduled} < ${planningTo} THEN 1
                  WHEN ${workingToday} THEN 2
                  ELSE 3
                END`,
                grouped: true,
                orderedAt: sql<Date>`CASE
                  WHEN ${reminders.dueAt} < ${planningFrom} THEN ${reminders.dueAt}
                  WHEN ${scheduled} >= ${planningFrom}
                    AND ${scheduled} < ${planningTo} THEN ${scheduled}
                  WHEN ${reminders.dueAt} < ${planningTo} THEN ${reminders.dueAt}
                  ELSE ${planningFrom}::timestamptz
                END`,
              }
            : {
                direction: "asc",
                group: sql<number>`CAST(0 AS integer)`,
                grouped: false,
                orderedAt: sql<Date>`LEAST(${reminders.dueAt}, ${scheduled},
                  CASE WHEN ${workingLater} THEN ${workDay}::timestamp AT TIME ZONE ${zone} END)`,
              };
      } else if (query.view === "trash") {
        ordering = {
          direction: "desc",
          group: sql<number>`CAST(0 AS integer)`,
          grouped: false,
          orderedAt: sql<Date>`${reminders.deletedAt}`,
        };
      }
      const orderedTaskId = sql<string>`${reminders.id}::text`;
      if (query.cursor) {
        const cursorCondition = ordering
          ? (() => {
              const cursor = decodeTaskViewCursor(query.cursor);
              const orderedAfter =
                ordering.direction === "asc"
                  ? gt(ordering.orderedAt, cursor.orderedAt)
                  : lt(ordering.orderedAt, cursor.orderedAt);
              if (!ordering.grouped) {
                return or(
                  orderedAfter,
                  and(eq(ordering.orderedAt, cursor.orderedAt), lt(orderedTaskId, cursor.id)),
                );
              }
              return or(
                gt(ordering.group, cursor.group),
                and(eq(ordering.group, cursor.group), orderedAfter),
                and(
                  eq(ordering.group, cursor.group),
                  eq(ordering.orderedAt, cursor.orderedAt),
                  lt(orderedTaskId, cursor.id),
                ),
              );
            })()
          : // Personal views (today, upcoming, scheduled) always have an ordering, so this
            // createdAt path lists only the tenant's rows; its anchor is read from them alone.
            createdAtCursorCondition(reminders, reminders, decodeCursor(query.cursor), {
              userId: tenantUserId,
            });
        if (cursorCondition) conditions.push(cursorCondition);
      }
      // Cursor keys must use exactly the same timing as the SQL order.
      const columns = {
        ...getTableColumns(reminders),
        scheduledAt: scheduled,
        viewGroup: ordering?.group ?? sql<number>`0`,
        viewOrderedAt: (ordering?.orderedAt ?? sql<Date | null>`NULL::timestamptz`).mapWith(
          reminders.createdAt,
        ),
        taskWorkDay: workDay,
      };
      const rows = ordering
        ? await db
            .select(columns)
            .from(reminders)
            .where(and(...conditions))
            .orderBy(
              asc(ordering.group),
              ordering.direction === "asc" ? asc(ordering.orderedAt) : desc(ordering.orderedAt),
              desc(orderedTaskId),
            )
            .limit(query.limit + 1)
        : await db
            .select(columns)
            .from(reminders)
            .where(and(...conditions))
            .orderBy(desc(reminders.createdAt), desc(reminders.id))
            .limit(query.limit + 1);
      const hasMore = rows.length > query.limit;
      const page = hasMore ? rows.slice(0, query.limit) : rows;
      const last = page.at(-1);
      let viewCursor: TaskViewCursor | null = null;
      if (hasMore && last && ordering) {
        const { viewGroup: group, viewOrderedAt: orderedAt } = last;
        if (!orderedAt) {
          throw new AppError("conflict", "The Task view order could not be determined.");
        }
        viewCursor = { group, id: last.id, orderedAt };
      }
      return {
        items: page.map((row) => serializeTask(row, userId)),
        nextCursor:
          hasMore && last
            ? viewCursor
              ? encodeTaskViewCursor(viewCursor)
              : encodeCursor({ createdAt: last.createdAt, id: last.id })
            : null,
      };
    },

    async move(id: string, input: MoveTaskInput, context: MutationContext): Promise<Task> {
      requireAgentRevision(context, input.expectedRevision);
      const observed = await findTask(context.principal.userId, id, false);
      await assertMayMove(observed, context);
      assertExpectedRevision(observed, input.expectedRevision);
      const row = await db.transaction(async (transaction) => {
        const locked = await lockHierarchy(transaction, observed, {
          viewerId: context.principal.userId,
          deleted: false,
          destinationListId: input.destinationListId,
          destinationProjectId: input.destinationProjectId ?? null,
        });
        assertExpectedRevision(locked.task, input.expectedRevision);
        const destinationList = assertActiveDestinationList(locked.destinationList);
        const destinationProject = input.destinationProjectId
          ? assertActiveDestinationProject(locked.destinationProject, destinationList.id)
          : null;
        const detachedProjectId =
          locked.sourceProject && locked.sourceProject.id !== destinationProject?.id
            ? locked.sourceProject.id
            : null;
        const tokenValues: SignedTaskMove = {
          destinationListId: destinationList.id,
          destinationListRevision: destinationList.revision,
          destinationProjectId: destinationProject?.id ?? null,
          destinationProjectRevision: destinationProject?.revision ?? null,
          detachedProjectId,
          sourceListId: locked.sourceList.id,
          sourceListRevision: locked.sourceList.revision,
          sourceProjectId: locked.sourceProject?.id ?? null,
          sourceProjectRevision: locked.sourceProject?.revision ?? null,
          taskId: locked.task.id,
          taskRevision: locked.task.taskRevision as number,
        };
        if (!moveTokenMatches(movePreviewSecret, tokenValues, input.previewToken)) {
          throw new AppError("conflict", "The Task move preview is stale.", {
            code: "task_move_preview_stale",
            currentRevision: locked.task.taskRevision,
          });
        }
        if (
          locked.task.taskListId === destinationList.id &&
          locked.task.taskProjectId === (destinationProject?.id ?? null)
        ) {
          throw new AppError("conflict", "The Task is already in that destination.", {
            code: "task_destination_unavailable",
          });
        }
        const changedAt = now();
        const after = requireDatabaseRecord(
          (
            await transaction
              .update(reminders)
              .set({
                ...(locked.task.taskProjectId !== (destinationProject?.id ?? null)
                  ? detachTaskAssignment()
                  : {}),
                taskListId: destinationList.id,
                taskProjectId: destinationProject?.id ?? null,
                taskRevision: (locked.task.taskRevision as number) + 1,
                updatedAt: changedAt,
              })
              .where(
                and(
                  eq(reminders.id, locked.task.id),
                  eq(reminders.userId, locked.task.userId),
                  eq(reminders.kind, "task"),
                  eq(reminders.taskRevision, locked.task.taskRevision as number),
                  isNull(reminders.deletedAt),
                ),
              )
              .returning()
          )[0],
          "The Task could not be moved.",
        );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "task.moved",
            after: taskAuditState(after, context.principal.userId),
            before: taskAuditState(locked.task, context.principal.userId),
            entityId: after.id,
            entityType: "task",
            ...context,
          }),
        );
        return after;
      });
      return serializeTask(row, context.principal.userId);
    },

    async previewMove(
      id: string,
      input: TaskMovePreviewInput,
      context: MutationContext,
    ): Promise<TaskMovePreview> {
      requireAgentRevision(context, input.expectedRevision);
      const observed = await findTask(context.principal.userId, id, false);
      await assertMayMove(observed, context);
      assertExpectedRevision(observed, input.expectedRevision);
      return db.transaction(async (transaction): Promise<TaskMovePreview> => {
        const locked = await lockHierarchy(transaction, observed, {
          viewerId: context.principal.userId,
          deleted: false,
          destinationListId: input.destinationListId,
          destinationProjectId: input.destinationProjectId ?? null,
        });
        assertExpectedRevision(locked.task, input.expectedRevision);
        const destinationList = assertActiveDestinationList(locked.destinationList);
        const destinationProject = input.destinationProjectId
          ? assertActiveDestinationProject(locked.destinationProject, destinationList.id)
          : null;
        const detachedProjectId =
          locked.sourceProject && locked.sourceProject.id !== destinationProject?.id
            ? locked.sourceProject.id
            : null;
        const tokenValues: SignedTaskMove = {
          destinationListId: destinationList.id,
          destinationListRevision: destinationList.revision,
          destinationProjectId: destinationProject?.id ?? null,
          destinationProjectRevision: destinationProject?.revision ?? null,
          detachedProjectId,
          sourceListId: locked.sourceList.id,
          sourceListRevision: locked.sourceList.revision,
          sourceProjectId: locked.sourceProject?.id ?? null,
          sourceProjectRevision: locked.sourceProject?.revision ?? null,
          taskId: locked.task.id,
          taskRevision: locked.task.taskRevision as number,
        };
        const { sourceProjectRevision: _, ...preview } = tokenValues;
        const previewToken = moveToken(movePreviewSecret, tokenValues);
        return destinationProject
          ? {
              ...preview,
              destinationProjectId: destinationProject.id,
              destinationProjectRevision: destinationProject.revision,
              previewToken,
            }
          : {
              ...preview,
              destinationProjectId: null,
              destinationProjectRevision: null,
              previewToken,
            };
      });
    },

    async reopen(
      id: string,
      input: ReopenTaskInput,
      context: MutationContext,
      confirm?: (tx: DbTransaction, after: Task) => Promise<void>,
    ): Promise<Task> {
      return transition(id, input, context, "open", confirm);
    },

    async restore(id: string, input: RestoreTaskInput, context: MutationContext): Promise<Task> {
      requireAgentRevision(context, input.expectedRevision);
      const observed = await findTask(context.principal.userId, id, true);
      assertExpectedRevision(observed, input.expectedRevision);
      const row = await db.transaction(async (transaction) => {
        assertCanonicalTask(observed);
        const inbox = (
          await transaction
            .select({ id: taskLists.id })
            .from(taskLists)
            .where(
              and(
                eq(taskLists.userId, observed.userId),
                eq(taskLists.kind, "inbox"),
                isNull(taskLists.deletedAt),
              ),
            )
            .limit(1)
        )[0];
        if (!inbox) throw new AppError("internal_error", "The Task owner's Inbox was not found.");
        const lists = await lockLists(transaction, observed.userId, [
          observed.taskListId,
          inbox.id,
        ]);
        const projects = await lockProjects(
          transaction,
          observed.userId,
          observed.taskProjectId ? [observed.taskProjectId] : [],
        );
        const task = await lockTask(transaction, observed, context.principal.userId, true);
        if (
          task.taskRevision !== observed.taskRevision ||
          task.taskListId !== observed.taskListId ||
          task.taskProjectId !== observed.taskProjectId ||
          task.taskLifecycle !== observed.taskLifecycle ||
          task.deletedAt?.toISOString() !== observed.deletedAt?.toISOString()
        ) {
          throw revisionConflict(task.taskRevision);
        }
        assertExpectedRevision(task, input.expectedRevision);
        const sourceList = lists.find((list) => list.id === task.taskListId) ?? null;
        const activeInbox = lists.find((list) => list.id === inbox.id) ?? null;
        const restoreList =
          sourceList?.availability === "active"
            ? sourceList
            : assertActiveDestinationList(activeInbox, true);
        const sourceProject = task.taskProjectId
          ? (projects.find((project) => project.id === task.taskProjectId) ?? null)
          : null;
        const restoreProject =
          sourceList?.availability === "active" &&
          sourceProject?.listId === sourceList.id &&
          sourceProject.availability === "active" &&
          sourceProject.lifecycle === "open"
            ? sourceProject
            : null;
        const changedAt = now();
        const after = requireDatabaseRecord(
          (
            await transaction
              .update(reminders)
              .set({
                deletedAt: null,
                ...(task.taskProjectId && !restoreProject ? detachTaskAssignment() : {}),
                taskListId: restoreList.id,
                taskProjectId: restoreProject?.id ?? null,
                taskRevision: (task.taskRevision as number) + 1,
                updatedAt: changedAt,
              })
              .where(
                and(
                  eq(reminders.id, task.id),
                  eq(reminders.userId, task.userId),
                  eq(reminders.kind, "task"),
                  eq(reminders.taskRevision, task.taskRevision as number),
                  isNotNull(reminders.deletedAt),
                ),
              )
              .returning()
          )[0],
          "The Task could not be restored.",
        );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "task.restored",
            after: taskAuditState(after, context.principal.userId),
            before: taskAuditState(task, context.principal.userId),
            entityId: after.id,
            entityType: "task",
            ...context,
          }),
        );
        return after;
      });
      return serializeTask(row, context.principal.userId);
    },

    async trash(
      id: string,
      input: TrashTaskInput,
      context: MutationContext,
      confirm?: (tx: DbTransaction, after: Task) => Promise<void>,
    ): Promise<Task> {
      requireAgentRevision(context, input.expectedRevision);
      const observed = await findTask(context.principal.userId, id, false);
      assertExpectedRevision(observed, input.expectedRevision);
      const row = await db.transaction(async (transaction) => {
        const { task: before } = await lockHierarchy(transaction, observed, {
          viewerId: context.principal.userId,
          deleted: false,
        });
        assertExpectedRevision(before, input.expectedRevision);
        const changedAt = now();
        const after = requireDatabaseRecord(
          (
            await transaction
              .update(reminders)
              .set({
                deletedAt: changedAt,
                taskRevision: (before.taskRevision as number) + 1,
                updatedAt: changedAt,
              })
              .where(
                and(
                  eq(reminders.id, before.id),
                  eq(reminders.userId, before.userId),
                  eq(reminders.kind, "task"),
                  eq(reminders.taskRevision, before.taskRevision as number),
                  isNull(reminders.deletedAt),
                ),
              )
              .returning()
          )[0],
          "The Task could not be trashed.",
        );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "task.trashed",
            after: taskAuditState(after, context.principal.userId),
            before: taskAuditState(before, context.principal.userId),
            entityId: after.id,
            entityType: "task",
            ...context,
          }),
        );
        await confirm?.(transaction, serializeTask(after, context.principal.userId));
        return after;
      });
      return serializeTask(row, context.principal.userId);
    },

    async update(
      id: string,
      input: UpdateTaskInput,
      context: MutationContext,
      confirmDecision?: (tx: DbTransaction) => Promise<void>,
    ): Promise<Task> {
      requireAgentRevision(context, input.expectedRevision);
      const observed = await findTask(context.principal.userId, id, false);
      assertExpectedRevision(observed, input.expectedRevision);
      // Reserved time and the work day are the assignee's own plan: in a shared Project only
      // they set them.
      if (
        (input.scheduledAt !== undefined ||
          input.workDay !== undefined ||
          (input.timezone !== undefined && !observed.dueAt && !input.dueAt)) &&
        observed.taskProjectId !== null &&
        (observed.assigneeUserId ?? observed.userId) !== context.principal.userId &&
        (observed.userId !== context.principal.userId ||
          (await projectIsShared(db, observed.taskProjectId)))
      ) {
        throw new AppError("forbidden", "Only the person this Task is assigned to can plan it.", {
          code: "task_plan_not_assignee",
        });
      }
      const row = await db.transaction(async (transaction) => {
        const { task: before } = await lockHierarchy(transaction, observed, {
          viewerId: context.principal.userId,
          deleted: false,
        });
        assertExpectedRevision(before, input.expectedRevision);
        if (confirmDecision && before.taskLifecycle !== "open")
          throw new AppError("conflict", "This task is no longer open.");
        const changedAt = now();
        const scheduledAt =
          input.scheduledAt === undefined
            ? before.scheduledAt
            : input.scheduledAt
              ? new Date(input.scheduledAt)
              : null;
        const timezone = updatedTimezone(before, input, context.principal.userId);
        const timingChanged =
          input.dueAt !== undefined || input.scheduledAt !== undefined || timezone !== undefined;
        const updated = requireDatabaseRecord(
          (
            await transaction
              .update(reminders)
              .set({
                ...(input.activeReminder === undefined
                  ? {}
                  : { activeReminder: input.activeReminder }),
                ...(input.dueAt === undefined
                  ? {}
                  : { dueAt: input.dueAt ? new Date(input.dueAt) : null }),
                ...(input.estimateMinutes === undefined
                  ? {}
                  : { estimateMinutes: input.estimateMinutes }),
                ...(input.notes === undefined ? {} : { notes: input.notes }),
                ...(input.priority === undefined ? {} : { priority: input.priority }),
                ...(input.scheduledAt === undefined ? {} : { scheduledAt }),
                ...(input.tags === undefined ? {} : { tags: input.tags }),
                ...(timezone === undefined ? {} : { timezone }),
                ...(input.title === undefined ? {} : { title: input.title }),
                ...(input.why === undefined ? {} : { taskWhy: input.why }),
                ...(input.workDay === undefined ? {} : { taskWorkDay: input.workDay }),
                ...(input.recurrence === undefined
                  ? {}
                  : {
                      taskRecurrence: input.recurrence,
                      // An occurrence keeps the date it was planned for. A new repeat starts its
                      // own series, even on a Task that repeated before.
                      ...(input.recurrence && before.taskRecurrence === null
                        ? { taskOccurrenceDate: input.recurrence.startsOn, taskSeriesId: null }
                        : {}),
                    }),
                ...(timingChanged
                  ? {
                      status: projectedLegacyStatus(
                        before.taskLifecycle as NonNullable<TaskRow["taskLifecycle"]>,
                        scheduledAt,
                      ),
                    }
                  : {}),
                taskRevision: (before.taskRevision as number) + 1,
                updatedAt: changedAt,
              })
              .where(
                and(
                  eq(reminders.id, before.id),
                  eq(reminders.userId, before.userId),
                  eq(reminders.kind, "task"),
                  eq(reminders.taskRevision, before.taskRevision as number),
                  isNull(reminders.deletedAt),
                ),
              )
              .returning()
          )[0],
          "The Task could not be updated.",
        );
        const taskSeriesContent = seriesContentAfter(before, updated, input);
        const content = taskSeriesContent ?? ownContent(updated);
        // An occurrence-only edit keeps the original timing. A changed series deadline starts a
        // new intent, even when its reminder time did not change.
        const deadline =
          updated.taskRecurrence && content.dueAt
            ? before.taskRecurrence?.timeZone === updated.taskRecurrence.timeZone &&
              seriesContent(before).dueAt === content.dueAt
              ? before.taskDeadlineIntent
              : taskDeadlineIntent(
                  new Date(content.dueAt),
                  updated.taskOccurrenceDate,
                  updated.taskRecurrence.timeZone,
                )
            : null;
        const after =
          deadline === before.taskDeadlineIntent &&
          JSON.stringify(taskSeriesContent) === JSON.stringify(updated.taskSeriesContent)
            ? updated
            : requireDatabaseRecord(
                (
                  await transaction
                    .update(reminders)
                    .set({ taskSeriesContent, taskDeadlineIntent: deadline })
                    .where(eq(reminders.id, updated.id))
                    .returning()
                )[0],
                "The Task's repeat could not be updated.",
              );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "task.updated",
            after: taskAuditState(after, context.principal.userId),
            before: taskAuditState(before, context.principal.userId),
            entityId: after.id,
            entityType: "task",
            ...context,
          }),
        );
        await confirmDecision?.(transaction);
        return after;
      });
      return serializeTask(row, context.principal.userId);
    },
  };
}
