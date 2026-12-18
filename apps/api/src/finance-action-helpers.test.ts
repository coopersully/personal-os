import { describe, expect, it } from "vitest";
import {
  isExpectedAnswerValue,
  normalizedMerchantRuleKey,
  profileProjection,
  semanticTargetKeys,
  supportedActionKind,
} from "./finance-action-service.js";

describe("Finance action deterministic helpers", () => {
  it("normalizes a merchant rule key without keeping checkout suffixes", () => {
    expect(normalizedMerchantRuleKey("ACME*1234 #18")).toBe("acme");
    expect(normalizedMerchantRuleKey("Café & Market 20261234")).toBe("café market 20261234");
  });

  it("rejects stored actions that cannot be resumed", () => {
    expect(supportedActionKind("transaction")).toBe("transaction");
    expect(() => supportedActionKind("maintenance_turn")).toThrow("cannot be resumed");
  });

  it("keeps semantic target locks aligned across every action family", () => {
    expect(semanticTargetKeys("profile", { effectiveDate: "2026-08-01" })).toEqual([
      "profile:2026-08-01",
    ]);
    expect(semanticTargetKeys("budget_plan", { month: "2026-08" })).toEqual([
      "budget-month:2026-08",
    ]);
    expect(
      semanticTargetKeys("categorization", {
        decisions: [{ transactionId: "b" }, { transactionId: "a" }],
      }),
    ).toEqual(["a", "b"]);
    expect(semanticTargetKeys("merchant", { id: "merchant" })).toEqual(["merchant:merchant"]);
    expect(
      semanticTargetKeys("merchant", { sourceMerchantId: "b", targetMerchantId: "a" }),
    ).toEqual(["merchant:a", "merchant:b"]);
    expect(semanticTargetKeys("recurring_obligation", { id: "recurring" })).toEqual([
      "recurring:recurring",
    ]);
    expect(semanticTargetKeys("alert", { operation: "refresh" })).toEqual(["alert:refresh"]);
    expect(semanticTargetKeys("alert", { id: "alert", operation: "resolve" })).toEqual([
      "alert:alert",
    ]);
    expect(
      semanticTargetKeys("transaction", {
        accountId: "account",
        date: "2026-08-01",
        merchant: "Cafe",
      }),
    ).toEqual(["transaction-create:account:2026-08-01:Cafe"]);
    expect(semanticTargetKeys("transaction", { id: "transaction" })).toEqual([
      "transaction:transaction",
    ]);
    expect(semanticTargetKeys("transaction_breakdown", { id: "transaction" })).toEqual([
      "transaction:transaction",
    ]);
    expect(semanticTargetKeys("income_stream", { id: "income" })).toEqual(["income:income"]);
    expect(
      semanticTargetKeys("reimbursement", { allocationId: "allocation", operation: "create" }),
    ).toEqual(["allocation:allocation"]);
    expect(
      semanticTargetKeys("reimbursement", {
        creditTransactionId: "credit",
        operation: "match_credit",
        reimbursementId: "reimbursement",
      }),
    ).toEqual(["reimbursement:reimbursement", "credit:credit"]);
    expect(
      semanticTargetKeys("reimbursement", {
        operation: "cancel",
        reimbursementId: "reimbursement",
      }),
    ).toEqual(["reimbursement:reimbursement"]);
    expect(semanticTargetKeys("categorization", {})).toEqual([]);
    expect(semanticTargetKeys("budget_plan", { bucketId: "bucket" })).toEqual([
      "budget-bucket:bucket",
    ]);
    expect(semanticTargetKeys("budget_plan", { userId: "user" })).toEqual([
      "finance-budget-buckets:user",
    ]);
    expect(semanticTargetKeys("merchant", { id: "merchant", targetMerchantId: "ignored" })).toEqual(
      ["merchant:merchant"],
    );
    // An owner-scoped bucket mutation without a resolved owner still serializes on one key.
    expect(semanticTargetKeys("budget_plan", {})).toEqual(["finance-budget-buckets:"]);
    // Malformed provider source admissions name no transaction targets to lock.
    expect(
      semanticTargetKeys("transaction", { operation: "admit_source_facts", targets: "invalid" }),
    ).toEqual([]);
  });

  it("reports only material profile changes without exposing private values", () => {
    expect(profileProjection(undefined, { effectiveDate: "2026-08-01" })).toBe(
      "Update profile effective 2026-08-01.",
    );
    const summary = profileProjection(
      {
        dependents: 0,
        effectiveDate: "2026-08-01",
        employer: "Old employer",
        expectedNetPay: 100_00,
        grossAnnualIncome: 100_000_00,
        householdSize: 1,
        role: "Old role",
      } as never,
      {
        dependents: 1,
        effectiveDate: "2026-09-01",
        employer: "New employer",
        expectedNetPay: 200,
        grossAnnualIncome: 200000,
        householdSize: 2,
        role: "New role",
      },
    );
    expect(summary).toContain("employer updated");
    expect(summary).toContain("role updated");
    expect(summary).not.toContain("New employer");
    expect(summary).toContain("net pay $100.00 → $200.00");
    expect(
      profileProjection({ payAccountId: "account", reserveTargetMonths: 3 } as never, {
        effectiveDate: "2026-08-01",
        payAccountId: null,
        reserveTargetMonths: null,
      }),
    ).toContain("pay account selected account → unset");
    expect(
      profileProjection(
        {
          employer: null,
          expectedNetPay: null,
          payAccountId: null,
          reserveTargetMonths: null,
        } as never,
        {
          effectiveDate: "2026-08-01",
          employer: null,
          expectedNetPay: null,
          payAccountId: "account",
          reserveTargetMonths: 6,
        },
      ),
    ).toContain("pay account unset → selected account; reserve target unset → 6 months");
    expect(
      profileProjection({ householdSize: 2, grossAnnualIncome: 100_000_00 } as never, {
        effectiveDate: "2026-08-01",
        grossAnnualIncome: 100000,
        householdSize: 2,
      }),
    ).toBe("Update profile effective 2026-08-01.");
  });

  it("validates scalar and structured question answer values", () => {
    const field = (type: string, nullable = false, choices?: string[]) =>
      ({ choices, nullable, required: true, type }) as never;
    expect(isExpectedAnswerValue(field("boolean"), true)).toBe(true);
    expect(isExpectedAnswerValue(field("number"), Number.NaN)).toBe(false);
    expect(isExpectedAnswerValue(field("string"), "answer")).toBe(true);
    expect(isExpectedAnswerValue(field("object"), {})).toBe(true);
    expect(isExpectedAnswerValue(field("object"), [])).toBe(false);
    expect(isExpectedAnswerValue(field("object_array"), [{ value: 1 }])).toBe(true);
    expect(isExpectedAnswerValue(field("object_array"), ["wrong"])).toBe(false);
    expect(
      isExpectedAnswerValue(field("string_array", false, ["one", "two"]), ["one", "two"]),
    ).toBe(true);
    expect(isExpectedAnswerValue(field("string_array", false, ["one"]), ["two"])).toBe(false);
    expect(isExpectedAnswerValue(field("string", true), null)).toBe(true);
    expect(isExpectedAnswerValue(field("string"), null)).toBe(false);
    expect(isExpectedAnswerValue(field("boolean"), "true")).toBe(false);
    expect(isExpectedAnswerValue(field("string"), "   ")).toBe(false);
    expect(isExpectedAnswerValue(field("string_array"), [])).toBe(true);
    expect(isExpectedAnswerValue(field("string_array"), ["  "])).toBe(false);
    expect(isExpectedAnswerValue(field("string", false, ["one"]), "two")).toBe(false);
  });
});
