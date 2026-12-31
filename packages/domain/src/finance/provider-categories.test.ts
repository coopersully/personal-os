import { describe, expect, it } from "vitest";
import { financeCategoryForProvider } from "./provider-categories.js";

describe("bank categories", () => {
  it.each([
    ["FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES", "Groceries"],
    ["FOOD_AND_DRINK", "FOOD_AND_DRINK_COFFEE", "Dining"],
    ["RENT_AND_UTILITIES", "RENT_AND_UTILITIES_RENT", "Housing"],
    ["RENT_AND_UTILITIES", "RENT_AND_UTILITIES_WATER", "Bills & Utilities"],
    ["MEDICAL", null, "Health"],
    ["LOAN_PAYMENTS", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "Debt Payments"],
    ["GENERAL_MERCHANDISE", "FOOD_AND_DRINK_GROCERIES", "Shopping"],
  ])("files %s %s under %s", (primary, detailed, name) => {
    expect(financeCategoryForProvider(primary, detailed)).toBe(name);
  });
  it("says nothing when the bank said nothing, and leaves a person's own name alone", () => {
    expect(financeCategoryForProvider("OTHER", "OTHER_OTHER")).toBeNull();
    expect(financeCategoryForProvider(null)).toBeNull();
    expect(financeCategoryForProvider("HSA")).toBe("HSA");
  });
});
