import { expect, it } from "vitest";
import {
  createFinanceAccountInputSchema,
  createFinanceTransactionInputSchema,
} from "../finance.js";
import { previewFinanceCsv } from "./csv.js";

it.each([
  ["Date,Amount,amount", "2026-11-28,1,2", "same heading"],
  ["Date,Amount", "2026-11-28,1,2", "extra columns"],
  ["Date,Amount,Type", "2026-11-28,1,Deposit debit", "conflicting payment directions"],
  ["Date,Amount,Merchant", "2026-11-28,1," + "M".repeat(241), "supported field length"],
  ["Date,Amount,Note", "2026-11-28,1," + "N".repeat(4001), "supported field length"],
  ["Date,Amount,ID", "2026-11-28,1," + "X".repeat(513), "supported field length"],
  ["Date,Amount,ID", "2026-11-28,1,same\n2026-11-28,2,same", "reuses a transaction ID"],
])("rejects %s before admission (case %#)", (header, body, issue) => {
  expect(previewFinanceCsv("zelle", header + "\n" + body, "USD")).toEqual({
    problem: expect.stringContaining(issue),
  });
});

it("refuses overflowing or fractional cents before manual entry or CSV persistence", () => {
  const account = { provider: "manual", name: "Checking", institution: "Bank" };
  const transaction = {
    date: "2026-01-01",
    merchant: "Market",
    direction: "expense",
    accountId: crypto.randomUUID(),
  };
  for (const [amount, success] of [
    [21_474_836.47, true],
    [21_474_836.48, false],
    [22_000_000, false],
    [1.001, false],
  ] as const) {
    expect(createFinanceAccountInputSchema.safeParse({ ...account, balance: amount }).success).toBe(
      success,
    );
    expect(createFinanceTransactionInputSchema.safeParse({ ...transaction, amount }).success).toBe(
      success,
    );
    expect("rows" in previewFinanceCsv("zelle", `Date,Amount\n2026-01-01,${amount}`, "USD")).toBe(
      success,
    );
  }
  expect(
    createFinanceAccountInputSchema.safeParse({ ...account, balance: -21_474_836.48 }).success,
  ).toBe(true);
  expect(
    createFinanceAccountInputSchema.safeParse({ ...account, balance: -21_474_836.49 }).success,
  ).toBe(false);
});
