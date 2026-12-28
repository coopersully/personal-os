import { describe, expect, it } from "vitest";
import {
  addFinanceSetupBillInputSchema,
  confirmFinanceSetupDraftInputSchema,
  type FinanceSetupDraftInput,
  type FinanceSetupPay,
  financePayScheduleSchema,
  financeSetupBillAnchor,
  financeSetupBudgetStart,
  financeSetupChargeIsBill,
  financeSetupDraftSchema,
  financeSetupMonthlyCents,
  financeSetupNextDateAfter,
  financeSetupOccurrencesBetween,
  financeSetupReserveCents,
  matchesFinanceBillDate,
  nextPayCalendarDate,
  projectFinanceSetupDraft,
  suggestedPaycheck,
  wholeMonthsBetween,
} from "./setup-draft.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const checking = {
  id: id(1),
  kind: "cash" as const,
  providerType: "depository",
  providerSubtype: "checking",
  connectionId: "item-bank",
  name: "Checking",
  connected: true,
  syncCurrent: true,
  includeInPlanning: true,
  balanceCents: 250_000,
  currencyCode: "USD",
};
const card = { ...checking, id: id(2), kind: "debt" as const, providerType: "credit" };
const payroll = {
  id: id(10),
  revision: 1,
  displayName: "Harbor payroll",
  cadence: "biweekly" as const,
  expectedAmountCents: 200_000,
  nextExpectedDate: "2026-12-11",
  confidenceBasisPoints: 9_700,
  status: "active" as const,
  reviewed: true,
};
const rent = {
  id: id(20),
  revision: 2,
  displayName: "Rent",
  merchant: "LANDLORD",
  merchantId: id(90),
  kind: "bill" as const,
  cadence: "monthly" as const,
  expectedAmountCents: 120_000,
  nextExpectedDate: "2026-12-08",
  status: "active" as const,
};
const base = (overrides: Partial<FinanceSetupDraftInput> = {}): FinanceSetupDraftInput => ({
  asOf: "2026-12-06",
  incomeStreams: [payroll],
  obligations: [rent],
  accounts: [checking, card],
  expenses: [],
  notSpending: [],
  ...overrides,
});

