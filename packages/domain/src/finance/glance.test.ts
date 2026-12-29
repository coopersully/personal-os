import { describe, expect, it } from "vitest";
import {
  type FinanceGlanceBudgetLine,
  type FinanceGlanceSafeToSpendInput,
  financeGlanceDayWords,
  financeGlanceMoneyWords,
  financeGlanceSchema,
  isFinanceGlanceFlexibleCategory,
  projectFinanceGlanceLeftToSpend,
  projectFinanceGlanceVerdict,
  selectFinanceGlanceBillsToPayday,
  selectFinanceGlanceCategories,
  selectFinanceGlanceGoal,
  selectFinanceGlanceNextBill,
  selectFinanceGlanceQuestion,
} from "./glance.js";
import type { FinanceInboxCase } from "./inbox.js";
import {
  type FinanceLeftToSpendInput,
  type FinanceSetupVerdict,
  projectFinanceLeftToSpend,
} from "./setup-draft.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// Monday, December 7, 2026; payday is Friday the 11th.
const asOf = "2026-12-07";
const estimate = (amountCents: number, billsBeforePaydayCount = 1): FinanceSetupVerdict => ({
  state: "estimate",
  amountCents,
  untilDate: "2026-12-11",
  balanceCents: amountCents + 50_000,
  billsBeforePaydayCents: 50_000,
  billsBeforePaydayCount,
  cardBalancesExcluded: false,
  assumptions: [],
});
const ready = (verdict: FinanceSetupVerdict) => ({
  source: "ready" as const,
  currencyCode: "USD",
  verdict,
});
const verdictFor = (
  verdict: FinanceSetupVerdict,
  extra: Partial<Parameters<typeof projectFinanceGlanceVerdict>[0]> = {},
) =>
  projectFinanceGlanceVerdict({
    asOf,
    setUp: true,
    reconnectInstitutions: [],
    leftToSpend: ready(verdict),
    ...extra,
  });

describe("Finances glance verdict", () => {
  it("says it is waiting once payday comes", () => {
    const waiting = (amountCents: number, extra = {}) =>
      verdictFor({ ...estimate(amountCents), waitingForPay: true, ...extra } as FinanceSetupVerdict)
        .reason;
    expect(waiting(31_060)).toBe("$310 left until your paycheck arrives");
    expect(waiting(-8_000)).toBe("Bills due now leave you $80 short until your paycheck arrives");
    expect(waiting(-8_000, { protectedFloorCents: 10_000 })).toBe(
      "You’re $80 below your protected minimum until your paycheck arrives",
    );
  });

  it("is okay with the amount left until payday in words", () => {
    expect(verdictFor(estimate(31_060))).toEqual({
      state: "okay",
      headline: "You’re okay",
      reason: "$310 left until Friday",
      reasonCode: "okay",
      currencyCode: "USD",
      leftToSpend: { amountCents: 31_060, untilDate: "2026-12-11" },
    });
    expect(verdictFor(estimate(0)).state).toBe("okay");
  });

  it("is a heads up when bills before payday leave the person short", () => {
    expect(verdictFor(estimate(-11_901))).toMatchObject({
      state: "heads_up",
      headline: "Heads up",
      reason: "Bills before Friday leave you $120 short",
      reasonCode: "short_before_payday",
      leftToSpend: { amountCents: -11_901, untilDate: "2026-12-11" },
    });
    expect(verdictFor(estimate(-5_000, 0)).reason).toBe("You’re $50 short until Friday");
  });

  it.each([
    ["no_payday", "nohmi hasn’t found a regular payday yet"],
    ["no_balance", "nohmi can’t see your checking balance yet"],
    ["no_spending_account", "nohmi can’t tell which account you spend from"],
    ["mixed_currency", "Your accounts use more than one currency"],
  ] as const)("can't tell when the verdict is unknown: %s", (reason, line) => {
    expect(verdictFor({ state: "unknown", reason })).toEqual({
      state: "cant_tell",
      headline: "Can’t tell yet",
      reason: line,
      reasonCode: reason,
      currencyCode: "USD",
      leftToSpend: null,
    });
  });

  it("names the account whose transactions do not explain its balance", () => {
    const unknown = { state: "unknown", reason: "balance_review" } as const;
    expect(verdictFor(unknown, { unreconciledAccounts: ["Checking"] })).toMatchObject({
      state: "cant_tell",
      reasonCode: "balance_review",
      reason: "Checking’s balance changed by more than its transactions explain",
      leftToSpend: null,
    });
    expect(verdictFor(unknown, { unreconciledAccounts: ["A", "B"] }).reason).toBe(
      "2 accounts’ balances changed by more than their transactions explain",
    );
    expect(verdictFor(unknown, { unreconciledAccounts: [] }).reason).toBe(
      "Check which payments your balance includes",
    );
  });

  it("never sends an amount while a bank needs sign-in or a sync is unfinished", () => {
    const reconnect = verdictFor(estimate(31_060), { reconnectInstitutions: ["Chase", "Chase"] });
    expect(reconnect).toMatchObject({
      state: "cant_tell",
      reason: "Chase needs you to sign in again",
      reasonCode: "reconnect_needed",
      leftToSpend: null,
    });
    expect(verdictFor(estimate(1), { reconnectInstitutions: ["Chase", "Ally"] }).reason).toBe(
      "2 banks need you to sign in again",
    );
    expect(verdictFor(estimate(1), { reconnectInstitutions: [" "] }).reason).toBe(
      "A bank needs you to sign in again",
    );
    const syncing = projectFinanceGlanceVerdict({
      syncPending: true,
      asOf,
      setUp: true,
      reconnectInstitutions: [],
      leftToSpend: { ...ready(estimate(31_060)), source: "syncing" },
    });
    expect(syncing).toMatchObject({
      state: "cant_tell",
      reasonCode: "syncing",
      reason: "nohmi is still syncing your accounts",
      leftToSpend: null,
    });
  });

  it("asks the person to set up Finances before anything else", () => {
    expect(
      verdictFor(estimate(31_060), { setUp: false, reconnectInstitutions: ["Chase"] }),
    ).toEqual({
      state: "not_set_up",
      headline: "Set up Finances",
      reason: "Connect your bank to see how you’re doing",
      reasonCode: "not_set_up",
      currencyCode: null,
      leftToSpend: null,
    });
  });
});

