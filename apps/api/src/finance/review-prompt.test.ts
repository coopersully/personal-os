import { describe, expect, it } from "vitest";
import { financeReviewPrompt, minimalSmsQuestionPrompt } from "./review-prompt.js";

describe("financeReviewPrompt", () => {
  it("proposes nohmi's best guess instead of asking what a charge represented", () => {
    expect(
      financeReviewPrompt("category_ambiguity", {
        merchant: "Corner Market",
        proposedCategory: "Groceries",
      }),
    ).toBe("Was this charge at Corner Market for Groceries?");
    expect(financeReviewPrompt("category_ambiguity", {})).toBe("Which category fits this charge?");
    expect(minimalSmsQuestionPrompt("Which category fits this charge?")).not.toBeNull();
  });
});
