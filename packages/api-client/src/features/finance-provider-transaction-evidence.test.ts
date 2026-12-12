import { describe, expect, it, vi } from "vitest";
import { createFinanceApi, type FinanceRequest } from "./finances.js";

const id = "11111111-1111-4111-8111-111111111111";
describe("historical evidence typed client", () => {
  it("sends only bounded native targets and validates a safe response", async () => {
    const response = {
      observedAt: "2026-11-05T12:00:00.000Z",
      providerUpdatedAt: null,
      snapshotConsistency: "not_atomic",
      coverage: "unavailable",
      reason: "not_initialized",
      entries: [],
    };
    const request = vi.fn(async () => response) as unknown as FinanceRequest;
    await expect(
      createFinanceApi(request).readFinanceProviderTransactionEvidence({ transactionIds: [id] }),
    ).resolves.toEqual(response);
    expect(request).toHaveBeenCalledWith("/v1/finances/provider-transaction-evidence", {
      method: "POST",
      body: JSON.stringify({ transactionIds: [id] }),
    });
  });
  it("rejects provider/caller authority before transport", async () => {
    const request = vi.fn() as unknown as FinanceRequest;
    await expect(
      createFinanceApi(request).readFinanceProviderTransactionEvidence({
        transactionIds: ["remote"],
      }),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});

describe("typed source fact admission", () => {
  it("sends the strict native selection and rejects incomplete or secret-bearing receipt output", async () => {
    const receipt = {
      sourceHash: `sha256:${"a".repeat(64)}`,
      observedAt: "2026-11-06T10:00:00.000Z",
      providerUpdatedAt: null,
      snapshotConsistency: "not_atomic",
      entries: [
        {
          transactionId: id,
          accountId: id,
          changed: true,
          source: { amount: -1, currencyCode: "USD", date: "2026-07-19" },
          before: { currencyCode: null, providerDirection: null, transactionRevision: "1" },
          after: { currencyCode: "USD", providerDirection: "income", transactionRevision: "2" },
        },
      ],
    };
    const send = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValue({ status: "applied", result: receipt });
    const api = createFinanceApi(send as unknown as FinanceRequest);
    const input = {
      idempotencyKey: "exact-source",
      targets: [
        { transactionId: id, expectedTransactionRevision: "1", expectedAccountRevision: "2" },
      ],
    };
    await expect(api.admitFinanceProviderSourceFacts(input)).resolves.toEqual(receipt);
    expect(send).toHaveBeenCalledExactlyOnceWith(
      "/v1/finances/provider-transaction-evidence/admit",
      { method: "POST", body: JSON.stringify(input) },
    );
    send.mockResolvedValueOnce({
      status: "applied",
      result: { ...receipt, providerItemId: "private" },
    });
    await expect(api.admitFinanceProviderSourceFacts(input)).rejects.toThrow();
    send.mockResolvedValueOnce({ status: "applied", result: { entries: [] } });
    await expect(api.admitFinanceProviderSourceFacts(input)).rejects.toThrow();
    send.mockClear();
    await expect(api.admitFinanceProviderSourceFacts({ ...input, targets: [] })).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
});