describe("Finances glance left to spend", () => {
  const basis: FinanceGlanceSafeToSpendInput = {
    asOf: "2026-12-07",
    horizon: "2026-12-11",
    spendingAccounts: [{ balanceCents: 250_000, currencyCode: "USD", syncCurrent: true }],
    cashAccountCount: 1,
    lowestBalanceCents: 130_000,
    billsBeforePaydayCount: 1,
    billsBeforePaydayCents: 120_000,
    cardBalancesExcluded: false,
    assumptions: [],
  };

  it("is Safe to spend's lowest balance through payday, or the shortfall below zero", () => {
    expect(projectFinanceGlanceLeftToSpend(basis)).toEqual({
      source: "ready",
      currencyCode: "USD",
      verdict: {
        state: "estimate",
        amountCents: 130_000,
        untilDate: "2026-12-11",
        balanceCents: 250_000,
        billsBeforePaydayCents: 120_000,
        billsBeforePaydayCount: 1,
        cardBalancesExcluded: false,
        assumptions: [],
      },
    });
    expect(
      projectFinanceGlanceLeftToSpend({ ...basis, lowestBalanceCents: -5_000 }).verdict,
    ).toMatchObject({ state: "estimate", amountCents: -5_000 });
  });

  it("is syncing while any spending account is not current", () => {
    expect(
      projectFinanceGlanceLeftToSpend({
        ...basis,
        spendingAccounts: [
          ...basis.spendingAccounts,
          { balanceCents: 1_000, currencyCode: "USD", syncCurrent: false },
        ],
      }).source,
    ).toBe("syncing");
  });

  it("can't tell without a payday, a spending account, a balance or one currency", () => {
    const reason = (input: Partial<FinanceGlanceSafeToSpendInput>) =>
      projectFinanceGlanceLeftToSpend({ ...basis, ...input }).verdict;
    expect(reason({ horizon: null })).toEqual({ state: "unknown", reason: "no_payday" });
    expect(reason({ horizon: "2026-12-06" })).toEqual({ state: "unknown", reason: "no_payday" });
    expect(reason({ spendingAccounts: [] })).toEqual({
      state: "unknown",
      reason: "no_spending_account",
    });
    expect(reason({ spendingAccounts: [], cashAccountCount: 0 })).toEqual({
      state: "unknown",
      reason: "no_balance",
    });
    expect(
      reason({
        spendingAccounts: [{ balanceCents: null, currencyCode: "USD", syncCurrent: true }],
      }),
    ).toEqual({ state: "unknown", reason: "no_balance" });
    for (const currencyCode of [null, "XXX", "JPY"]) {
      expect(
        reason({ spendingAccounts: [{ balanceCents: 123, currencyCode, syncCurrent: true }] }),
      ).toEqual({ state: "unknown", reason: "mixed_currency" });
    }
    expect(
      reason({
        spendingAccounts: [
          ...basis.spendingAccounts,
          { balanceCents: 1, currencyCode: "CAD", syncCurrent: true },
        ],
      }),
    ).toEqual({ state: "unknown", reason: "mixed_currency" });
  });
});

