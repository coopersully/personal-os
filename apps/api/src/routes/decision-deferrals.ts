import {
  type Database,
  financeReviewCases,
  mailRules,
  users,
  workspaceDecisionDeferrals,
  workspaceScheduleProposals,
} from "@personal-os/database";
import { deferWorkspaceDecisionSchema, localDateAt, localDateToIso } from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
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

export function registerDecisionDeferrals(app: Hono<AppEnv>, db: Database, now: () => Date) {
  async function localDate(userId: string) {
    const owner = await db.query.users.findFirst({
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
        const [row] = await tx
          .select({ status: workspaceScheduleProposals.status })
          .from(workspaceScheduleProposals)
          .where(
            and(
              eq(workspaceScheduleProposals.id, input.id),
              eq(workspaceScheduleProposals.userId, userId),
              eq(workspaceScheduleProposals.workspace, input.workspace),
            ),
          )
          .for("share");
        if (!row) throw new AppError("not_found", "Decision unavailable.");
        if (
          row.status !== "pending" ||
          (await pendingRevisions(tx, userId, input.workspace)).get(input.id) !== input.revision
        )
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
    });
    return c.json({ date });
  });
}
