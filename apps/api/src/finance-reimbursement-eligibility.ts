import {
  type Database,
  financeAccounts,
  financeTransactionAllocations,
  financeTransactions,
  users,
} from "@personal-os/database";
import { and, eq, inArray } from "drizzle-orm";
import { AppError } from "./errors.js";
import { activeLinks } from "./finance/ledger-relationships.js";

type Reader = Pick<Database, "select">;

export async function reimbursementTimezone(tx: Reader, userId: string) {
  const [owner] = await tx
    .select({ zone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!owner) throw new AppError("not_found", "The reimbursement owner was not found.");
  return owner.zone;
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
  const validCurrency = (id: string, kind: "expense" | "income") => {
    const row = rows.get(id);
    if (
      alreadyLinked.has(id) ||
      !row ||
      row.pending ||
      row.direction !== kind ||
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