describe("Finances glance words", () => {
  it("names the day plainly", () => {
    expect(financeGlanceDayWords("2026-12-07", asOf)).toBe("today");
    expect(financeGlanceDayWords("2026-12-08", asOf)).toBe("tomorrow");
    expect(financeGlanceDayWords("2026-12-13", asOf)).toBe("Sunday");
    expect(financeGlanceDayWords("2026-12-14", asOf)).toBe("Dec 14");
  });

  it("never rounds room up or a shortfall down", () => {
    expect(financeGlanceMoneyWords(31_099, "USD", "down")).toBe("$310");
    expect(financeGlanceMoneyWords(-11_901, "USD", "up")).toBe("$120");
    expect(financeGlanceMoneyWords(150_000, null, "down")).toBe("1,500");
    expect(financeGlanceMoneyWords(150_000, "NOPE", "down")).toBe("1,500 NOPE");
  });
});

describe("Finances glance categories", () => {
  const line = (n: number, name: string, budgetCents: number, group = "Spending") => ({
    categoryId: id(n),
    name,
    group,
    slug: name.toLowerCase(),
    budgetCents,
    spentCents: 1_000,
  });
  const lines: FinanceGlanceBudgetLine[] = [
    line(1, "Housing", 200_000, "Essential"),
    line(2, "Subscriptions", 90_000),
    line(3, "Groceries", 60_000),
    line(4, "Dining", 30_000),
    line(5, "Shopping", 20_000),
    line(6, "Travel", 40_000),
    line(7, "Gym", 10_000, "Custom"),
    line(8, "Transfers", 500_000, "Financial"),
  ];

  it("defaults to the four largest flexible budgets, never bills or fixed lines", () => {
    expect(selectFinanceGlanceCategories(lines, null)).toEqual([
      {
        categoryId: id(3),
        name: "Groceries",
        budgetCents: 60_000,
        spentCents: 1_000,
        leftCents: 59_000,
      },
      expect.objectContaining({ name: "Travel" }),
      expect.objectContaining({ name: "Dining" }),
      expect.objectContaining({ name: "Shopping" }),
    ]);
    expect(isFinanceGlanceFlexibleCategory({ group: "Essential", slug: "housing" })).toBe(false);
    expect(isFinanceGlanceFlexibleCategory({ group: "Custom", slug: "gym" })).toBe(true);
  });

  it("keeps the person's chosen order and drops lines without a flexible budget", () => {
    expect(
      selectFinanceGlanceCategories(lines, [id(7), id(1), id(99), id(4)]).map((row) => row.name),
    ).toEqual(["Gym", "Dining"]);
    expect(selectFinanceGlanceCategories([], null)).toEqual([]);
    expect(selectFinanceGlanceCategories(lines, [])).toEqual([]);
  });
});

