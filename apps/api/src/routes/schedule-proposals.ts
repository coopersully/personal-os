import {
  calendarEvents,
  calendars,
  type Database,
  projectMembers,
  workspaceScheduleProposals as proposals,
  reminders,
  taskProjects,
} from "@personal-os/database";
import {
  DECISION_UNDO_WINDOW_MS,
  idSchema,
  type ScheduleProposal,
  type ScheduleProposalInput,
  scheduleProposalSchema,
} from "@personal-os/domain";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import type { createCalendarService } from "../calendar-service.js";
import { AppError } from "../errors.js";
import type { createTaskService } from "../task-service.js";
import { projectIsShared } from "../task-sharing-access.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Dependencies = {
  db: Database;
  calendar: Pick<ReturnType<typeof createCalendarService>, "getEvent" | "updateEvent">;
  tasks: Pick<ReturnType<typeof createTaskService>, "get" | "update">;
  now: () => Date;
};
const workspaces = z.enum(["calendar", "tasks"]);
const choices = z.object({ choice: z.enum(["accept", "decline"]) });
const presented = (r: typeof proposals.$inferSelect): ScheduleProposal => ({
  ...r.proposal,
  id: r.proposal.id.toLowerCase(),
  sourceId: r.proposal.sourceId.toLowerCase(),
  status: r.status,
});
// Until shared decisions can bind the assignee at both presentation and
// settlement, hide choices that predate the last departure as well as active shares.
const visibleChoice = (workspace: "tasks" | "calendar") =>
  workspace === "tasks"
    ? sql<boolean>`EXISTS (
    SELECT 1 FROM ${reminders} r
    WHERE r.id = ${proposals}.source_id AND r.user_id = ${proposals}.user_id
    AND r.id::text = lower(${proposals}.proposal->>'sourceId')
    AND ${proposals}.proposal->>'workspace' = 'tasks'
    AND lower(${proposals}.proposal->>'id') = ${proposals}.id::text
    AND r.kind = 'task' AND r.deleted_at IS NULL
    AND COALESCE(r.assignee_user_id, r.user_id) = r.user_id
    AND NOT EXISTS (SELECT 1 FROM ${projectMembers} m
      WHERE m.project_id = r.task_project_id
      AND (m.state='active' OR m.left_at >= ${proposals}.created_at)))`
    : undefined;

// Joining a Project locks it for update. Lock that parent before the Task,
// then recheck placement and membership before taking any proposal lock.
export async function lockPersonalScheduleTask(tx: Tx, userId: string, sourceId: string) {
  const scope = and(
    eq(reminders.id, sourceId),
    eq(reminders.userId, userId),
    eq(reminders.kind, "task"),
    isNull(reminders.deletedAt),
  );
  const [observed] = await tx
    .select({ projectId: reminders.taskProjectId })
    .from(reminders)
    .where(scope);
  if (!observed) throw new AppError("not_found", "Decision unavailable.");
  const { projectId } = observed;
  if (projectId) {
    const [project] = await tx
      .select({ id: taskProjects.id })
      .from(taskProjects)
      .where(
        and(
          eq(taskProjects.id, projectId),
          eq(taskProjects.userId, userId),
          isNull(taskProjects.deletedAt),
        ),
      )
      .for("share");
    if (!project || (await projectIsShared(tx, projectId)))
      throw new AppError("not_found", "Decision unavailable.");
  }
  const [task] = await tx
    .select({
      projectId: reminders.taskProjectId,
      assignee: reminders.assigneeUserId,
      revision: reminders.taskRevision,
      lifecycle: reminders.taskLifecycle,
    })
    .from(reminders)
    .where(scope)
    .for("share");
  if (!task || task.projectId !== projectId || (task.assignee ?? userId) !== userId)
    throw new AppError("not_found", "Decision unavailable.");
  if (task.lifecycle !== "open" || !task.revision)
    throw new AppError("conflict", "The decision changed.");
  return String(task.revision);
}

// Read the current source generation in the same snapshot as the pending queue.
const sourceCurrent = (w: "tasks" | "calendar") =>
  w === "tasks"
    ? sql<boolean>`EXISTS (
    SELECT 1 FROM ${reminders} r WHERE r.id=${proposals}.source_id AND r.user_id=${proposals}.user_id
    AND r.kind='task' AND r.deleted_at IS NULL AND r.task_lifecycle='open'
    AND (r.task_revision - CASE WHEN ${proposals}.status='accepted' THEN 1 ELSE 0 END)::text = ${proposals}.proposal->>'expectedSourceRevision')`
    : sql<boolean>`EXISTS (SELECT 1 FROM ${calendarEvents} e JOIN ${calendars} c ON c.id=e.calendar_id AND c.user_id=e.user_id
      WHERE e.id=${proposals}.source_id AND e.user_id=${proposals}.user_id
      AND e.deleted_at IS NULL AND e.provider='local' AND c.provider='local' AND c.is_writable
      AND e.remote_event_id IS NULL AND e.block_source_event_id IS NULL AND e.status<>'cancelled'
      AND e.recurrence='[]'::jsonb AND e.attendees='[]'::jsonb AND NOT e.all_day
      AND date_trunc('milliseconds',e.updated_at)=(${proposals}.proposal->>'expectedSourceRevision')::timestamptz
      AND NOT EXISTS(SELECT 1 FROM ${calendarEvents} b WHERE b.block_source_event_id=e.id AND b.user_id=e.user_id AND b.deleted_at IS NULL))`;

