import {
  type Database,
  financeAccounts,
  financeEconomicEvents,
  financeEventTransactions,
  financeMembershipHistory,
  financeReimbursementMatches,
  financeReimbursements,
  financeRelationshipHistory,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactions,
} from "@personal-os/database";
import { financeProvenanceSchema, type LinkFinanceTransactionsInput } from "@personal-os/domain";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { sha256 } from "../digest.js";
import { AppError } from "../errors.js";
import type { FinanceMutationContext, FinanceTransaction } from "./context.js";
import { lockReimbursementTopology } from "./reimbursement-locks.js";
import { editRevision, transactionAllocation } from "./transaction-edit.js";
import { lockFinanceTransactionRevision } from "./transaction-revision-lock.js";

export function provenance(
  context: FinanceMutationContext,
  now: Date,
  confidence: number | null = null,
) {
  return financeProvenanceSchema.parse({
    actorId: context.actorId,
    actorType: context.actorType,
    confidence,
    evidence: {},
    maintenanceRunId: null,
    observedAt: now.toISOString(),
    requestId: context.requestId,
    sourceId: null,
  });
}

// Historical versions are evidence only. A correction that stops referencing a
// leg must release that leg, so determine the latest version before filtering.
export function latestLedgerRelationship() {
  const links = financeTransactionRelationships;
  return sql`not exists (select 1 from ${links} newer where newer.user_id=${links.userId} and newer.economic_event_id=${links.economicEventId} and (newer.created_at,newer.id)>(${links.createdAt},${links.id}))`;
}

export async function activeLinks(tx: Pick<Database, "select">, userId: string, ids: string[]) {
  if (!ids.length) return [];
  const links = financeTransactionRelationships;
  return tx
    .select()
    .from(links)
    .where(
      and(
        eq(links.userId, userId),
        sql`${links.transactionIds} ?| array[${sql.join(
          ids.map((id) => sql`${id}`),
          sql`,`,
        )}]::text[]`,
        latestLedgerRelationship(),
      ),
    );
}

/** Keep every version and membership at its original ID. Release only the
 * live uniqueness slots, under the same owner lock as matching and removal. */
export async function retireLedgerEvents(
  tx: Pick<Database, "update">,
  userId: string,
  eventIds: string[],
  at: Date,
  reason:
    | "provider_removed"
    | "provider_corrected"
    | "account_deleted"
    | "missing_leg"
    | "converted_split",
) {
  const disposition = { retiredAt: at, retirementReason: reason };
  const history = await tx
    .update(financeRelationshipHistory)
    .set(disposition)
    .where(
      and(
        eq(financeRelationshipHistory.userId, userId),
        inArray(financeRelationshipHistory.economicEventId, eventIds),
        isNull(financeRelationshipHistory.retiredAt),
      ),
    )
    .returning({
      id: financeRelationshipHistory.id,
      economicEventId: financeRelationshipHistory.economicEventId,
    });
  const memberships = await tx
    .update(financeMembershipHistory)
    .set(disposition)
    .where(
      and(
        eq(financeMembershipHistory.userId, userId),
        inArray(financeMembershipHistory.economicEventId, eventIds),
        isNull(financeMembershipHistory.retiredAt),
      ),
    )
    .returning({
      id: financeMembershipHistory.id,
      economicEventId: financeMembershipHistory.economicEventId,
    });
  return { history, memberships };
}
/** A partial match reserves the whole source row against a competing
 * whole-row transfer. Callers hold the owner topology lock when writing. */