describe("Finances glance next bill and goal", () => {
  const input: FinanceLeftToSpendInput = {
    asOf,
    incomeStreams: [
      {
        id: id(10),
        revision: 1,
        displayName: "Payroll",
        cadence: "biweekly",
        expectedAmountCents: 200_000,
        nextExpectedDate: "2026-12-11",
        confidenceBasisPoints: 9_700,
        status: "active",
        reviewed: true,
      },
    ],
    obligations: [
      {
        id: id(20),
        revision: 1,
        displayName: "Power",
        merchant: "Power Co",
        merchantId: null,
        kind: "bill",
        cadence: "monthly",
        expectedAmountCents: 9_000,
        nextExpectedDate: "2026-11-09",
        status: "active",
      },
      {
        id: id(21),
        revision: 1,
        displayName: "Maybe gym",
        merchant: "Gym",
        merchantId: null,
        kind: "subscription",
        cadence: "monthly",
        expectedAmountCents: 4_000,
        nextExpectedDate: "2026-12-08",
        status: "needs_review",
      },
      {
        id: id(22),
        revision: 1,
        displayName: "Savings sweep",
        merchant: "Bank",
        merchantId: null,
        kind: "savings",
        cadence: "monthly",
        expectedAmountCents: 10_000,
        nextExpectedDate: "2026-12-08",
        status: "active",
      },
    ],
    accounts: [
      {
        id: id(1),
        kind: "cash",
        providerType: "depository",
        providerSubtype: "checking",
        connectionId: "bank",
        name: "Checking",
        connected: true,
        syncCurrent: true,
        includeInPlanning: true,
        balanceCents: 50_000,
        currencyCode: "USD",
      },
    ],
  };
  const left = projectFinanceLeftToSpend(input);
  const currencies = new Map([[id(20), "USD"]]);

  it("rolls a confirmed bill forward and says whether payday covers it", () => {
    const verdict = projectFinanceGlanceVerdict({
      asOf,
      setUp: true,
      reconnectInstitutions: [],
      leftToSpend: left,
    });
    expect(verdict.leftToSpend).toEqual({ amountCents: 27_000, untilDate: "2026-12-11" });
    expect(selectFinanceGlanceNextBill(left, verdict, asOf, currencies)).toEqual({
      name: "Power",
      currencyCode: "USD",
      amountCents: 9_000,
      dueDate: "2026-12-09",
      coveredBeforePayday: true,
    });
    expect(
      selectFinanceGlanceNextBill(
        left,
        { currencyCode: "USD", leftToSpend: { amountCents: -1, untilDate: "2026-12-11" } },
        asOf,
        currencies,
      )?.coveredBeforePayday,
    ).toBe(false);
    expect(
      selectFinanceGlanceNextBill(
        left,
        { currencyCode: "USD", leftToSpend: { amountCents: 1, untilDate: "2026-12-08" } },
        asOf,
        currencies,
      )?.coveredBeforePayday,
    ).toBeNull();
    // Due after payday: never "not covered", even when left-to-spend is negative.
    expect(
      selectFinanceGlanceNextBill(
        left,
        { currencyCode: "USD", leftToSpend: { amountCents: -1, untilDate: "2026-12-08" } },
        asOf,
        currencies,
      )?.coveredBeforePayday,
    ).toBeNull();
    expect(
      selectFinanceGlanceNextBill(left, { leftToSpend: null }, asOf, currencies)
        ?.coveredBeforePayday,
    ).toBe(null);
    expect(selectFinanceGlanceNextBill(left, verdict, asOf, new Map())).toBeNull();
    expect(
      selectFinanceGlanceNextBill(left, verdict, asOf, new Map([[id(20), "EUR"]])),
    ).toMatchObject({ currencyCode: "EUR", coveredBeforePayday: null });
    expect(selectFinanceGlanceNextBill({ bills: [] }, verdict, asOf, currencies)).toBeNull();
  });

  it("picks the highest-priority active goal", () => {
    const goal = (n: number, priority: "high" | "medium" | "low", deadline: string | null) => ({
      id: id(n),
      name: `Goal ${n}`,
      currentAmountCents: 1_000 * n,
      targetAmountCents: 100_000,
      deadline,
      priority,
      status: "active" as const,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(
      selectFinanceGlanceGoal([
        { ...goal(1, "high", null), status: "paused" },
        goal(2, "medium", "2027-01-01"),
        goal(3, "high", "2027-06-01"),
        goal(4, "high", "2027-03-01"),
      ]),
    ).toEqual({
      goalId: id(4),
      name: "Goal 4",
      savedCents: 4_000,
      targetCents: 100_000,
      targetDate: "2027-03-01",
    });
    expect(selectFinanceGlanceGoal([goal(5, "low", "someday")])?.targetDate).toBeNull();
    expect(selectFinanceGlanceGoal([])).toBeNull();
    // Nobody has said what is saved, so it is not reported as zero.
    const unknown = { ...goal(6, "high", null), currentAmountCents: null };
    expect(selectFinanceGlanceGoal([unknown])).toBeNull();
    expect(selectFinanceGlanceGoal([unknown, goal(7, "low", null)])?.goalId).toBe(id(7));
  });

  it("sends the bills before payday as one total a day, and only when they explain the amount", () => {
    const bills = [
      { key: "late", name: "Phone", date: "2026-12-05", amountCents: 9_000 },
      { key: "rent", name: "Rent", date: "2026-12-10", amountCents: 120_000 },
      { key: "gym", name: "Gym", date: "2026-12-08", amountCents: 4_000 },
      { key: "app", name: "App", date: "2026-12-08", amountCents: 1_000 },
      { key: "after", name: "Power", date: "2026-12-12", amountCents: 5_000 },
    ];
    const estimate = {
      verdict: { state: "estimate", remainingBills: bills } as unknown as FinanceSetupVerdict,
    };
    const paid = { leftToSpend: { amountCents: 27_000, untilDate: "2026-12-11" } };
    expect(selectFinanceGlanceBillsToPayday(estimate, paid, "2026-12-07", false)).toEqual([
      { dueDate: "2026-12-08", amountCents: 5_000 },
      { dueDate: "2026-12-10", amountCents: 120_000 },
    ]);
    // Money on the way before payday, a late paycheck or no amount leaves nothing true to draw.
    expect(selectFinanceGlanceBillsToPayday(estimate, paid, "2026-12-07", true)).toBeNull();
    expect(
      selectFinanceGlanceBillsToPayday(
        estimate,
        { leftToSpend: { ...paid.leftToSpend, waitingForPay: true } },
        "2026-12-07",
        false,
      ),
    ).toBeNull();
    expect(
      selectFinanceGlanceBillsToPayday(estimate, { leftToSpend: null }, "2026-12-07", false),
    ).toBeNull();
    const unread = { verdict: { state: "estimate" } as unknown as FinanceSetupVerdict };
    expect(selectFinanceGlanceBillsToPayday(unread, paid, "2026-12-07", false)).toBeNull();
  });

  it("validates the complete contract", () => {
    const verdict = projectFinanceGlanceVerdict({
      asOf,
      setUp: true,
      reconnectInstitutions: [],
      leftToSpend: left,
    });
    expect(
      financeGlanceSchema.parse({
        ...verdict,
        categories: [],
        nextBill: selectFinanceGlanceNextBill(left, verdict, asOf, currencies),
        openQuestions: 2,
        goal: null,
        computedAt: "2026-12-07T15:00:00.000Z",
        lastVerdictChange: { from: null, to: "okay", changedAt: "2026-12-07T15:00:00.000Z" },
      }).reason,
    ).toBe("$270 left until Friday");
  });
});

describe("Finances glance tie-breaks and unnamed accounts", () => {
  it("names unnamed assumption accounts and breaks every tie stably", () => {
    const { verdict } = projectFinanceGlanceLeftToSpend({
      asOf: "2026-12-07",
      horizon: "2026-12-11",
      spendingAccounts: [{ balanceCents: 1_000, currencyCode: "USD", syncCurrent: true }],
      cashAccountCount: 1,
      lowestBalanceCents: 1_000,
      billsBeforePaydayCount: 0,
      billsBeforePaydayCents: 0,
      cardBalancesExcluded: false,
      assumptions: [
        { accountId: id(1), name: null, assumption: "counted_as_spending" },
        { accountId: id(2), name: null, assumption: "left_out_unknown_type" },
      ],
    });
    expect(verdict).toMatchObject({
      assumptions: [{ name: "Cash management" }, { name: "Cash account" }],
    });

    const line = (n: number, name: string) => ({
      categoryId: id(n),
      name,
      group: "Spending",
      slug: name.toLowerCase(),
      budgetCents: 10_000,
      spentCents: 0,
    });
    expect(
      selectFinanceGlanceCategories([line(1, "Zoo"), line(2, "Art")], null).map((row) => row.name),
    ).toEqual(["Art", "Zoo"]);

    const bill = (n: number, name: string, nextDate: string | null) => ({
      id: id(n),
      revision: 1,
      name,
      kind: "bill" as const,
      amountCents: 1_000,
      cadence: "monthly" as const,
      nextDate,
      status: "active" as const,
    });
    expect(
      selectFinanceGlanceNextBill(
        {
          bills: [
            bill(3, "Water", "2026-12-20"),
            bill(4, "Power", "2026-12-20"),
            bill(5, "None", null),
          ],
        },
        { leftToSpend: null },
        "2026-12-07",
        new Map([[id(4), "EUR"]]),
      )?.name,
    ).toBe("Power");

    const goal = (n: number, createdAt: string) => ({
      id: id(n),
      name: `Goal ${n}`,
      currentAmountCents: 0,
      targetAmountCents: null,
      deadline: null,
      priority: "medium" as const,
      status: "active" as const,
      createdAt,
    });
    expect(
      selectFinanceGlanceGoal([
        goal(9, "2026-02-01T00:00:00.000Z"),
        goal(8, "2026-01-01T00:00:00.000Z"),
        goal(7, "2026-01-01T00:00:00.000Z"),
      ])?.goalId,
    ).toBe(id(7));
  });
});

it("never calls a positive balance below the protection floor okay or overdrawn", () => {
  const verdict = estimate(-5000);
  if (verdict.state !== "estimate") throw new Error("Expected estimate");
  expect(verdictFor({ ...verdict, protectedFloorCents: 10_000 })).toMatchObject({
    state: "heads_up",
    reason: "You’re $50 below your protected minimum by Friday",
  });
  expect(
    verdictFor({ ...verdict, amountCents: -15_000, protectedFloorCents: 10_000 }),
  ).toMatchObject({
    state: "heads_up",
    reason: "You could go $50 below zero, $150 below your protected minimum",
  });
});

describe("the widget's yes-or-no question", () => {
  const at = "2026-12-07T16:00:00.000Z";
  const open = (n: number, change: Partial<FinanceInboxCase> = {}): FinanceInboxCase => ({
    id: id(n),
    revision: "3",
    context: {
      revision: "7",
      accountId: id(90),
      accountName: "Checking",
      institution: "Bank",
      merchant: `Shop ${n}`,
      date: asOf,
      amount: -42.1,
      currencyCode: "USD",
      direction: "expense",
      pending: false,
    },
    economicEventId: id(91),
    evidence: {},
    firstSeenAt: at,
    impactAmount: 42.1,
    lastSeenAt: at,
    proposedResolution: { type: "confirm_classification", categoryId: id(50) },
    reason: "category_ambiguity",
    reopenedFromId: null,
    resolvedAt: null,
    stableKey: `case-${n}`,
    status: "open",
    ...change,
  });
  const names = new Map([[id(50), "Groceries"]]);
  const pick = (rows: FinanceInboxCase[], deferred = new Map<string, string>()) =>
    selectFinanceGlanceQuestion(rows, names, deferred);

  it("carries the exact revisions and proposal the answer needs", () => {
    expect(pick([open(1)])).toEqual({
      id: id(1),
      revision: "3",
      transactionRevision: "7",
      merchant: "Shop 1",
      amountCents: 4_210,
      currencyCode: "USD",
      direction: "expense",
      date: asOf,
      category: "Groceries",
      proposal: { type: "confirm_classification", categoryId: id(50) },
    });
  });
  it.each<[string, Partial<FinanceInboxCase>]>([
    ["has no proposal", { proposedResolution: null }],
    ["is not about a category", { proposedResolution: { type: "dismiss", rationale: "x" } }],
    [
      "names a category that is gone",
      { proposedResolution: { type: "confirm_classification", categoryId: id(51) } },
    ],
    ["is deferred", { status: "deferred" }],
    ["waits on a note", { resolution: { type: "clarify", clarification: "Ask Sam" } }],
    ["waits on a clarification", { evidence: { clarification: "Ask Sam" } }],
    ["has no revision to bind", { revision: undefined }],
  ])("skips a case that %s", (_, change) => {
    expect(pick([open(1, change), open(2)])?.id).toBe(id(2));
    expect(pick([open(1, change)])).toBeNull();
  });
  it("skips a question put off today until it changes", () => {
    expect(pick([open(1)], new Map([[id(1), "3"]]))).toBeNull();
    expect(pick([open(1)], new Map([[id(1), "2"]]))?.id).toBe(id(1));
  });
});
