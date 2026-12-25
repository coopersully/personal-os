import {
  type Database,
  financeCategories,
  financeClassificationDecisions,
  financeOccurrenceMatchEvents,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactions,
} from "@personal-os/database";
import { type SetFinanceTransactionBreakdownInput, toCents } from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { requireDatabaseRecord } from "../database.js";
import { AppError } from "../errors.js";
import type { FinanceMutationContext } from "./context.js";
import { checkEditRevision, transaction, transactionAllocation } from "./transaction-edit.js";

type FinanceActionWriteExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;
type Row = typeof financeTransactions.$inferSelect;
/**
 * Allocation lifecycle changes use this guard before replacing an active
 * breakdown. Reimbursements are locked before the dependent allocations and
 * their matches, so callers never fall through to a raw foreign-key error.
 * Reconciliation/cancellation remains the only way to retire that ledger
 * evidence.
 */
export async function assertAllocationsMayBeReplaced(
  tx: FinanceActionWriteExecutor,
  userId: string,
  transactionId: string,
  now: () => Date,
) {
  const allocationRows = await tx
    .select({ id: financeTransactionAllocations.id })
    .from(financeTransactionAllocations)
    .where(
      and(
        eq(financeTransactionAllocations.userId, userId),
        eq(financeTransactionAllocations.transactionId, transactionId),
        eq(financeTransactionAllocations.state, "active"),
      ),
    )
    .orderBy(financeTransactionAllocations.id);
  const allocationIds = allocationRows.map((item) => item.id);
  if (!allocationIds.length) return;
  const cases = await tx
    .select()
    .from(financeReimbursements)
    .where(
      and(
        eq(financeReimbursements.userId, userId),
        inArray(financeReimbursements.allocationId, allocationIds),
      ),
    )
    .orderBy(financeReimbursements.id)
    .for("update");
  if (!cases.length) return;
  const matches = await tx
    .select({ id: financeReimbursementMatches.id })
    .from(financeReimbursementMatches)
    .where(
      and(
        eq(financeReimbursementMatches.userId, userId),
        inArray(
          financeReimbursementMatches.reimbursementId,
          cases.map((item) => item.id),
        ),
      ),
    )
    .orderBy(financeReimbursementMatches.id)
    .for("update");
  if (
    !matches.length &&
    cases.every(
      (item) =>
        item.status === "cancelled" && item.cancelledAt !== null && item.receivedAmount === 0,
    )
  ) {
    // Keep historical foreign keys intact. Replacement only deletes active rows.
    await tx
      .update(financeTransactionAllocations)
      .set({
        state: "invalidated",
        invalidatedAt: now(),
        updatedAt: now(),
        revision: sql`${financeTransactionAllocations.revision}+1`,
      })
      .where(
        and(
          eq(financeTransactionAllocations.userId, userId),
          eq(financeTransactionAllocations.state, "active"),
          inArray(
            financeTransactionAllocations.id,
            cases.map((item) => item.allocationId),
          ),
        ),
      );
    return;
  }
  throw new AppError(
    "conflict",
    "This transaction has reimbursement evidence. Cancel or adjust the reimbursement before replacing its categorization or breakdown.",
  );
}

/**
 * Clears the active breakdown just before its replacement is written. Bill matches are append-only
 * and keep pointing at the part they counted, so that part stays as invalidated history and the
 * match reads as out of date. A cancelled reimbursement keeps its part the same way. With nothing to
 * replace it, the purchase would read as a split awaiting review and drop out of spending, so that
 * asks for a category instead.
 */