describe("projectFinanceSetupDraft", () => {
  it("estimates what is left until payday from synced cash and bills due before it", () => {
    const draft = financeSetupDraftSchema.parse(projectFinanceSetupDraft(base()));
    expect(draft.source).toBe("ready");
    expect(draft.currencyCode).toBe("USD");
    expect(draft.verdict).toEqual({
      state: "estimate",
      amountCents: 130_000,
      untilDate: "2026-12-11",
      balanceCents: 250_000,
      billsBeforePaydayCents: 120_000,
      billsBeforePaydayCount: 1,
      cardBalancesExcluded: true,
      assumptions: [],
    });
    expect(draft.pay[0]).toMatchObject({ steady: true, status: "active" });
    expect(draft.plan).toEqual({
      period: "monthly",
      incomeMonthlyCents: 433_333,
      billsMonthlyCents: 120_000,
      flexibleMonthlyCents: null,
      basisMonths: 0,
      categories: [],
      setAsides: [],
    });
  });

  it("does not reserve a bill from checking when a card pays it", () => {
    const onCard = { ...rent, accountId: card.id, currencyCode: "USD" };
    const draft = projectFinanceSetupDraft(base({ obligations: [onCard] }));
    expect(draft.verdict).toMatchObject({
      amountCents: 250_000,
      billsBeforePaydayCents: 0,
      billsBeforePaydayCount: 0,
      cardBalancesExcluded: true,
    });
    // A card added by hand has no provider type. What was left out is still named.
    const byHand = projectFinanceSetupDraft(
      base({ accounts: [checking, { ...card, providerType: null }], obligations: [onCard] }),
    );
    expect(byHand.verdict).toMatchObject({ cardBalancesExcluded: true });
    // It is still a bill, and still part of the monthly plan.
    expect(draft.bills).toHaveLength(1);
    expect(draft.plan.billsMonthlyCents).toBe(120_000);
  });

  it("uses only explicitly reviewed current pay, never an older inferred or expired date", () => {
    const legacy = { ...payroll, id: id(11), reviewed: false, nextExpectedDate: "2026-12-08" };
    const pending = projectFinanceSetupDraft(base({ incomeStreams: [legacy] }));
    expect(pending.verdict).toEqual({ state: "unknown", reason: "no_payday" });
    expect(pending.plan.incomeMonthlyCents).toBeNull();

    const possibleJob = {
      ...legacy,
      status: "needs_review" as const,
      confidenceBasisPoints: 8_200,
    };
    const unresolved = projectFinanceSetupDraft(base({ incomeStreams: [payroll, possibleJob] }));
    expect(unresolved.verdict).toEqual({ state: "unknown", reason: "unconfirmed_schedule" });
    expect(unresolved.plan.incomeMonthlyCents).toBeNull();
    const oneOff = projectFinanceSetupDraft(
      base({ incomeStreams: [payroll, { ...possibleJob, cadence: "irregular" }] }),
    );
    expect(oneOff.verdict.state).toBe("estimate");
    const deferred = projectFinanceSetupDraft(base({ incomeStreams: [legacy, payroll] }));
    expect(deferred.verdict).toEqual({ state: "unknown", reason: "unconfirmed_schedule" });
    const confirmed = projectFinanceSetupDraft(
      base({ incomeStreams: [{ ...legacy, status: "paused" }, payroll] }),
    );
    expect(confirmed.verdict).toMatchObject({ state: "estimate", untilDate: "2026-12-11" });
    expect(confirmed.plan.incomeMonthlyCents).toBe(433_333);

    // The paycheck is still expected for three days, and is never counted meanwhile.
    for (const asOf of ["2026-12-11", "2026-12-14"])
      expect(projectFinanceSetupDraft(base({ asOf })).verdict).toMatchObject({
        state: "estimate",
        untilDate: asOf,
        waitingForPay: true,
      });
    expect(projectFinanceSetupDraft(base({ asOf: "2026-12-15" })).verdict).toEqual({
      state: "unknown",
      reason: "no_payday",
    });
  });

  it("does not count only one of two current jobs as total take-home", () => {
    for (const other of [
      { ...payroll, id: id(11), cadence: "irregular" as const },
      { ...payroll, id: id(11), nextExpectedDate: "2026-12-05" },
      { ...payroll, id: id(11), confidenceBasisPoints: 1000 },
    ]) {
      expect(
        projectFinanceSetupDraft(base({ incomeStreams: [payroll, other] })).plan.incomeMonthlyCents,
      ).toBeNull();
    }
  });

  it("retains all confirmed pay and lets savings pay set the window only by itself", () => {
    const savings = { ...checking, id: id(3), name: "Reserve", confirmedRole: "savings" as const };
    const reservePay = {
      ...payroll,
      accountId: savings.id,
      currencyCode: "USD",
      nextExpectedDate: "2026-12-07",
    };
    const accounts = [checking, savings];
    const reserve = projectFinanceSetupDraft(base({ accounts, incomeStreams: [reservePay] }));
    expect(reserve.pay).toHaveLength(1);
    // The savings paycheck names the day, before rent is due. Its money never joins the amount.
    expect(reserve.verdict).toMatchObject({
      amountCents: 250_000,
      untilDate: "2026-12-07",
      payLandsInSavings: true,
    });
    const split = projectFinanceSetupDraft(
      base({
        accounts,
        incomeStreams: [
          reservePay,
          { ...payroll, id: id(11), accountId: checking.id, currencyCode: "USD" },
        ],
      }),
    );
    expect(split.verdict).toMatchObject({ amountCents: 130_000, untilDate: "2026-12-11" });
    expect(split.verdict).not.toHaveProperty("payLandsInSavings");
    expect(split.plan.incomeMonthlyCents).toBe(866_666);
  });

  it("never lets bank interest or a small deposit withhold a confirmed payday", () => {
    const extra = (name: string, expectedAmountCents: number) => ({
      ...payroll,
      id: id(11),
      displayName: name,
      expectedAmountCents,
      reviewed: false,
      status: "needs_review" as const,
    });
    const verdict = (row: ReturnType<typeof extra>) =>
      projectFinanceSetupDraft(base({ incomeStreams: [payroll, row] })).verdict;
    expect(verdict(extra("Interest Earned", 400_000)).state).toBe("estimate");
    expect(verdict(extra("Monthly Interest Paid", 400_000)).state).toBe("estimate");
    expect(verdict(extra("Venmo", 6_000)).state).toBe("estimate");
    // A deposit big enough to be a new job still has to be answered first.
    for (const employer of ["New employer", "Public Interest Research Payroll"])
      expect(verdict(extra(employer, 180_000))).toEqual({
        state: "unknown",
        reason: "unconfirmed_schedule",
      });
  });

  it("leaves bank interest and card deposits out of the pay to review", () => {
    const deposit = (n: number, displayName: string, over: object = {}) => ({
      ...payroll,
      id: id(n),
      displayName,
      reviewed: false,
      status: "needs_review" as const,
      ...over,
    });
    const names = (rows: ReturnType<typeof deposit>[]) =>
      projectFinanceSetupDraft(base({ incomeStreams: rows, accounts: [checking, card] })).pay.map(
        (row) => row.name,
      );
    expect(
      names([
        deposit(30, "Second job", { accountId: checking.id }),
        deposit(31, "Interest Earned", { accountId: checking.id }),
        deposit(32, "Shop refund", { accountId: card.id }),
      ]),
    ).toEqual(["Second job"]);
    // What the person already answered stays visible, so they can change it.
    expect(names([deposit(31, "Interest Earned", { reviewed: true })])).toEqual([
      "Interest Earned",
    ]);
  });

  it("shows the latest charges and account behind each bill", () => {
    const charge = (n: number, date: string, amountCents = 120_000) => ({
      id: id(n),
      date,
      accountId: checking.id,
      amountCents,
      currencyCode: "USD",
      merchant: "LANDLORD",
      merchantId: id(90),
      notSpending: false,
    });
    const [bill] = projectFinanceSetupDraft(
      base({
        accounts: [checking],
        obligations: [{ ...rent, accountId: checking.id, currencyCode: "USD" }],
        expenses: [
          charge(41, "2026-09-08"),
          charge(42, "2026-10-08"),
          charge(43, "2026-11-08"),
          charge(44, "2026-12-01"),
          charge(45, "2026-12-02", 900),
        ],
      }),
    ).bills;
    expect(bill?.accountLabel).toBe("Checking");
    expect(bill?.recentCharges?.map((row) => row.date)).toEqual([
      "2026-12-01",
      "2026-11-08",
      "2026-10-08",
    ]);
  });

  it("suggests the largest regular deposit as the paycheck until one is confirmed", () => {
    const row = (n: number, name: string, amountCents: number, reviewed = false) => ({
      ...(projectFinanceSetupDraft(base()).pay[0] as FinanceSetupPay),
      id: id(n),
      name,
      amountCents,
      reviewed,
      status: reviewed ? ("active" as const) : ("needs_review" as const),
    });
    const asOf = base().asOf;
    const found = [row(20, "Venmo", 6_000), row(21, "Payroll", 300_000), row(22, "Interest", 9)];
    expect(suggestedPaycheck(found, asOf)?.name).toBe("Payroll");
    expect(suggestedPaycheck([...found, row(23, "Job", 1, true)], asOf)).toBeNull();
    expect(suggestedPaycheck([row(22, "Interest Earned", 900_000)], asOf)).toBeNull();
    // Equal deposits keep one stable order, so the question does not change between visits.
    const twins = [row(25, "Second", 300_000), row(24, "First", 300_000)];
    expect(suggestedPaycheck(twins, asOf)?.name).toBe("First");
  });

  it.each([2027, 2028])("uses the unclipped day in March after a short February in %i", (year) => {
    const last = year === 2028 ? 29 : 28;
    for (const day of [29, 30, 31]) {
      const anchor = `${year}-01-${day}`;
      const feb = `${year}-02-${last}`;
      const march = `${year}-03-${day}`;
      const end = `${year}-04-01`;
      expect(financeSetupOccurrencesBetween(feb, "monthly", feb, end, anchor)).toEqual([
        feb,
        march,
      ]);
      expect(financeSetupNextDateAfter(feb, "monthly", feb, anchor)).toBe(march);
      const draft = projectFinanceSetupDraft(
        base({
          asOf: `${year}-02-02`,
          incomeStreams: [{ ...payroll, nextExpectedDate: `${year}-03-28` }],
          obligations: [{ ...rent, anchorDate: anchor, nextExpectedDate: feb }],
        }),
      );
      expect(draft.verdict).toMatchObject({ amountCents: 130_000, billsBeforePaydayCount: 1 });
    }
  });

  it("respects edited due dates and does not drift after quarterly or leap-day clipping", () => {
    expect(financeSetupNextDateAfter("2027-02-26", "monthly", "2027-03-01", "2027-01-31")).toBe(
      "2027-03-26",
    );
    expect(financeSetupNextDateAfter("2027-02-28", "quarterly", "2027-03-01", "2026-11-30")).toBe(
      "2027-05-30",
    );
    expect(financeSetupNextDateAfter("2027-02-28", "yearly", "2027-03-01", "2024-02-29")).toBe(
      "2028-02-29",
    );
    expect(financeSetupNextDateAfter("2027-02-28", "quarterly", "2027-03-01", "2027-01-31")).toBe(
      "2027-05-28",
    );
  });

  it("says it cannot tell instead of inventing a payday, balance or currency", () => {
    expect(
      projectFinanceSetupDraft(
        base({ incomeStreams: [{ ...payroll, cadence: "irregular", nextExpectedDate: null }] }),
      ).verdict,
    ).toEqual({ state: "unknown", reason: "no_payday" });
    expect(
      projectFinanceSetupDraft(base({ accounts: [{ ...checking, balanceCents: null }] })).verdict,
    ).toEqual({ state: "unknown", reason: "no_balance" });
    expect(
      projectFinanceSetupDraft(base({ accounts: [checking, { ...card, currencyCode: "EUR" }] }))
        .verdict,
    ).toEqual({ state: "unknown", reason: "mixed_currency" });
  });

  it("ignores paused or cancelled items and manual or disconnected sources", () => {
    const draft = projectFinanceSetupDraft(
      base({
        incomeStreams: [payroll, { ...payroll, id: id(11), status: "paused" }],
        obligations: [rent, { ...rent, id: id(21), status: "cancelled" }],
        accounts: [{ ...checking, connected: false }],
      }),
    );
    expect(draft.pay).toHaveLength(1);
    expect(draft.bills).toHaveLength(1);
    expect(draft.source).toBe("none");
    expect(draft.verdict).toEqual({ state: "unknown", reason: "missing_source" });
  });

  it("counts only checking as spending money by default", () => {
    expect(
      projectFinanceSetupDraft(base({ accounts: [{ ...checking, providerType: null }] })).verdict,
    ).toMatchObject({ state: "estimate", balanceCents: 250_000 });
    expect(
      projectFinanceSetupDraft(base({ accounts: [{ ...checking, providerType: "investment" }] }))
        .verdict,
    ).toEqual({ state: "unknown", reason: "no_balance" });
    for (const providerSubtype of ["savings", "money market", "cd", "hsa"])
      expect(
        projectFinanceSetupDraft(
          base({
            accounts: [
              checking,
              { ...checking, id: id(3), providerSubtype, balanceCents: 900_000 },
            ],
          }),
        ).verdict,
      ).toMatchObject({ balanceCents: 250_000, assumptions: [] });
  });

  it("treats vaults on a checking connection as reserves, not spending money", () => {
    const vault = (n: number, balanceCents: number) => ({
      ...checking,
      id: id(n),
      name: `Vault ${n}`,
      providerSubtype: "cash management",
      balanceCents,
    });
    const verdict = projectFinanceSetupDraft(
      base({
        accounts: [
          checking,
          vault(31, 600_000),
          vault(32, 125_000),
          { ...vault(33, 40_000), providerSubtype: "CASH_MANAGEMENT" },
        ],
      }),
    ).verdict;
    expect(verdict).toMatchObject({ state: "estimate", balanceCents: 250_000, assumptions: [] });
  });

  it("counts a lone cash management account as spending and says so", () => {
    const brokerageCash = {
      ...checking,
      id: id(40),
      name: "Brokerage cash",
      providerSubtype: "cash management",
      connectionId: "item-broker",
      balanceCents: 75_000,
    };
    expect(
      projectFinanceSetupDraft(base({ accounts: [checking, brokerageCash] })).verdict,
    ).toMatchObject({
      state: "estimate",
      balanceCents: 325_000,
      assumptions: [
        { accountId: id(40), name: "Brokerage cash", assumption: "counted_as_spending" },
      ],
    });
    expect(
      projectFinanceSetupDraft(base({ accounts: [{ ...brokerageCash, connectionId: null }] }))
        .verdict,
    ).toMatchObject({
      balanceCents: 75_000,
      assumptions: [{ accountId: id(40), assumption: "counted_as_spending" }],
    });
  });

  it("leaves cash of unknown type out of the number and shows it", () => {
    const mystery = { ...checking, id: id(50), name: "Mystery", balanceCents: 500_000 };
    for (const providerSubtype of [null, "", "prepaid", "paypal"])
      expect(
        projectFinanceSetupDraft(base({ accounts: [checking, { ...mystery, providerSubtype }] }))
          .verdict,
      ).toMatchObject({
        balanceCents: 250_000,
        assumptions: [{ accountId: id(50), name: "Mystery", assumption: "left_out_unknown_type" }],
      });
    expect(
      projectFinanceSetupDraft(base({ accounts: [{ ...mystery, providerSubtype: null }] })).verdict,
    ).toEqual({ state: "unknown", reason: "no_spending_account" });
    expect(
      projectFinanceSetupDraft(base({ accounts: [{ ...checking, providerSubtype: "savings" }] }))
        .verdict,
    ).toEqual({ state: "unknown", reason: "no_spending_account" });
  });

  it("follows what the person confirmed over the provider subtype", () => {
    const mystery = { ...checking, id: id(60), name: "Mystery", providerSubtype: null };
    // A confirmed checking counts with no subtype and no assumption.
    expect(
      projectFinanceSetupDraft(
        base({ accounts: [{ ...mystery, confirmedRole: "checking", providerType: null }] }),
      ).verdict,
    ).toMatchObject({ state: "estimate", balanceCents: 250_000, assumptions: [] });
    // A lone cash management account confirmed as a vault is set aside, not assumed spendable.
    const lone = { ...checking, id: id(61), providerSubtype: "cash management", connectionId: "b" };
    expect(
      projectFinanceSetupDraft(base({ accounts: [checking, { ...lone, confirmedRole: "vault" }] }))
        .verdict,
    ).toMatchObject({ balanceCents: 250_000, assumptions: [] });
    // Checking confirmed as savings stops counting; a card confirmed as checking is never cash.
    expect(
      projectFinanceSetupDraft(base({ accounts: [{ ...checking, confirmedRole: "savings" }] }))
        .verdict,
    ).toEqual({ state: "unknown", reason: "no_spending_account" });
  });

  it("reports syncing when no synced source is current yet", () => {
    expect(
      projectFinanceSetupDraft(base({ accounts: [{ ...checking, syncCurrent: false }] })).source,
    ).toBe("syncing");
  });

  it("reports whole months of history read, up to a year", () => {
    expect(projectFinanceSetupDraft(base()).history).toEqual({ months: 0 });
    expect(
      projectFinanceSetupDraft(
        base({ coveredMonths: ["2026-08", "2026-09", "2026-10", "2026-11"] }),
      ).history,
    ).toEqual({ months: 4 });
    expect(
      projectFinanceSetupDraft(
        base({
          coveredMonths: Array.from({ length: 14 }, (_, i) =>
            new Date(Date.UTC(2026, 10 - i, 1)).toISOString().slice(0, 7),
          ),
        }),
      ).history,
    ).toEqual({ months: 12 });
    expect(wholeMonthsBetween("2026-11-06", "2026-12-06")).toBe(1);
    expect(wholeMonthsBetween("2026-11-07", "2026-12-06")).toBe(0);
    expect(wholeMonthsBetween("2026-12-07", "2026-12-06")).toBe(0);
  });

  it("marks low-confidence or irregular pay as not steady and leaves monthly income unknown", () => {
    const draft = projectFinanceSetupDraft(
      base({ incomeStreams: [{ ...payroll, confidenceBasisPoints: 8_200 }] }),
    );
    expect(draft.pay[0]?.steady).toBe(false);
    expect(draft.plan.incomeMonthlyCents).toBeNull();
  });

  it("averages flexible spending over full months, excluding bills and non-spending", () => {
    const expense = (n: number, date: string, amountCents: number, extra = {}) => ({
      id: id(100 + n),
      date,
      amountCents,
      merchant: "Grocer",
      merchantId: null,
      notSpending: false,
      ...extra,
    });
    const food = { categoryId: id(80), categoryName: "Groceries" };
    const home = { categoryId: id(81), categoryName: "Housing" };
    const draft = projectFinanceSetupDraft(
      base({
        coveredMonths: ["2026-09", "2026-10", "2026-11"],
        expenses: [
          expense(1, "2026-09-02", 10_000, food),
          expense(2, "2026-10-04", 30_000, food),
          expense(3, "2026-11-05", 50_000),
          expense(4, "2026-11-01", 120_000, { merchantId: id(90), merchant: "Other", ...home }),
          // Same merchant as rent by name, but nowhere near rent's amount: everyday spending.
          expense(5, "2026-11-02", 9_000, { merchant: "landlord", ...home }),
          expense(8, "2026-10-01", 121_000, { merchant: "landlord", ...home }),
          expense(6, "2026-11-03", 70_000, { notSpending: true }),
          expense(7, "2026-12-02", 99_000),
        ],
      }),
    );
    expect(draft.plan.basisMonths).toBe(3);
    expect(draft.plan.flexibleMonthlyCents).toBe(33_000);
    // Uncategorized spending counts toward the total but has no category to budget against.
    expect(draft.plan.categories).toEqual([
      {
        categoryId: id(81),
        name: "Housing",
        billsMonthlyCents: 80_333,
        flexibleMonthlyCents: 3_000,
      },
      { categoryId: id(80), name: "Groceries", billsMonthlyCents: 0, flexibleMonthlyCents: 13_333 },
    ]);
  });

  it("sets aside a share of yearly and quarterly bills each month instead of counting them as category bills", () => {
    const insurance = {
      ...rent,
      id: id(22),
      displayName: "Car insurance",
      merchant: "GEICO",
      merchantId: null,
      cadence: "yearly" as const,
      expectedAmountCents: 120_000,
      nextExpectedDate: "2027-03-14",
      historyCategoryId: id(84),
    };
    const water = {
      ...insurance,
      id: id(23),
      displayName: "Water",
      merchant: "CITY WATER",
      cadence: "quarterly" as const,
      expectedAmountCents: 9_000,
      nextExpectedDate: "2027-01-10",
      historyCategoryId: id(85),
    };
    const charge = (
      n: number,
      date: string,
      merchant: string,
      amountCents: number,
      categoryId: string,
      categoryName: string,
    ) => ({
      id: id(200 + n),
      date,
      amountCents,
      merchant,
      merchantId: null,
      categoryId,
      categoryName,
      notSpending: false,
    });
    const draft = financeSetupDraftSchema.parse(
      projectFinanceSetupDraft(
        base({
          obligations: [rent, insurance, water],
          coveredMonths: ["2026-09", "2026-10", "2026-11"],
          expenses: [
            charge(1, "2026-09-01", "Grocer", 30_000, id(80), "Groceries"),
            charge(2, "2026-10-10", "CITY WATER #22", 9_000, id(82), "Utilities"),
            charge(3, "2026-11-01", "LANDLORD", 120_000, id(81), "Housing"),
          ],
        }),
      ),
    );
    // Rent, plus a twelfth of the insurance and a third of the water bill.
    expect(draft.plan.billsMonthlyCents).toBe(120_000 + 10_000 + 3_000);
    expect(draft.plan.setAsides).toEqual([
      {
        billId: id(23),
        name: "Water",
        cadence: "quarterly",
        amountCents: 9_000,
        nextDate: "2027-01-10",
        monthlyCents: 3_000,
        categoryId: id(82),
      },
      {
        billId: id(22),
        name: "Car insurance",
        cadence: "yearly",
        amountCents: 120_000,
        nextDate: "2027-03-14",
        monthlyCents: 10_000,
        // No charge in the window, so the category comes from the bill's longer history.
        categoryId: id(84),
      },
    ]);
    // The water charge is budgeted on its own line, not as a Utilities bill.
    expect(draft.plan.categories.map((row) => row.name)).toEqual(["Housing", "Groceries"]);
    // With no charge in the window and no history, no category is guessed.
    const unknown = projectFinanceSetupDraft(
      base({ obligations: [{ ...insurance, historyCategoryId: null }], expenses: [] }),
    );
    expect(unknown.plan.setAsides[0]?.categoryId).toBeNull();
  });

  it("suggests starting next month in the last seven days of a month", () => {
    expect(financeSetupBudgetStart("2026-12-06")).toEqual({
      thisMonth: "2026-12",
      nextMonth: "2027-01",
      suggested: "2026-12",
      late: false,
    });
    expect(financeSetupBudgetStart("2026-12-24")).toMatchObject({
      suggested: "2026-12",
      late: false,
    });
    expect(financeSetupBudgetStart("2026-12-25")).toMatchObject({
      suggested: "2027-01",
      late: true,
    });
    expect(financeSetupBudgetStart("2027-02-22")).toMatchObject({
      suggested: "2027-03",
      late: true,
    });
    expect(financeSetupBudgetStart("2027-02-21")).toMatchObject({ suggested: "2027-02" });
  });

  it("keeps a bill merchant's other charges in flexible spending", () => {
    // A $15 monthly subscription billed by a store that also takes everyday orders.
    const prime = {
      ...rent,
      id: id(21),
      displayName: "Prime",
      merchant: "AMAZON",
      merchantId: id(91),
      kind: "subscription" as const,
      expectedAmountCents: 1_500,
      amountToleranceCents: 300,
    };
    const order = (n: number, date: string, amountCents: number) => ({
      id: id(300 + n),
      date,
      amountCents,
      merchant: "Amazon",
      merchantId: id(91),
      notSpending: false,
    });
    const draft = projectFinanceSetupDraft(
      base({
        obligations: [prime],
        coveredMonths: ["2026-09", "2026-10", "2026-11"],
        expenses: [
          order(1, "2026-09-01", 1_500),
          order(2, "2026-09-10", 8_000),
          order(3, "2026-09-21", 12_000),
          order(4, "2026-10-03", 1_550),
          order(5, "2026-10-12", 6_000),
          order(6, "2026-10-28", 22_000),
          order(7, "2026-11-03", 1_500),
          order(8, "2026-11-15", 15_000),
          order(9, "2026-11-30", 9_000),
        ],
      }),
    );
    // Only the three Prime charges are the bill; the six orders average $240 a month.
    expect(draft.plan.flexibleMonthlyCents).toBe(24_000);
  });

  it("counts covered zero months and stops at the first gap", () => {
    expect(
      projectFinanceSetupDraft(base({ coveredMonths: ["2026-11", "2026-09"] })).plan,
    ).toMatchObject({ basisMonths: 1, flexibleMonthlyCents: 0 });
    expect(projectFinanceSetupDraft(base({ coveredMonths: ["2026-10"] })).plan).toMatchObject({
      basisMonths: 0,
      flexibleMonthlyCents: null,
    });
  });

  it("only counts months that history fully covers", () => {
    const draft = projectFinanceSetupDraft(
      base({
        expenses: [
          {
            id: id(200),
            date: "2026-11-15",
            amountCents: 4_000,
            merchant: "Cafe",
            merchantId: null,
            notSpending: false,
          },
        ],
      }),
    );
    expect(draft.plan.basisMonths).toBe(0);
    expect(draft.plan.flexibleMonthlyCents).toBeNull();
  });

  it("counts non-spending movements by kind and keeps the newest twenty", () => {
    const rows = Array.from({ length: 23 }, (_, index) => ({
      id: `t${index}`,
      kind:
        index < 20
          ? ("transfer" as const)
          : index < 22
            ? ("card_payment" as const)
            : ("refund" as const),
      name: "Move",
      amountCents: 100,
      date: `2026-11-${String(index + 1).padStart(2, "0")}`,
    }));
    const draft = projectFinanceSetupDraft(base({ notSpending: rows }));
    expect(draft.notSpending).toMatchObject({
      transferCount: 20,
      cardPaymentCount: 2,
      refundCount: 1,
    });
    expect(draft.notSpending.items).toHaveLength(20);
    expect(draft.notSpending.items[0]?.date).toBe("2026-11-23");
  });
});

