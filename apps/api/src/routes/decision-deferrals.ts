import {
  type Database,
  financeReviewCases,
  mailRules,
  taskSuggestions,
  users,
  workspaceDecisionDeferrals,
  workspaceScheduleProposals,
} from "@personal-os/database";
import { deferWorkspaceDecisionSchema, localDateAt, localDateToIso } from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { AppError } from "../errors.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman } from "./support.js";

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
    return c.json({ date, deferred: deferred.filter((d) => scopes.has(`${d.workspace}:read`)) });
  });
  app.put("/v1/decisions/deferred", requireHuman, async (c) => {
    const userId = c.get("principal").userId;
    const input = await parseBody(c, deferWorkspaceDecisionSchema);
    if (!c.get("principal").scopes.has(`${input.workspace}:read`))
      throw new AppError("forbidden", "Workspace read access required.");
    const date = await localDate(userId);
    if (date !== input.date) throw new AppError("conflict", "Your planning day changed.");
    await db.transaction(async (tx) => {
      const row =
        input.workspace === "tasks" || input.workspace === "calendar"
          ? (
              await tx
                .select({
                  id: workspaceScheduleProposals.id,
                  status: workspaceScheduleProposals.status,
                })
                .from(workspaceScheduleProposals)
                .where(
                  and(
                    eq(workspaceScheduleProposals.id, input.id),
                    eq(workspaceScheduleProposals.userId, userId),
                    eq(workspaceScheduleProposals.workspace, input.workspace),
                  ),
                )
                .for("share")
            ).map((p) => ({ revision: "1", status: p.status === "pending" ? "open" : "closed" }))[0]
          : input.workspace === "mail"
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
      // A Tasks card may also be a yes/no task suggestion rather than a schedule proposal.
      const decision =
        row ??
        (input.workspace === "tasks"
          ? (
              await tx
                .select({ status: taskSuggestions.status })
                .from(taskSuggestions)
                .where(and(eq(taskSuggestions.userId, userId), eq(taskSuggestions.id, input.id)))
                .for("share")
            ).map((p) => ({ revision: "1", status: p.status === "pending" ? "open" : "closed" }))[0]
          : undefined);
      if (!decision) throw new AppError("not_found", "Decision unavailable.");
      if (
        String(decision.revision) !== input.revision ||
        ("enabled" in decision
          ? decision.enabled || decision.declined === decision.revision
          : decision.status !== "open")
      )
        throw new AppError("conflict", "The decision changed.");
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
