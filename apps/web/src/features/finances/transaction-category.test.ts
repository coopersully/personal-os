import type { FinanceCategory, FinanceTransaction } from "@personal-os/domain";
import {
  financeTransactionCategoryLabel,
  groupFinanceTransactionsByCategory,
} from "./transaction-category";

const categories = [{ id: "food", name: "Meals & groceries" }] as FinanceCategory[];
it("resolves ID-only and conflicting legacy records from the owner taxonomy", () => {
  expect(
    financeTransactionCategoryLabel({ categoryId: "food", category: null }, categories, "ready"),
  ).toBe("Meals & groceries");
  expect(
    financeTransactionCategoryLabel(
      { categoryId: "food", category: "GENERAL_MERCHANDISE" },
      categories,
      "ready",
    ),
  ).toBe("Meals & groceries");
});
it("distinguishes loading or missing taxonomy from uncategorized without trusting stale legacy text", () => {
  for (const category of [null, "FOOD_AND_DRINK"]) {
    expect(
      financeTransactionCategoryLabel({ categoryId: "missing", category }, [], "loading"),
    ).toBe("Loading category…");
    for (const state of ["ready", "unavailable"] as const)
      expect(financeTransactionCategoryLabel({ categoryId: "missing", category }, [], state)).toBe(
        "Category unavailable",
      );
  }
});
it("keeps no-ID legacy and provider fallback without requiring taxonomy", () => {
  expect(
    financeTransactionCategoryLabel(
      { categoryId: null, category: "FOOD_AND_DRINK" },
      [],
      "loading",
    ),
  ).toBe("Food & Drink");
  expect(
    financeTransactionCategoryLabel(
      { categoryId: null, category: "custom_category" },
      [],
      "unavailable",
    ),
  ).toBe("Custom Category");
  expect(financeTransactionCategoryLabel({ categoryId: null, category: null }, [], "ready")).toBe(
    "Uncategorized",
  );
});
it("groups canonical IDs consistently and keeps native source records unchanged", () => {
  const first = {
    id: "one",
    categoryId: "food",
    category: null,
    amount: 18.5,
  } as FinanceTransaction;
  const second = {
    id: "two",
    categoryId: "food",
    category: "GENERAL_MERCHANDISE",
    amount: 27,
  } as FinanceTransaction;
  const groups = groupFinanceTransactionsByCategory([first, second], categories, "ready");
  expect(groups).toEqual([{ label: "Meals & groceries", items: [first, second] }]);
  expect(groups[0]?.items[0]).toBe(first);
  expect(first.category).toBeNull();
  expect(second.category).toBe("GENERAL_MERCHANDISE");
});

it("keeps the whole split category when displaying a single matching share", () => {
  const row = {
    amount: 20,
    categoryId: "food",
    category: "Groceries",
    allocations: [
      { amount: 10, categoryId: "food", state: "active" },
      { amount: 10, categoryId: "books", state: "active" },
    ],
    matchingCategoryAmount: 10,
  } as FinanceTransaction;
  expect(financeTransactionCategoryLabel(row, categories, "ready")).toBe("Mixed categories");
  expect(financeTransactionCategoryLabel({ ...row, amount: 30 }, categories, "ready")).toBe(
    "Incomplete split",
  );
  expect(
    financeTransactionCategoryLabel(
      { ...row, allocations: row.allocations?.map((part) => ({ ...part, categoryId: "food" })) },
      categories,
      "ready",
    ),
  ).toBe("Meals & groceries");
});

it("groups by the active allocation identity and never restores a stale category", () => {
  const source = {
    amount: 12,
    categoryId: "food",
    category: "Groceries",
    allocations: [{ amount: 12, categoryId: "books", categoryName: "Books", state: "active" }],
  } as FinanceTransaction;
  const plain = { amount: 5, categoryId: "books", category: null } as FinanceTransaction;
  const removed = {
    ...source,
    allocations: source.allocations?.map((part) => ({ ...part, state: "invalidated" as const })),
  };
  expect(financeTransactionCategoryLabel(source, [], "unavailable")).toBe("Books");
  const taxonomy = [...categories, { id: "books", name: "Reading" } as FinanceCategory];
  expect(groupFinanceTransactionsByCategory([source, plain, removed], taxonomy, "ready")).toEqual([
    { label: "Reading", items: [source, plain] },
    { label: "Uncategorized", items: [removed] },
  ]);
});