describe("projectFinanceSetupDraft ordering and gaps", () => {
  it("orders undated and tied rows stably and names accounts the provider left unnamed", () => {
    const yearly = (n: number, name: string, nextExpectedDate: string | null) => ({
      ...rent,
      id: id(300 + n),
      displayName: name,
      merchant: `YEARLY ${n}`,
      merchantId: null,
      cadence: "yearly" as const,
      expectedAmountCents: 12_000,
      nextExpectedDate,
    });
    const gym = {
      ...rent,
      id: id(310),
      displayName: "Gym",
      cadence: "irregular" as const,
      nextExpectedDate: null,
    };
    const charge = (
      n: number,
      date: string,
      merchant: string,
      categoryId: string,
      name: string,
    ) => ({
      id: id(400 + n),
      date,
      amountCents: 12_000,
      merchant,
      merchantId: id(999),
      categoryId,
      categoryName: name,
      notSpending: false,
    });
    const { name: _name, ...nameless } = checking;
    const unnamedCash = {
      ...nameless,
      id: id(60),
      providerSubtype: "cash management",
      connectionId: "item-lone",
    };
    const draft = projectFinanceSetupDraft(
      base({
        accounts: [checking, unnamedCash, { ...nameless, id: id(61), providerSubtype: null }],
        obligations: [
          rent,
          gym,
          yearly(1, "Beta", "2027-02-01"),
          yearly(2, "Alpha", "2027-02-01"),
          yearly(3, "Undated", null),
        ],
        coveredMonths: ["2026-09", "2026-10", "2026-11"],
        expenses: [
          charge(2, "2026-11-10", "YEARLY 1", id(82), "Insurance"),
          charge(1, "2026-11-10", "YEARLY 1", id(83), "Fees"),
          charge(3, "2026-10-10", "Bakery", id(86), "Bread"),
          charge(4, "2026-10-11", "Cafe", id(87), "Apples"),
          charge(5, "2026-09-01", "Start", id(88), "Zed"),
        ],
        notSpending: [
          { id: id(502), kind: "transfer", name: "B", amountCents: 1_000, date: "2026-11-20" },
          { id: id(501), kind: "refund", name: "A", amountCents: 1_000, date: "2026-11-20" },
        ],
      }),
    );
    expect(draft.bills.map((bill) => bill.name).slice(-2)).toEqual(["Gym", "Undated"]);
    expect(draft.plan.setAsides.map((row) => row.name)).toEqual(["Alpha", "Beta", "Undated"]);
    expect(draft.plan.setAsides[1]?.categoryId).toBe(id(83));
    expect(draft.plan.categories.map((row) => row.name).slice(0, 2)).toEqual(["Apples", "Bread"]);
    expect(draft.notSpending.items.map((row) => row.id)).toEqual([id(501), id(502)]);
    expect(draft.verdict).toMatchObject({
      assumptions: expect.arrayContaining([
        { accountId: id(60), name: "Cash management", assumption: "counted_as_spending" },
        { accountId: id(61), name: "Cash account", assumption: "left_out_unknown_type" },
      ]),
    });
  });
});

