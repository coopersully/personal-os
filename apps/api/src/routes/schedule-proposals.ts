import {
  calendarEvents,
  calendars,
  type Database,
  workspaceScheduleProposals as proposals,
  taskSuggestions,
} from "@personal-os/database";
import {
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
import {
  currentTaskProposal,
  DEFAULT_TASK_SLOT_MINUTES,
  freeOnCalendars,
  PLANNING_CARD_CAP,
  placeTaskHold,
  planningRoom,
  removeTaskHold,
} from "../task-planning.js";
import type { createTaskService } from "../task-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

import { lockTaskQueue, requireOwnedOpenTask, requireTaskSlot } from "./task-queue.js";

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
const sourceCurrent = (w: "tasks" | "calendar", at: Date) =>
  w === "tasks"
    ? currentTaskProposal(at)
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
  at = new Date(),
): Promise<ScheduleProposal[]> {
  const rows = await db
    .select()
    .from(proposals)
    .where(
      and(
        eq(proposals.userId, userId),
        eq(proposals.workspace, workspace),
        eq(proposals.status, "pending"),
        sourceCurrent(workspace, at),
      ),
    )
    .orderBy(desc(proposals.createdAt));
  return rows.map(presented);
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
      .select({ row: proposals, sourceCurrent: sourceCurrent(w, now()) })
      .from(proposals)
      .where(scope(userId, w, id));
    if (!record) throw new AppError("not_found", "Decision unavailable.");
    return presented({
      ...record.row,
      status:
        record.row.status === "pending" && !record.sourceCurrent ? "stale" : record.row.status,
    });
  };
  async function prepare(userId: string, input: ScheduleProposalInput): Promise<ScheduleProposal> {
    if (input.workspace === "tasks") {
      const task = await tasks.get(input.sourceId, userId);
      if (
        String(task.revision) !== input.expectedSourceRevision ||
        task.lifecycle !== "open" ||
        task.deletedAt
      )
        throw new AppError("conflict", "This task changed.");
      // A Tasks proposal is a task and a free slot: it must be ahead and free on the calendars,
      // both when the agent proposes it and again when the person accepts it.
      const from = new Date(input.scheduledAt);
      const to = new Date(
        from.getTime() + (task.estimateMinutes ?? DEFAULT_TASK_SLOT_MINUTES) * 60_000,
      );
      if (from.getTime() <= now().getTime())
        throw new AppError("invalid_request", "Propose a time that has not passed.");
      if (!(await freeOnCalendars(db, userId, from, to, task.id)))
        throw new AppError("conflict", "That time is not free on your calendars.");
      return {
        ...input,
        title: task.title,
        previousAt: task.scheduledAt,
        endsAt: to.toISOString(),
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
  async function checkSlot(tx: Tx, userId: string, proposal: ScheduleProposal, at: Date) {
    const start = new Date(proposal.scheduledAt);
    if (
      !proposal.endsAt ||
      start <= at ||
      !(await freeOnCalendars(tx, userId, start, new Date(proposal.endsAt), proposal.sourceId))
    )
      throw new AppError("conflict", "That time is no longer available.");
  }
  async function admit(tx: Tx, userId: string, proposal: ScheduleProposal) {
    const at = now();
    await checkSlot(tx, userId, proposal, at);
    const room = await planningRoom(tx, userId, at);
    if (room.cards >= PLANNING_CARD_CAP)
      throw new AppError(
        "conflict",
        `The Tasks plan already holds ${PLANNING_CARD_CAP} cards. Wait for the owner to answer some.`,
      );
    const minutes =
      proposal.endsAt === null
        ? 0
        : (Date.parse(proposal.endsAt) - Date.parse(proposal.scheduledAt)) / 60_000;
    if (
      room.inWeek(new Date(proposal.scheduledAt)) &&
      room.plannedMinutes + minutes > room.freeMinutes / 2
    )
      throw new AppError("conflict", "That would plan more than half of this week's free time.");
  }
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
    return c.json(await listPendingScheduleProposals(db, principal.userId, workspace, now()));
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
      await db.transaction(async (tx) => {
        if (w === "tasks") {
          await lockTaskQueue(tx, p.userId);
          if (
            await tx.query.workspaceScheduleProposals.findFirst({
              where: scope(p.userId, w, input.id),
            })
          )
            return;
          if (
            await tx.query.taskSuggestions.findFirst({
              where: and(eq(taskSuggestions.userId, p.userId), eq(taskSuggestions.id, input.id)),
            })
          )
            throw new AppError("conflict", "That decision ID was already used.");
          await requireOwnedOpenTask(tx, p.userId, input.sourceId, input.expectedSourceRevision);
          await requireTaskSlot(tx, p.userId, now());
          await admit(tx, p.userId, proposal);
        }
        await tx
          .insert(proposals)
          .values({
            userId: p.userId,
            id: input.id,
            sourceId: input.sourceId,
            workspace: w,
            proposal,
          })
          .onConflictDoNothing();
      });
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
        if (w === "calendar") await prepare(principal.userId, row);
        if (w === "tasks") {
          const prepared = await prepare(principal.userId, row);
          await tasks.update(
            row.sourceId,
            { scheduledAt: row.scheduledAt, expectedRevision: Number(row.expectedSourceRevision) },
            context,
            async (tx) => {
              await lockTaskQueue(tx, principal.userId);
              // Task revision has already advanced in this transaction. The old
              // proposal is excluded from the generation-aware pending count.
              await admit(tx, principal.userId, prepared);
              await settle(tx);
              // The accepted slot also goes on the person's hideable nohmi tasks calendar.
              if (!prepared.endsAt) return;
              const hold = await placeTaskHold(tx, principal, context.requestId, {
                taskId: row.sourceId,
                at: now(),
                proposalId: id,
                title: row.title,
                startsAt: row.scheduledAt,
                endsAt: prepared.endsAt,
                timezone: row.timezone,
              });
              await tx
                .update(proposals)
                .set({
                  proposal: sql`jsonb_set(${proposals.proposal}, '{holdEventId}', to_jsonb(${hold}::text))`,
                })
                .where(scope(principal.userId, w, id));
            },
          );
        } else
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
   * The ten-second Undo of a Tasks answer. A skip returns the proposal to the queue. An accept
   * puts the Task's reserved time back and returns the proposal too, but only while the Task
   * still holds the accepted time; anything newer is a conflict and nothing changes.
   */
  app.post(root + "/:id/undo", requireHuman, async (c) => {
    const principal = c.get("principal"),
      w = workspaces.parse(c.req.param("workspace")),
      id = idSchema.parse(c.req.param("id"));
    if (w !== "tasks") throw new AppError("invalid_request", "Only Tasks decisions can be undone.");
    if (!principal.scopes.has("tasks:write"))
      throw new AppError("forbidden", "Workspace write access required.");
    const row = await latest(principal.userId, w, id);
    if (row.status === "pending") return c.json(row);
    if (row.status === "declined") {
      await db.transaction(async (tx) => {
        await lockTaskQueue(tx, principal.userId);
        await requireTaskSlot(tx, principal.userId, now());
        await admit(tx, principal.userId, row);
        const reopened = await tx
          .update(proposals)
          .set({ status: "pending", answeredAt: null })
          .where(
            and(
              scope(principal.userId, w, id),
              eq(proposals.status, "declined"),
              sourceCurrent(w, now()),
            ),
          )
          .returning({ id: proposals.id });
        if (!reopened.length) throw new AppError("conflict", "This decision changed.");
      });
      return c.json(await latest(principal.userId, w, id));
    }
    if (row.status !== "accepted") throw new AppError("conflict", "This decision changed.");
    const task = await tasks.get(row.sourceId, principal.userId);
    if (
      task.lifecycle !== "open" ||
      task.deletedAt ||
      task.revision !== Number(row.expectedSourceRevision) + 1 ||
      !task.scheduledAt ||
      Date.parse(task.scheduledAt) !== Date.parse(row.scheduledAt)
    )
      throw new AppError("conflict", "This task changed.");
    await tasks.update(
      row.sourceId,
      { scheduledAt: row.previousAt, expectedRevision: task.revision },
      { principal, requestId: c.get("requestId") },
      async (tx) => {
        await lockTaskQueue(tx, principal.userId);
        await requireTaskSlot(tx, principal.userId, now());
        if (row.holdEventId)
          await removeTaskHold(tx, principal.userId, row.sourceId, row.holdEventId, now());
        await admit(tx, principal.userId, row);
        const result = await tx
          .update(proposals)
          .set({
            status: "pending",
            answeredAt: null,
            proposal: sql`jsonb_set(${proposals.proposal}, '{expectedSourceRevision}', to_jsonb(${String(task.revision + 1)}::text)) - 'holdEventId'`,
          })
          .where(and(scope(principal.userId, w, id), eq(proposals.status, "accepted")))
          .returning({ id: proposals.id });
        if (!result.length) throw new AppError("conflict", "This decision changed.");
      },
    );
    return c.json(await latest(principal.userId, w, id));
  });
}
