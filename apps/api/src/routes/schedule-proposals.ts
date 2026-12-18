import {
  calendarEvents,
  calendars,
  type Database,
  workspaceScheduleProposals as proposals,
  reminders,
} from "@personal-os/database";
import {
  DECISION_UNDO_WINDOW_MS,
  idSchema,
  type ScheduleProposal,
  type ScheduleProposalInput,
  scheduleProposalSchema,
} from "@personal-os/domain";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import type { createCalendarService } from "../calendar-service.js";
import { AppError } from "../errors.js";
import type { createTaskService } from "../task-service.js";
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
  status: r.status,
});
// Read the current source generation in the same snapshot as the pending queue.
const sourceCurrent = (w: "tasks" | "calendar") =>
  w === "tasks"
    ? sql<boolean>`EXISTS (
    SELECT 1 FROM ${reminders} r WHERE r.id=${proposals}.source_id AND r.user_id=${proposals}.user_id
    AND r.kind='task' AND r.deleted_at IS NULL AND r.task_lifecycle='open'
    AND r.task_revision::text = ${proposals}.proposal->>'expectedSourceRevision')`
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
    and(eq(proposals.userId, userId), eq(proposals.workspace, workspace), eq(proposals.id, id));
  const latest = async (userId: string, w: "tasks" | "calendar", id: string) => {
    const [record] = await db
      .select({ row: proposals, sourceCurrent: sourceCurrent(w) })
      .from(proposals)
      .where(scope(userId, w, id));
    if (!record) throw new AppError("not_found", "Decision unavailable.");
    return presented({
      ...record.row,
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
    const input = await parseBody(c, scheduleProposalSchema);
    if (input.workspace !== w)
      throw new AppError("invalid_request", "Proposal workspace mismatch.");
    const existing = await db.query.workspaceScheduleProposals.findFirst({
      where: scope(p.userId, w, input.id),
    });
    if (!existing) {
      const proposal = await prepare(p.userId, input);
      await db
        .insert(proposals)
        .values({
          userId: p.userId,
          id: input.id,
          sourceId: input.sourceId,
          workspace: w,
          proposal,
        })
        .onConflictDoNothing();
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
    async function settle(tx: Tx) {
      const result = await tx
        .update(proposals)
        .set({ status, answeredAt: now() })
        .where(and(scope(principal.userId, w, id), eq(proposals.status, "pending")))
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
          await db
            .update(proposals)
            .set({ status: "stale", answeredAt: now() })
            .where(and(scope(principal.userId, w, id), eq(proposals.status, "pending")));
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
      const [current] = await db
        .select({ current: sourceCurrent(w) })
        .from(proposals)
        .where(scope(principal.userId, w, id));
      if (!current?.current) throw changed();
      if (!(await reopen(db)).length) throw changed();
      return c.json(await latest(principal.userId, w, id));
    }
    const context = { principal, requestId: c.get("requestId") };
    const row = presented(record);
    async function settle(tx: Tx) {
      if (!(await reopen(tx)).length) throw changed();
    }
    let restored: string;
    if (w === "tasks") {
      const task = await tasks.get(row.sourceId, principal.userId);
      if (
        task.deletedAt ||
        task.lifecycle !== "open" ||
        !sameInstant(task.scheduledAt, row.scheduledAt)
      )
        throw changed();
      const saved = await tasks.update(
        row.sourceId,
        { scheduledAt: row.previousAt, expectedRevision: task.revision },
        context,
        settle,
      );
      restored = String(saved.revision);
    } else {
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
      restored = saved.updatedAt;
    }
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
