import { createFinanceApi, type FinanceRequest } from "./finances.js";

it("posts one sync request and validates the per-Item outcome", async () => {
  const result = { alreadyDue: 0, fresh: 1, inFlight: 0, requested: 2, unavailable: 0 };
  const request = vi.fn(async () => ({ result })) as unknown as FinanceRequest;
  await expect(createFinanceApi(request).requestFinanceSync()).resolves.toEqual(result);
  expect(request).toHaveBeenCalledWith("/v1/finances/sync-requests", { method: "POST" });
});

it("rejects a response that is not a sync outcome", async () => {
  const request = vi.fn(async () => ({ result: { requested: "2" } })) as unknown as FinanceRequest;
  await expect(createFinanceApi(request).requestFinanceSync()).rejects.toThrow();
});
