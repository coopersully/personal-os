import {
  type Database,
  financeAgentActionReviews,
  financeReviewCases,
} from "@personal-os/database";
import { and, asc, eq, sql } from "drizzle-orm";
import { normalizedMerchant } from "./merchant-identity.js";
import { paymentApp } from "./person-payment.js";
import { agentOnlyQuestion } from "./person-question.js";

export const financeQuestionLimit = 3;

/**
 * Upkeep questions that may wait on one person at a time. A run fills only the free places, so
 * neither a large backlog nor a string of runs can pile up hundreds of asks.
 */
export const upkeepQuestionLimit = 25;

/**
 * The upkeep questions among these that should not be texted yet. Once three are texted, the
 * rest wait for answers, so a backlog is never texted through a few at a time.
 */
export async function heldUpkeepTexts(
  db: Pick<Database, "execute">,
  userId: string,
  ids: string[],
): Promise<ReadonlySet<string>> {
  if (!ids.length) return new Set();
  const result = await db.execute<{ id: string; texted: boolean }>(sql`
    SELECT * FROM (
      SELECT r.id::text AS id, EXISTS(
        SELECT 1 FROM notification_attempt_items i
        JOIN notification_delivery_attempts a ON a.user_id=i.user_id AND a.id=i.attempt_id
        WHERE i.user_id=r.user_id AND i.work->>'id'=r.id::text
          AND a.state IN ('submitting','uncertain','accepted')
      ) AS texted
      FROM finance_review_cases r
      WHERE r.user_id=${userId}::uuid AND r.status='open' AND r.human_action->>'state'='open'
    ) asked
    WHERE asked.texted OR asked.id IN (${sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    )})
  `);
  const texted = result.rows.filter((row) => row.texted).length;
  const fresh = new Set(result.rows.filter((row) => !row.texted).map((row) => row.id));
  return new Set(
    ids.filter((id) => fresh.has(id)).slice(Math.max(0, financeQuestionLimit - texted)),
  );
}

/** Places left for new upkeep questions. Zero while older asks still fill the limit. */
export async function freeUpkeepQuestionSlots(db: Pick<Database, "select">, userId: string) {
  const [open] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(financeReviewCases)
    .where(
      and(
        eq(financeReviewCases.userId, userId),
        eq(financeReviewCases.status, "open"),
        sql`${financeReviewCases.humanAction}->>'state' = 'open'`,
      ),
    );
  return Math.max(0, upkeepQuestionLimit - (open?.count ?? 0));
}

/**
 * Questions the person can answer, bounded. One that only an agent can answer takes no place, or a
 * few of those would hold back everything the person could settle.
 */
export function pendingQuestions(
  db: Pick<Database, "select">,
  userId: string,
  limit = financeQuestionLimit,
) {
  return db
    .select()
    .from(financeAgentActionReviews)
    .where(
      and(
        eq(financeAgentActionReviews.userId, userId),
        eq(financeAgentActionReviews.actionKind, "question"),
        eq(financeAgentActionReviews.status, "pending"),
        sql`NOT ${agentOnlyQuestion("finance_agent_action_reviews")}`,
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

/** Older charges are hard to remember, so upkeep asks about these last few months first. */
const recentQuestionDays = 90;
export const recentQuestionSince = (at: Date) =>
  new Date(at.getTime() - recentQuestionDays * 86_400_000).toISOString().slice(0, 10);

/**
 * The most useful questions first: recent charges, one per merchant by total impact, then the
 * largest others. Older history follows with one question per merchant at a time. Payments to
 * people never get a second place, because they all carry the payment app's name.
 */
export function nextUpkeepQuestions<
  T extends { id: string; impactAmount: number; recent?: boolean },
>(rows: T[], merchant: (row: T) => string, slots: number): T[] {
  const free = Math.max(0, slots);
  const recent = rows.filter((row) => row.recent !== false);
  const first = merchantQuestions(recent, merchant, free);
  const chosen = new Set(first.map((row) => row.id));
  const rest = recent
    .filter((row) => !chosen.has(row.id) && !paymentApp(merchant(row)))
    .toSorted((a, b) => Math.abs(b.impactAmount) - Math.abs(a.impactAmount));
  const key = (row: T) => normalizedMerchant(merchant(row));
  const asked = new Set(recent.map(key));
  const older = rows.filter((row) => row.recent === false && !asked.has(key(row)));
  return [...first, ...rest, ...merchantQuestions(older, merchant, free)].slice(0, free);
}

/** Waiting questions beyond the limit. None while the limit holds, whoever they are about. */
export function surplusUpkeepQuestions<
  T extends { id: string; impactAmount: number; recent?: boolean },
>(rows: T[], merchant: (row: T) => string): T[] {
  if (rows.length <= upkeepQuestionLimit) return [];
  const kept = new Set(
    nextUpkeepQuestions(rows, merchant, upkeepQuestionLimit).map((row) => row.id),
  );
  return rows.filter((row) => !kept.has(row.id));
}
