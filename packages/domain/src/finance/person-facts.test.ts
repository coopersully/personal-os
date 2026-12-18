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
    expect(result.amountCents).toBe(150_000 + 4_000 * 2 + 20_000);
    expect(result.basis).toContain("before the next payday on 2026-12-19");
    expect(result.evidence).toEqual([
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
    expect(result.amountCents).toBe(150_000);
    expect(result.basis).toContain("through 2026-12-31 (no steady payday is known)");
  });

  it("caps a distant payday at 45 days and reports zero when nothing is due", () => {
    const result = inferFinanceCommitments({
      ...base,
      incomeStreams: [{ status: "active", cadence: "yearly", nextExpectedDate: "2027-06-01" }],
      obligations: [bill("Insurance", 50_000, "2027-02-01")],
    });
    expect(result.amountCents).toBe(0);
    expect(result.evidence).toEqual([]);
    expect(result.basis).toMatch(/^No active recurring item is due/);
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
    expect(result.amountCents).toBe(20_000);
    expect(result.basis).toContain("the lower of");
    expect(result.evidence).toContain("Odd $99.99 irregular (not counted)");
  });

  it("uses fixed outflows alone when balance history is too short, rounded down", () => {
    const result = inferFinanceProtectionFloor({
      ...base,
      obligations: [bill("Rent", 150_055, "2026-12-15")],
      spendingBalances: history(5, () => 1_000),
    });
    expect(result.amountCents).toBe(150_000);
  });

  it("carries balances forward across accounts and never goes below zero", () => {
    const spendingBalances = [
      ...history(30, () => -5_000, "a"),
      { accountId: "b", date: "2026-11-11", balanceCents: 1_000 },
      { accountId: "a", date: "2026-01-01", balanceCents: -999_999 },
    ];
    const result = inferFinanceProtectionFloor({ ...base, spendingBalances });
    expect(result.amountCents).toBe(0);
    expect(result.evidence.at(-1)).toContain("30 days of spending balance");
  });

  it("is zero with a plain explanation when there is no evidence", () => {
    const result = inferFinanceProtectionFloor(base);
    expect(result).toMatchObject({ amountCents: 0, evidence: [] });
    expect(result.basis).toContain("No active bills or balance history");
  });

  it("returns both facts", () => {
    expect(Object.keys(inferFinancePersonFacts(base))).toEqual([
      "commitments",
      "protection_policy",
    ]);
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