describe("setup draft helpers", () => {
  it("totals reserves from savings-like accounts and vaults, never checking", () => {
    const savings = { ...checking, id: id(3), providerSubtype: "savings", balanceCents: 100_000 };
    const vault = {
      ...checking,
      id: id(4),
      providerSubtype: "cash management",
      balanceCents: 50_000,
    };
    expect(financeSetupReserveCents([checking, card, savings, vault])).toBe(150_000);
    expect(financeSetupReserveCents([checking, card])).toBeNull();
    // A checking account left out of planning still makes its vault a reserve.
    expect(financeSetupReserveCents([{ ...checking, includeInPlanning: false }, vault])).toBe(
      50_000,
    );
    expect(financeSetupReserveCents([{ ...savings, connected: false }])).toBeNull();
    expect(financeSetupReserveCents([{ ...savings, balanceCents: null }])).toBeNull();
    expect(
      financeSetupReserveCents([checking, savings, { ...vault, currencyCode: "EUR" }]),
    ).toBeNull();
  });

  it("steps occurrences by cadence within a window", () => {
    expect(
      financeSetupOccurrencesBetween("2026-12-01", "weekly", "2026-12-06", "2026-12-23"),
    ).toEqual(["2026-12-08", "2026-12-15", "2026-12-22"]);
    expect(
      financeSetupOccurrencesBetween("2026-01-31", "monthly", "2026-02-01", "2026-04-01"),
    ).toEqual(["2026-02-28", "2026-03-31"]);
    expect(
      financeSetupOccurrencesBetween("2026-12-07", "irregular", "2026-12-01", "2026-12-31"),
    ).toEqual(["2026-12-07"]);
    expect(financeSetupOccurrencesBetween(null, "monthly", "2026-12-01", "2026-12-31")).toEqual([]);
    expect(
      financeSetupOccurrencesBetween("2026-12-01", "semimonthly", "2026-12-01", "2026-12-31"),
    ).toEqual(["2026-12-01"]);
    expect(
      financeSetupOccurrencesBetween("2026-01-15", "quarterly", "2026-01-01", "2026-12-31"),
    ).toHaveLength(4);
    expect(
      financeSetupOccurrencesBetween("2026-01-15", "yearly", "2026-01-01", "2027-12-31"),
    ).toHaveLength(2);
  });

  it("converts cadences to a month and refuses irregular amounts", () => {
    expect(financeSetupMonthlyCents(1_000, "weekly")).toBe(4_333);
    expect(financeSetupMonthlyCents(1_000, "semimonthly")).toBe(2_000);
    expect(financeSetupMonthlyCents(1_200, "yearly")).toBe(100);
    expect(financeSetupMonthlyCents(1_000, "irregular")).toBeNull();
  });

  it("rejects duplicate decisions and fixes on removed items", () => {
    const row = { id: id(1), revision: 1, keep: true };
    expect(
      confirmFinanceSetupDraftInputSchema.safeParse({
        idempotencyKey: "setup-key-1",
        pay: [row, row],
        bills: [],
      }).success,
    ).toBe(false);
    expect(
      confirmFinanceSetupDraftInputSchema.safeParse({
        idempotencyKey: "setup-key-1",
        pay: [],
        bills: [{ ...row, keep: false, amountCents: 100 }],
      }).success,
    ).toBe(false);
    expect(
      confirmFinanceSetupDraftInputSchema.safeParse({
        idempotencyKey: "setup-key-1",
        pay: [{ ...row, amountCents: 100, nextDate: "2026-12-12" }],
        bills: [{ ...row, keep: false }],
      }).success,
    ).toBe(true);
  });
});