export async function reimbursementReservations(
  tx: Pick<Database, "select">,
  userId: string,
  ids: string[],
) {
  const matches = await tx
    .select({ id: financeReimbursementMatches.creditTransactionId })
    .from(financeReimbursementMatches)
    .where(
      and(
        eq(financeReimbursementMatches.userId, userId),
        inArray(financeReimbursementMatches.creditTransactionId, ids),
      ),
    );
  const claims = await tx
    .select({ id: financeTransactionAllocations.transactionId })
    .from(financeReimbursements)
    .innerJoin(
      financeTransactionAllocations,
      eq(financeTransactionAllocations.id, financeReimbursements.allocationId),
    )
    .where(
      and(
        eq(financeReimbursements.userId, userId),
        inArray(financeTransactionAllocations.transactionId, ids),
        sql`(${financeReimbursements.status} <> 'cancelled' or ${financeReimbursements.receivedAmount}>0)`,
      ),
    );
  return new Set([...matches, ...claims].map((row) => row.id));
}

export async function reservedLedgerTransactions(
  tx: Pick<Database, "select">,
  userId: string,
  ids: string[],
) {
  const reserved = new Set<string>();
  for (let start = 0; start < ids.length; start += 1000) {
    const chunk = ids.slice(start, start + 1000);
    for (const id of await reimbursementReservations(tx, userId, chunk)) reserved.add(id);
    for (const link of await activeLinks(tx, userId, chunk))
      for (const id of link.transactionIds) reserved.add(id);
  }
  return reserved;
}

export async function assertTransferLegsAvailable(
  tx: Pick<Database, "select">,
  userId: string,
  ids: string[],
) {
  if ((await reservedLedgerTransactions(tx, userId, ids)).size)
    throw new AppError(
      "conflict",
      "A transfer leg is already linked or reserved for reimbursement. Correct it before confirming a transfer.",
    );
}