export async function clearActiveAllocations(
  tx: FinanceActionWriteExecutor,
  row: Pick<Row, "id" | "userId">,
  replaced: boolean,
  now: () => Date,
) {
  const own = and(
    eq(financeTransactionAllocations.userId, row.userId),
    eq(financeTransactionAllocations.transactionId, row.id),
  );
  const active = and(own, eq(financeTransactionAllocations.state, "active"));
  const matched = await tx
    .select({ id: financeTransactionAllocations.id })
    .from(financeTransactionAllocations)
    .innerJoin(
      financeOccurrenceMatchEvents,
      and(
        eq(financeOccurrenceMatchEvents.userId, financeTransactionAllocations.userId),
        eq(financeOccurrenceMatchEvents.allocationId, financeTransactionAllocations.id),
      ),
    )
    // An earlier category change may have kept its matched part, so clearing looks at every part.
    .where(replaced ? active : own);
  if (matched.length) {
    if (!replaced)
      throw new AppError(
        "conflict",
        "This purchase is matched to a bill. Choose another category instead of clearing it.",
      );
    await tx
      .update(financeTransactionAllocations)
      .set({
        state: "invalidated",
        invalidatedAt: now(),
        updatedAt: now(),
        revision: sql`${financeTransactionAllocations.revision}+1`,
      })
      .where(
        and(
          active,
          inArray(
            financeTransactionAllocations.id,
            matched.map((item) => item.id),
          ),
        ),
      );
  }
  if (!replaced) {
    const [reimbursed] = await tx
      .select({ id: financeReimbursements.id })
      .from(financeReimbursements)
      .innerJoin(
        financeTransactionAllocations,
        and(
          eq(financeTransactionAllocations.userId, financeReimbursements.userId),
          eq(financeTransactionAllocations.id, financeReimbursements.allocationId),
        ),
      )
      .where(own)
      .limit(1);
    if (reimbursed)
      throw new AppError(
        "conflict",
        "This purchase had a reimbursement. Choose another category instead of clearing it.",
      );
  }
  await tx.delete(financeTransactionAllocations).where(active);
}

// A category command must never replace an unseen split or turn somebody
// else's share into personal spending. Editing parts is a separate command.
export async function assertSimpleClassification(
  tx: FinanceActionWriteExecutor,
  before: Row,
  now: () => Date,
) {
  await assertAllocationsMayBeReplaced(tx, before.userId, before.id, now);
  const active = await tx
    .select()
    .from(financeTransactionAllocations)
    .where(
      and(
        eq(financeTransactionAllocations.userId, before.userId),
        eq(financeTransactionAllocations.transactionId, before.id),
        eq(financeTransactionAllocations.state, "active"),
      ),
    )
    .for("update");
  if (
    active.length > 1 ||
    active.some((item) => item.treatment !== "personal" || item.amount !== before.amount)
  )
    throw new AppError(
      "conflict",
      "Edit the breakdown to change this split or reimbursable purchase.",
    );
  return active[0];
}

export async function prepareBreakdown(
  tx: FinanceActionWriteExecutor,
  before: Row,
  input: Pick<SetFinanceTransactionBreakdownInput, "allocations" | "rationale">,
  actorType: "user" | "agent",
  now: () => Date,
) {
  const [legacy] = await tx
    .select({ id: financeTransactionRelationships.id })
    .from(financeTransactionRelationships)
    .where(
      and(
        eq(financeTransactionRelationships.userId, before.userId),
        eq(financeTransactionRelationships.relationship, "split"),
        sql`${financeTransactionRelationships.transactionIds} ? ${before.id}`,
      ),
    )
    .limit(1);
  if (legacy) throw new AppError("conflict", "Review the linked split before replacing it.");
  if (before.pending) {
    throw new AppError("invalid_request", "Pending transactions cannot receive a final breakdown.");
  }
  const categoryIds = [...new Set(input.allocations.map((item) => item.categoryId))];
  const categories = await tx
    .select()
    .from(financeCategories)
    .where(
      and(eq(financeCategories.userId, before.userId), inArray(financeCategories.id, categoryIds)),
    )
    .orderBy(financeCategories.id)
    .for("update");
  if (categories.length !== categoryIds.length) {
    throw new AppError("not_found", "Every transaction allocation category must belong to you.");
  }
  const amounts = input.allocations.map((item) => toCents(item.amount));
  if (amounts.reduce((sum, amount) => sum + amount, 0) !== before.amount) {
    throw new AppError(
      "invalid_request",
      "Transaction allocation amounts must sum exactly to the transaction amount.",
    );
  }
  await assertAllocationsMayBeReplaced(tx, before.userId, before.id, now);
  const existingAllocations = await tx
    .select({
      categoryId: financeTransactionAllocations.categoryId,
      state: financeTransactionAllocations.state,
      treatment: financeTransactionAllocations.treatment,
    })
    .from(financeTransactionAllocations)
    .where(eq(financeTransactionAllocations.transactionId, before.id))
    .orderBy(financeTransactionAllocations.allocationOrder)
    .for("update");
  await clearActiveAllocations(tx, before, true, now);
  const categoryById = new Map(categories.map((category) => [category.id, category]));

  return {
    existingAllocations,
    categoryById,
    save: async () => {
      const allocations = await tx
        .insert(financeTransactionAllocations)
        .values(
          input.allocations.map((allocation, allocationOrder) => ({
            allocationOrder,
            amount: amounts[allocationOrder] ?? 0,
            categoryId: allocation.categoryId,
            rationale: allocation.rationale,
            transactionId: before.id,
            treatment: allocation.treatment ?? "personal",
            userId: before.userId,
          })),
        )
        .returning();
      const single = input.allocations.length === 1 ? input.allocations[0] : undefined;
      const [updated] = await tx
        .update(financeTransactions)
        .set({
          category: single ? (categoryById.get(single.categoryId)?.name ?? null) : null,
          categoryConfidence: 10_000,
          categoryDecidedAt: now(),
          categoryId: single?.categoryId ?? null,
          categoryRationale: input.rationale,
          categorySource: actorType,
          needsReview: false,
          updatedAt: now(),
        })
        .where(eq(financeTransactions.id, before.id))
        .returning();
      const saved = requireDatabaseRecord(updated, "The transaction breakdown could not be saved.");

      return { saved, allocations };
    },
  };
}

