import {
  calendarEvents,
  calendars,
  type Database,
  financeReviewCases,
  mailRules,
  workspaceScheduleProposals as proposals,
  reminders,
  users,
  workspaceDecisionDeferrals,
} from "@personal-os/database";
import { deferWorkspaceDecisionSchema, localDateAt, localDateToIso } from "@personal-os/domain";
import { and, eq, isNull } from "drizzle-orm";
import type { Hono } from "hono";
import { AppError } from "../errors.js";
import type { AppEnv } from "../types.js";
import { listPendingScheduleProposals } from "./schedule-proposals.js";
import { parseBody, requireHuman } from "./support.js";

// Only the owner can tell whether a pending proposal still applies to its source.
// Reuse the owner's queue once per readable workspace with a deferral.
async function pendingRevisions(db: Database, userId: string, workspace: "calendar" | "tasks") {
  const pending = await listPendingScheduleProposals(db, userId, workspace);
  return new Map(pending.map((item) => [item.id, item.decisionRevision ?? "1"]));
}

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function lockScheduleChoice(
  tx: Transaction,
  userId: string,
  workspace: "calendar" | "tasks",
  id: string,
) {
  const scope = and(
    eq(proposals.userId, userId),
    eq(proposals.workspace, workspace),
    eq(proposals.id, id),
  );
  // Settlement writes the source before the proposal. Discover the pointer without
  // taking the proposal lock, then recheck it after acquiring both locks in that order.
  const [candidate] = await tx
    .select({ sourceId: proposals.sourceId })
    .from(proposals)
    .where(scope);
  if (!candidate) throw new AppError("not_found", "Decision unavailable.");
  const { sourceId } = candidate;
  if (workspace === "tasks") {
    const [task] = await tx
      .select({ id: reminders.id })
      .from(reminders)
      .where(and(eq(reminders.userId, userId), eq(reminders.id, sourceId)))
      .for("share");
    if (!task) throw new AppError("conflict", "The decision changed.");
  } else {
    const eventScope = and(eq(calendarEvents.userId, userId), eq(calendarEvents.id, sourceId));
    // deleteLocalCalendar takes the calendar first. Lock only that row in
    // the join, then verify the event still belongs to it under the event lock.
    const [calendar] = await tx
      .select({ id: calendars.id })
      .from(calendars)
      .innerJoin(calendarEvents, eq(calendarEvents.calendarId, calendars.id))
      .where(and(eventScope, eq(calendars.userId, userId), isNull(calendars.deletedAt)))
      .for("share", { of: calendars });
    if (!calendar) throw new AppError("conflict", "The decision changed.");
    const [event] = await tx
      .select({ id: calendarEvents.id })
      .from(calendarEvents)
      .where(and(eventScope, eq(calendarEvents.calendarId, calendar.id)))
      .for("share");
    if (!event) throw new AppError("conflict", "The decision changed.");
  }
  const [locked] = await tx
    .select({ sourceId: proposals.sourceId, proposal: proposals.proposal })
    .from(proposals)
    .where(scope)
    .for("share");
  if (
    !locked ||
    locked.sourceId !== sourceId ||
    locked.proposal.sourceId !== sourceId ||
    locked.proposal.id !== id ||
    locked.proposal.workspace !== workspace
  )
    throw new AppError("conflict", "The decision changed.");
}

export function registerDecisionDeferrals(app: Hono<AppEnv>, db: Database, now: () => Date) {
  async function localDate(userId: string, reader: Database = db) {
    const owner = await reader.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { planningTimezone: true },
    });
    if (!owner) throw new AppError("not_found", "Account unavailable.");
    return localDateToIso(localDateAt(now(), owner.planningTimezone));
  }
  app.get("/v1/decisions/deferred", requireHuman, async (c) => {
    const userId = c.get("principal").userId;
    const date = await localDate(userId);
    const deferred = await db
      .select({
        workspace: workspaceDecisionDeferrals.workspace,
        id: workspaceDecisionDeferrals.id,
        revision: workspaceDecisionDeferrals.revision,
      })
      .from(workspaceDecisionDeferrals)
      .where(
        and(
          eq(workspaceDecisionDeferrals.userId, userId),
          eq(workspaceDecisionDeferrals.planningDate, date),
        ),
      );
    const scopes = c.get("principal").scopes;
    let visible = deferred.filter((d) => scopes.has(`${d.workspace}:read`));
    for (const workspace of ["calendar", "tasks"] as const) {
      if (!visible.some((d) => d.workspace === workspace)) continue;
      const pending = await pendingRevisions(db, userId, workspace);
      visible = visible.filter(
        (d) => d.workspace !== workspace || pending.get(d.id) === d.revision,
      );
    }
    return c.json({ date, deferred: visible });
  });
  app.put("/v1/decisions/deferred", requireHuman, async (c) => {
    const userId = c.get("principal").userId;
    const input = await parseBody(c, deferWorkspaceDecisionSchema);
    if (!c.get("principal").scopes.has(`${input.workspace}:read`))
      throw new AppError("forbidden", "Workspace read access required.");
    const date = await localDate(userId);
    if (date !== input.date) throw new AppError("conflict", "Your planning day changed.");
    await db.transaction(async (tx) => {
      if (input.workspace === "tasks" || input.workspace === "calendar") {
        await lockScheduleChoice(tx, userId, input.workspace, input.id);
        if ((await pendingRevisions(tx, userId, input.workspace)).get(input.id) !== input.revision)
          throw new AppError("conflict", "The decision changed.");
      } else {
        const row =
          input.workspace === "mail"
            ? (
                await tx
                  .select({
                    revision: mailRules.version,
                    enabled: mailRules.enabled,
                    declined: mailRules.declinedVersion,
                  })
                  .from(mailRules)
                  .where(and(eq(mailRules.userId, userId), eq(mailRules.id, input.id)))
                  .for("share")
              )[0]
            : (
                await tx
                  .select({
                    revision: financeReviewCases.contextualRevision,
                    status: financeReviewCases.status,
                  })
                  .from(financeReviewCases)
                  .where(
                    and(eq(financeReviewCases.userId, userId), eq(financeReviewCases.id, input.id)),
                  )
                  .for("share")
              )[0];
        if (!row) throw new AppError("not_found", "Decision unavailable.");
        if (
          String(row.revision) !== input.revision ||
          ("enabled" in row ? row.enabled || row.declined === row.revision : row.status !== "open")
        )
          throw new AppError("conflict", "The decision changed.");
      }
      await tx
        .insert(workspaceDecisionDeferrals)
        .values({
          userId,
          workspace: input.workspace,
          id: input.id,
          revision: input.revision,
          planningDate: date,
        })
        .onConflictDoUpdate({
          target: [
            workspaceDecisionDeferrals.userId,
            workspaceDecisionDeferrals.workspace,
            workspaceDecisionDeferrals.id,
          ],
          set: { revision: input.revision, planningDate: date },
        });
      // The upsert itself can wait past local midnight or a time-zone edit.
      // Re-read after that wait without locking the owner behind the decision.
      if ((await localDate(userId, tx)) !== date)
        throw new AppError("conflict", "Your planning day changed.");
    });
    return c.json({ date });
  });
}
