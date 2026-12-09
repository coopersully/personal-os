import { describe, expect, it } from "vitest";
import { type FinanceQuestionCase, planFinanceQuestionBudget } from "./question-budget.js";

const now = "2026-12-09T12:00:00.000Z";
const item = (id: string, changes: Partial<FinanceQuestionCase> = {}): FinanceQuestionCase => ({
  id,
  merchantKey: "market",
  reason: "low_confidence",
  impactCents: 5_000,
  firstSeenAt: "2026-12-05T12:00:00.000Z",
  suggestedCategoryId: "groceries",
  answered: false,
  ...changes,
});

describe("planFinanceQuestionBudget", () => {
  it("groups by merchant, asks the three that move the most money and holds the rest", () => {
    const plan = planFinanceQuestionBudget(
      [
        item("a1"),
        item("a2"),
        item("b", { merchantKey: "bakery", impactCents: 9_000 }),
        item("c", { merchantKey: "cinema", impactCents: 3_000 }),
        item("d", { merchantKey: "diner", impactCents: -4_000 }),
      ],
      { now },
    );
    expect(plan.ask).toEqual([
      { merchantKey: "market", caseIds: ["a1", "a2"], impactCents: 10_000 },
      { merchantKey: "bakery", caseIds: ["b"], impactCents: 9_000 },
      { merchantKey: "diner", caseIds: ["d"], impactCents: 4_000 },
    ]);
    expect(plan.held).toEqual([{ merchantKey: "cinema", caseIds: ["c"], impactCents: 3_000 }]);
  });

  it("assumes small and expired categorisation questions, never other kinds", () => {
    const plan = planFinanceQuestionBudget(
      [
        item("small", { impactCents: 499 }),
        item("old", { firstSeenAt: "2026-11-20T12:00:00.000Z" }),
        item("transfer", { reason: "possible_transfer", impactCents: 1 }),
        item("no-guess", { impactCents: 1, suggestedCategoryId: null }),
        item("answered", { answered: true }),
      ],
      { now },
    );
    expect(plan.assume).toEqual([
      { caseId: "old", why: "expired" },
      { caseId: "small", why: "immaterial" },
    ]);
    expect(plan.waiting).toEqual(["answered"]);
    expect(plan.ask.flatMap((group) => group.caseIds).toSorted()).toEqual(["no-guess", "transfer"]);
  });
});
