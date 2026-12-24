import { expect, it, vi } from "vitest";
import { createFinanceBalanceHistoryApi } from "./finance-balance-history.js";

it("reads the reported balances and refuses a malformed answer", async () => {
  const balanceHistory = {
    asOf: "2026-12-22",
    points: [
      {
        accountId: "11111111-1111-4111-8111-111111111111",
        date: "2026-12-18",
        balanceCents: 910_000,
        currencyCode: "USD",
      },
    ],
  };
  const request = vi.fn(async () => ({ balanceHistory }));
  await expect(
    createFinanceBalanceHistoryApi(request as never).getFinanceBalanceHistory(),
  ).resolves.toEqual(balanceHistory);
  expect(request).toHaveBeenCalledWith("/v1/finances/balance-history");
  const broken = createFinanceBalanceHistoryApi((async () => ({})) as never);
  await expect(broken.getFinanceBalanceHistory()).rejects.toThrow();
});