/** Pending proposals whose source is unchanged, newest first: the yes/no queue for one workspace. */
export async function listPendingScheduleProposals(
  db: Database,
  userId: string,
  workspace: "tasks" | "calendar",
): Promise<ScheduleProposal[]> {
  const rows = await db
    .select()
    .from(proposals)
    .where(
      and(
        eq(proposals.userId, userId),
        eq(proposals.workspace, workspace),
        eq(proposals.status, "pending"),
        visibleChoice(workspace),
        sourceCurrent(workspace),
      ),
    )
    .orderBy(desc(proposals.createdAt));
  return rows.map(presented);
}

/**
 * Check a proposal against its source as it is now and fill in what the person sees. Shared by
 * the coordinator's route and the Calendar agent's clash decisions.
 */
export function scheduleProposalPreparer({
  db,
  calendar,
  tasks,
}: Pick<Dependencies, "db" | "calendar" | "tasks">) {
  async function prepare(userId: string, input: ScheduleProposalInput): Promise<ScheduleProposal> {
    if (input.workspace === "tasks") {
      const task = await tasks.get(input.sourceId, userId);
      if (
        (task.assigneeUserId ?? userId) !== userId ||
        (task.projectId && (await projectIsShared(db, task.projectId)))
      )
        throw new AppError("not_found", "Decision unavailable.");
      if (
        String(task.revision) !== input.expectedSourceRevision ||
        task.lifecycle !== "open" ||
        task.deletedAt
      )
        throw new AppError("conflict", "This task changed.");
      return {
        ...input,
        title: task.title,
        previousAt: task.scheduledAt,
        endsAt: null,
        timezone: task.timezone ?? "UTC",
        status: "pending",
      };
    }
    const event = await calendar.getEvent(input.sourceId, userId);
    if (
      event.provider !== "local" ||
      event.remoteEventId ||
      event.blockSourceEventId ||
      event.blocks.length ||
      event.attendees?.length ||
      event.recurrence.length ||
      event.status === "cancelled" ||
      event.allDay
    )
      throw new AppError("invalid_request", "Open this event in Calendar to review it.");
    const source = await db.query.calendars.findFirst({
      where: and(eq(calendars.id, event.calendarId), eq(calendars.userId, userId)),
      columns: { isWritable: true, provider: true },
    });
    if (!source?.isWritable || source.provider !== "local")
      throw new AppError("forbidden", "This calendar cannot be edited here.");
    if (event.updatedAt !== input.expectedSourceRevision)
      throw new AppError("conflict", "This event changed.");
    const duration = Date.parse(event.endsAt) - Date.parse(event.startsAt);
    return {
      ...input,
      title: event.title,
      previousAt: event.startsAt,
      endsAt: new Date(Date.parse(input.scheduledAt) + duration).toISOString(),
      timezone: event.timezone,
      status: "pending",
    };
  }
  return prepare;
}

