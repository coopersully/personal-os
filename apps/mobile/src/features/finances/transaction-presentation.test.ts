import {
  type FinanceTransaction,
  type FinanceTransactionAllocation,
  financeBalanceMovementEffect,
} from "@personal-os/domain";
import { expect, it } from "vitest";
import { transactionCategoryLabel } from "./category-presentation";
import { transactionAmount } from "./presentation";
import { transactionsCsv } from "./transaction-csv";

const row = {
  date: "2026-12-01",
  merchant: "Bank",
  amount: 20,
  currencyCode: "USD",
  category: null,
  notes: null,
  direction: "transfer",
} as const;
it("shows and exports both legs of a movement while keeping transfers out of spending", () => {
  const from = { ...row, providerDirection: "expense" as const };
  const to = { ...row, providerDirection: "income" as const };
  expect(transactionAmount(from)).toBe("−$20.00");
  expect(transactionAmount(to)).toBe("+$20.00");
  expect(transactionAmount(row)).toContain("Direction unknown");
  const csv = transactionsCsv([from, to, row]);
  expect(csv).toContain('"-20.00","USD","Transfer"');
  expect(csv).toContain('"20.00","USD","Transfer"');
  expect(csv).toContain('"Bank","","USD","Transfer","Posted","","","20.00"');
  expect(financeBalanceMovementEffect("debt", { ...from, amountCents: 2000 })).toBe(2000);
  expect(financeBalanceMovementEffect("cash", { ...from, amountCents: 2000 })).toBe(-2000);
  expect(transactionsCsv([{ ...row, matchingCategoryAmount: 3 }])).toContain(
    '"Bank","","","USD","Transfer","Posted","","","20.00","3.00"',
  );
});

const part = (amount: number, categoryId = "food", state = "active", treatment = "personal") =>
  ({
    amount,
    categoryId,
    categoryName: categoryId === "food" ? "Groceries" : "Books",
    state,
    treatment,
  }) as FinanceTransactionAllocation;
it("derives category from the full active breakdown even for a filtered export", () => {
  const transaction = {
    ...row,
    direction: "expense",
    amount: 125.6,
    allocations: [
      part(65.6),
      part(60, "food", "active", "reimbursable"),
      part(90, "books", "invalidated"),
    ],
  } as FinanceTransaction;
  expect(transactionCategoryLabel(transaction)).toBe("Groceries");
  expect(transactionsCsv([transaction])).toContain('"Groceries"');
  const mixed = {
    ...transaction,
    matchingCategoryAmount: 65.6,
    allocations: [part(65.6), part(60, "books")],
  };
  expect(transactionCategoryLabel(mixed)).toBe("Mixed categories");
  expect(transactionsCsv([mixed])).toContain('"Mixed categories"');
  expect(transactionCategoryLabel({ ...transaction, allocations: [part(65.6)] })).toBe(
    "Incomplete split",
  );
  expect(
    transactionCategoryLabel({ ...transaction, allocations: [part(125.6, "food", "invalidated")] }),
  ).toBe("Uncategorized");
  expect(transactionCategoryLabel({ ...transaction, allocations: [] })).toBe("Uncategorized");
});
it("distinguishes off-year and year-crossing ranges from current months", async () => {
  const { dateRangeLabel } = await import("./presentation");
  expect(dateRangeLabel("2025-12-01", "2026-12-31", "2026")).toBe("Dec 1, 2025 to Dec 31, 2026");
  expect(dateRangeLabel("2026-12-01", "2026-12-31", "2026")).toBe("Dec 1 to Dec 31");
  expect(dateRangeLabel("2025-12-01", undefined, "2026")).toBe("From Dec 1, 2025");
  expect(dateRangeLabel(undefined, "2025-12-31", "2026")).toBe("Through Dec 31, 2025");
});
