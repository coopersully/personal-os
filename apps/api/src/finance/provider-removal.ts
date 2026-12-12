import {
  attentionItems,
  type Database,
  financeProviderEvidenceRows as evidence,
  financeReimbursementMatches,
  financeReimbursements,
  financeReviewCases,
  financeTransactionAllocations,
} from "@personal-os/database";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { deriveReimbursementStatus } from "../finance-reimbursement-service.js";

/**
 * Caller holds the owner reimbursement lock and the Item, account and source
 * rows in the cursor transaction. Never cascade immutable match/balance evidence.
 * Historic links retain their target; readers of current facts see it as absent.
 */
export async function retireBankTransactions(
  tx: Pick<Database, "select" | "update" | "insert" | "delete" | "execute">,
  userId: string,
  ids: string[],
  at: Date,
): Promise<number> {
  if (!ids.length) return 0;
  // Clear the provider key so a subsequent reappearance cannot resurrect old
  // decisions or occurrence matches. Keep the original key and unwound receipts
  // only with the owner's source archive, never in a public DTO or log.
  const archived = await tx
    .update(evidence)
    .set({
      providerRemoval: sql`jsonb_build_object(
      'removedAt', ${at.toISOString()}::text,
      'providerTransactionId', ${evidence.providerTransactionId},
      'receipts', coalesce((select jsonb_agg(to_jsonb(m) order by m.id)
       from finance_reimbursement_matches m where m.user_id = ${evidence.userId}
       and m.credit_transaction_id = ${evidence.id}), '[]'::jsonb))`,
      providerTransactionId: null,
      updatedAt: at,
    })
    .where(
      and(eq(evidence.userId, userId), inArray(evidence.id, ids), isNull(evidence.providerRemoval)),
    )
    .returning({ id: evidence.id });
  if (!archived.length) return 0;
  const removed = archived.map((row) => row.id);
  // Preserve the same review snapshot as a physical source deletion.
  await tx.execute(sql`select public.finance_archive_transaction_reviews(t.user_id, t.id)
    from finance_transactions t where t.user_id = ${userId} and t.id in ${removed}
    and exists (select 1 from finance_review_cases r where r.user_id=t.user_id and r.transaction_id=t.id)`);
  await tx
    .delete(financeReviewCases)
    .where(
      and(
        eq(financeReviewCases.userId, userId),
        inArray(financeReviewCases.transactionId, removed),
      ),
    );
  const released = await tx
    .delete(financeReimbursementMatches)
    .where(
      and(
        eq(financeReimbursementMatches.userId, userId),
        inArray(financeReimbursementMatches.creditTransactionId, removed),
      ),
    )
    .returning({
      id: financeReimbursementMatches.reimbursementId,
      amount: financeReimbursementMatches.amount,
    });
  const releasedByClaim = new Map<string, number>();
  for (const row of released)
    releasedByClaim.set(row.id, (releasedByClaim.get(row.id) ?? 0) + row.amount);
  const allocations = await tx
    .update(financeTransactionAllocations)
    .set({ state: "invalidated", invalidatedAt: at, updatedAt: at })
    .where(
      and(
        eq(financeTransactionAllocations.userId, userId),
        inArray(financeTransactionAllocations.transactionId, removed),
        eq(financeTransactionAllocations.state, "active"),
      ),
    )
    .returning({ id: financeTransactionAllocations.id });
  const allocationIds = allocations.map((row) => row.id);
  const claims = await tx
    .select()
    .from(financeReimbursements)
    .where(
      and(
        eq(financeReimbursements.userId, userId),
        or(
          inArray(financeReimbursements.id, [...releasedByClaim.keys()]),
          inArray(financeReimbursements.allocationId, allocationIds),
        ),
      ),
    )
    .orderBy(financeReimbursements.id)
    .for("update");
  for (const claim of claims) {
    const remainder = claim.receivedAmount - (releasedByClaim.get(claim.id) ?? 0);
    const receivedAmount = Math.max(0, remainder);
    const status =
      !claim.cancelledAt && (remainder < 0 || allocationIds.includes(claim.allocationId))
        ? ("needs_input" as const)
        : deriveReimbursementStatus({
            now: at,
            expectedCents: claim.expectedAmount,
            receivedCents: receivedAmount,
            cancelledAt: claim.cancelledAt,
            dueDate: claim.dueDate,
            status: claim.status,
          });
    await tx
      .update(financeReimbursements)
      .set({ receivedAmount, status, revision: claim.revision + 1, updatedAt: at })
      .where(and(eq(financeReimbursements.userId, userId), eq(financeReimbursements.id, claim.id)));
  }
  await tx
    .update(attentionItems)
    .set({
      status: "resolved",
      source: null,
      relatedEntityType: null,
      relatedEntityId: null,
      version: sql`${attentionItems.version}+1`,
      updatedAt: at,
    })
    .where(
      and(
        eq(attentionItems.userId, userId),
        eq(attentionItems.domain, "finances"),
        eq(attentionItems.relatedEntityType, "finance_transaction"),
        inArray(attentionItems.relatedEntityId, removed),
      ),
    );
  // A disappeared transaction invalidates an occurrence or reflected balance
  // through the live reader. Notify only for sources with dependent evidence.
  const linked = await tx.execute(sql`select 1 from finance_balance_inclusions
    where user_id = ${userId} and transaction_id in ${removed}
    union all select 1 from finance_occurrence_match_events m
    left join finance_transaction_allocations a on a.id=m.allocation_id and a.user_id=m.user_id
    where m.user_id = ${userId} and (m.income_transaction_id in ${removed} or a.transaction_id in ${removed})
    limit 1`);
  if (claims.length || linked.rows.length)
    await tx.insert(attentionItems).values({
      userId,
      domain: "finances",
      kind: "follow_up",
      importance: "high",
      title: "Review a bank correction",
      summary:
        "Your bank removed activity used in a reimbursement or Cash Flow. Check the affected records before relying on the previous amounts.",
    });
  return archived.length;
}
