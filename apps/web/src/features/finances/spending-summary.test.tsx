// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { FinanceSpendingDashboard } from "@personal-os/domain";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { SpendingSummaryBreakdown, spendingSummaryBudget } from "./spending-summary";

afterEach(cleanup);

function dashboard(
  bins: Array<{ date: string; netCents: number; future?: boolean }>,
  overrides: Partial<FinanceSpendingDashboard> = {},
) {
  return {
    snapshot: {
      scope: {
        from: "2026-03-01",
        through: "2026-03-03",
        timezone: "UTC",
        includePending: false,
        basis: "personal_cost",
      },
      coverage: "complete",
      netCents: bins.reduce((sum, bin) => sum + bin.netCents, 0),
      contributions: [],
      bins: bins.map((bin) => ({ future: false, coverage: "complete", ...bin })),
    },
    groups: [],
    accounts: [],
    currency: { supported: "USD", unsupported: [] },
    source: { freshness: "current", lastSyncedAt: null, reasons: [] },
    ...overrides,
  } as unknown as FinanceSpendingDashboard;
}

it("draws net refunds below a midpoint and marks future days", () => {
  render(
    <SpendingSummaryBreakdown
      result={dashboard([
        { date: "2026-03-01", netCents: 4000 },
        { date: "2026-03-02", netCents: -1000 },
        { date: "2026-03-03", netCents: 0, future: true },
      ])}
    />,
  );
  expect(
    screen.getByRole("img", {
      name: "Daily net spending: purchases above the midpoint, net refunds and adjustments below",
    }),
  ).toBeVisible();
  expect(screen.getByTitle(/Mar 3, 2026: Unavailable · Future date/)).toBeInTheDocument();
  const refund = screen.getByTitle(/Mar 2, 2026: -\$10\.00$/).firstElementChild as HTMLElement;
  expect(refund).toHaveClass("top-1/2");
  expect(refund.style.height).toBe("12.5%");
  const purchase = screen.getByTitle(/Mar 1, 2026: \$40\.00$/).firstElementChild as HTMLElement;
  expect(purchase).toHaveClass("bottom-1/2");
  expect(purchase.style.height).toBe("50%");
  expect(screen.getByText(/^Verified coverage\./)).toHaveTextContent("Posted transactions only.");
});

it("draws purchases from the baseline when there are no refunds", () => {
  render(<SpendingSummaryBreakdown result={dashboard([{ date: "2026-03-01", netCents: 2000 }])} />);
  expect(
    screen.getByRole("img", { name: "Daily recorded spending in the selected range" }),
  ).toBeVisible();
  const bar = screen.getByTitle(/Mar 1, 2026: \$20\.00$/).firstElementChild as HTMLElement;
  expect(bar).toHaveClass("bottom-0");
  expect(bar.style.height).toBe("100%");
});

it("counts unbudgeted groups as zero limit while keeping their usage", () => {
  const result = dashboard([], {
    groups: [{ id: "food" }, { id: "fun" }] as FinanceSpendingDashboard["groups"],
    monthlyBudget: {
      state: "qualified",
      period: { from: "2026-03-01", through: "2026-03-31", timezone: "UTC" },
      groups: [
        { groupId: "food", budgetCents: 10000, usedCents: 2500, overspent: false },
        { groupId: "fun", budgetCents: null, usedCents: 700, overspent: false },
        { groupId: "child", budgetCents: 500, usedCents: 100, overspent: false },
      ],
    } as unknown as FinanceSpendingDashboard["monthlyBudget"],
  });
  expect(spendingSummaryBudget(result)).toMatchObject({ limit: 10000, used: 3200 });
  expect(spendingSummaryBudget(result)?.rows).toHaveLength(2);
});
