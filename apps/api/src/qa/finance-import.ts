import {
  type Database,
  financeAccounts,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import { addLocalDays, localDateAt, localDateToIso } from "@personal-os/domain";
import { loadFinanceAuthorization } from "../finance/context.js";
import { createFinanceLedgerService } from "../finance/ledger-service.js";
import { createFinanceService } from "../finance/service.js";
import { editRevision } from "../finance/transaction-edit.js";

export async function addQaImports(
  db: Database,
  userId: string,
  at: Date,
  id: (n: number) => string,
) {
  const now = () => at;
  const day = (offset: number) =>
    localDateToIso(addLocalDays(localDateAt(at, "America/New_York"), offset));
  const finance = createFinanceService({ db, now });
  const owner = {
    principal: {
      userId,
      sessionId: userId,
      actorId: userId,
      actorType: "user" as const,
      scopes: new Set(["finances:read", "finances:write"] as const),
    },
    requestId: "qa-import",
  };
  const wallet = await finance.createAccount(
    {
      balance: null,
      currencyCode: "USD",
      name: "Venmo wallet",
      institution: "Venmo",
      provider: "venmo",
    },
    owner,
  );
  await finance.importCsv(
    {
      accountId: wallet.id,
      provider: "venmo",
      csv: [
        "Date,Type,Amount (total),Name,Note,ID",
        `${day(-1)},Payment,-20,Shop,Lunch,`,
        `${day(-1)},Standard Transfer,-20,Bank,,`,
        `${day(-1)},Standard Transfer,20,Bank,,`,
      ].join("\n"),
    },
    owner,
  );
  const lunch = await db.query.financeTransactions.findFirst({
    where: (row, { eq, and }) => and(eq(row.accountId, wallet.id), eq(row.notes, "Lunch")),
  });
  if (!lunch) throw new Error("Missing imported lunch");
  const { data } = await createFinanceLedgerService({ db, now }).getTransaction(userId, lunch.id);
  await finance.updateTransaction(
    lunch.id,
    {
      notes: "Work lunch",
      expectedTransactionUpdatedAt: data.updatedAt,
      expectedEditRevision: data.editRevision,
    },
    owner,
  );
  const accountId = id(400);
  await db.insert(financeAccounts).values({
    userId,
    id: accountId,
    name: "Everyday checking",
    institution: "River Bank",
    provider: "manual",
    ownershipType: "individual",
    ownershipShareBps: 10000,
    kind: "cash",
    balance: 150_000,
    status: "manual",
    currencyCode: "USD",
    syncState: "current",
    lastSyncedAt: at,
    createdAt: at,
    updatedAt: at,
  });
  const purchase = {
    userId,
    accountId,
    amount: 2000,
    currencyCode: "USD",
    direction: "expense" as const,
    merchant: "Bike Shop",
    transactionDate: day(-2),
    createdAt: at,
    updatedAt: at,
  };
  const linked = await db
    .insert(financeTransactions)
    .values(
      [440, 441].map((n) => ({
        ...purchase,
        id: id(n),
        providerTransactionId: `fixture-bike-${id(n)}`,
        needsReview: false,
      })),
    )
    .returning();
  await finance.linkFinanceTransactions(
    {
      relationship: "duplicate",
      transactionIds: linked.map((row) => row.id),
      expectedEdits: linked.map((row) => ({
        transactionId: row.id,
        expectedEditRevision: editRevision(row, []),
        expectedTransactionUpdatedAt: row.updatedAt.toISOString(),
      })),
      rationale: "The two rows share one receipt.",
      idempotencyKey: "qa-linked-duplicate",
    },
    await loadFinanceAuthorization({ db, ...owner }),
  );
  const reviews = [
    ["amount_changed", "Grocery delivery", "The final charge changed after a substitution."],
    ["refund_or_reversal", "Bookshop", "Check the refund against the returned books."],
    ["possible_reimbursement", "Rail ticket", "Was this trip reimbursed by your employer?"],
  ] as const;
  for (const [index, [reason, merchant, rationale]] of reviews.entries()) {
    const transactionId = id(445 + index);
    await db.insert(financeTransactions).values({
      ...purchase,
      id: transactionId,
      merchant,
      transactionDate: day(-3 - index),
      amount: 1900,
      providerTransactionId: `fixture-question-${transactionId}`,
      needsReview: true,
    });
    await db.insert(financeReviewCases).values({
      userId,
      transactionId,
      reason,
      rationale,
      status: "open",
      createdAt: at,
      updatedAt: at,
    });
  }
}
