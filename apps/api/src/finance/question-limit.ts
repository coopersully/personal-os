import { type Database, financeAgentActionReviews } from "@personal-os/database";
import { and, asc, eq } from "drizzle-orm";
import { normalizedMerchant } from "./merchant-identity.js";

export const financeQuestionLimit = 3;

/** Preserve direct access to a known question while bounding the ordinary queue. */
export function pendingQuestions(
  db: Pick<Database, "select">,
  userId: string,
  limit = financeQuestionLimit,
  id?: string,
) {
  return db
    .select()
    .from(financeAgentActionReviews)
    .where(
      and(
        eq(financeAgentActionReviews.userId, userId),
        eq(financeAgentActionReviews.actionKind, "question"),
        eq(financeAgentActionReviews.status, "pending"),
        id ? eq(financeAgentActionReviews.id, id) : undefined,
      ),
    )
    .orderBy(asc(financeAgentActionReviews.createdAt), asc(financeAgentActionReviews.id))
    .limit(Math.min(limit, financeQuestionLimit));
}

/** One representative per merchant. Keep independent charges intact until actually answered. */
export function merchantQuestions<T extends { id: string; impactAmount: number }>(
  rows: T[],
  merchant: (row: T) => string,
  slots: number,
) {
  const groups = new Map<string, { first: T; impact: number }>();
  for (const row of rows) {
    const key = normalizedMerchant(merchant(row)) || row.id;
    const group = groups.get(key) ?? { first: row, impact: 0 };
    group.impact += Math.abs(row.impactAmount);
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => b.impact - a.impact)
    .slice(0, Math.max(0, slots))
    .map((group) => group.first);
}
