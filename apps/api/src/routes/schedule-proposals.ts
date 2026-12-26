import {
  calendarAgentEvents,
  calendarEvents,
  calendars,
  type Database,
  projectMembers,
  workspaceScheduleProposals as proposals,
  reminders,
  sessions,
  taskProjects,
  users,
  weekPlans,
  workspaceChatMessages,
} from "@personal-os/database";
import {
  DECISION_UNDO_WINDOW_MS,
  idSchema,
  nextDecisionRevision,
  type ScheduleProposal,
  type ScheduleProposalInput,
  scheduleDecisionAnswerSchema,
  scheduleDecisionUndoSchema,
  scheduleProposalSchema,
} from "@personal-os/domain";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import {
  type AuthenticatedPrincipal,
  accountEntitlementFields,
  accountEntitlements,
  unrestricted,
} from "../auth/account-entitlements.js";
import { readCalendarAvailability } from "../calendar/availability.js";
import {
  bindCalendarProposal,
  fixedRepairReason,
  generation,
  guardRepair,
  guardRepairDestination,
  lockRepairSource,
  nextGeneration,
  RepairSourceBusy,
  repairCurrent,
  type StoredProposal,
  slotHasPassed,
} from "../calendar/repair.js";
import type { createCalendarService } from "../calendar/service.js";
import { AppError } from "../errors.js";
import type { createTaskService } from "../tasks/service.js";
import { projectIsShared } from "../tasks/sharing-access.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, parseOptionalBody, personOrDirectedAgent, requireScope } from "./support.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Dependencies = {
  db: Database;
  calendar: Pick<ReturnType<typeof createCalendarService>, "getEvent" | "updateEvent">;
  tasks: Pick<ReturnType<typeof createTaskService>, "get" | "update">;
  now: () => Date;
};
// An answer is an interactive action. Recheck the dispatch revision after
// any proposal wait, then hold both grants through commit. Never queue behind
// a writer that may already hold the account and need the source or decision.
async function requireScheduleAuthority(
  tx: Tx,
  principal: Principal & Partial<Pick<AuthenticatedPrincipal, "entitlements">>,
  now: () => Date,
) {
  // An agent has no session to hold open. Its access was checked when this request arrived, like
  // every other change it can make to the same task or event.
  if (principal.actorType === "agent") return;
  const { userId, actorId, sessionId, entitlements } = principal;
  const denied = () => new AppError("forbidden", "This session or workspace access changed.");
  if (
    principal.actorType !== "user" ||
    actorId !== userId ||
    !sessionId ||
    !entitlements ||
    entitlements.userId !== userId
  )
    throw denied();
  try {
    const [record] = await tx
      .select({ account: accountEntitlementFields, expiresAt: sessions.expiresAt })
      .from(users)
      .innerJoin(sessions, eq(sessions.userId, users.id))
      .where(and(eq(users.id, userId), eq(sessions.id, sessionId)))
      .for("share", { noWait: true });
    if (!record || record.expiresAt <= now()) throw denied();
    const current = accountEntitlements(record.account);
    if (current.revision !== entitlements.revision || !unrestricted(current.workspaces))
      throw denied();
  } catch (error) {
    if (
      error instanceof Error &&
      error.cause instanceof Error &&
      "code" in error.cause &&
      error.cause.code === "55P03"
    )
      throw denied();
    throw error;
  }
}

const workspaces = z.enum(["calendar", "tasks"]);
// Pre-versioned callers can only act on the original choice and its first Undo.
// Validate every supplied revision with the same strict schema as Today.
const choices = scheduleDecisionAnswerSchema.partial({ expectedRevision: true });
const undo = scheduleDecisionUndoSchema.partial();
const sameGeneration = (p: StoredProposal) =>
  and(
    sql`coalesce(${proposals.proposal}->>'decisionRevision', '1') = ${generation(p)}`,
    p.workspace === "tasks"
      ? sql`${proposals.proposal}->>'expectedSourceRevision' = ${p.expectedSourceRevision}`
      : undefined,
  );
const presented = (r: typeof proposals.$inferSelect): ScheduleProposal => {
  const {
    repair: _repair,
    acceptedSourceRevision: _acceptedSourceRevision,
    undoOfRevision: _undoOfRevision,
    ...visible
  } = r.proposal as StoredProposal;
  visible.id = visible.id.toLowerCase();
  visible.sourceId = visible.sourceId.toLowerCase();
  visible.decisionRevision = generation(visible);
  return { ...visible, status: r.status };
};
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
    AND (r.task_project_id IS NULL OR EXISTS (SELECT 1 FROM ${taskProjects} p
      WHERE p.id = r.task_project_id AND p.user_id = r.user_id AND p.deleted_at IS NULL))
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

