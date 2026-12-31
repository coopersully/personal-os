import type { FinanceSpendingScope } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { recognizeFinanceActivity } from "./recognition.js";
import { projectFinanceSpending, type SpendingEvidenceInput } from "./spending-contributions.js";

const scope: FinanceSpendingScope = {
  from: "2026-03-07",
  through: "2026-03-09",
  timezone: "America/New_York",
  accountIds: null,
  categoryIds: null,
  basis: "personal_cost",
  includePending: true,
  subtractRefunds: true,
};
const account: SpendingEvidenceInput["accounts"][number] = {
  id: "cash",
  userId: "owner",
  currencyCode: "USD",
  includeInPlanning: true,
  kind: "cash",
  ownershipType: "individual",
  ownershipShareBps: 10000,
};
const tx = (
  id: string,
  overrides: Partial<SpendingEvidenceInput["transactions"][number]> = {},
): SpendingEvidenceInput["transactions"][number] => ({
  id,
  userId: "owner",
  accountId: "cash",
  amount: 1000,
  category: "DINING",
  categoryId: "dining",
  currencyCode: "USD",
  direction: "expense",
  providerDirection: "expense",
  pending: false,
  pendingTransactionId: null,
  providerTransactionId: id,
  reconciliationStatus: "not_applicable",
  transactionDate: "2026-03-08",
  transferGroupId: null,
  ...overrides,
});
const input = (overrides: Partial<SpendingEvidenceInput> = {}): SpendingEvidenceInput => ({
  accounts: [account],
  transactions: [tx("expense")],
  allocations: [],
  reimbursements: [],
  matches: [],
  relationships: [],
  userId: "owner",
  coverage: "complete",
  asOf: "2026-03-09T12:00:00Z",
  ...overrides,
});
const link = (
  relationship: SpendingEvidenceInput["relationships"][number]["relationship"],
  transactionIds: string[],
): SpendingEvidenceInput["relationships"][number] => ({
  relationship,
  transactionIds,
  createdAt: "2026-03-09T00:00:00Z",
  id: relationship,
  eventId: relationship,
  eventUserId: "owner",
  userId: "owner",
  provenance: { actorType: "user" },
  provenanceValidated: true,
});

