import {
  auditEvents,
  type Database,
  financeCategories,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import { planFinanceQuestionBudget } from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { normalizedMerchant } from "./merchant-identity.js";

const assumedRationale = {
  expired: "Assumed after two weeks without an answer; correct it any time.",
  immaterial: "Assumed: too small to ask about; correct it any time.",
} as const;

/**
 * Applies the question budget: small or long-unanswered categorisation questions are decided
 * as labelled assumptions, so the person is only ever asked the few that matter.
 */
export function createFinanceQuestionBudget(db: Database, now: () => Date) {
  async function applyForUser(userId: string) {
    return db.transaction(async (tx) => {
      const rows = await tx
        .select({
          answered: sql<boolean>`coalesce(${financeReviewCases.resolution}->>'type' = 'clarify', false)`,
          firstSeenAt: financeReviewCases.firstSeenAt,
          id: financeReviewCases.id,
          impactCents: financeReviewCases.impactAmount,
          merchant: financeTransactions.merchant,
          reason: financeReviewCases.reason,
          suggestedCategoryId: financeReviewCases.suggestedCategoryId,
          transactionId: financeReviewCases.transactionId,
        })
        .from(financeReviewCases)
        .innerJoin(
          financeTransactions,
          eq(financeTransactions.id, financeReviewCases.transactionId),
        )
        .where(
          and(
            eq(financeReviewCases.userId, userId),
            inArray(financeReviewCases.status, ["open", "deferred"]),
          ),
        )
        .orderBy(financeReviewCases.id)
        .for("update", { of: financeReviewCases });
      const plan = planFinanceQuestionBudget(
        rows.map((row) => ({
          ...row,
          firstSeenAt: row.firstSeenAt.toISOString(),
          merchantKey: normalizedMerchant(row.merchant),
        })),
        { now: now().toISOString() },
      );
      if (plan.assume.length === 0) return { assumed: 0, asked: plan.ask.length };
      const byId = new Map(rows.map((row) => [row.id, row]));
      const categoryIds = [
        ...new Set(
          plan.assume.flatMap(({ caseId }) => byId.get(caseId)?.suggestedCategoryId ?? []),
        ),
      ];
      const categories = new Map(
        (
          await tx
            .select({ id: financeCategories.id, name: financeCategories.name })
            .from(financeCategories)
            .where(
              and(eq(financeCategories.userId, userId), inArray(financeCategories.id, categoryIds)),
            )
        ).map((row) => [row.id, row.name]),
      );
      let assumed = 0;
      const at = now();
      for (const { caseId, why } of plan.assume) {
        const row = byId.get(caseId);
        const categoryId = row?.suggestedCategoryId ?? null;
        const category = categoryId ? categories.get(categoryId) : undefined;
        if (!row || !categoryId || !category) continue;
        await tx
          .update(financeTransactions)
          .set({
            category,
            categoryDecidedAt: at,
            categoryId,
            categoryRationale: assumedRationale[why],
            categorySource: "agent",
            needsReview: false,
            updatedAt: at,
          })
          .where(
            and(
              eq(financeTransactions.userId, userId),
              eq(financeTransactions.id, row.transactionId),
            ),
          );
        await tx
          .update(financeReviewCases)
          .set({
            resolution: { type: "assumed", why, categoryId },
            resolvedAt: at,
            resolvedByActorId: "finance-question-budget",
            resolvedByActorType: "system",
            status: "resolved",
            updatedAt: at,
          })
          .where(and(eq(financeReviewCases.userId, userId), eq(financeReviewCases.id, caseId)));
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.review_assumed",
            after: { categoryId, status: "resolved", why },
            before: { status: "open" },
            entityId: caseId,
            entityType: "finance_review_case",
            principal: { actorId: "finance-question-budget", actorType: "system", userId },
            requestId: `finance-question-budget:${userId}:${at.toISOString()}`,
          }),
        );
        assumed += 1;
      }
      return { assumed, asked: plan.ask.length };
    });
  }

  return {
    applyForUser,
    /** One bounded pass over people with open questions. */
    async apply(limit = 200): Promise<{ owners: number; assumed: number }> {
      const owners = await db
        .selectDistinct({ userId: financeReviewCases.userId })
        .from(financeReviewCases)
        .where(inArray(financeReviewCases.status, ["open", "deferred"]))
        .orderBy(financeReviewCases.userId)
        .limit(Math.max(1, Math.min(limit, 500)));
      let assumed = 0;
      for (const { userId } of owners) assumed += (await applyForUser(userId)).assumed;
      return { owners: owners.length, assumed };
    },
  };
}