export function registerScheduleProposals(
  app: Hono<AppEnv>,
  { db, calendar, tasks, now }: Dependencies,
) {
  const root = "/v1/decisions/schedule/:workspace";
  const scope = (userId: string, workspace: "tasks" | "calendar", id: string) =>
    and(
      eq(proposals.userId, userId),
      eq(proposals.workspace, workspace),
      eq(proposals.id, id),
      visibleChoice(workspace),
    );
  const latest = async (userId: string, w: "tasks" | "calendar", id: string) => {
    const [record] = await db
      .select({ row: proposals, sourceCurrent: sourceCurrent(w) })
      .from(proposals)
      .where(scope(userId, w, id));
    if (!record) throw new AppError("not_found", "Decision unavailable.");
    return presented({
      ...record.row,
      // A stale Task may have moved out of another planner's Project.
      ...(w === "tasks" && !record.sourceCurrent
        ? { proposal: { ...record.row.proposal, previousAt: null, timezone: "UTC" } }
        : {}),
      status:
        record.row.status === "pending" && !record.sourceCurrent ? "stale" : record.row.status,
    });
  };
  const prepare = scheduleProposalPreparer({ db, calendar, tasks });
  app.use(root + "/*", async (c, next) => {
    const workspace = workspaces.parse(c.req.path.split("/")[4]);
    if (!c.get("principal").scopes.has(`${workspace}:read`))
      throw new AppError("forbidden", "Workspace read access required.");
    await next();
  });
  app.get(root, requireHuman, async (c) => {
    const workspace = workspaces.parse(c.req.param("workspace"));
    const principal = c.get("principal");
    if (!principal.scopes.has(`${workspace}:read`))
      throw new AppError("forbidden", "Workspace read access required.");
    return c.json(await listPendingScheduleProposals(db, principal.userId, workspace));
  });
  app.post(root, requireScope("today:publish"), async (c) => {
    const w = workspaces.parse(c.req.param("workspace"));
    const p = c.get("principal");
    if (!p.scopes.has(`${w}:read`))
      throw new AppError("forbidden", "Workspace read access required.");
    // PostgreSQL canonicalizes UUID columns, while historical JSON preserves case.
    const body = await parseBody(c, scheduleProposalSchema);
    const input = { ...body, id: body.id.toLowerCase(), sourceId: body.sourceId.toLowerCase() };
    if (input.workspace !== w)
      throw new AppError("invalid_request", "Proposal workspace mismatch.");
    const [existing] = await db
      .select({ id: proposals.id })
      .from(proposals)
      .where(
        and(eq(proposals.userId, p.userId), eq(proposals.workspace, w), eq(proposals.id, input.id)),
      );
    if (!existing) {
      const proposal = await prepare(p.userId, input);
      const save = (reader: Database) =>
        reader
          .insert(proposals)
          .values({
            userId: p.userId,
            id: input.id,
            sourceId: input.sourceId,
            workspace: w,
            proposal,
          })
          .onConflictDoNothing();
      if (w === "tasks") {
        await db.transaction(async (tx) => {
          if (
            (await lockPersonalScheduleTask(tx, p.userId, input.sourceId)) !==
            input.expectedSourceRevision
          )
            throw new AppError("conflict", "This task changed.");
          await save(tx);
        });
      } else await save(db);
    }
    const saved = await latest(p.userId, w, input.id);
    if (
      Object.entries(input).some(
        ([key, value]) => value !== saved[key as keyof ScheduleProposalInput],
      )
    )
      throw new AppError("conflict", "That proposal ID was already used.");
    return c.json(saved);
  });
  app.get(root + "/:id", requireHuman, async (c) =>
    c.json(
      await latest(
        c.get("principal").userId,
        workspaces.parse(c.req.param("workspace")),
        idSchema.parse(c.req.param("id")),
      ),
    ),
  );
  app.post(root + "/:id/answer", requireHuman, async (c) => {
    const principal = c.get("principal"),
      w = workspaces.parse(c.req.param("workspace")),
      id = idSchema.parse(c.req.param("id"));
    if (!principal.scopes.has(`${w}:write`))
      throw new AppError("forbidden", "Workspace write access required.");
    const { choice } = await parseBody(c, choices);
    const row = await latest(principal.userId, w, id),
      status = choice === "accept" ? "accepted" : "declined";
    if (row.status === status) return c.json(row);
    if (row.status !== "pending")
      throw new AppError("conflict", "This decision was already handled.");
    // Undo can reopen this ID at a different source revision while an older
    // acceptance is failing. Never stale or settle that newer question.
    const pending = and(
      scope(principal.userId, w, id),
      eq(proposals.status, "pending"),
      w === "tasks"
        ? sql`${proposals.proposal}->>'expectedSourceRevision' = ${row.expectedSourceRevision}`
        : undefined,
    );
    async function settle(tx: Tx) {
      if (
        w === "tasks" &&
        choice === "decline" &&
        (await lockPersonalScheduleTask(tx, principal.userId, row.sourceId)) !==
          row.expectedSourceRevision
      )
        throw new AppError("conflict", "The decision changed.");
      const result = await tx
        .update(proposals)
        .set({ status, answeredAt: now() })
        .where(pending)
        .returning({ id: proposals.id });
      if (!result.length) throw new AppError("conflict", "This decision was already handled.");
    }
    const context = { principal, requestId: c.get("requestId") };
    if (choice === "decline") await db.transaction(settle);
    else
      try {
        await prepare(principal.userId, row);
        if (w === "tasks")
          await tasks.update(
            row.sourceId,
            { scheduledAt: row.scheduledAt, expectedRevision: Number(row.expectedSourceRevision) },
            context,
            settle,
          );
        else
          await calendar.updateEvent(
            row.sourceId,
            {
              startsAt: row.scheduledAt,
              ...(row.endsAt ? { endsAt: row.endsAt } : {}),
              expectedUpdatedAt: row.expectedSourceRevision,
              expectedBlockUpdatedAtById: {},
            },
            context,
            settle,
          );
      } catch (error) {
        if (
          error instanceof AppError &&
          ["conflict", "not_found", "invalid_request", "forbidden"].includes(error.code)
        )
          await db.update(proposals).set({ status: "stale", answeredAt: now() }).where(pending);
        throw error;
      }
    return c.json(await latest(principal.userId, w, id));
  });
  /**
   * The inverse of an answer, for a short window after it: a decline reopens the question; an
   * accept moves the task or event back to its previous time and reopens the question against
   * that restored source. Refused once the window passes or the source changed since.
   */
  app.post(root + "/:id/undo", requireHuman, async (c) => {
    const principal = c.get("principal"),
      w = workspaces.parse(c.req.param("workspace")),
      id = idSchema.parse(c.req.param("id"));
    if (!principal.scopes.has(`${w}:write`))
      throw new AppError("forbidden", "Workspace write access required.");
    const [record] = await db
      .select()
      .from(proposals)
      .where(scope(principal.userId, w, id));
    if (!record) throw new AppError("not_found", "Decision unavailable.");
    if (record.status === "pending") return c.json(await latest(principal.userId, w, id));
    if (record.status !== "accepted" && record.status !== "declined")
      throw new AppError("conflict", "This decision can no longer be undone.");
    if (
      !record.answeredAt ||
      now().getTime() - record.answeredAt.getTime() > DECISION_UNDO_WINDOW_MS
    )
      throw new AppError("conflict", "The time to undo this decision has passed.");
    const answered = record.status;
    const reopen = (tx: Tx | Database, expectedSourceRevision?: string) =>
      tx
        .update(proposals)
        .set({
          status: "pending",
          answeredAt: null,
          ...(expectedSourceRevision
            ? { proposal: { ...record.proposal, expectedSourceRevision } }
            : {}),
        })
        .where(and(scope(principal.userId, w, id), eq(proposals.status, answered)))
        .returning({ id: proposals.id });
    const changed = () => new AppError("conflict", "This changed since you answered.");
    if (answered === "declined") {
      // A decline wrote nothing else; reopen only while the question still applies.
      await db.transaction(async (tx) => {
        if (w === "tasks") await lockPersonalScheduleTask(tx, principal.userId, record.sourceId);
        const [current] = await tx
          .select({ current: sourceCurrent(w) })
          .from(proposals)
          .where(scope(principal.userId, w, id))
          .for("update");
        if (!current?.current || !(await reopen(tx)).length) throw changed();
      });
      return c.json(await latest(principal.userId, w, id));
    }
    const context = { principal, requestId: c.get("requestId") };
    const row = presented(record);
    async function settle(tx: Tx) {
      if (!(await reopen(tx)).length) throw changed();
    }
    if (w === "tasks") {
      const task = await tasks.get(row.sourceId, principal.userId);
      if (
        task.deletedAt ||
        String(task.revision - 1) !== row.expectedSourceRevision ||
        task.lifecycle !== "open" ||
        !sameInstant(task.scheduledAt, row.scheduledAt)
      )
        throw changed();
      await tasks.update(
        row.sourceId,
        { scheduledAt: row.previousAt, expectedRevision: task.revision },
        context,
        async (tx) => {
          const restored = await lockPersonalScheduleTask(tx, principal.userId, row.sourceId);
          if (!(await reopen(tx, restored)).length) throw changed();
        },
      );
      return c.json(await latest(principal.userId, w, id));
    }
    const event = await calendar.getEvent(row.sourceId, principal.userId);
    if (
      event.status === "cancelled" ||
      !sameInstant(event.startsAt, row.scheduledAt) ||
      (row.endsAt && !sameInstant(event.endsAt, row.endsAt)) ||
      !row.previousAt
    )
      throw changed();
    const duration = Date.parse(event.endsAt) - Date.parse(event.startsAt);
    const saved = await calendar.updateEvent(
      row.sourceId,
      {
        startsAt: row.previousAt,
        endsAt: new Date(Date.parse(row.previousAt) + duration).toISOString(),
        expectedUpdatedAt: event.updatedAt,
        expectedBlockUpdatedAtById: {},
      },
      context,
      settle,
    );
    const restored = saved.updatedAt;
    // The question is reopened against the restored source, so it can be answered again.
    await db
      .update(proposals)
      .set({ proposal: { ...record.proposal, expectedSourceRevision: restored } })
      .where(and(scope(principal.userId, w, id), eq(proposals.status, "pending")));
    return c.json(await latest(principal.userId, w, id));
  });
}

const sameInstant = (a: string | null, b: string | null) =>
  a === b || (a !== null && b !== null && Date.parse(a) === Date.parse(b));
