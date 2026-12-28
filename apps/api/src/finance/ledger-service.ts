import {
  auditEvents,
  type Database,
  financeAccounts,
  financeBalanceInclusions,
  financeCategories,
  financeMerchants,
  financeOccurrenceMatchEvents,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  type financeTransactionRelationships,
  financeTransactionRevisions,
  financeTransactions,
} from "@personal-os/database";
import type {
  FinanceTransaction,
  FinanceTransactionRelationship,
  LinkFinanceTransactionsInput,
  RemoveFinanceTransactionInput,
} from "@personal-os/domain";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { closeAnsweredReviews } from "./answered-reviews.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  requireFinanceMutation,
  type FinanceTransaction as SourceAdmissionTransaction,
} from "./context.js";
import { requireFinanceExecutionGuard } from "./execution-owner-guard.js";
import { classifyOwnedTransaction, prepareBreakdown } from "./ledger-allocations.js";
import {
  activeLinks,
  linkLedgerTransactions,
  provenance,
  settleLinkedTransferReviews,
} from "./ledger-relationships.js";
import { ownerTransactionColumns } from "./posting-day.js";
import { completedResult } from "./tool-result.js";
import {
  checkEditRevision,
  hasManualEntryReceipt,
  manualEntryReceipt,
  requireEditRevision,
  transaction,
  transactionAllocation,
} from "./transaction-edit.js";
import {
  lockFinanceTransactionRevision,
  nextFinanceTransactionRevision,
} from "./transaction-revision-lock.js";

type FinanceExecutor = Pick<Database, "delete" | "insert" | "select" | "update">;

type Classification = {
  expectedEditRevision?: string | undefined;
  expectedTransactionUpdatedAt?: string | undefined;
  categoryId: string;
  confidence: number;
  meaning: string;
  rationale: string;
  transactionId: string;
};

/** Reimbursements, bill matches and starting balances keep a permanent reference to the
 * transactions they used, including cancelled and reversed ones. */
async function isLedgerEvidence(tx: FinanceExecutor, userId: string, id: string) {
  const parts = tx
    .select({ id: financeTransactionAllocations.id })
    .from(financeTransactionAllocations)
    .where(
      and(
        eq(financeTransactionAllocations.userId, userId),
        eq(financeTransactionAllocations.transactionId, id),
      ),
    );
  const claims = await tx
    .select({ id: financeReimbursements.id })
    .from(financeReimbursements)
    .where(
      and(
        eq(financeReimbursements.userId, userId),
        inArray(financeReimbursements.allocationId, parts),
      ),
    )
    .limit(1);
  const receipts = await tx
    .select({ id: financeReimbursementMatches.id })
    .from(financeReimbursementMatches)
    .where(
      and(
        eq(financeReimbursementMatches.userId, userId),
        eq(financeReimbursementMatches.creditTransactionId, id),
      ),
    )
    .limit(1);
  const matches = await tx
    .select({ id: financeOccurrenceMatchEvents.id })
    .from(financeOccurrenceMatchEvents)
    .where(
      and(
        eq(financeOccurrenceMatchEvents.userId, userId),
        or(
          eq(financeOccurrenceMatchEvents.incomeTransactionId, id),
          inArray(financeOccurrenceMatchEvents.allocationId, parts),
        ),
      ),
    )
    .limit(1);
  const balances = await tx
    .select({ id: financeBalanceInclusions.id })
    .from(financeBalanceInclusions)
    .where(
      and(
        eq(financeBalanceInclusions.userId, userId),
        eq(financeBalanceInclusions.transactionId, id),
      ),
    )
    .limit(1);
  return [claims, receipts, matches, balances].some((rows) => rows.length > 0);
}