// Both services call settlement inside their source transaction, after the write.
async function sourceRevision(tx: Tx, userId: string, w: "tasks" | "calendar", sourceId: string) {
  if (w === "tasks") return lockPersonalScheduleTask(tx, userId, sourceId);
  const [restored] = await tx
    .select({ value: calendarEvents.updatedAt })
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, sourceId), eq(calendarEvents.userId, userId)));
  if (!restored?.value) throw new AppError("conflict", "The source changed.");
  return restored.value.toISOString();
}

// Read the current source generation in the same snapshot as the pending queue.
// A week the person skipped asks nothing until they resume it.
const sourceCurrent = (w: "tasks" | "calendar") =>
  w === "tasks"
    ? sql<boolean>`EXISTS (
    SELECT 1 FROM ${reminders} r WHERE r.id=${proposals}.source_id AND r.user_id=${proposals}.user_id
    AND r.kind='task' AND r.deleted_at IS NULL AND r.task_lifecycle='open'
    AND (r.task_revision - CASE WHEN ${proposals}.status='accepted' THEN 1 ELSE 0 END)::text = ${proposals}.proposal->>'expectedSourceRevision')
    AND NOT (${proposals}.status='pending' AND EXISTS (SELECT 1 FROM ${weekPlans} w
      WHERE w.user_id=${proposals}.user_id AND w.skipped_at IS NOT NULL
      AND w.week_of::text = ${proposals}.proposal->>'weekOf'))`
    : sql<boolean>`EXISTS (SELECT 1 FROM ${calendarEvents} e JOIN ${calendars} c ON c.id=e.calendar_id AND c.user_id=e.user_id
      WHERE e.id=${proposals}.source_id AND e.user_id=${proposals}.user_id
      AND (${proposals}.proposal ? 'repair' OR NOT EXISTS (
        SELECT 1 FROM ${workspaceChatMessages} m
        WHERE m.user_id=${proposals}.user_id AND m.workspace='calendar'
          AND m.idempotency_key LIKE 'calendar-conflict:%'
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(m.record_refs) ref
            WHERE ref->>'kind' = 'schedule_proposal' AND lower(ref->>'id') = ${proposals}.id::text)))
      AND c.deleted_at IS NULL AND e.deleted_at IS NULL AND e.provider='local' AND c.provider='local' AND c.is_writable
      AND e.raw->'nohmiTaskHold' IS NULL
      AND NOT EXISTS (SELECT 1 FROM ${calendarAgentEvents} a
        WHERE a.user_id=e.user_id AND a.event_id=e.id AND a.status='added')
      AND e.remote_event_id IS NULL AND e.block_source_event_id IS NULL AND e.status<>'cancelled'
      AND e.recurrence='[]'::jsonb AND e.attendees='[]'::jsonb AND NOT e.all_day
      AND date_trunc('milliseconds',e.updated_at)=(${proposals}.proposal->>'expectedSourceRevision')::timestamptz
      AND NOT EXISTS(SELECT 1 FROM ${calendarEvents} b WHERE b.block_source_event_id=e.id AND b.user_id=e.user_id AND b.deleted_at IS NULL))`;

