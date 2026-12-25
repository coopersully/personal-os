import {
  type Database,
  financeAccounts,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactions,
  users,
} from "@personal-os/database";
import { and, eq, inArray, sql } from "drizzle-orm";
import { AppError } from "./errors.js";
import { activeLinks } from "./finance/ledger-relationships.js";

type Reader = Pick<Database, "select">;

/**
 * Money that arrived. Older bank imports stored a payment from a person as a transfer still
 * waiting for its other side, so the bank's own direction decides for those.
 */
export function isPostedCredit(
  row: Pick<
    typeof financeTransactions.$inferSelect,
    "direction" | "pending" | "providerDirection" | "reconciliationStatus" | "transferGroupId"
  >,
) {
  return (
    !row.pending &&
    (row.direction === "income" ||
      (row.direction === "transfer" &&
        row.providerDirection === "income" &&
        row.reconciliationStatus === "candidate" &&
        !row.transferGroupId))
  );
}

export async function reimbursementTimezone(tx: Reader, userId: string) {
  const [owner] = await tx
    .select({ zone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!owner) throw new AppError("not_found", "The reimbursement owner was not found.");
  return owner.zone;
}

// Older versions could invalidate an allocation without retiring its
// reimbursement. Do not reserve the same purchase again on the next version.
async function olderClaimSources(tx: Reader, userId: string, ids: string[]) {
  const a = financeTransactionAllocations,
    r = financeReimbursements;
  const rows = await tx
    .select({ id: a.transactionId })
    .from(a)
    .innerJoin(r, and(eq(r.allocationId, a.id), eq(r.userId, userId)))
    .where(
      and(
        eq(a.userId, userId),
        eq(a.state, "invalidated"),
        inArray(a.transactionId, ids),
        sql`(${r.status} <> 'cancelled' or ${r.receivedAmount} > 0)`,
      ),
    );
  return new Set(rows.map((row) => row.id));
}

// The caller holds the owner topology lock, shared by provider changes,
// settlement links and claim writers. A whole-row link commits the expense
// even if its original reimbursable allocation still exists.
export async function requireUnlinkedExpense(tx: Reader, userId: string, id: string) {
  const [expense] = await tx
    .select({
      direction: financeTransactions.direction,
      pending: financeTransactions.pending,
      transferGroupId: financeTransactions.transferGroupId,
    })
    .from(financeTransactions)
    .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.id, id)));
  if (
    !expense ||
    expense.pending ||
    expense.direction !== "expense" ||
    expense.transferGroupId ||
    (await activeLinks(tx, userId, [id])).length ||
    (await olderClaimSources(tx, userId, [id])).has(id)
  )
    throw new AppError(
      "conflict",
      "Choose a posted expense without an existing transaction link before reserving a reimbursement.",
    );
}

function currency(transaction: string | null, account: string | null) {
  // The transaction denomination takes precedence for foreign purchases.
  return transaction ?? account;
}

// Both sides are owner-qualified, including account ownership. The caller of the
// locking variant already holds the owner topology and referenced case locks.
export async function receiptEligibility(
  tx: Reader,
  userId: string,
  allocationIds: string[],
  creditIds: string[],
  lock = false,
) {
  const allocationFilter = and(
    eq(financeTransactionAllocations.userId, userId),
    inArray(financeTransactionAllocations.id, allocationIds),
  );
  const sources = allocationIds.length
    ? await tx.select().from(financeTransactionAllocations).where(allocationFilter)
    : [];
  const ids = [...new Set([...creditIds, ...sources.map((item) => item.transactionId)])];
  const txFilter = and(
    eq(financeTransactions.userId, userId),
    inArray(financeTransactions.id, ids),
  );
  const hints = ids.length
    ? await tx
        .select({ accountId: financeTransactions.accountId })
        .from(financeTransactions)
        .where(txFilter)
    : [];
  const accountQuery = tx
    .select({ id: financeAccounts.id, currency: financeAccounts.currencyCode })
    .from(financeAccounts)
    .where(
      and(
        eq(financeAccounts.userId, userId),
        inArray(financeAccounts.id, [...new Set(hints.map((item) => item.accountId))]),
      ),
    )
    .orderBy(financeAccounts.id);
  const accounts = new Map(
    (await (lock ? accountQuery.for("update") : accountQuery)).map((item) => [
      item.id,
      item.currency,
    ]),
  );
  const rowsQuery = tx
    .select()
    .from(financeTransactions)
    .where(txFilter)
    .orderBy(financeTransactions.id);
  const rows = new Map(
    (await (lock ? rowsQuery.for("update") : rowsQuery)).map((item) => [item.id, item]),
  );
  const allocations = lock
    ? await tx
        .select()
        .from(financeTransactionAllocations)
        .where(allocationFilter)
        .orderBy(financeTransactionAllocations.id)
        .for("update")
    : sources;
  const alreadyLinked = new Set(
    (await activeLinks(tx, userId, ids)).flatMap((link) => link.transactionIds),
  );
  const older = await olderClaimSources(
    tx,
    userId,
    sources.map((item) => item.transactionId),
  );
  const validCurrency = (id: string, kind: "expense" | "income") => {
    const row = rows.get(id);
    if (
      alreadyLinked.has(id) ||
      older.has(id) ||
      !row ||
      (kind === "income" ? !isPostedCredit(row) : row.pending || row.direction !== kind) ||
      row.transferGroupId ||
      !accounts.has(row.accountId)
    )
      return null;
    return currency(row.currencyCode, accounts.get(row.accountId) ?? null);
  };
  const expenses = new Map(
    allocations
      .filter(
        (item) =>
          item.state === "active" &&
          item.treatment === "reimbursable" &&
          item.amount <= (rows.get(item.transactionId)?.amount ?? 0),
      )
      .map((item) => [item.id, validCurrency(item.transactionId, "expense")]),
  );
  return {
    compatible: (allocationId: string, creditId: string) =>
      !!expenses.get(allocationId) &&
      expenses.get(allocationId) === validCurrency(creditId, "income"),
    rows,
  };
}

export async function requireReceiptEligibility(
  tx: Reader,
  userId: string,
  allocationId: string,
  creditId: string,
) {
  const eligibility = await receiptEligibility(tx, userId, [allocationId], [creditId], true);
  const credit = eligibility.rows.get(creditId);
  if (!credit || !eligibility.compatible(allocationId, creditId))
    throw new AppError(
      "invalid_request",
      "Choose a posted credit in the same known currency as the active reimbursable expense.",
    );
  return credit;
}