describe("adding a bill by hand", () => {
  it("steps from the last charge to the first date on or after today", () => {
    expect(financeSetupNextDateAfter("2026-11-03", "monthly", "2026-12-07")).toBe("2027-01-03");
    expect(financeSetupNextDateAfter("2026-12-07", "monthly", "2026-12-07")).toBe("2027-01-07");
    expect(financeSetupNextDateAfter("2026-11-30", "weekly", "2026-12-07")).toBe("2026-12-07");
    expect(financeSetupNextDateAfter("2026-11-20", "biweekly", "2026-12-07")).toBe("2026-12-18");
    expect(financeSetupNextDateAfter("2026-01-31", "quarterly", "2026-12-07")).toBe("2027-01-31");
    expect(financeSetupNextDateAfter("2026-03-15", "yearly", "2026-12-07")).toBe("2027-03-15");
  });

  it("accepts a charge and a regular cadence only", () => {
    const input = { idempotencyKey: "add-bill-1", transactionId: id(9), cadence: "monthly" };
    expect(addFinanceSetupBillInputSchema.safeParse(input).success).toBe(true);
    expect(
      addFinanceSetupBillInputSchema.safeParse({ ...input, cadence: "irregular" }).success,
    ).toBe(false);
    expect(addFinanceSetupBillInputSchema.safeParse({ ...input, name: "Rent" }).success).toBe(
      false,
    );
  });
});

