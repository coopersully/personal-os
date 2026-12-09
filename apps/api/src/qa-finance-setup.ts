import type {
  financeAccounts,
  financeIncomeStreams,
  financeRecurringObligations,
  financeTransactions,
} from "@personal-os/database";
import { addLocalDays, localDateAt, localDateToIso } from "@personal-os/domain";

type Rows = {
  financeAccounts: Array<typeof financeAccounts.$inferInsert>;
  financeIncomeStreams: Array<typeof financeIncomeStreams.$inferInsert>;
  financeRecurringObligations: Array<typeof financeRecurringObligations.$inferInsert>;
  financeTransactions: Array<typeof financeTransactions.$inferInsert>;
};

/**
 * A linked bank whose Finances setup has not started: what nohmi found is inferred and awaits
 * the person's yes or no. Offline provider projections only; nothing here syncs or calls out.
 */
export function addFinanceSetupFixture(
  data: Rows,
  userId: string,
  id: (record: number) => string,
  now: Date,
) {
  const local = localDateAt(now, "America/New_York");
  const day = (offset: number) => localDateToIso(addLocalDays(local, offset));
  const checkingId = id(400);
  for (const account of data.financeAccounts.filter((row) => row.userId === userId)) {
    account.ownershipType = "individual";
    account.ownershipShareBps = 10_000;
    account.currencyCode = "USD";
    account.syncState = "current";
    account.providerType =
      account.kind === "cash" ? "depository" : account.kind === "debt" ? "credit" : "investment";
    if (account.kind === "cash")
      account.providerSubtype = account.id === checkingId ? "checking" : "savings";
  }
  // Two bank vaults on the checking connection, as Plaid reports them ("cash management"):
  // reserves, so the draft's spending number stays the checking balance less bills.
  const checking = data.financeAccounts.find((row) => row.id === checkingId);
  if (checking)
    for (const [record, name, balance] of [
      [9050, "Emergency fund vault", 600_000],
      [9051, "Travel vault", 125_000],
    ] as const)
      data.financeAccounts.push({
        ...checking,
        id: id(record),
        name,
        balance,
        providerSubtype: "cash management",
        providerAccountId: `fixture-account-${id(record)}`,
        providerAccountMask: String(record),
        providerPersistentAccountId: null,
      });
  for (const stream of data.financeIncomeStreams.filter((row) => row.userId === userId)) {
    stream.source = "inferred";
    stream.status = "needs_review";
    stream.confidence = 9_700;
  }
  for (const obligation of data.financeRecurringObligations.filter(
    (row) => row.userId === userId,
  )) {
    obligation.source = "inferred";
    obligation.status = "needs_review";
  }
  const bills = [
    [9101, "Rent", "RENT", "bill", 165_000, 5],
    [9102, "Con Edison", "CON EDISON", "bill", 8_400, 9],
    [9103, "Verizon", "VERIZON", "subscription", 6_500, 17],
  ] as const;
  for (const [record, name, merchant, kind, amount, offset] of bills)
    data.financeRecurringObligations.push({
      id: id(record),
      userId,
      accountId: checkingId,
      merchant,
      displayName: name,
      kind,
      cadence: "monthly",
      expectedAmount: amount,
      amountTolerance: Math.round(amount / 20),
      nextExpectedDate: day(offset),
      lastObservedDate: day(offset - 30),
      confidence: 9_000,
      source: "inferred",
      status: "needs_review",
      createdAt: now,
      updatedAt: now,
    });
  const year = local.year;
  const month = local.month;
  let record = 9200;
  for (let offset = 3; offset >= 1; offset -= 1) {
    const first = new Date(Date.UTC(year, month - 1 - offset, 1));
    const date = (dayOfMonth: number) =>
      new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), dayOfMonth))
        .toISOString()
        .slice(0, 10);
    // Category records come from the shared fixture: 420 Dining, 421 Groceries, 422 Housing,
    // 424 Subscriptions. Transit stays uncategorized on purpose.
    const spend: Array<[number, string, number, [number, string] | null]> = [
      [1, "RENT", 165_000, [422, "Housing"]],
      [3, "Whole Foods", 11_240 + offset * 310, [421, "Groceries"]],
      [8, "Joe's Pizza", 3_150, [420, "Dining"]],
      [11, "Trader Joe's", 8_760 - offset * 120, [421, "Groceries"]],
      [15, "MTA", 13_200, null],
      [17, "VERIZON", 6_500, [424, "Subscriptions"]],
      [19, "Whole Foods", 9_980, [421, "Groceries"]],
      [23, "Hudson Table", 6_400 + offset * 250, [420, "Dining"]],
      [27, "Trader Joe's", 7_430, [421, "Groceries"]],
    ];
    for (const [dayOfMonth, merchant, amount, category] of spend) {
      const transactionDate = date(dayOfMonth);
      data.financeTransactions.push({
        id: id(record),
        userId,
        accountId: checkingId,
        merchant,
        amount,
        ...(category ? { categoryId: id(category[0]), category: category[1] } : {}),
        direction: "expense",
        transactionDate,
        pending: false,
        needsReview: false,
        providerTransactionId: `fixture-setup-${transactionDate}-${record}`,
        createdAt: now,
        updatedAt: now,
      });
      record += 1;
    }
  }
}
