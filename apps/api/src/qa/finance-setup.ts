import type {
  financeAccounts,
  financeIncomeStreams,
  financeRecurringObligations,
  financeTransactions,
} from "@personal-os/database";
import {
  addLocalDays,
  type FinancePayrollTransition,
  localDateAt,
  localDateToIso,
} from "@personal-os/domain";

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
  payroll?: FinancePayrollTransition["kind"] | "preview",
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
  if (payroll) {
    const previous = data.financeIncomeStreams.find((row) => row.id === id(470));
    const deposit = data.financeTransactions.find((row) => row.id === id(440));
    if (!previous || !deposit) throw new Error("Missing payroll fixture evidence");
    const split = payroll === "split_deposit";
    const both = split || payroll === "concurrent";
    previous.payer = "NORTHSTAR PAYROLL";
    previous.displayName = "Northstar Payroll";
    const previousOffset = both ? -7 : -21;
    const currentOffset = payroll === "concurrent" ? -4 : -7;
    previous.lastObservedDate = day(previousOffset);
    previous.nextExpectedDate = day(both ? 7 : -7);
    deposit.merchant = previous.payer;
    deposit.transactionDate = previous.lastObservedDate;
    const next = {
      ...previous,
      id: id(9310),
      payer: "HARBOR ARTS PAYROLL",
      displayName: "Harbor Arts payroll",
      accountId: split ? id(401) : checkingId,
      expectedAmount: split ? 50_000 : payroll === "concurrent" ? 75_000 : 412_500,
      lastObservedDate: day(currentOffset),
      nextExpectedDate: day(currentOffset + 14),
    };
    if (split) {
      previous.expectedAmount -= next.expectedAmount;
      deposit.amount = previous.expectedAmount;
    }
    data.financeIncomeStreams.push(next);
    for (const [index, stream] of [previous, next].entries()) {
      for (const offset of [0, -14, -28]) {
        if (!index && offset === 0) continue;
        const record = 9320 + index * 3 - offset / 14;
        data.financeTransactions.push({
          ...deposit,
          id: id(record),
          accountId: stream.accountId ?? checkingId,
          amount: stream.expectedAmount,
          merchant: stream.payer,
          providerTransactionId: `fixture-deposit-${id(record)}`,
          transactionDate: day((index ? currentOffset : previousOffset) + offset),
        });
      }
    }
    if (!both)
      data.financeTransactions.push({
        ...deposit,
        id: id(9330),
        amount: 25_000,
        merchant: "NORTHSTAR PAYROLL FINAL PAYMENT",
        providerTransactionId: `fixture-final-${id(9330)}`,
        transactionDate: day(-3),
      });
    data.financeTransactions.push({
      ...deposit,
      id: id(9331),
      amount: 3_790,
      merchant: "Bookshop refund",
      category: "Refund",
      categoryId: null,
      providerTransactionId: `fixture-refund-${id(9331)}`,
      transactionDate: day(-2),
    });
  }
  for (const obligation of data.financeRecurringObligations.filter(
    (row) => row.userId === userId,
  )) {
    obligation.source = "inferred";
    obligation.status = "needs_review";
  }
  // nohmi only keeps a guessed bill while its charges back it, so each one has three monthly
  // charges leading up to its due date. Category records: 422 Housing, 424 Subscriptions.
  const charge = (
    record: number,
    accountId: string,
    merchant: string,
    amount: number,
    offset: number,
    [categoryRecord, category]: readonly [number, string],
  ) =>
    data.financeTransactions.push({
      id: id(record),
      userId,
      accountId,
      merchant,
      amount,
      categoryId: id(categoryRecord),
      category,
      direction: "expense",
      transactionDate: day(offset),
      pending: false,
      needsReview: false,
      providerTransactionId: `fixture-bill-${id(record)}`,
      createdAt: now,
      updatedAt: now,
    });
  const housing = [422, "Housing"] as const;
  const subscriptions = [424, "Subscriptions"] as const;
  const bills = [
    [9101, "Rent", "RENT", "bill", 165_000, 5, housing],
    [9102, "Con Edison", "CON EDISON", "bill", 8_400, 9, housing],
    [9103, "Verizon", "VERIZON", "subscription", 6_500, 17, subscriptions],
  ] as const;
  for (const [index, [record, name, merchant, kind, amount, offset, category]] of bills.entries()) {
    for (const cycle of [1, 2, 3])
      charge(
        9400 + index * 10 + cycle,
        checkingId,
        merchant,
        amount,
        offset - cycle * 30,
        category,
      );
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
  }
  // The shared fixture already holds Figma's latest charge, four days ago.
  const figma = data.financeRecurringObligations.find(
    (row) => row.userId === userId && row.merchant === "FIGMA",
  );
  if (figma?.accountId)
    for (const cycle of [1, 2])
      charge(
        9430 + cycle,
        figma.accountId,
        "FIGMA",
        figma.expectedAmount,
        -4 - cycle * 30,
        subscriptions,
      );
  const year = local.year;
  const month = local.month;
  let record = 9200;
  for (let offset = 3; offset >= 1; offset -= 1) {
    const first = new Date(Date.UTC(year, month - 1 - offset, 1));
    const date = (dayOfMonth: number) =>
      new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), dayOfMonth))
        .toISOString()
        .slice(0, 10);
    // Category records come from the shared fixture: 420 Dining and 421 Groceries.
    // Transit stays uncategorized on purpose.
    const spend: Array<[number, string, number, [number, string] | null]> = [
      [3, "Whole Foods", 11_240 + offset * 310, [421, "Groceries"]],
      [8, "Joe's Pizza", 3_150, [420, "Dining"]],
      [11, "Trader Joe's", 8_760 - offset * 120, [421, "Groceries"]],
      [15, "MTA", 13_200, null],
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
        ...(category
          ? { categoryId: id(category[0]), category: category[1] }
          : { providerCategory: "TRAVEL" }),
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
