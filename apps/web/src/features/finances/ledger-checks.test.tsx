// @vitest-environment jsdom

import type { FinanceLedgerHealth } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { FinanceLedgerHealthDisclosure } from "./ledger-checks";

afterEach(cleanup);
const health: FinanceLedgerHealth = {
  asOf: "2026-12-18T12:00:00Z",
  balanceOnlyAccounts: 0,
  candidateTransfers: 0,
  missingProvenance: 0,
  pendingTransactions: 0,
  possibleDuplicates: 0,
  staleAccounts: 0,
  unresolvedReviews: 0,
  repairSuggestions: [],
};
const accounts = [{ id: "cash", name: "Checking", currencyCode: "USD" }];

it("makes a mismatch visible before disclosure and exposes its window and signed gap", () => {
  render(
    <FinanceLedgerHealthDisclosure
      accounts={accounts}
      health={{
        ...health,
        balanceReconciliation: [
          {
            state: "broken",
            accountId: "cash",
            from: "2026-12-01",
            through: "2026-12-16",
            gapCents: -10000,
          },
          { state: "unverifiable", accountId: "legacy", reason: "too_few_snapshots" },
        ],
        forecastAccuracy: { scored: 3, hits: 2, hitRate: 2 / 3, unmeasured: 1, pending: 4 },
      }}
    />,
  );
  expect(screen.getByText("Needs attention")).toBeVisible();
  expect(screen.queryByText("All checks clear")).not.toBeInTheDocument();
  const disclosure = screen.getByRole("button", { name: "Review ledger evidence" });
  expect(disclosure).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(disclosure);
  expect(disclosure).toHaveAttribute("aria-expanded", "true");
  const broken = screen.getByRole("article", { name: "Checking · Account cash: Balance mismatch" });
  expect(broken).toHaveTextContent("2026-12-01 through 2026-12-16");
  expect(broken).toHaveTextContent("-100.00 USD");
  expect(
    screen.getByRole("article", { name: "Account legacy: Insufficient settled history" }),
  ).toBeVisible();
  const forecast = screen.getByRole("region", { name: "Forecast accuracy" });
  expect(within(forecast).getByText("Hits").nextElementSibling).toHaveTextContent("2");
  expect(within(forecast).getByText("Misses").nextElementSibling).toHaveTextContent("1");
  expect(within(forecast).getByText("Unmeasured periods").nextElementSibling).toHaveTextContent(
    "1",
  );
  expect(within(forecast).getByText("Pending periods").nextElementSibling).toHaveTextContent("4");
});

it("explains missing optional fields from an older API instead of claiming checks clear", () => {
  render(<FinanceLedgerHealthDisclosure accounts={accounts} health={health} />);
  expect(screen.getByText("Balance evidence incomplete")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Review ledger evidence" }));
  expect(screen.getByText(/Balance reconciliation is unavailable/)).toBeVisible();
  expect(screen.getByText(/Forecast accuracy is unavailable/)).toBeVisible();
  expect(screen.queryByText("Hits")).not.toBeInTheDocument();
});

it("keeps zero measured accuracy distinct from no measured periods", () => {
  render(
    <FinanceLedgerHealthDisclosure
      accounts={accounts}
      health={{
        ...health,
        forecastAccuracy: { scored: 1, hits: 0, hitRate: 0, unmeasured: 0, pending: 0 },
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Review ledger evidence" }));
  expect(screen.getByText(/0% of 1 measured periods/)).toBeVisible();
  expect(screen.queryByText(/No measured periods yet/)).not.toBeInTheDocument();
});

it.each<{ name: string; forecastAccuracy: FinanceLedgerHealth["forecastAccuracy"] }>([
  { name: "missing score", forecastAccuracy: undefined },
  {
    name: "all measured forecasts missed",
    forecastAccuracy: { scored: 2, hits: 0, hitRate: 0, unmeasured: 0, pending: 0 },
  },
])("scopes reconciled evidence to assessed accounts with $name", ({ forecastAccuracy }) => {
  render(
    <FinanceLedgerHealthDisclosure
      accounts={[...accounts, { id: "manual", name: "Wallet", currencyCode: "USD" }]}
      health={{
        ...health,
        balanceReconciliation: [
          { state: "reconciled", accountId: "cash", from: "2026-12-01", through: "2026-12-16" },
        ],
        ...(forecastAccuracy ? { forecastAccuracy } : {}),
      }}
    />,
  );
  expect(screen.getByText("1 of 1 assessed account balances reconciled")).toBeVisible();
  expect(screen.queryByText("All checks clear")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Review ledger evidence" }));
  if (forecastAccuracy) expect(screen.getByText(/0% of 2 measured periods/)).toBeVisible();
  else expect(screen.getByText(/Forecast accuracy is unavailable/)).toBeVisible();
});

it("does not add stale and mismatched evidence into a duplicate attention count", () => {
  render(
    <FinanceLedgerHealthDisclosure
      accounts={accounts}
      health={{
        ...health,
        staleAccounts: 1,
        balanceReconciliation: [
          {
            state: "broken",
            accountId: "cash",
            from: "2026-12-01",
            through: "2026-12-16",
            gapCents: -10000,
          },
        ],
      }}
    />,
  );
  expect(screen.getByText("Needs attention")).toBeVisible();
  expect(screen.queryByText(/\d+ need attention/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Review ledger evidence" }));
  expect(screen.getByText("Stale connections")).toBeVisible();
  expect(
    screen.getByRole("article", { name: "Checking · Account cash: Balance mismatch" }),
  ).toBeVisible();
});