export async function classifyOwnedTransaction(
  tx: FinanceActionWriteExecutor,
  before: Row,
  category: typeof financeCategories.$inferSelect,
  context: FinanceMutationContext,
  input: {
    confidence: number;
    meaning?: string;
    rationale: string;
    expectedEditRevision?: string | undefined;
    expectedTransactionUpdatedAt?: string | undefined;
  },
  now: () => Date,
) {
  if (before.userId !== context.userId || category.userId !== context.userId)
    throw new AppError("not_found", "The Finance transaction or category was not found.");
  await checkEditRevision(tx, before, input);
  const active = await assertSimpleClassification(tx, before, now);
  const decidedAt = now();
  const confidence = Math.round(input.confidence * 10_000);
  const source = context.actorType === "agent" ? "agent" : "user";
  const rationale = (
    input.meaning ? input.meaning + ": " + input.rationale : input.rationale
  ).slice(0, 1000);
  const [updated] = await tx
    .update(financeTransactions)
    .set({
      category: category.name,
      categoryConfidence: confidence,
      categoryDecidedAt: decidedAt,
      categoryId: category.id,
      categoryRationale: rationale,
      categorySource: source,
      needsReview: input.confidence < 0.8,
      updatedAt: decidedAt,
    })
    .where(
      and(eq(financeTransactions.id, before.id), eq(financeTransactions.userId, context.userId)),
    )
    .returning();
  if (!updated) throw new AppError("conflict", "The transaction changed before classification.");
  if (updated.pending) return transaction(updated);
  const [portion] = active
    ? await tx
        .update(financeTransactionAllocations)
        .set({
          categoryId: category.id,
          revision: active.revision + 1,
          rationale,
          updatedAt: decidedAt,
        })
        .where(eq(financeTransactionAllocations.id, active.id))
        .returning()
    : await tx
        .insert(financeTransactionAllocations)
        .values({
          userId: before.userId,
          transactionId: before.id,
          categoryId: category.id,
          amount: before.amount,
          allocationOrder: 0,
          treatment: "personal",
          rationale,
        })
        .returning();
  if (!portion) throw new AppError("conflict", "The allocation changed before classification.");
  await tx.insert(financeClassificationDecisions).values({
    categoryId: category.id,
    categoryName: category.name,
    confidence,
    merchantId: before.merchantId,
    outcome:
      before.categoryId && before.categoryId !== category.id
        ? "corrected"
        : source === "user"
          ? "confirmed"
          : "applied",
    rationale,
    source,
    transactionId: before.id,
    userId: before.userId,
  });
  return transaction(updated, before.merchant, [transactionAllocation(portion)]);
}