describe("financeSetupDraft currency and bill matching", () => {
  it("refuses one verdict across currencies and matches a bill by merchant id", () => {
    const draft = projectFinanceSetupDraft(
      base({ accounts: [checking, { ...checking, id: id(70), currencyCode: "EUR" }] }),
    );
    expect(draft.currencyCode).toBeNull();
    expect(draft.verdict).toMatchObject({ state: "unknown", reason: "mixed_currency" });
    const bill = { merchant: "Landlord LLC", merchantId: id(5), expectedAmountCents: 1000 };
    expect(
      financeSetupChargeIsBill(bill, { merchant: "Rent", merchantId: id(5), amountCents: 1000 }),
    ).toBe(true);
    expect(
      financeSetupChargeIsBill(bill, { merchant: "Rent", merchantId: id(6), amountCents: 1000 }),
    ).toBe(false);
  });

  it("puts undated set-asides after dated ones, then by name", () => {
    const undated = (n: number, name: string) => ({
      ...rent,
      id: id(n),
      displayName: name,
      merchant: name,
      cadence: "yearly" as const,
      expectedAmountCents: 12_000,
      nextExpectedDate: null,
      historyCategoryId: null,
    });
    const dated = { ...undated(73, "Zoo pass"), nextExpectedDate: "2027-05-01" };
    const draft = projectFinanceSetupDraft(
      base({ obligations: [undated(71, "Bravo"), undated(72, "Alpha"), dated] }),
    );
    expect(draft.plan.setAsides.map((row) => row.name)).toEqual(["Zoo pass", "Alpha", "Bravo"]);
  });
});

