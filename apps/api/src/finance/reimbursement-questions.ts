import { type Database, financeAgentActionReviews } from "@personal-os/database";
import { and, eq, sql } from "drizzle-orm";

/**
 * Closes questions about a repayment that has since been settled. A refused match asks for a
 * better credit. Once another credit is matched, or the reimbursement is cancelled, there is
 * nothing left to answer.
 */
export async function closeSettledReimbursementQuestions(
  tx: Pick<Database, "update">,
  userId: string,
  at: Date,
) {
  const input = sql`${financeAgentActionReviews.privatePayload}->'original'->'input'`;
  return tx
    .update(financeAgentActionReviews)
    .set({ status: "superseded", updatedAt: at })
    .where(
      and(
        eq(financeAgentActionReviews.userId, userId),
        eq(financeAgentActionReviews.actionKind, "question"),
        eq(financeAgentActionReviews.status, "pending"),
        sql`${financeAgentActionReviews.privatePayload}->'original'->>'actionKind' = 'reimbursement'`,
        sql`exists (
          select 1 from finance_reimbursements r
          where r.user_id = ${userId}::uuid
            and r.id::text = ${input}->>'reimbursementId'
            and (
              r.status = 'cancelled'
              or (
                ${input}->>'operation' = 'match_credit'
                and exists (
                  select 1 from finance_reimbursement_matches m
                  where m.user_id = r.user_id and m.reimbursement_id = r.id
                    and m.created_at >= ${financeAgentActionReviews.createdAt}
                )
              )
            )
        )`,
      ),
    )
    .returning({ id: financeAgentActionReviews.id });
}