function transactionAudit(row: typeof financeTransactions.$inferSelect) {
  return {
    categoryConfidence: row.categoryConfidence === null ? null : row.categoryConfidence / 10_000,
    categoryId: row.categoryId,
    categorySource: row.categorySource,
    direction: row.direction,
    id: row.id,
    needsReview: row.needsReview,
    pending: row.pending,
    reconciliationStatus: row.reconciliationStatus,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function relationship(
  row: typeof financeTransactionRelationships.$inferSelect,
): FinanceTransactionRelationship {
  return {
    createdAt: row.createdAt.toISOString(),
    eventId: row.economicEventId,
    id: row.id,
    provenance: row.provenance as FinanceTransactionRelationship["provenance"],
    rationale: row.rationale,
    relationship: row.relationship,
    transactionIds: row.transactionIds,
  };
}

/** The database advances this generation for every material transaction edit. */
function transactionVersion(revision: bigint): number {
  const version = Number(revision);
  if (!Number.isSafeInteger(version))
    throw new AppError("conflict", "The transaction version exceeds the supported numeric range.");
  return version;
}

export function createFinanceLedgerService(input: { db: Database; now: () => Date }) {
  const { db, now } = input;

  async function ownedTransaction(
    userId: string,
    id: string,
    executor: FinanceExecutor = db,
    lock = false,
  ) {
    const query = executor
      .select()
      .from(financeTransactions)
      .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
      .limit(1);
    const [row] = await (lock ? query.for("update") : query);
    if (!row) throw new AppError("not_found", "The transaction was not found.");
    return row;
  }

  async function ownedCategory(userId: string, id: string, executor: FinanceExecutor = db) {
    const [row] = await executor
      .select()
      .from(financeCategories)
      .where(and(eq(financeCategories.id, id), eq(financeCategories.userId, userId)))
      .limit(1);
    if (!row) throw new AppError("not_found", "The Finance category was not found.");
    return row;
  }

  return {
    /** Only the admitted transaction action calls this writer after locked native/source revalidation. */
    async admitProviderSourceFacts(
      facts: readonly {
        transactionId: string;
        accountId: string;
        transactionRevision: string;
        currencyCode: string;
        providerDirection: "income" | "expense";
      }[],
      sourceHash: string,
      context: FinanceMutationContext,
      tx: SourceAdmissionTransaction,
    ) {
      requireFinanceMutation(context);
      requireFinanceExecutionGuard(tx, context.userId);
      const locked = await tx
        .select({
          row: financeTransactions,
          updatedFence: sql<string>`${financeTransactions.updatedAt}::text`,
        })
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, context.userId),
            inArray(
              financeTransactions.id,
              facts.map((fact) => fact.transactionId),
            ),
          ),
        )
        .orderBy(financeTransactions.id)
        .for("update");
      const rows = locked.map((entry) => entry.row);
      if (
        rows.length !== facts.length ||
        rows.some((row) => {
          const fact = facts.find((entry) => entry.transactionId === row.id);
          return (
            !fact ||
            row.accountId !== fact.accountId ||
            row.contextualRevision.toString() !== fact.transactionRevision ||
            (row.currencyCode !== null && row.currencyCode !== fact.currencyCode) ||
            (row.providerDirection !== null && row.providerDirection !== fact.providerDirection)
          );
        })
      )
        throw new AppError("conflict", "Native source facts changed before admission.");
      const entries = [];
      for (const before of rows) {
        const fact = facts.find((entry) => entry.transactionId === before.id);
        if (!fact) throw new AppError("conflict", "A source target is unavailable.");
        const changed = before.currencyCode === null || before.providerDirection === null;
        let after = before;
        if (changed) {
          // PostgreSQL timestamps retain microseconds that a JavaScript Date cannot represent.
          const fence = locked.find((entry) => entry.row.id === before.id);
          if (!fence) throw new AppError("conflict", "A native source fence is unavailable.");
          const version = await nextFinanceTransactionRevision(tx, before.id);
          const [written] = await tx
            .update(financeTransactions)
            .set({
              currencyCode: before.currencyCode ?? fact.currencyCode,
              providerDirection: before.providerDirection ?? fact.providerDirection,
              updatedAt: now(),
            })
            .where(
              and(
                eq(financeTransactions.id, before.id),
                eq(financeTransactions.userId, context.userId),
                eq(financeTransactions.accountId, before.accountId),
                eq(financeTransactions.contextualRevision, before.contextualRevision),
                sql`${financeTransactions.updatedAt} = ${fence.updatedFence}::timestamptz`,
              ),
            )
            .returning();
          if (!written)
            throw new AppError("conflict", "Native source admission lost its revision fence.");
          after = written;
          await tx.insert(financeTransactionRevisions).values({
            userId: context.userId,
            transactionId: before.id,
            version: Math.max(2, version),
            changes: {
              sourceHash,
              currencyCode: { before: before.currencyCode, after: after.currencyCode },
              providerDirection: {
                before: before.providerDirection,
                after: after.providerDirection,
              },
            },
            provenance: provenance(context, now()),
          });
        }
        entries.push({
          transactionId: before.id,
          accountId: before.accountId,
          changed,
          before: {
            currencyCode: before.currencyCode,
            providerDirection: before.providerDirection,
            transactionRevision: before.contextualRevision.toString(),
          },
          after: {
            currencyCode: fact.currencyCode,
            providerDirection: fact.providerDirection,
            transactionRevision: after.contextualRevision.toString(),
          },
        });
      }
      return entries;
    },
    async getTransaction(userId: string, id: string) {
      // One statement keeps the parent revision and its allocations in the same snapshot.
      const rows = await db
        .select({
          parent: ownerTransactionColumns(userId),
          allocation: financeTransactionAllocations,
          displayName: financeMerchants.displayName,
          manualEntry: manualEntryReceipt,
        })
        .from(financeTransactions)
        .leftJoin(
          financeMerchants,
          and(
            eq(financeMerchants.id, financeTransactions.merchantId),
            eq(financeMerchants.userId, userId),
          ),
        )
        .leftJoin(
          financeTransactionAllocations,
          and(
            eq(financeTransactionAllocations.transactionId, financeTransactions.id),
            eq(financeTransactionAllocations.userId, userId),
            eq(financeTransactionAllocations.state, "active"),
          ),
        )
        .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
        .orderBy(financeTransactionAllocations.allocationOrder);
      const row = rows[0]?.parent;
      if (!row) throw new AppError("not_found", "The transaction was not found.");
      return completedResult(
        {
          ...transaction(
            row,
            rows[0]?.displayName ?? row.merchant,
            rows.flatMap(({ allocation }) =>
              allocation ? [transactionAllocation(allocation)] : [],
            ),
          ),
          manualEntry: rows[0]?.manualEntry === true,
          version: transactionVersion(row.contextualRevision),
        },
        "Transaction loaded.",
      );
    },

    async removeTransaction(
      id: string,
      input: RemoveFinanceTransactionInput,
      context: FinanceMutationContext,
    ) {
      const { idempotencyKey, ...revision } = input;
      requireEditRevision(revision);
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.transaction.remove",
          payload: { id, ...revision },
        },
        async (tx) => {
          await lockFinanceTransactionRevision(tx, id);
          const before = await ownedTransaction(context.userId, id, tx, true);
          await checkEditRevision(tx, before, revision);
          const [source] = await tx
            .select({ provider: financeAccounts.provider })
            .from(financeAccounts)
            .where(eq(financeAccounts.id, before.accountId))
            .limit(1);
          if (
            source?.provider !== "manual" &&
            !(await hasManualEntryReceipt(tx, before.id, before.userId))
          ) {
            throw new AppError(
              "invalid_request",
              "Provider transactions must be linked as duplicates or reversals so imported evidence is preserved.",
            );
          }
          if (before.transferGroupId || (await activeLinks(tx, context.userId, [id])).length)
            throw new AppError("conflict", "A linked transaction cannot be removed.");
          if (await isLedgerEvidence(tx, context.userId, id))
            throw new AppError(
              "conflict",
              "This transaction is part of a reimbursement, bill match or starting balance, so it can't be removed.",
            );
          await tx
            .delete(financeTransactions)
            .where(
              and(eq(financeTransactions.id, id), eq(financeTransactions.userId, context.userId)),
            );
          await tx.insert(auditEvents).values({
            action: "finance.transaction_removed",
            actorId: context.actorId,
            actorType: context.actorType,
            after: null,
            before: transactionAudit(before),
            entityId: id,
            entityType: "finance_transaction",
            requestId: context.requestId,
            userId: context.userId,
          });
          return completedResult({ id, removed: true }, "Manual transaction removed.", [
            {
              affectedEntityId: id,
              description: "Removed an erroneous manual transaction.",
              reversible: false,
              type: "transaction_removed",
            },
          ]);
        },
      );
    },

    async classifyTransactions(
      classifications: Classification[],
      idempotencyKey: string,
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.transaction.classify",
          payload: { classifications },
        },
        async (tx) => {
          const ids = [...new Set(classifications.map((item) => item.transactionId))].sort();
          if (ids.length !== classifications.length)
            throw new AppError("invalid_request", "Classify each transaction once.");
          for (const id of ids) await lockFinanceTransactionRevision(tx, id);
          const changed: FinanceTransaction[] = [];
          for (const classification of classifications) {
            const before = await ownedTransaction(
              context.userId,
              classification.transactionId,
              tx,
              true,
            );
            const category = await ownedCategory(context.userId, classification.categoryId, tx);
            changed.push(
              await classifyOwnedTransaction(tx, before, category, context, classification, now),
            );
          }
          await closeAnsweredReviews(tx, context.userId, now(), { ids });
          return completedResult(
            changed,
            `Classified ${changed.length} transactions.`,
            changed.map((item) => ({
              affectedEntityId: item.id,
              description: "Applied a reasoned transaction classification.",
              reversible: true,
              type: "transaction_classified",
            })),
          );
        },
      );
    },

    async linkTransactions(input: LinkFinanceTransactionsInput, context: FinanceMutationContext) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.transaction.link",
          payload: input,
        },
        async (tx) => {
          const linked = await linkLedgerTransactions(tx, context, input, now(), {
            source: "reviewed",
            expectedEdits: input.expectedEdits,
          });
          const ids = linked.transactionIds;
          await settleLinkedTransferReviews(tx, context.userId, ids, now());
          return completedResult(
            relationship(linked),
            `Linked ${ids.length} transactions as ${input.relationship}.`,
            ids.map((id) => ({
              affectedEntityId: id,
              description: `Linked as one ${input.relationship} economic event.`,
              reversible: true,
              type: "transaction_linked",
            })),
          );
        },
      );
    },

    async splitTransaction(
      input: {
        expectedEditRevision?: string | undefined;
        expectedTransactionUpdatedAt?: string | undefined;
        expectedVersion: number;
        idempotencyKey: string;
        parts: Array<{ amount: number; categoryId: string; meaning: string; notes: string | null }>;
        transactionId: string;
      },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.transaction.split",
          payload: input,
        },
        async (tx) => {
          const nextRevision = await nextFinanceTransactionRevision(tx, input.transactionId);
          const original = await ownedTransaction(context.userId, input.transactionId, tx, true);
          const currentVersion = transactionVersion(original.contextualRevision);
          if (input.expectedVersion !== currentVersion)
            throw new AppError(
              "conflict",
              `The transaction changed; retry with expectedVersion ${currentVersion}.`,
            );
          const cents = input.parts.map((part) => Math.round(part.amount * 100));
          if (cents.reduce((sum, amount) => sum + amount, 0) !== original.amount)
            throw new AppError(
              "invalid_request",
              "Split part amounts must exactly equal the original transaction amount.",
            );
          await checkEditRevision(tx, original, input);
          const { save, categoryById } = await prepareBreakdown(
            tx,
            original,
            {
              allocations: input.parts.map((part) => ({
                amount: part.amount,
                categoryId: part.categoryId,
                rationale: part.meaning,
                treatment: "personal",
              })),
              rationale: "Split across budget categories.",
            },
            context.actorType === "agent" ? "agent" : "user",
            now,
          );
          const { saved, allocations } = await save();
          const timestamp = now();
          await closeAnsweredReviews(tx, context.userId, timestamp, { ids: [saved.id] });
          await tx.insert(financeTransactionRevisions).values({
            changes: {
              allocationIds: allocations.map((row) => row.id),
              partNotes: input.parts.map((part) => part.notes),
            },
            provenance: provenance(context, timestamp),
            transactionId: original.id,
            userId: context.userId,
            version: Math.max(2, nextRevision),
          });
          // Compatibility projection only. The source ID always opens the real
          // transaction, never a synthetic posted child.
          const local = saved.transactionDate.includes("T")
            ? (
                await tx
                  .select(ownerTransactionColumns(context.userId))
                  .from(financeTransactions)
                  .where(
                    and(
                      eq(financeTransactions.userId, context.userId),
                      eq(financeTransactions.id, saved.id),
                    ),
                  )
              )[0]
            : saved;
          if (!local) throw new AppError("not_found", "The transaction was not found.");
          const parent = transaction(local, saved.merchant, allocations.map(transactionAllocation));
          const parts = allocations.map((portion) => ({
            ...parent,
            amount: portion.amount / 100,
            category: categoryById.get(portion.categoryId)?.name ?? null,
            categoryId: portion.categoryId,
            notes: input.parts[portion.allocationOrder]?.notes ?? null,
          }));
          return completedResult(
            parts,
            `Split the transaction into ${parts.length} balanced parts.`,
            [
              {
                affectedEntityId: original.id,
                description: "Split the original transaction without losing its lineage.",
                reversible: true,
                type: "transaction_split",
              },
            ],
          );
        },
      );
    },
  };
}
