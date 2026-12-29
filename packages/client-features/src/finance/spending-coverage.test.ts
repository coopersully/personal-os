import type { FinanceSpendingDailyBin, FinanceSpendingDashboard } from "@personal-os/domain";
import { expect, it } from "vitest";
import { spendingBinAmount, spendingCoverage } from "./spending-coverage.js";

const dashboard = (coverage: "complete" | "partial" | "unknown", netCents = 0, future = false) =>
  ({
    snapshot: { coverage, netCents, bins: [{ future }], contributions: [] },
    currency: { unsupported: [] },
    source: { freshness: "current" },
    accounts: [],
  }) as unknown as FinanceSpendingDashboard;
it.each(["partial", "unknown"] as const)(
  "withholds empty %s amounts but qualifies observed totals",
  (coverage) => {
    expect(spendingCoverage(dashboard(coverage))).toMatchObject({
      amountCents: null,
      complete: false,
      emptyLabel: "Spending history is incomplete.",
    });
    expect(spendingCoverage(dashboard(coverage, 250))).toMatchObject({
      amountCents: 250,
      complete: false,
    });
    const netZero = dashboard(coverage);
    netZero.snapshot.contributions = [{ id: "refund" }] as typeof netZero.snapshot.contributions;
    expect(spendingCoverage(netZero)).toMatchObject({
      amountCents: 0,
      complete: false,
      emptyLabel: "Spending history is incomplete.",
    });
  },
);
it("only reports no spending for verified elapsed dates with no qualifying activity", () => {
  expect(spendingCoverage(dashboard("complete", 0, true))).toMatchObject({
    amountCents: null,
    emptyLabel: "This period hasn’t started yet.",
  });
  const value = dashboard("complete");
  value.source.historyGaps = [
    { accountId: "bank", from: "2026-12-24", through: "2026-12-24", statementSupported: false },
  ];
  expect(spendingCoverage(value)).toMatchObject({
    amountCents: null,
    messages: ["Bank account · Contact support to check your history for 2026-12-24."],
  });
  value.source.historyGaps = [];
  expect(spendingCoverage(value)).toMatchObject({
    amountCents: 0,
    complete: true,
    emptyLabel: "No spending in this period.",
  });
  value.currency.unsupported = [{ code: "EUR", transactionIds: ["foreign"] }];
  expect(spendingCoverage(value).amountCents).toBeNull();
});
it("withholds missing chart days, preserving known zero and net-zero activity", () => {
  const bin = {
    future: false,
    coverage: "complete",
    netCents: 0,
    drillDown: { transactionIds: [] },
  } as unknown as FinanceSpendingDailyBin;
  expect(spendingBinAmount(bin)).toBe(0);
  expect(spendingBinAmount({ ...bin, future: true })).toBeNull();
  expect(spendingBinAmount({ ...bin, coverage: "unknown" })).toBeNull();
  bin.drillDown.transactionIds = ["refund"];
  expect(spendingBinAmount({ ...bin, coverage: "partial" })).toBe(0);
});
