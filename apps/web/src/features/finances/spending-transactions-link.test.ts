// @vitest-environment jsdom
import { expect, it } from "vitest";
import { spendingTransactionsHref } from "./spending-transactions-link";

const defaults = { period: "week", weekStartsOn: "monday" } as const;
const today = "2026-12-05"; // A Saturday.

it.each([
  ["?mode=Transactions&period=month", "from=2026-12-01&to=2026-12-31"],
  ["?mode=Transactions&period=today", "from=2026-12-05&to=2026-12-05"],
  // The saved default period applies when none is written, as on the Spending screen.
  ["?mode=Transactions", "from=2026-11-30&to=2026-12-06"],
  ["?mode=Transactions&period=year", "from=2026-11-30&to=2026-12-06"],
  [
    "?mode=Transactions&period=custom&from=2026-10-02&through=2026-10-09",
    "from=2026-10-02&to=2026-10-09",
  ],
  ["?mode=Transactions&period=custom&from=bad", "from=2026-12-05&to=2026-12-05"],
])("opens %s on the ledger dates %s", (search, query) => {
  expect(spendingTransactionsHref(new URLSearchParams(search), defaults, today)).toBe(
    `/finances/transactions?${query}`,
  );
});

it("follows a Sunday week start", () => {
  expect(
    spendingTransactionsHref(
      new URLSearchParams("?period=week"),
      { period: "month", weekStartsOn: "sunday" },
      today,
    ),
  ).toBe("/finances/transactions?from=2026-11-29&to=2026-12-05");
});