it("does not count a vault when its checking sibling disappears", () => {
  const missing = { ...checking, connected: false, syncCurrent: false };
  const vault = {
    ...checking,
    id: id(500),
    providerSubtype: "cash management",
    balanceCents: 600000,
  };
  const other = { ...checking, id: id(501), connectionId: "bank2", balanceCents: 10000 };
  const draft = projectFinanceSetupDraft(base({ accounts: [missing, vault, other] }));
  expect(draft.verdict).toEqual({ state: "unknown", reason: "missing_source" });
  expect(draft.fundingAccounts?.map((row) => row.id)).toEqual([other.id]);
  expect(financeSetupReserveCents([missing, vault, other])).toBe(600000);
});
it("keeps each annual bill identity beyond 200", () => {
  const obligations = Array.from({ length: 201 }, (_, i) => ({
    ...rent,
    id: id(200 + i),
    cadence: "yearly" as const,
  }));
  const draft = financeSetupDraftSchema.parse(projectFinanceSetupDraft(base({ obligations })));
  expect(draft.plan.setAsides).toHaveLength(201);
  expect(draft.plan.setAsides.reduce((sum, row) => sum + row.monthlyCents, 0)).toBe(
    draft.plan.billsMonthlyCents,
  );
});

describe("reviewed pay contract", () => {
  const source = { id: payroll.id, revision: 1, keep: true };
  const other = { ...source, id: id(11) };
  const review = {
    idempotencyKey: "setup-approval",
    reviewRevision: "b".repeat(64),
    pay: [source, other],
    bills: [],
    payReview: {},
  };
  const transition = { previousId: source.id, currentId: other.id, kind: "payroll_switch" };
  it("requires a reviewed pair with choices consistent with the type of change", () => {
    const valid = (payReview: unknown, pay: unknown = review.pay) =>
      confirmFinanceSetupDraftInputSchema.safeParse({ ...review, payReview, pay }).success;
    expect(valid({ transition })).toBe(false);
    expect(valid({ transition }, [{ ...source, keep: false }, other])).toBe(true);
    expect(valid({ transition: { ...transition, kind: "concurrent" } })).toBe(true);
    expect(valid({ transition: { ...transition, kind: "split_deposit" } }, [other])).toBe(false);
    expect(valid({ transition: { ...transition, kind: "concurrent", currentId: source.id } })).toBe(
      false,
    );
    expect(valid({ transition, unlinkId: other.id })).toBe(false);
    expect(valid({ unlinkId: id(100) })).toBe(false);
    expect(valid({ unlinkId: source.id })).toBe(true);
    const deferred = { ...source, keep: null };
    expect(valid({}, [deferred])).toBe(true);
    expect(valid({ unlinkId: source.id }, [deferred])).toBe(false);
    expect(valid({}, [{ ...deferred, semimonthlyDays: [15, 30] }])).toBe(false);
    expect(
      confirmFinanceSetupDraftInputSchema.safeParse({
        ...review,
        reviewRevision: undefined,
        pay: [deferred],
      }).success,
    ).toBe(false);
  });
  it("validates both calendar anchors before accepting a manual twice-monthly source", () => {
    const manual = {
      name: "Regular",
      amountCents: 120000,
      nextDate: "2028-02-29",
      cadence: "semimonthly",
    };
    const valid = (fields: object) =>
      confirmFinanceSetupDraftInputSchema.safeParse({
        ...review,
        payReview: { manual: { ...manual, ...fields } },
      }).success;
    expect(valid({})).toBe(false);
    expect(valid({ semimonthlyDays: [15, 31] })).toBe(true);
    expect(valid({ semimonthlyDays: [15, 28] })).toBe(false);
    expect(valid({ semimonthlyDays: [15, 31], cadence: "weekly" })).toBe(false);
    expect(valid({ cadence: "monthly" })).toBe(true);
    expect(nextPayCalendarDate("2028-02-29", "irregular", null)).toBeNull();
  });
  it.each([
    ["weekly", "2026-12-10", true],
    ["weekly", "2026-12-11", false],
    ["biweekly", "2026-12-18", true],
    ["quarterly", "2027-03-02", true],
    ["yearly", "2027-12-04", true],
    ["yearly", "2027-09-01", false],
    ["irregular", "2026-12-08", false],
  ] as const)("respects a %s series anchored to December 1 for %s", (cadence, date, match) => {
    expect(matchesFinanceBillDate("2026-12-01", cadence, date)).toBe(match);
  });
  it("rejects the same amount and merchant in a different currency", () => {
    expect(
      financeSetupChargeIsBill(
        { ...rent, currencyCode: "USD" },
        {
          merchant: rent.merchant,
          merchantId: rent.merchantId,
          amountCents: rent.expectedAmountCents,
          currencyCode: "CAD",
        },
      ),
    ).toBe(false);
    const project = (currencyCode: string | null) =>
      projectFinanceSetupDraft(
        base({ incomeStreams: [{ ...payroll, accountId: checking.id, currencyCode }] }),
      );
    expect(project("CAD").unavailableReason).toBe("mixed_currency");
    expect(project(null).unavailableReason).toBe("unsupported_currency");
    expect(
      projectFinanceSetupDraft(base({ accounts: [{ ...checking, ownershipKnown: false }] }))
        .unavailableReason,
    ).toBe("missing_source");
  });
});