/** Pending proposals whose source is unchanged, newest first: the yes/no queue for one workspace. */
export async function listPendingScheduleProposals(
  db: Database,
  userId: string,
  workspace: "tasks" | "calendar",
  now = new Date(),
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
  const visible = [];
  try {
    for (const row of rows)
      if (await repairCurrent(db, userId, row.proposal, now)) visible.push(presented(row));
    return visible;
  } catch (error) {
    // Today validates deferrals through this queue after its upsert. Refuse
    // confirmation and propagate the rollback without retiring the choice.
    if (error instanceof RepairSourceBusy)
      throw new AppError("conflict", error.message, error.details);
    throw error;
  }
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
      // An undated task has no zone of its own, so its card reads in the person's.
      const person = task.timezone
        ? null
        : await db.query.users.findFirst({
            where: eq(users.id, userId),
            columns: { planningTimezone: true },
          });
      return {
        ...input,
        title: task.title,
        previousAt: task.scheduledAt,
        endsAt: null,
        timezone: task.timezone ?? person?.planningTimezone ?? "UTC",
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
    const reason = await fixedRepairReason(db, userId, event.id);
    if (reason) throw new AppError("conflict", reason);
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
  const scope = (
    userId: string,
    workspace: "tasks" | "calendar",
    id: string,
    check: "current" | "visible" = "visible",
  ) =>
    and(
      eq(proposals.userId, userId),
      eq(proposals.workspace, workspace),
      eq(proposals.id, id),
      visibleChoice(workspace),
      check === "current" ? sourceCurrent(workspace) : undefined,
    );
  const readRecord = async (userId: string, w: "tasks" | "calendar", id: string) => {
    const [record] = await db
      .select({ row: proposals, sourceCurrent: sourceCurrent(w) })
      .from(proposals)
      .where(scope(userId, w, id));
    if (!record) throw new AppError("not_found", "Decision unavailable.");
    return {
      ...record.row,
      undoOfRevision:
        record.row.status === "pending" ? record.row.proposal.undoOfRevision : undefined,
      // A stale Task may have moved out of another planner's Project.
      ...(w === "tasks" && !record.sourceCurrent
        ? { proposal: { ...record.row.proposal, previousAt: null, timezone: "UTC" } }
        : {}),
      status:
        record.row.status === "pending" &&
        (!record.sourceCurrent || !(await repairCurrent(db, userId, record.row.proposal, now())))
          ? ("stale" as const)
          : record.row.status,
    };
  };
  const latest = async (userId: string, w: "tasks" | "calendar", id: string) => {
    const record = await readRecord(userId, w, id);
    const result = presented(record);
    // A real inverse can commit after its slot elapsed. Keep the receipt
    // separate from the stale presentation and out of the pending queue.
    if (record.undoOfRevision) result.undoOfRevision = record.undoOfRevision;
    return result;
  };
  const prepare = scheduleProposalPreparer({ db, calendar, tasks });
  /** A week's plan offered this time because it was free. A meeting may have taken it since. */
  async function guardPlannedTime(tx: Tx, userId: string, proposal: StoredProposal) {
    if (!proposal.weekOf || !proposal.endsAt) return;
    const { conflicts } = await readCalendarAvailability(tx, {
      userId,
      from: new Date(proposal.scheduledAt),
      to: new Date(proposal.endsAt),
      now: now(),
    });
    if (conflicts.length)
      throw new AppError("conflict", "That time is no longer free. Plan the week again.");
  }
  app.use(root + "/*", async (c, next) => {
    const workspace = workspaces.parse(c.req.path.split("/")[4]);
    if (!c.get("principal").scopes.has(`${workspace}:read`))
      throw new AppError("forbidden", "Workspace read access required.");
    await next();
  });
  app.get(root, personOrDirectedAgent(), async (c) => {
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
      await db.transaction(async (tx) => {
        if (
          w === "tasks" &&
          (await sourceRevision(tx, p.userId, w, input.sourceId)) !== input.expectedSourceRevision
        )
          throw new AppError("conflict", "This task changed.");
        await tx
          .insert(proposals)
          .values({
            userId: p.userId,
            id: input.id,
            sourceId: input.sourceId,
            workspace: w,
            proposal: await bindCalendarProposal(tx, p.userId, proposal, now()),
          })
          .onConflictDoNothing();
        // Insertion can wait on the source or a competing delivery.
        if (slotHasPassed(proposal, now())) throw new AppError("conflict", "This time has passed.");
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
  app.get(root + "/:id", personOrDirectedAgent(), async (c) =>
    c.json(
      await latest(
        c.get("principal").userId,
        workspaces.parse(c.req.param("workspace")),
        idSchema.parse(c.req.param("id")),
      ),
    ),
  );
  app.post(root + "/:id/answer", personOrDirectedAgent(), async (c) => {
    const principal = c.get("principal"),
      w = workspaces.parse(c.req.param("workspace")),
      id = idSchema.parse(c.req.param("id"));
    if (!principal.scopes.has(`${w}:write`))
      throw new AppError("forbidden", "Workspace write access required.");
    const { choice, expectedRevision } = await parseBody(c, choices);
    const record = await readRecord(principal.userId, w, id);
    const stored = record.proposal as StoredProposal;
    const expected = expectedRevision ?? "1";
    const row = presented(record),
      status = choice === "accept" ? "accepted" : "declined";
    // Only the immediate successor can acknowledge this command after a lost response.
    // Undo advances the revision again, even if the person later makes the same choice.
    if (row.status === status && generation(stored) === nextDecisionRevision(expected, expected)) {
      await db.transaction((tx) => requireScheduleAuthority(tx, principal, now));
      return c.json(row);
    }
    if (expected !== generation(stored)) throw new AppError("conflict", "This decision changed.");
    if (row.status !== "pending")
      throw new AppError("conflict", "This decision was already handled.");
    async function settle(tx: Tx) {
      if (
        w === "tasks" &&
        choice === "decline" &&
        (await lockPersonalScheduleTask(tx, principal.userId, row.sourceId)) !==
          row.expectedSourceRevision
      )
        throw new AppError("conflict", "The decision changed.");
      const proposal = nextGeneration(stored);
      if (status === "accepted")
        proposal.acceptedSourceRevision = await sourceRevision(
          tx,
          principal.userId,
          w,
          row.sourceId,
        );
      const pending = and(
        scope(principal.userId, w, id, status === "declined" ? "current" : "visible"),
        eq(proposals.status, "pending"),
        sameGeneration(stored),
      );
      // Acceptance already holds the source lock. Wait for the decision next
      // before starting the person's Undo window, then repeat the guarded write.
      const [locked] = await tx
        .select({ id: proposals.id })
        .from(proposals)
        .where(pending)
        .for("update");
      if (!locked) throw new AppError("conflict", "This decision was already handled.");
      await requireScheduleAuthority(tx, principal, now);
      // An unrelated appointment can move into the slot while we wait for this lock.
      if (w === "tasks" && choice === "accept")
        await guardPlannedTime(tx, principal.userId, stored);
      if (w === "calendar" && choice === "accept")
        await guardRepairDestination(tx, principal.userId, stored, now());
      if (w === "calendar" && choice === "decline") {
        // The proposal lock may have waited past a cancellation or a changed clash.
        // Never wait on a source while holding the proposal: editors lock in reverse.
        try {
          const [source] = await tx
            .select({ id: calendarEvents.id })
            .from(calendarEvents)
            .innerJoin(calendars, eq(calendars.id, calendarEvents.calendarId))
            .where(
              and(
                eq(calendarEvents.userId, principal.userId),
                eq(calendars.userId, principal.userId),
                eq(calendarEvents.id, row.sourceId),
              ),
            )
            .for("share", { noWait: true });
          if (!source || !(await repairCurrent(tx, principal.userId, stored, now())))
            throw new AppError("conflict", "This decision changed.");
        } catch (error) {
          if (
            error instanceof RepairSourceBusy ||
            (error instanceof Error &&
              error.cause instanceof Error &&
              "code" in error.cause &&
              error.cause.code === "55P03")
          )
            throw new AppError("conflict", "This decision changed.");
          throw error;
        }
      }
      const result = await tx
        .update(proposals)
        .set({ status, answeredAt: now(), proposal })
        .where(pending)
        .returning({ id: proposals.id });
      if (!result.length) throw new AppError("conflict", "This decision was already handled.");
      // The source and decision writes can both wait on locks. Throwing here
      // rolls back the source edit and its audit as well as the answer.
      if (slotHasPassed(row, now())) throw new AppError("conflict", "This time has passed.");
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
            (tx) => guardRepair(tx, principal.userId, stored, now),
          );
      } catch (error) {
        if (
          error instanceof AppError &&
          ["conflict", "not_found", "invalid_request"].includes(error.code)
        )
          await db.transaction(async (tx) => {
            await tx
              .update(proposals)
              .set({ status: "stale", answeredAt: now(), proposal: nextGeneration(stored) })
              .where(
                and(
                  scope(principal.userId, w, id),
                  eq(proposals.status, "pending"),
                  sameGeneration(stored),
                ),
              );
            // This fallback is a separate write and can itself wait on the proposal.
            await requireScheduleAuthority(tx, principal, now);
          });
        throw error;
      }
    return c.json(await latest(principal.userId, w, id));
  });
  /**
   * The inverse of an answer, for a short window after it: a decline reopens the question; an
   * accept moves the task or event back to its previous time and reopens the question against
   * that restored source. Refused once the window passes or the source changed since.
   */
  app.post(root + "/:id/undo", personOrDirectedAgent(), async (c) => {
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
    const undoInput = await parseOptionalBody(c, undo);
    if (undoInput.expectedRevision && undoInput.expectedRevision !== generation(record.proposal))
      throw new AppError("conflict", "This decision changed.");
    if (
      !undoInput.expectedRevision &&
      (record.proposal as StoredProposal).decisionRevision &&
      generation(record.proposal) !== "2"
    )
      throw new AppError("conflict", "This decision changed.");
    if (record.status === "pending") {
      const receipt = await latest(principal.userId, w, id);
      await db.transaction((tx) => requireScheduleAuthority(tx, principal, now));
      return c.json(receipt);
    }
    if (record.status !== "accepted" && record.status !== "declined")
      throw new AppError("conflict", "This decision can no longer be undone.");
    const assertUndoOpen = () => {
      if (
        !record.answeredAt ||
        now().getTime() - record.answeredAt.getTime() > DECISION_UNDO_WINDOW_MS
      )
        throw new AppError("conflict", "The time to undo this decision has passed.");
    };
    assertUndoOpen();
    const answered = record.status;
    const { acceptedSourceRevision, ...reopened } = nextGeneration(record.proposal);
    const changed = () => new AppError("conflict", "This changed since you answered.");
    const reopen = async (tx: Tx, expectedSourceRevision?: string) => {
      const result = await tx
        .update(proposals)
        .set({
          status: "pending",
          answeredAt: null,
          proposal: {
            ...reopened,
            undoOfRevision: generation(record.proposal),
            ...(expectedSourceRevision ? { expectedSourceRevision } : {}),
          },
        })
        .where(
          and(
            scope(principal.userId, w, id, answered === "declined" ? "current" : "visible"),
            eq(proposals.status, answered),
            sameGeneration(record.proposal),
          ),
        )
        .returning({ id: proposals.id });
      await requireScheduleAuthority(tx, principal, now);
      // A lock wait can exhaust the remaining Undo window. Throw inside the same
      // transaction to roll back the reopen, source restore and any audit writes.
      assertUndoOpen();
      if (!result.length) throw changed();
    };
    if (answered === "declined") {
      await db.transaction(async (tx) => {
        if (w === "tasks") await lockPersonalScheduleTask(tx, principal.userId, record.sourceId);
        const [current] = await tx
          .select({ current: sourceCurrent(w) })
          .from(proposals)
          .where(scope(principal.userId, w, id))
          .for("update");
        if (
          !current?.current ||
          !(await repairCurrent(tx, principal.userId, record.proposal, now()))
        )
          throw changed();
        await reopen(tx);
      });
      return c.json(await latest(principal.userId, w, id));
    }
    const context = { principal, requestId: c.get("requestId") };
    const row = presented(record);
    async function settle(tx: Tx) {
      const revision = await sourceRevision(tx, principal.userId, w, row.sourceId);
      await reopen(tx, revision);
    }
    if (w === "tasks") {
      const task = await tasks.get(row.sourceId, principal.userId);
      if (
        String(task.revision) !== acceptedSourceRevision ||
        String(task.revision - 1) !== row.expectedSourceRevision ||
        task.deletedAt ||
        task.lifecycle !== "open" ||
        !sameInstant(task.scheduledAt, row.scheduledAt)
      )
        throw changed();
      await tasks.update(
        row.sourceId,
        { scheduledAt: row.previousAt, expectedRevision: task.revision },
        context,
        settle,
      );
    } else {
      const event = await calendar.getEvent(row.sourceId, principal.userId);
      if (
        event.updatedAt !== acceptedSourceRevision ||
        event.status === "cancelled" ||
        !sameInstant(event.startsAt, row.scheduledAt) ||
        (row.endsAt && !sameInstant(event.endsAt, row.endsAt)) ||
        !row.previousAt
      )
        throw changed();
      const duration = Date.parse(event.endsAt) - Date.parse(event.startsAt);
      await calendar.updateEvent(
        row.sourceId,
        {
          startsAt: row.previousAt,
          endsAt: new Date(Date.parse(row.previousAt) + duration).toISOString(),
          expectedUpdatedAt: event.updatedAt,
          expectedBlockUpdatedAtById: {},
        },
        context,
        settle,
        async (tx) => {
          await lockRepairSource(tx, principal.userId, row.sourceId);
        },
      );
    }
    return c.json(await latest(principal.userId, w, id));
  });
}

const sameInstant = (a: string | null, b: string | null) =>
  a === b || (a !== null && b !== null && Date.parse(a) === Date.parse(b));
