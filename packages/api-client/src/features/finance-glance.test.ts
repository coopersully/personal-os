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