describe("recognized Spending contributions", () => {
  it.each(["split", "personal split", "reimbursable", "cleared", "confirmed"] as const)(
    "uses the owner's %s decision when a same-amount card receipt arrives",
    (decision) => {
      const single = decision !== "split" && decision !== "personal split";
      const shared = decision === "split" || decision === "reimbursable";
      const providerCategoryDetailed = "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT";
      const evidence = input({
        accounts: [
          account,
          { ...account, id: "card", kind: "debt", providerType: "credit", status: "connected" },
        ],
        transactions: [
          tx("funding", {
            category: !single || decision === "cleared" ? null : "LOAN_PAYMENTS",
            categoryId: null,
            categorySource: "user",
            providerCategoryDetailed,
          }),
          tx("receipt", {
            accountId: "card",
            direction: "income",
            providerDirection: "income",
            category: "Transfers",
            providerCategoryDetailed,
          }),
        ],
        allocations:
          decision === "cleared"
            ? []
            : [
                ...(single
                  ? []
                  : [
                      {
                        id: "travel",
                        amount: 600,
                        categoryId: "travel",
                        state: "active" as const,
                        transactionId: "funding",
                        treatment: "personal" as const,
                      },
                    ]),
                {
                  id: "share",
                  amount: single ? 1000 : 400,
                  categoryId: "share",
                  state: "active",
                  transactionId: "funding",
                  treatment: shared ? "reimbursable" : "personal",
                },
              ],
        reimbursements: shared
          ? [
              {
                id: "claim",
                allocationId: "share",
                expectedAmount: 400,
                receivedAmount: 0,
                status: "expected",
              },
            ]
          : [],
      });
      const spending = projectFinanceSpending(evidence, scope);
      const gross = shared || !single ? 1000 : 0;
      expect(spending.netCents).toBe(shared ? 600 : gross);
      expect(projectFinanceSpending(evidence, { ...scope, basis: "full_outflow" }).netCents).toBe(
        gross,
      );
      expect(recognizeFinanceActivity(evidence)).toMatchObject({
        postedSpendCents: gross,
        observedIncomeCents: 0,
      });
    },
  );

  it("leaves out a card payment only when an observed card received it", () => {
    const cardPayment = "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT";
    const card: SpendingEvidenceInput["accounts"][number] = {
      ...account,
      id: "card",
      kind: "debt",
      providerType: "credit",
      status: "connected",
    };
    const transactions = [
      tx("purchase", { amount: 4000 }),
      tx("bank-leg", {
        amount: 302_060,
        category: "LOAN_PAYMENTS",
        categorySource: "provider",
        providerCategoryDetailed: cardPayment,
      }),
      tx("confirmed-bank-leg", {
        amount: 100_000,
        category: "LOAN_PAYMENTS",
        categorySource: "user",
        providerCategoryDetailed: cardPayment,
      }),
      tx("rule-decided", {
        amount: 45_000,
        category: "Therapy",
        categorySource: "rule",
        providerCategoryDetailed: cardPayment,
      }),
      // No observed card received this amount: it paid a card nohmi cannot see.
      tx("unlinked-card-payment", {
        amount: 77_700,
        category: "LOAN_PAYMENTS",
        categorySource: "provider",
        providerCategoryDetailed: cardPayment,
      }),
      tx("card-receipt", {
        accountId: "card",
        amount: 302_060,
        category: "Transfers",
        direction: "transfer",
        providerCategoryDetailed: cardPayment,
      }),
      tx("card-receipt-unlabelled", {
        accountId: "card",
        amount: 100_000,
        category: "Transfers",
        direction: "transfer",
      }),
    ];
    const linked = projectFinanceSpending(
      input({ accounts: [account, card], transactions }),
      scope,
    );
    expect(linked.contributions.map((item) => item.transactionId).sort()).toEqual([
      "purchase",
      "rule-decided",
      "unlinked-card-payment",
    ]);
    expect(linked.netCents).toBe(126_700);

    const unlinked = projectFinanceSpending(input({ transactions }), scope);
    expect(unlinked.netCents).toBe(528_760);

    const excluded = projectFinanceSpending(
      input({ accounts: [account, { ...card, includeInPlanning: false }], transactions }),
      scope,
    );
    expect(excluded.netCents).toBe(528_760);

    // A manual liability, a loan, or a card awaiting re-authentication observes no purchases.
    for (const unobserved of [
      { ...card, providerType: null, status: "manual" },
      { ...card, providerType: "loan" },
      { ...card, status: "needs_reauth" },
    ])
      expect(
        projectFinanceSpending(input({ accounts: [account, unobserved], transactions }), scope)
          .netCents,
      ).toBe(528_760);
  });

  it("resolves pending replacements before bins or date selection", () => {
    const evidence = input({
      transactions: [
        tx("pending", { pending: true, transactionDate: "2026-03-07" }),
        tx("posted", {
          amount: 1100,
          pendingTransactionId: "pending",
          transactionDate: "2026-03-09",
        }),
      ],
    });
    expect(projectFinanceSpending(evidence, scope).bins.map((bin) => bin.netCents)).toEqual([
      0, 0, 1100,
    ]);
    expect(projectFinanceSpending(evidence, { ...scope, through: "2026-03-08" }).netCents).toBe(0);
  });

  it("preserves canonical allocation/category links and exact ownership residuals", () => {
    const evidence = input({
      accounts: [{ ...account, ownershipShareBps: 5000, ownershipType: "joint" }],
      transactions: [tx("expense", { amount: 3 })],
      allocations: [
        {
          id: "b",
          transactionId: "expense",
          amount: 1,
          state: "active",
          treatment: "personal",
          categoryId: "b",
        },
        {
          id: "a",
          transactionId: "expense",
          amount: 2,
          state: "active",
          treatment: "personal",
          categoryId: "a",
        },
      ],
    });
    const result = projectFinanceSpending(evidence, scope);
    expect(
      result.contributions.map((item) => [item.allocationId, item.categoryId, item.netCents]),
    ).toEqual([
      ["a", "a", 1],
      ["b", "b", 1],
    ]);
    expect(result.netCents).toBe(2);
    expect(projectFinanceSpending(evidence, { ...scope, categoryIds: ["b"] }).netCents).toBe(1);
    expect(result.bins[1]?.drillDown.transactionIds).toEqual(["expense"]);
  });

  it.each([
    ["expected", 0, 400],
    ["partial", 200, 400],
    ["cancelled", 200, 800],
    ["received", 600, 400],
  ])(
    "projects %s reimbursements without changing cash recognition",
    (status, receivedAmount, expected) => {
      const evidence = input({
        allocations: [
          {
            id: "allocation",
            transactionId: "expense",
            amount: 1000,
            state: "active",
            treatment: "reimbursable",
            categoryId: "dining",
          },
        ],
        reimbursements: [
          {
            id: "claim",
            allocationId: "allocation",
            expectedAmount: 600,
            receivedAmount: Number(receivedAmount),
            status: String(status),
          },
        ],
        transactions: [
          tx("expense"),
          tx("credit", {
            amount: Number(receivedAmount),
            direction: "income",
            providerDirection: "income",
          }),
        ],
        matches: [
          {
            reimbursementId: "claim",
            creditTransactionId: "credit",
            amount: Number(receivedAmount),
          },
        ],
      });
      expect(projectFinanceSpending(evidence, scope).netCents).toBe(expected);
      expect(projectFinanceSpending(evidence, { ...scope, basis: "full_outflow" }).netCents).toBe(
        1000,
      );
      expect(recognizeFinanceActivity(evidence).postedSpendCents).toBe(
        1000 - Number(receivedAmount),
      );
    },
  );

  it("does not deduct matched reimbursement credits again when also linked as refunds", () => {
    const evidence = input({
      allocations: [
        {
          id: "allocation",
          transactionId: "expense",
          amount: 1000,
          state: "active",
          treatment: "reimbursable",
          categoryId: "dining",
        },
      ],
      reimbursements: [
        {
          id: "claim",
          allocationId: "allocation",
          expectedAmount: 600,
          receivedAmount: 600,
          status: "received",
        },
      ],
      transactions: [
        tx("expense"),
        tx("credit", { amount: 600, direction: "income", providerDirection: "income" }),
      ],
      matches: [{ reimbursementId: "claim", creditTransactionId: "credit", amount: 600 }],
      relationships: [link("refund", ["expense", "credit"])],
    });
    expect(projectFinanceSpending(evidence, scope).netCents).toBe(400);
  });

  it.each([0, 400, 600])(
    "excludes %i matched receipt cents once across periods, even on allocated credits",
    (receivedAmount) => {
      const evidence = input({
        transactions: [
          tx("expense", { transactionDate: "2026-02-20" }),
          tx("credit", { direction: "income", providerDirection: "income", amount: 600 }),
        ],
        allocations: [
          {
            id: "share",
            transactionId: "expense",
            amount: 1000,
            state: "active",
            treatment: "reimbursable",
            categoryId: "dining",
          },
          {
            id: "a",
            transactionId: "credit",
            amount: 300,
            state: "active",
            treatment: "personal",
            categoryId: "dining",
          },
          {
            id: "b",
            transactionId: "credit",
            amount: 300,
            state: "active",
            treatment: "personal",
            categoryId: "groceries",
          },
        ],
        reimbursements: [
          {
            id: "claim",
            allocationId: "share",
            expectedAmount: 600,
            receivedAmount,
            status: receivedAmount === 600 ? "received" : "expected",
          },
        ],
        matches: receivedAmount
          ? [{ reimbursementId: "claim", creditTransactionId: "credit", amount: receivedAmount }]
          : [],
        relationships: [link("refund", ["expense", "credit"])],
      });
      const february = projectFinanceSpending(evidence, {
        ...scope,
        from: "2026-02-01",
        through: "2026-02-28",
      });
      const march = projectFinanceSpending(evidence, scope);
      expect(march.netCents).toBe(receivedAmount - 600);
      expect(projectFinanceSpending(evidence, { ...scope, from: "2026-02-01" }).netCents).toBe(
        february.netCents + march.netCents,
      );
    },
  );

  it("separates positive category area from negative net and negative-net days", () => {
    const result = projectFinanceSpending(
      input({
        transactions: [
          tx("expense", { amount: 100 }),
          tx("refund", {
            amount: 400,
            categoryId: "other",
            direction: "income",
            providerDirection: "income",
          }),
        ],
        relationships: [link("refund", ["expense", "refund"])],
      }),
      scope,
    );
    expect([result.netCents, result.positiveAreaCents, result.negativeAdjustmentCents]).toEqual([
      -300, 100, 400,
    ]);
    expect(result.bins[1]).toMatchObject({
      netCents: -300,
      positiveAreaCents: 0,
      negativeAdjustmentCents: 300,
    });
  });

  describe("money the bank called a transfer coming back", () => {
    const back = (relationship: "refund" | "reversal", changes = {}, date = "2026-03-20") =>
      projectFinanceSpending(
        input({
          transactions: [
            tx("expense"),
            tx("credit", {
              direction: "transfer",
              providerDirection: "income",
              category: "Transfers",
              transactionDate: date,
              ...changes,
            }),
          ],
          relationships: [link(relationship, ["expense", "credit"])],
        }),
        scope,
      ).netCents;
    it.each(["refund", "reversal"] as const)(
      "drops a payment returned in full from every month, linked as a %s",
      (relationship) => {
        expect(back(relationship)).toBe(0);
        expect(back(relationship, {}, "2026-03-09")).toBe(0);
      },
    );
    it("takes a partial return off the purchase it is linked to", () => {
      expect(back("reversal", { amount: 400 }, "2026-03-09")).toBe(600);
      expect(back("reversal", { amount: 400 })).toBe(1000);
    });
    it("keeps a shop's refund on the day it arrives", () => {
      expect(back("refund", { direction: "income" })).toBe(1000);
      expect(back("refund", { direction: "income" }, "2026-03-09")).toBe(0);
    });
    it("waits for the return to post", () => {
      expect(back("reversal", { pending: true })).toBe(1000);
    });
  });
  it("takes a refund off the purchase's category unless the person chose one for it", () => {
    const refundFor = (credit: object, splits: string[] = []) =>
      projectFinanceSpending(
        input({
          transactions: [
            tx("expense", { categoryId: splits.length ? null : "clothes" }),
            tx("credit", {
              amount: 400,
              categoryId: "income",
              categorySource: "provider",
              direction: "income",
              providerDirection: "income",
              ...credit,
            }),
          ],
          allocations: splits.map((categoryId, index) => ({
            id: `part-${index}`,
            transactionId: "expense",
            amount: 1000 / splits.length,
            state: "active",
            treatment: "personal",
            categoryId,
          })),
          relationships: [link("refund", ["expense", "credit"])],
        }),
        scope,
      ).contributions.find((item) => item.transactionId === "credit")?.categoryId;
    expect(refundFor({})).toBe("clothes");
    expect(refundFor({ categorySource: null, categoryId: null })).toBe("clothes");
    expect(refundFor({ categorySource: "user" })).toBe("income");
    expect(refundFor({}, ["clothes"])).toBe("clothes");
    expect(refundFor({}, ["clothes", "gifts"])).toBe("income");
  });

  it.each([
    ["the person's own category", { categorySource: "user" as const }, {}],
    ["any category over none", {}, { category: null, categoryId: null }],
  ])("counts the duplicate copy that carries %s", (_case, chosen, other) => {
    const { contributions } = projectFinanceSpending(
      input({
        transactions: [
          tx("a", { category: "SHOPPING", categoryId: "shopping", categorySource: null, ...other }),
          tx("b", { categorySource: null, ...chosen }),
        ],
        relationships: [link("duplicate", ["a", "b"])],
      }),
      scope,
    );
    expect(contributions).toMatchObject([
      { transactionId: "b", categoryId: "dining", netCents: 1000 },
    ]);
  });
  it("excludes split parents, duplicates, transfers and unclassified credits", () => {
    const result = projectFinanceSpending(
      input({
        transactions: [
          tx("parent", { amount: 300 }),
          tx("a", { amount: 100 }),
          tx("b", { amount: 200 }),
          tx("duplicate", { amount: 100 }),
          tx("transfer", { direction: "transfer" }),
          tx("income", { direction: "income", providerDirection: "income" }),
        ],
        relationships: [link("split", ["parent", "a", "b"]), link("duplicate", ["a", "duplicate"])],
      }),
      scope,
    );
    expect(result.netCents).toBe(300);
    expect(result.contributions.map((item) => item.transactionId)).toEqual(["a", "b"]);
  });

  it("excludes unknown ownership, other owners and unsupported currencies", () => {
    const evidence = input({
      accounts: [
        account,
        { ...account, id: "unknown", ownershipType: "unknown" },
        { ...account, id: "foreign", userId: "other" },
      ],
      transactions: [
        tx("expense"),
        tx("eur", { currencyCode: "EUR" }),
        tx("other", { userId: "other" }),
        tx("foreign", { accountId: "foreign" }),
        tx("unknown", { accountId: "unknown" }),
      ],
    });
    const result = projectFinanceSpending(evidence, scope);
    expect(result.netCents).toBe(1000);
    expect(result.qualifications.map((item) => item.code)).toEqual(
      expect.arrayContaining(["unsupported_currency", "ownership_unknown"]),
    );
    expect(projectFinanceSpending(evidence, { ...scope, accountIds: [] }).netCents).toBe(0);
  });

  it("qualifies elapsed days separately and never lets old foreign evidence taint the month", () => {
    const covered = input({
      coverageIntervals: [
        {
          id: "statement",
          userId: "owner",
          accountId: account.id,
          currencyCode: "USD",
          fromDate: "2026-03-07",
          throughDate: "2026-03-09",
          timezone: scope.timezone,
          recordedAt: new Date("2026-03-09T10:00:00Z"),
          evidenceRef: "statement",
        },
      ],
      transactions: [tx("outside", { currencyCode: "EUR", transactionDate: "2020-01-01" })],
    });
    const horizon = { ...scope, through: "2026-03-10" };
    const quiet = projectFinanceSpending(covered, horizon);
    expect(quiet.coverage).toBe("complete");
    expect(quiet.bins.map((row) => row.coverage)).toEqual([
      "complete",
      "complete",
      "complete",
      "unknown",
    ]);
    covered.transactions.push(tx("foreign", { currencyCode: "EUR" }));
    expect(projectFinanceSpending(covered, horizon).bins.map((row) => row.coverage)).toEqual([
      "complete",
      "partial",
      "complete",
      "unknown",
    ]);
  });

  it("uses local calendar days across DST without shifting date-only records", () => {
    const result = projectFinanceSpending(
      input({
        transactions: [
          tx("date", { transactionDate: "2026-03-08" }),
          tx("instant", { transactionDate: "2026-03-08T04:59:00Z" }),
          tx("after", { transactionDate: "2026-03-09T04:00:00Z" }),
        ],
      }),
      scope,
    );
    expect(result.bins.map((bin) => [bin.date, bin.netCents])).toEqual([
      ["2026-03-07", 1000],
      ["2026-03-08", 1000],
      ["2026-03-09", 1000],
    ]);
  });

  it("retains unknown coverage for empty or populated snapshots and withholds budget fill", () => {
    for (const transactions of [[], [tx("expense")]]) {
      const result = projectFinanceSpending(input({ transactions, coverage: "unknown" }), scope);
      expect(result.coverage).toBe("unknown");
      expect(result.bins.every((bin) => bin.coverage === "unknown")).toBe(true);
      expect(result.budgetComparison.status).toBe("unavailable");
    }
  });

  it("withholds mismatched and invalidated allocations", () => {
    for (const state of ["active", "invalidated"] as const) {
      const result = projectFinanceSpending(
        input({
          allocations: [
            {
              id: "a",
              amount: 500,
              transactionId: "expense",
              treatment: "personal",
              state,
              categoryId: null,
            },
          ],
        }),
        scope,
      );
      expect(result.netCents).toBe(0);
      expect(result.qualifications.length).toBeGreaterThan(0);
    }
  });
  it("honors pending, refund and uncategorized filters in the same drill-down scope", () => {
    const evidence = input({
      transactions: [
        tx("pending", { pending: true, categoryId: null }),
        tx("refund", { direction: "income", providerDirection: "income" }),
      ],
      relationships: [link("refund", ["refund"])],
    });
    expect(projectFinanceSpending(evidence, { ...scope, includePending: false }).netCents).toBe(
      -1000,
    );
    expect(projectFinanceSpending(evidence, { ...scope, subtractRefunds: false }).netCents).toBe(
      1000,
    );
    const filtered = projectFinanceSpending(evidence, { ...scope, categoryIds: [null] });
    expect(filtered.netCents).toBe(1000);
    expect(filtered.bins[1]?.drillDown.scope.categoryIds).toEqual([null]);
  });

  it("assigns ownership residuals without negative reimbursement adjustments", () => {
    const evidence = input({
      accounts: [{ ...account, ownershipShareBps: 5000 }],
      transactions: [tx("expense", { amount: 2 })],
      allocations: [
        {
          id: "a",
          amount: 1,
          transactionId: "expense",
          categoryId: "a",
          treatment: "reimbursable",
          state: "active",
        },
        {
          id: "b",
          amount: 1,
          transactionId: "expense",
          categoryId: "b",
          treatment: "personal",
          state: "active",
        },
      ],
      reimbursements: [
        { id: "r", allocationId: "a", expectedAmount: 1, receivedAmount: 0, status: "expected" },
      ],
    });
    const forward = projectFinanceSpending(evidence, scope);
    const reverse = projectFinanceSpending(
      { ...evidence, allocations: [...evidence.allocations].reverse() },
      scope,
    );
    expect(reverse).toEqual(forward);
    expect(forward.netCents).toBe(1);
    expect(forward.contributions.every((item) => item.reimbursementAdjustmentCents >= 0)).toBe(
      true,
    );
  });

  it("does not accept cross-owner relationship evidence", () => {
    const evidence = input({
      transactions: [
        tx("income", { direction: "income", providerDirection: "income" }),
        tx("foreign", { userId: "other" }),
      ],
      relationships: [link("refund", ["foreign", "income"])],
    });
    expect(projectFinanceSpending(evidence, scope).contributions).toEqual([]);
  });

  it("qualifies missing shares and never claims future zero coverage", () => {
    const result = projectFinanceSpending(
      input({ accounts: [{ ...account, ownershipShareBps: null }] }),
      { ...scope, through: "2026-03-10" },
    );
    expect(result.coverage).toBe("partial");
    expect(result.qualifications).toContainEqual({
      code: "ownership_share_unknown",
      sourceIds: ["cash"],
    });
    expect(result.bins.at(-1)).toMatchObject({ future: true, coverage: "unknown" });
  });

  it("rejects fractional or unsafe aggregate cents before recognition", () => {
    expect(() =>
      projectFinanceSpending(
        input({ transactions: [tx("overflow", { amount: Number.MAX_SAFE_INTEGER })] }),
        scope,
      ),
    ).toThrow("exact recognition capacity");
    expect(() =>
      projectFinanceSpending(input({ transactions: [tx("fraction", { amount: 1.5 })] }), scope),
    ).toThrow();
  });
  it("recognizes relationship-only reimbursements and matched transfer evidence", () => {
    const evidence = input({
      accounts: [account, { ...account, id: "investment", kind: "investment" }],
      transactions: [
        tx("expense"),
        tx("recovery", { amount: 200, direction: "income", providerDirection: "income" }),
        tx("out", {
          amount: 300,
          direction: "transfer",
          transferGroupId: "t",
          reconciliationStatus: "matched",
        }),
        tx("in", {
          amount: 300,
          accountId: "investment",
          direction: "transfer",
          providerDirection: "income",
          transferGroupId: "t",
          reconciliationStatus: "matched",
        }),
      ],
      relationships: [link("reimbursement", ["expense", "recovery"]), link("refund", ["recovery"])],
    });
    const result = projectFinanceSpending(evidence, scope);
    expect(result.netCents).toBe(800);
    expect(result.contributions.find((item) => item.transactionId === "recovery")?.netCents).toBe(
      0,
    );
  });

  it("takes someone's share off the first part of a split, whatever its id", () => {
    const part = (id: string, allocationOrder: number, amount: number, categoryId: string) => ({
      id,
      allocationOrder,
      amount,
      categoryId,
      state: "active" as const,
      transactionId: "expense",
      treatment: "personal" as const,
    });
    const evidence = input({
      transactions: [
        tx("expense", { category: null, categoryId: null }),
        tx("share", { amount: 300, direction: "income", providerDirection: "income" }),
      ],
      allocations: [part("z", 0, 600, "rent"), part("a", 1, 400, "deposit")],
      relationships: [link("reimbursement", ["expense", "share"])],
    });
    const spent = projectFinanceSpending(evidence, scope).contributions.filter(
      (item) => item.transactionId === "expense",
    );
    expect(spent.map((item) => [item.categoryId, item.netCents])).toEqual([
      ["rent", 300],
      ["deposit", 400],
    ]);
  });

  it("leaves a part of a split filed as moved out of spending", () => {
    const part = (id: string, allocationOrder: number, amount: number, categoryId: string) => ({
      id,
      allocationOrder,
      amount,
      categoryId,
      state: "active" as const,
      transactionId: "expense",
      treatment: "personal" as const,
    });
    const evidence = input({
      transactions: [tx("expense", { category: null, categoryId: null })],
      allocations: [part("a", 0, 600, "moved"), part("b", 1, 400, "cash")],
    });
    expect(projectFinanceSpending(evidence, scope).netCents).toBe(1_000);
    expect(
      projectFinanceSpending({ ...evidence, transferCategoryId: "moved" }, scope).netCents,
    ).toBe(400);
  });

  it("uses account currency and transaction direction fallback, and honors excluded accounts", () => {
    const evidence = input({
      accounts: [account, { ...account, id: "excluded", includeInPlanning: false }],
      transactions: [
        tx("expense", { currencyCode: null, providerDirection: null }),
        tx("excluded", { accountId: "excluded" }),
      ],
    });
    expect(projectFinanceSpending(evidence, scope).netCents).toBe(1000);
    expect(projectFinanceSpending(evidence, { ...scope, accountIds: ["excluded"] }).netCents).toBe(
      0,
    );
  });

  it("handles zero ownership and a reimbursable allocation without a claim", () => {
    const evidence = input({
      accounts: [{ ...account, ownershipShareBps: 0 }],
      allocations: [
        {
          id: "a",
          transactionId: "expense",
          amount: 1000,
          state: "active",
          treatment: "reimbursable",
          categoryId: null,
        },
      ],
    });
    expect(projectFinanceSpending(evidence, scope).netCents).toBe(0);
    expect(projectFinanceSpending({ ...evidence, accounts: [account] }, scope).netCents).toBe(1000);
  });

  it("downgrades a certified day to partial while recognition is qualified", () => {
    const interval = (accountId: string) => ({
      id: `coverage-${accountId}`,
      userId: "owner",
      accountId,
      fromDate: "2026-03-01",
      throughDate: "2026-03-31",
      timezone: scope.timezone,
      currencyCode: "USD",
      evidenceRef: `statement:${accountId}`,
      recordedAt: new Date("2026-03-09T00:00:00Z"),
    });
    const result = projectFinanceSpending(
      input({
        accounts: [account, { ...account, id: "joint", ownershipShareBps: null }],
        coverageIntervals: [interval("cash"), interval("joint")],
      }),
      scope,
    );
    expect(result.qualifications).toContainEqual({
      code: "ownership_share_unknown",
      sourceIds: ["joint"],
    });
    expect(result.bins.map((bin) => bin.coverage)).toEqual(["partial", "partial", "partial"]);
    expect(result.coverage).toBe("partial");
    expect(result.netCents).toBe(1000);
  });
});

it("retires only the matching account's hold when two banks reuse a provider ID", () => {
  const evidence = input({
    accounts: [account, { ...account, id: "second" }],
    transactions: [
      tx("cash-hold", { pending: true, providerTransactionId: "same-id" }),
      tx("other-hold", {
        accountId: "second",
        pending: true,
        providerTransactionId: "same-id",
        amount: 700,
      }),
      tx("cash-posting", { pendingTransactionId: "same-id", amount: 1100 }),
    ],
  });
  expect(recognizeFinanceActivity(evidence)).toMatchObject({
    postedSpendCents: 1100,
    pendingExposureCents: 700,
  });
  const spending = projectFinanceSpending(evidence, scope);
  expect(spending.netCents).toBe(1800);
  expect(spending.bins[1]).toMatchObject({ pendingCents: 700 });
  expect(spending.contributions.map((row) => row.transactionId)).toEqual([
    "cash-posting",
    "other-hold",
  ]);
  expect(projectFinanceSpending(evidence, { ...scope, includePending: false }).netCents).toBe(1100);
});
