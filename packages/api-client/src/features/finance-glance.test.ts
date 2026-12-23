import type { FinanceGlance } from "@personal-os/domain";
import { createFinanceApi, type FinanceRequest } from "./finances.js";

const glance: FinanceGlance = {
  state: "cant_tell",
  headline: "Can’t tell yet",
  reason: "Chase needs you to sign in again",
  reasonCode: "reconnect_needed",
  currencyCode: "USD",
  leftToSpend: null,
  categories: [],
  nextBill: null,
  openQuestions: 2,
  goal: null,
  computedAt: "2026-12-07T16:00:00.000Z",
  lastVerdictChange: { from: "okay", to: "cant_tell", changedAt: "2026-12-07T16:00:00.000Z" },
};

it("reads and validates the Finances glance", async () => {
  const request = vi.fn().mockResolvedValueOnce({ glance });
  const api = createFinanceApi(request as unknown as FinanceRequest);
  await expect(api.getFinanceGlance()).resolves.toEqual(glance);
  expect(request).toHaveBeenCalledWith("/v1/finances/glance");
  request.mockResolvedValueOnce({ glance: { ...glance, state: "fine" } });
  await expect(api.getFinanceGlance()).rejects.toThrow();
});

it("passes balance reconciliation and forecast accuracy through, tolerating new reasons", async () => {
  const health = {
    asOf: "2026-12-07T16:00:00.000Z",
    balanceReconciliation: [
      {
        state: "broken",
        accountId: "a",
        from: "2026-12-01",
        through: "2026-12-05",
        gapCents: -10_000,
      },
      { state: "unverifiable", accountId: "b", reason: "a_reason_added_later" },
    ],
    forecastAccuracy: { scored: 1, hits: 1, hitRate: 1, unmeasured: 0, pending: 2 },
    repairSuggestions: [
      { accountId: "a", name: "Checking", reason: "balance_mismatch", message: "m" },
    ],
  };
  const forecast = {
    safeToSpend: null,
    unavailableReason: "balance_review",
    unreconciledAccounts: ["Checking"],
  };
  const request = vi
    .fn()
    .mockResolvedValueOnce({ health })
    .mockResolvedValueOnce({ forecast })
    .mockResolvedValueOnce({
      glance: {
        ...glance,
        reason: "Checking’s balance changed by more than its transactions explain",
        reasonCode: "balance_review",
      },
    });
  const api = createFinanceApi(request as unknown as FinanceRequest);
  await expect(api.getFinanceLedgerHealth()).resolves.toEqual(health);
  await expect(api.getFinanceForecast()).resolves.toEqual(forecast);
  await expect(api.getFinanceGlance()).resolves.toMatchObject({ reasonCode: "balance_review" });
});

it("reads the next yes-or-no question", async () => {
  const request = vi.fn().mockResolvedValueOnce({ question: null, openQuestions: 1 });
  const api = createFinanceApi(request as unknown as FinanceRequest);
  await expect(api.getFinanceNeedsYou()).resolves.toEqual({ question: null, openQuestions: 1 });
  expect(request).toHaveBeenCalledWith("/v1/finances/glance/needs-you");
});
