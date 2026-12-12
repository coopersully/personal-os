import { expect, it } from "vitest";
import type { FinanceSetupDraft } from "./setup-draft.js";
import { selectedBudgetPayday, setupBudgetResources, setupPaySources } from "./setup-resources.js";

it("keeps both split components and requires an explicit payday without guessing from order or name", () => {
  const pay = ["a", "b"].map((id) => ({
    id,
    accountId: id,
    name: "Payroll",
    reviewed: true,
    steady: true,
    status: "active",
    amountCents: 100000,
    cadence: "semimonthly",
    nextDate: "2026-03-15",
    currencyCode: "USD",
  }));
  const draft = {
    asOf: "2026-03-06",
    pay,
    plan: { incomeMonthlyCents: 400000 },
    reviewRevision: "x",
    currencyCode: "USD",
  } as unknown as FinanceSetupDraft;
  expect(setupBudgetResources(draft)).toBeNull();
  const resources = setupBudgetResources(draft, "b") ?? [];
  expect(resources.map((row) => [row.sourceId, row.amount])).toEqual([
    ["a", 2000],
    ["b", 2000],
  ]);
  expect(selectedBudgetPayday(resources)).toBe("b");
  // Moving a component into a reserve does not delete its monthly
  // resource, but the stale selection cannot silently move to another leg.
  const checkingOnly = {
    ...draft,
    fundingAccounts: [{ id: "a", name: "Checking", currencyCode: "USD" }],
  };
  expect(setupPaySources(checkingOnly).map((p) => p.id)).toEqual(["a"]);
  expect(setupBudgetResources(checkingOnly, "b")).toBeNull();
  const next = setupBudgetResources(checkingOnly) ?? [];
  expect(next).toHaveLength(2);
  expect(selectedBudgetPayday(next)).toBe("a");
  expect(setupBudgetResources({ ...draft, fundingAccounts: [] })).toBeNull();
  expect(selectedBudgetPayday([...resources, ...resources])).toBeNull();
  expect(selectedBudgetPayday(resources.map((row) => ({ ...row, payday: true })))).toBeNull();
  expect(setupBudgetResources({ ...draft, unavailableReason: "mixed_currency" }, "b")).toBeNull();
});
