import { createHash } from "node:crypto";
import {
  auditEvents,
  type Database,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import type { FinanceTransaction, FinanceTransactionAllocation } from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { AppError } from "../errors.js";

// The database generations detect ABA even if updated_at is unchanged. Replacing a
// split assigns fresh allocation IDs. Include revisions for in-place adjustments.
export function editRevision(
  row: typeof financeTransactions.$inferSelect,
  allocations: FinanceTransactionAllocation[],
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        row.id,
        String(row.contextualRevision),
        String(row.reimbursementRelationshipRevision),
        allocations
          .filter((item) => item.state === "active")
          .map((item) => [
            item.id,
            item.revision,
            item.amount,
            item.categoryId,
            item.treatment,
            item.allocationOrder,
          ]),
      ]),
    )
    .digest("hex");
}

export function requireEditRevision(input: {
  expectedEditRevision?: string | undefined;
  expectedTransactionUpdatedAt?: string | undefined;
}) {
  if (!input.expectedEditRevision || !input.expectedTransactionUpdatedAt)
    throw new AppError("conflict", "Reload the transaction in an up-to-date app before editing.");
}

// The caller holds the owner's reimbursement topology lock and the locked parent.
export async function checkEditRevision(
  tx: Pick<Database, "select">,
  row: typeof financeTransactions.$inferSelect,
  input: {
    expectedEditRevision?: string | undefined;
    expectedTransactionUpdatedAt?: string | undefined;
  },
) {
  if (
    input.expectedTransactionUpdatedAt !== undefined &&
    row.updatedAt.toISOString() !== input.expectedTransactionUpdatedAt
  )
    throw new AppError("conflict", "The transaction changed; reload it before editing.");
  if (!input.expectedEditRevision) return;
  const allocations = await tx
    .select()
    .from(financeTransactionAllocations)
    .where(
      and(
        eq(financeTransactionAllocations.userId, row.userId),
        eq(financeTransactionAllocations.transactionId, row.id),
        eq(financeTransactionAllocations.state, "active"),
      ),
    )
    .orderBy(financeTransactionAllocations.allocationOrder)
    .for("update");
  if (editRevision(row, allocations.map(transactionAllocation)) !== input.expectedEditRevision)
    throw new AppError(
      "conflict",
      "The transaction or its breakdown changed; reload it before editing.",
    );
}

export function transaction(
  row: typeof financeTransactions.$inferSelect,
  displayMerchant = row.merchant,
  allocations: FinanceTransactionAllocation[] = [],
): FinanceTransaction {
  return {
    editRevision: editRevision(row, allocations),
    accountId: row.accountId,
    allocations,
    amount: row.amount / 100,
    category: row.category,
    categoryConfidence: row.categoryConfidence === null ? null : row.categoryConfidence / 10_000,
    categoryId: row.categoryId,
    categoryRationale: row.categoryRationale,
    categorySource: row.categorySource,
    createdAt: row.createdAt.toISOString(),
    currencyCode: row.currencyCode,
    date: row.transactionDate,
    direction: row.direction,
    id: row.id,
    merchant: displayMerchant,
    merchantId: row.merchantId,
    needsReview: row.needsReview,
    notes: row.notes,
    pending: row.pending,
    providerCategory: row.providerCategory,
    providerCategoryConfidence: row.providerCategoryConfidence as
      | "HIGH"
      | "LOW"
      | "MEDIUM"
      | "UNKNOWN"
      | "VERY_HIGH"
      | null,
    providerDirection: row.providerDirection,
    rawMerchant: row.merchant,
    reconciliationStatus: row.reconciliationStatus,
    updatedAt: row.updatedAt.toISOString(),
  };
}
export function transactionAllocation(
  row: typeof financeTransactionAllocations.$inferSelect,
): FinanceTransactionAllocation {
  return {
    allocationOrder: row.allocationOrder,
    amount: row.amount / 100,
    categoryId: row.categoryId,
    id: row.id,
    invalidatedAt: row.invalidatedAt?.toISOString() ?? null,
    rationale: row.rationale,
    revision: row.revision,
    state: row.state,
    treatment: row.treatment,
  };
}

// Older builds could write a manual overlay onto a connected account. A missing
// provider ID alone is not proof of origin. Only our manual create command records
// this owner-scoped creation receipt.
export const manualEntryReceipt = sql<boolean>`(
 ${financeTransactions.providerTransactionId} is null and ${financeTransactions.pendingTransactionId} is null and exists (
 select 1 from ${auditEvents} where ${auditEvents.userId}=${financeTransactions.userId}
 and ${auditEvents.entityType}='finance_transaction' and ${auditEvents.entityId}=${financeTransactions.id}
 and ${auditEvents.action}='finance.transaction_created'))`;

export async function hasManualEntryReceipt(
  tx: Pick<Database, "select">,
  id: string,
  userId: string,
) {
  const [row] = await tx
    .select({ manualEntry: manualEntryReceipt })
    .from(financeTransactions)
    .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
    .limit(1);
  return row?.manualEntry === true;
}