/** Serialize absent links and receipt matches before reading either side. */
export async function linkLedgerTransactions(
  tx: FinanceTransaction,
  context: FinanceMutationContext,
  input: Pick<LinkFinanceTransactionsInput, "transactionIds" | "relationship" | "rationale">,
  timestamp: Date,
  // Exact card payments and returns were matched under the locks this call takes again.
  proof:
    | { source: "exact_card_payment" | "internal_transfer" | "returned_payment"; eventId?: string }
    | { source: "retained_resolution"; eventId: string; observedAt: Date }
    | {
        source: "reviewed";
        eventId?: string;
        expectedEdits: LinkFinanceTransactionsInput["expectedEdits"] | undefined;
      },
) {
  const { eventId } = proof;
  const userId = context.userId;
  const ids = [...new Set(input.transactionIds)].sort();
  if (ids.length < 2 || ids.length !== input.transactionIds.length)
    throw new AppError("invalid_request", "Choose at least two different transactions to link.");
  await lockReimbursementTopology(tx, userId);
  for (const id of ids) await lockFinanceTransactionRevision(tx, id);
  const conditions = and(
    eq(financeTransactions.userId, userId),
    inArray(financeTransactions.id, ids),
  );
  const hints = await tx
    .select({ accountId: financeTransactions.accountId })
    .from(financeTransactions)
    .where(conditions);
  if (hints.length !== ids.length)
    throw new AppError("not_found", "The related transaction was not found.");
  const accounts = await tx
    .select()
    .from(financeAccounts)
    .where(
      and(
        eq(financeAccounts.userId, userId),
        inArray(
          financeAccounts.id,
          hints.map((item) => item.accountId),
        ),
      ),
    )
    .orderBy(financeAccounts.id)
    .for("update");
  const accountById = new Map(accounts.map((row) => [row.id, row]));
  const rows = await tx
    .select()
    .from(financeTransactions)
    .where(conditions)
    .orderBy(financeTransactions.id)
    .for("update");
  if (rows.length !== ids.length || rows.some((item) => !accountById.has(item.accountId)))
    throw new AppError("conflict", "A transaction changed before it could be linked.");
  // The case generation only covers its primary transaction. Recheck every
  // reviewed leg and active split after acquiring the same locks as edits.
  if (proof.source === "reviewed") {
    const expected = new Map(proof.expectedEdits?.map((item) => [item.transactionId, item]));
    if (proof.expectedEdits?.length !== ids.length || ids.some((id) => !expected.has(id)))
      throw new AppError("conflict", "Reload every transaction before linking them.");
    const splits = await tx
      .select()
      .from(financeTransactionAllocations)
      .where(
        and(
          eq(financeTransactionAllocations.userId, userId),
          inArray(financeTransactionAllocations.transactionId, ids),
          eq(financeTransactionAllocations.state, "active"),
        ),
      )
      .orderBy(
        financeTransactionAllocations.transactionId,
        financeTransactionAllocations.allocationOrder,
      )
      .for("update");
    const byParent = new Map<string, typeof splits>();
    for (const split of splits) {
      const list = byParent.get(split.transactionId) ?? [];
      list.push(split);
      byParent.set(split.transactionId, list);
    }
    for (const row of rows) {
      const seen = expected.get(row.id);
      if (
        seen?.expectedTransactionUpdatedAt !== row.updatedAt.toISOString() ||
        seen.expectedEditRevision !==
          editRevision(row, (byParent.get(row.id) ?? []).map(transactionAllocation))
      )
        throw new AppError(
          "conflict",
          "A transaction changed. Review both sides before linking them.",
        );
    }
  }
  const currencies = new Set(
    rows.map((row) => row.currencyCode ?? accountById.get(row.accountId)?.currencyCode),
  );
  if (
    currencies.size !== 1 ||
    currencies.has(null) ||
    currencies.has(undefined) ||
    rows.some((row) => row.pending || row.amount <= 0)
  )
    throw new AppError("invalid_request", "Link posted transactions in the same known currency.");
  const debits = rows.filter((row) => (row.providerDirection ?? row.direction) === "expense");
  const credits = rows.filter((row) => (row.providerDirection ?? row.direction) === "income");
  const total = (items: typeof rows) => items.reduce((sum, item) => sum + item.amount, 0);
  if (input.relationship === "duplicate") {
    if (rows.some((row) => row.amount !== rows[0]?.amount || row.direction !== rows[0]?.direction))
      throw new AppError("invalid_request", "Duplicate amounts and directions must agree.");
  } else {
    if (
      !debits.length ||
      !credits.length ||
      debits.length + credits.length !== rows.length ||
      total(credits) > total(debits)
    )
      throw new AppError(
        "invalid_request",
        "Choose corresponding debits and credits with supported amounts.",
      );
    if (
      input.relationship === "transfer" &&
      (total(credits) !== total(debits) ||
        debits.some((debit) => {
          const persistentId = accountById.get(debit.accountId)?.providerPersistentAccountId;
          return credits.some(
            (credit) =>
              credit.accountId === debit.accountId ||
              (persistentId &&
                persistentId === accountById.get(credit.accountId)?.providerPersistentAccountId),
          );
        }))
    )
      throw new AppError(
        "invalid_request",
        "Transfer amounts must balance across different accounts. Record any fees separately.",
      );
  }
  const links = await activeLinks(tx, userId, ids);
  const key = ids.join(":");
  // Money that came back was called a refund when the payment never went through, or the other way
  // round. A review of the same entries corrects it as a new version of the same event.
  const cameBack = ["refund", "reversal"];
  const [corrected] =
    proof.source === "reviewed" &&
    links.length === 1 &&
    links[0]?.relationship !== input.relationship &&
    cameBack.includes(input.relationship) &&
    cameBack.includes(links[0]?.relationship ?? "") &&
    links[0]?.transactionIds.toSorted().join(":") === key
      ? links
      : [];
  if (
    !corrected &&
    links.some(
      (link) =>
        link.transactionIds.toSorted().join(":") !== key ||
        link.relationship !== input.relationship,
    )
  )
    throw new AppError(
      "conflict",
      "An entry is already linked. Correct the existing relationship before using it again.",
    );
  const existing = links.find((link) => financeProvenanceSchema.safeParse(link.provenance).success);
  if (existing && !corrected) return existing;
  if (rows.some((row) => row.transferGroupId))
    throw new AppError("conflict", "An entry already belongs to a confirmed transfer.");
  if ((await reimbursementReservations(tx, userId, ids)).size)
    throw new AppError(
      "conflict",
      "These amounts are already tracked by a reimbursement. Correct it before linking them.",
    );
  const stableKey = input.relationship + ":" + sha256(key);
  const priorEventId = corrected?.economicEventId ?? eventId;
  const [event] = priorEventId
    ? await tx
        .select()
        .from(financeEconomicEvents)
        .where(
          and(eq(financeEconomicEvents.id, priorEventId), eq(financeEconomicEvents.userId, userId)),
        )
        .for("update")
    : await tx
        .insert(financeEconomicEvents)
        .values({ kind: input.relationship, stableKey, userId })
        .onConflictDoUpdate({
          set: { updatedAt: timestamp },
          target: [financeEconomicEvents.userId, financeEconomicEvents.stableKey],
        })
        .returning();
  if (!event) throw new AppError("not_found", "The economic event could not be found.");
  await tx
    .insert(financeEventTransactions)
    .values(ids.map((transactionId) => ({ economicEventId: event.id, transactionId, userId })))
    .onConflictDoNothing();
  const [linked] = await tx
    .insert(financeTransactionRelationships)
    .values({
      economicEventId: event.id,
      provenance: provenance(
        context,
        proof.source === "retained_resolution" ? proof.observedAt : timestamp,
      ),
      rationale: input.rationale.slice(0, 1000),
      relationship: input.relationship,
      transactionIds: ids,
      userId,
    })
    .returning();
  if (!linked) throw new AppError("conflict", "The relationship could not be saved.");
  await tx
    .update(financeTransactions)
    .set({ reconciliationStatus: "matched", updatedAt: timestamp })
    .where(conditions);
  return linked;
}

