import {
  type FinancePersonFactInferenceInput,
  inferFinanceCommitments,
  inferFinancePersonFacts,
  inferFinanceProtectionFloor,
  setFinancePersonFactsInputSchema,
} from "./person-facts.js";
import {
  classifyFinancePositionGaps,
  financeMoneyFactReasonCodeSchema,
} from "./workflow-contracts.js";

const base: FinancePersonFactInferenceInput = {
  today: "2026-12-10",
  incomeStreams: [],
  obligations: [],
  spendingBalances: [],
};
const bill = (
  displayName: string,
  expectedAmountCents: number,
  nextExpectedDate: string | null,
  extra: Partial<FinancePersonFactInferenceInput["obligations"][number]> = {},
) => ({
  displayName,
  kind: "bill",
  status: "active",
  cadence: "monthly",
  expectedAmountCents,
  nextExpectedDate,
  ...extra,
});

describe("inferFinanceCommitments", () => {
  it("sums active recurring items due before the next steady payday", () => {
    const result = inferFinanceCommitments({
      ...base,
      incomeStreams: [
        { status: "active", cadence: "biweekly", nextExpectedDate: "2026-12-19" },
        { status: "active", cadence: "irregular", nextExpectedDate: "2026-12-12" },
        { status: "paused", cadence: "monthly", nextExpectedDate: "2026-12-11" },
      ],
      obligations: [
        bill("Rent", 150_000, "2026-12-15"),
        bill("Gym", 4_000, "2026-12-10", { kind: "subscription", cadence: "weekly" }),
        bill("Power", 9_000, "2026-12-19"),
        bill("Old", 5_000, "2026-12-12", { status: "cancelled" }),
        bill("Review", 5_000, "2026-12-12", { status: "needs_review" }),
        bill("Savings", -20_000, "2026-12-11", { kind: "savings" }),
      ],
    });
    // Rent once, gym on the 10th and 17th, savings once; power is due on payday itself.
    expect(result?.amountCents).toBe(150_000 + 4_000 * 2 + 20_000);
    expect(result?.basis).toContain("before the next payday on 2026-12-19");
    expect(result?.evidence).toEqual([
      "2026-12-10 Gym $40.00",
      "2026-12-11 Savings $200.00",
      "2026-12-15 Rent $1,500.00",
      "2026-12-17 Gym $40.00",
    ]);
  });

  it("falls back to the end of the month without a steady payday", () => {
    const result = inferFinanceCommitments({
      ...base,
      obligations: [bill("Rent", 150_000, "2026-12-31"), bill("Phone", 6_000, "2027-01-02")],
    });
    expect(result?.amountCents).toBe(150_000);
    expect(result?.basis).toContain("through 2026-12-31 (no steady payday is known)");
  });

  it("caps a distant payday at 45 days and reports zero when nothing is due", () => {
    const result = inferFinanceCommitments({
      ...base,
      incomeStreams: [{ status: "active", cadence: "yearly", nextExpectedDate: "2027-06-01" }],
      obligations: [bill("Insurance", 50_000, "2027-02-01")],
    });
    expect(result?.amountCents).toBe(0);
    expect(result?.evidence).toEqual([]);
    expect(result?.basis).toMatch(/^No active recurring item is due/);
    expect(result?.basis).toContain(
      "through 2027-01-23, the 45-day limit (the next payday is 2027-06-01)",
    );
    expect(result?.basis).not.toContain("before the next payday");
  });

  it("advances a payday that has already passed by the stream's cadence", () => {
    const biweekly = inferFinanceCommitments({
      ...base,
      incomeStreams: [{ status: "active", cadence: "biweekly", nextExpectedDate: "2026-11-20" }],
      obligations: [bill("Rent", 150_000, "2026-12-15"), bill("Power", 9_000, "2026-12-20")],
    });
    // 11-20 -> 12-04 -> 12-18: rent is before it, power is after it.
    expect(biweekly?.amountCents).toBe(150_000);
    expect(biweekly?.basis).toContain("before the next payday on 2026-12-18");
    const monthly = inferFinanceCommitments({
      ...base,
      incomeStreams: [{ status: "active", cadence: "monthly", nextExpectedDate: "2026-11-05" }],
      obligations: [bill("Rent", 100, "2026-12-15")],
    });
    expect(monthly?.basis).toContain("before the next payday on 2027-01-05");
    const semimonthly = inferFinanceCommitments({
      ...base,
      incomeStreams: [{ status: "active", cadence: "semimonthly", nextExpectedDate: "2026-11-30" }],
      obligations: [bill("Rent", 100, "2026-12-15")],
    });
    // Approximated as 15-day steps: 11-30 -> 12-15.
    expect(semimonthly?.basis).toContain("before the next payday on 2026-12-15");
  });

  it("advances a payday more than 60 occurrences in the past", () => {
    const weekly = inferFinanceCommitments({
      ...base,
      incomeStreams: [{ status: "active", cadence: "weekly", nextExpectedDate: "2025-01-01" }],
      obligations: [bill("Rent", 100, "2026-12-15")],
    });
    // 2025-01-01 is a Wednesday; the first Wednesday after 2026-12-10 is 2026-12-16.
    expect(weekly?.basis).toContain("before the next payday on 2026-12-16");
    const monthEnd = inferFinanceCommitments({
      ...base,
      today: "2025-03-01",
      obligations: [bill("Rent", 100, "2025-03-15")],
      incomeStreams: [{ status: "active", cadence: "monthly", nextExpectedDate: "2020-03-31" }],
    });
    // A February hop must not move a payday on the 31st to the 28th.
    expect(monthEnd?.basis).toContain("before the next payday on 2025-03-31");
  });
});

