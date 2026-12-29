import { expect, it, vi } from "vitest";
import { createFinanceMonthsApi } from "./finance-months.js";

it("reads the months and refuses a malformed answer", async () => {
  const months = {
    asOf: "2026-12-22",
    timezone: "America/New_York",
    currencyCode: "USD",
    history: { from: null, loading: false },
    months: [],
    average: null,
    notes: [],
  };
  const request = vi.fn(async () => ({ months }));
  await expect(createFinanceMonthsApi(request as never).getFinanceMonths()).resolves.toEqual(
    months,
  );
  expect(request).toHaveBeenCalledWith("/v1/finances/months");
  const broken = createFinanceMonthsApi((async () => ({
    months: { ...months, asOf: 1 },
  })) as never);
  await expect(broken.getFinanceMonths()).rejects.toThrow();
});