/** Questions a linked transfer or returned payment answers: what the row is, and its category. */
export const transferAnswers = [
  "ambiguous_merchant",
  "low_confidence",
  "possible_transfer",
  "unknown_merchant",
] as const;

/**
 * Takes linked transfers and returned payments out of review. Linking records the pair, but each row also carries its
 * own flag and questions. A question about something else, such as a reimbursement, stays open.
 */
export async function settleLinkedTransferReviews(
  tx: FinanceTransaction,
  userId: string,
  ids: string[],
  at: Date,
) {
  const links = await activeLinks(tx, userId, ids);
  const wanted = new Set(ids);
  const linked = [
    ...new Set(
      links.flatMap((link) =>
        link.relationship === "transfer" || link.relationship === "reversal"
          ? link.transactionIds.filter((id) => wanted.has(id))
          : [],
      ),
    ),
  ];
  if (!linked.length) return [];
  await tx
    .update(financeReviewCases)
    .set({ resolvedAt: at, status: "resolved", updatedAt: at })
    .where(
      and(
        eq(financeReviewCases.userId, userId),
        inArray(financeReviewCases.transactionId, linked),
        inArray(financeReviewCases.reason, [...transferAnswers, "refund_or_reversal"]),
        inArray(financeReviewCases.status, ["deferred", "open"]),
      ),
    );
  return tx
    .update(financeTransactions)
    .set({ needsReview: false, updatedAt: at })
    .where(
      and(
        eq(financeTransactions.userId, userId),
        inArray(financeTransactions.id, linked),
        eq(financeTransactions.needsReview, true),
        eq(financeTransactions.reconciliationStatus, "matched"),
        sql`not exists (select 1 from ${financeReviewCases} where ${financeReviewCases.userId}=${userId} and ${financeReviewCases.transactionId}=${financeTransactions.id} and ${financeReviewCases.status} in ('open','deferred'))`,
      ),
    )
    .returning({ id: financeTransactions.id });
}