describe("inferFinanceProtectionFloor", () => {
  const history = (days: number, cents: (day: number) => number, accountId = "a") =>
    Array.from({ length: days }, (_, day) => ({
      accountId,
      date: new Date(Date.parse("2026-12-10T00:00:00Z") - day * 86_400_000)
        .toISOString()
        .slice(0, 10),
      balanceCents: cents(day),
    }));

  it("takes the lower of one month of fixed outflows and the 10th-percentile balance", () => {
    const result = inferFinanceProtectionFloor({
      ...base,
      obligations: [
        bill("Rent", 150_000, "2026-12-15"),
        bill("Gym", 1_000, "2026-12-15", { kind: "subscription", cadence: "weekly" }),
        bill("Savings", 50_000, "2026-12-15", { kind: "savings" }),
        bill("Odd", 9_999, "2026-12-15", { cadence: "irregular" }),
      ],
      // Balances $100 … $1,000 across 10 days per step; p10 of 20 days is the 2nd lowest.
      spendingBalances: history(20, (day) => (day + 1) * 10_000),
    });
    expect(result?.amountCents).toBe(20_000);
    expect(result?.basis).toContain("the lower of");
    expect(result?.evidence).toContain("Odd $99.99 irregular (not counted)");
  });

  it("uses fixed outflows alone when balance history is too short, rounded down", () => {
    const result = inferFinanceProtectionFloor({
      ...base,
      obligations: [bill("Rent", 150_055, "2026-12-15")],
      spendingBalances: history(5, () => 1_000),
    });
    expect(result?.amountCents).toBe(150_000);
  });

  it("carries balances forward across accounts and never goes below zero", () => {
    const spendingBalances = [
      ...history(30, () => -5_000, "a"),
      { accountId: "b", date: "2026-11-11", balanceCents: 1_000 },
      { accountId: "a", date: "2026-01-01", balanceCents: -999_999 },
    ];
    const result = inferFinanceProtectionFloor({ ...base, spendingBalances });
    expect(result?.amountCents).toBe(0);
    expect(result?.evidence.at(-1)).toContain("30 days of spending balance");
  });

  it("weighs every calendar day, carrying a sparse account's balance between syncs", () => {
    // Synced only on 11-11 ($100) and 12-10 ($5,000): the 29 days between still hold $100.
    const result = inferFinanceProtectionFloor({
      ...base,
      obligations: [bill("Rent", 150_000, "2026-12-15")],
      spendingBalances: [
        { accountId: "a", date: "2026-11-11", balanceCents: 10_000 },
        { accountId: "a", date: "2026-12-10", balanceCents: 500_000 },
      ],
    });
    expect(result?.amountCents).toBe(10_000);
    expect(result?.evidence.at(-1)).toContain("30 days of spending balance");
  });

  it("needs 14 calendar days since the first observation for a balance floor", () => {
    const result = inferFinanceProtectionFloor({
      ...base,
      obligations: [bill("Rent", 150_000, "2026-12-15")],
      spendingBalances: [{ accountId: "a", date: "2026-11-28", balanceCents: 1_000 }],
    });
    // 11-28 through 12-10 is 13 days: not enough history, so fixed outflows alone.
    expect(result?.amountCents).toBe(150_000);
  });

  it("is zero with a plain explanation when there is no evidence", () => {
    const result = inferFinanceProtectionFloor(base);
    expect(result).toBeNull();
  });

  it("returns both facts", () => {
    expect(Object.keys(inferFinancePersonFacts(base))).toEqual([
      "commitments",
      "protection_policy",
    ]);
  });
});

describe("unsupported person fact signals", () => {
  it("does not manufacture zero or interpret foreign bills as USD", () => {
    expect(inferFinanceCommitments(base)).toBeNull();
    expect(inferFinanceProtectionFloor(base)).toBeNull();
    const input = {
      ...base,
      obligations: [bill("Foreign rent", 10000, "2026-12-15", { currencyCode: "EUR" })],
    };
    expect(inferFinanceCommitments(input)).toBeNull();
    expect(inferFinanceProtectionFloor(input)).toBeNull();
  });
});

describe("person fact contracts", () => {
  it("accepts each fact once", () => {
    expect(
      setFinancePersonFactsInputSchema.safeParse({
        facts: [
          { fact: "commitments", amountCents: 1 },
          { fact: "commitments", amountCents: 2 },
        ],
      }).success,
    ).toBe(false);
    expect(
      setFinancePersonFactsInputSchema.safeParse({
        facts: [{ fact: "protection_policy", amountCents: -1 }],
      }).success,
    ).toBe(false);
  });

  it("treats an inferred fact as neither missing nor unavailable evidence", () => {
    expect(financeMoneyFactReasonCodeSchema.parse("inferred_person_fact")).toBe(
      "inferred_person_fact",
    );
    expect(
      classifyFinancePositionGaps({
        committed: { quality: "qualified", reasons: ["inferred_person_fact"] },
        spendable: { quality: "qualified", reasons: ["inferred_person_fact"] },
      }),
    ).toEqual({ missingPersonFacts: [], unavailableEvidence: [] });
  });
});
