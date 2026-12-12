import { describe, expect, it } from "vitest";
import { generatedAgentName } from "./agent-account.js";
import { financeBudgetPolicyPeriodSchema } from "./finance/budget-policy.js";
import { financeConfigurationCapabilities } from "./finance/configuration.js";
import { financeReviewBatchDecisionSchema } from "./finance/review-batch.js";
import { spendingGroupColor } from "./finance/spending.js";
import { mailRecapLine } from "./mail-recap.js";

const id = "00000000-0000-4000-8000-000000000001";

describe("small domain edges", () => {
  it("names an agent from a seed that is not hexadecimal", () => {
    expect(generatedAgentName("zzzzzzzz-seed")).toBe("Amber Finch seed");
  });

  it("rejects a budget period whose time zone is an offset", () => {
    expect(
      financeBudgetPolicyPeriodSchema.safeParse({
        from: "2026-12-01",
        through: "2026-12-31",
        timezone: "+05:00",
      }).success,
    ).toBe(false);
  });

  it("asks for a category when a review is recategorized", () => {
    const result = financeReviewBatchDecisionSchema.safeParse({
      kind: "review",
      transactionId: id,
      expectedTransactionUpdatedAt: "2026-12-01T00:00:00.000Z",
      expectedTransactionRevision: "1",
      rationale: "Groceries.",
      evidence: "Merchant history.",
      confidence: 0.9,
      reviewId: id,
      expectedReviewUpdatedAt: "2026-12-01T00:00:00.000Z",
      expectedReviewRevision: "1",
      expectedActionRevision: "0",
      action: "recategorize",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Choose a category.");
  });

  it("keeps a group's own colour when it is a valid hex value", () => {
    expect(spendingGroupColor({ id: "food", visual: { color: "#123ABC" } } as never)).toBe(
      "#123ABC",
    );
  });

  it("lists every non-zero part of the recap", () => {
    expect(mailRecapLine({ filed: 0, archived: 2, snoozed: 3, drafted: 4 })).toBe(
      "2 archived, 3 snoozed, 4 drafted",
    );
  });

  it("reports a loaded budget as ready", () => {
    expect(
      financeConfigurationCapabilities({ state: "loaded", value: { id } as never }).budget.state,
    ).toBe("ready");
    expect(financeConfigurationCapabilities({ state: "loaded", value: null }).budget.state).toBe(
      "needs_input",
    );
  });
});