it("accepts only pay schedules whose next date is one of their paydays", () => {
  const valid = (value: object) => financePayScheduleSchema.safeParse(value).success;
  const twice = { cadence: "semimonthly", nextDate: "2026-12-31" };
  expect(valid({ ...twice, semimonthlyDays: [15, 31] })).toBe(true);
  // The 31st means the last day of a shorter month.
  expect(valid({ ...twice, nextDate: "2027-02-28", semimonthlyDays: [15, 31] })).toBe(true);
  expect(valid(twice)).toBe(false);
  expect(valid({ ...twice, semimonthlyDays: [1, 15] })).toBe(false);
  expect(valid({ ...twice, semimonthlyDays: [31, 15] })).toBe(false);
  expect(valid({ cadence: "weekly", nextDate: "2026-12-31" })).toBe(true);
  expect(valid({ cadence: "weekly", nextDate: "2026-12-31", semimonthlyDays: [15, 31] })).toBe(
    false,
  );
  expect(valid({ cadence: "irregular", nextDate: "2026-12-31" })).toBe(false);
});

it("keeps the first anchor whose day a bill's due date still falls on", () => {
  // A payment posted on February 1 is not the due day; January 31 is.
  expect(financeSetupBillAnchor("2026-02-28", "monthly", "2026-02-01", "2026-01-31")).toBe(
    "2026-01-31",
  );
  // The person moved the bill to the 15th, so the old day no longer speaks for it.
  expect(financeSetupBillAnchor("2026-03-15", "monthly", "2026-01-31", null)).toBeNull();
  expect(financeSetupBillAnchor(null, "monthly", "2026-01-31")).toBeNull();
});
