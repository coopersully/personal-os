import {
  attentionItems,
  auditEvents,
  type Database,
  financeProviderEvidenceRows as evidence,
  financeReimbursementMatches,
  financeReimbursements,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { reimbursementTimezone } from "../finance-reimbursement-eligibility.js";
import { deriveReimbursementStatus } from "../finance-reimbursement-service.js";
import { activeLinks, retireLedgerEvents } from "./ledger-relationships.js";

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
    .returning({ id: evidence.id, group: evidence.transferGroupId });
  if (!archived.length) return 0;
  const removed = archived.map((row) => row.id);
  const retired = await retireSettlementLinks(tx, userId, archived, at, "provider_removed");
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
  const settlements = await releaseBankReceipts(tx, userId, removed, allocationIds, at, "removal");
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
  if (retired || settlements.affected || linked.rows.length)
    await tx.insert(attentionItems).values({
      userId,
      domain: "finances",
      kind: "follow_up",
      importance: "high",
      title: "Review a bank correction",
      summary:
        "Your bank removed activity used in linked transactions, a reimbursement or Cash Flow. Check the affected records before relying on the previous amounts.",
    });
  return archived.length;
}

type BankWriter = Pick<Database, "select" | "update" | "insert" | "delete" | "execute">;

// The legacy split children are synthetic postings. Retiring only their link
// would count the children alongside the new posting or outlive a removal.
// Roll back the whole provider page so repair can still verify that history.
export class UnrepairedBankSplitError extends Error {}

export async function retireSettlementLinks(
  tx: BankWriter,
  userId: string,
  archived: { id: string; group: string | null }[],
  at: Date,
  source:
    | "provider_removed"
    | "provider_corrected"
    | {
        actorId: string;
        actorType: "agent" | "user";
        requestId: string;
        deleting: ReadonlySet<string>;
      },
) {
  if (!archived.length) return false;
  const deletion = typeof source === "string" ? null : source;
  const reason = typeof source === "string" ? source : "account_deleted";
  const removed = archived.map((row) => row.id);
  const removedIds = deletion?.deleting ?? new Set(removed);
  // Archive every version of an affected current event together. Leaving old
  // versions live would resurrect a superseded decision in "latest" readers.
  // A historical pointer to a removed leg never retires an unrelated new pair.
  const affected = await activeLinks(tx, userId, removed);
  for (const link of affected) {
    if (link.relationship !== "split") continue;
    if (!deletion) throw new UnrepairedBankSplitError();
    // A legacy split may be removed as a unit. Releasing a surviving
    // synthetic child as a real posting would count it twice.
    if (link.transactionIds.some((id) => !removedIds.has(id)))
      throw new AppError(
        "conflict",
        "Repair this account’s split transactions before deleting it.",
      );
  }
  const events = affected.map((item) => item.economicEventId);
  const groups = archived.flatMap((item) => (item.group ? [item.group] : []));
  if (events.length) {
    const { history, memberships } = await retireLedgerEvents(tx, userId, events, at, reason);
    await tx.insert(auditEvents).values(
      events.map((eventId) => ({
        userId,
        actorId: deletion?.actorId ?? "finance-provider-sync",
        actorType: deletion?.actorType ?? ("system" as const),
        action: "finance.relationship_retired",
        requestId:
          deletion?.requestId ??
          `${reason === "provider_removed" ? "provider-removal" : "provider-correction"}:${eventId}`,
        entityType: "finance_economic_event",
        entityId: eventId,
        before: {
          relationships: history
            .filter((item) => item.economicEventId === eventId)
            .map((item) => item.id),
          memberships: memberships
            .filter((item) => item.economicEventId === eventId)
            .map((item) => item.id),
        },
        after: {
          state: "retired",
          reason,
          [reason === "provider_corrected" ? "corrected" : "removed"]: affected
            .find((item) => item.economicEventId === eventId)
            ?.transactionIds.filter((id) => removedIds.has(id)),
        },
      })),
    );
  }
  if (events.length || groups.length) {
    const survivors = [...new Set(affected.flatMap((item) => item.transactionIds))].filter(
      (id) => !removedIds.has(id) && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(id),
    );
    // Explicit links preserve the original signed direction. Automatic transfer
    // pairing can mask it, so restore only the provider's own signed direction.
    const t = financeTransactions;
    if (survivors.length)
      await tx
        .update(t)
        .set({ reconciliationStatus: "not_applicable", needsReview: true, updatedAt: at })
        .where(
          and(
            eq(t.userId, userId),
            inArray(t.id, survivors),
            eq(t.reconciliationStatus, "matched"),
            isNull(t.transferGroupId),
          ),
        );
    if (groups.length)
      await tx
        .update(t)
        .set({
          transferGroupId: null,
          needsReview: true,
          updatedAt: at,
          reconciliationStatus: "candidate",
          direction: sql`coalesce(${t.providerDirection},${t.direction})`,
        })
        .where(and(eq(t.userId, userId), inArray(t.transferGroupId, groups)));
  }
  return events.length > 0 || groups.length > 0;
}

/** Keep the bank row and unrelated owner choices. Undo only the settlements
 * that relied on the old amount, denomination, sign or posted state. The
 * provider page holds the same topology lock as the link and receipt writers. */
export async function invalidateBankSettlements(
  tx: BankWriter,
  before: typeof financeTransactions.$inferSelect,
  allocationIds: string[],
  at: Date,
) {
  const { userId } = before;
  const linked = await retireSettlementLinks(
    tx,
    userId,
    [{ id: before.id, group: before.transferGroupId }],
    at,
    "provider_corrected",
  );
  const settlements = await releaseBankReceipts(
    tx,
    userId,
    [before.id],
    allocationIds,
    at,
    "correction",
  );
  if (!linked && !settlements.affected) return null;
  await tx.insert(attentionItems).values({
    userId,
    domain: "finances",
    kind: "follow_up",
    importance: "high",
    title: "Review a bank correction",
    summary:
      "Your bank changed a transaction used in a reimbursement or a linked payment. Check the corrected amount and related records.",
    relatedEntityType: "finance_transaction",
    relatedEntityId: before.id,
  });
  return settlements;
}

// A removed expense is no longer available to manual unmatch. Release its
// credits in the same transaction, preserving the match evidence in the audit.
async function releaseBankReceipts(
  tx: BankWriter,
  userId: string,
  transactionIds: string[],
  allocationIds: string[],
  at: Date,
  reason: "correction" | "removal",
) {
  const sources = allocationIds.length
    ? await tx
        .select({ id: financeReimbursements.id })
        .from(financeReimbursements)
        .where(
          and(
            eq(financeReimbursements.userId, userId),
            inArray(financeReimbursements.allocationId, allocationIds),
            sql`(${financeReimbursements.cancelledAt} is null or ${financeReimbursements.receivedAmount}>0)`,
          ),
        )
    : [];
  const sourceIds = sources.map((row) => row.id);
  // Release a changed credit only from its own claims. A changed expense
  // invalidates every receipt attached to that old allocation.
  const released = await tx
    .delete(financeReimbursementMatches)
    .where(
      and(
        eq(financeReimbursementMatches.userId, userId),
        or(
          inArray(financeReimbursementMatches.creditTransactionId, transactionIds),
          inArray(financeReimbursementMatches.reimbursementId, sourceIds),
        ),
      ),
    )
    .returning();
  const claimIds = [...new Set([...sourceIds, ...released.map((row) => row.reimbursementId)])];
  const claims = claimIds.length
    ? await tx
        .select()
        .from(financeReimbursements)
        .where(
          and(
            eq(financeReimbursements.userId, userId),
            inArray(financeReimbursements.id, claimIds),
          ),
        )
        .orderBy(financeReimbursements.id)
        .for("update")
    : [];
  if (claims.length) {
    const timezone = await reimbursementTimezone(tx, userId);
    for (const claim of claims) {
      const receipts = released.filter((row) => row.reimbursementId === claim.id);
      const remaining = claim.receivedAmount - receipts.reduce((sum, row) => sum + row.amount, 0);
      const receivedAmount = Math.max(0, remaining);
      const status =
        !claim.cancelledAt && (remaining < 0 || sourceIds.includes(claim.id))
          ? ("needs_input" as const)
          : deriveReimbursementStatus({
              now: at,
              timezone,
              expectedCents: claim.expectedAmount,
              receivedCents: receivedAmount,
              cancelledAt: claim.cancelledAt,
              dueDate: claim.dueDate,
              status: claim.status,
            });
      await tx
        .update(financeReimbursements)
        .set({ receivedAmount, status, revision: claim.revision + 1, updatedAt: at })
        .where(
          and(eq(financeReimbursements.userId, userId), eq(financeReimbursements.id, claim.id)),
        );
      await tx.insert(auditEvents).values({
        userId,
        actorId: "finance-provider-sync",
        actorType: "system",
        action: `finance.reimbursement_bank_${reason}`,
        requestId: `provider-${reason}:${claim.id}:${claim.revision}`,
        entityType: "finance_reimbursement",
        entityId: claim.id,
        before: { receivedAmount: claim.receivedAmount, status: claim.status, receipts },
        after: { receivedAmount, status, allocationId: claim.allocationId },
      });
    }
  }
  return { affected: claims.length > 0, invalidateAllocation: sourceIds.length > 0 };
}
