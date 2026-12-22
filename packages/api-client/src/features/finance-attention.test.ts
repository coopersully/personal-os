import { createApiClient } from "../client.js";

const id = "11111111-1111-4111-8111-111111111111";
describe("Finance attention client", () => {
  it("carries exact policy and refresh references through authenticated requests", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => Response.json({ complete: true }));
    const api = createApiClient({ baseUrl: "https://example.test", token: "fixture", fetch });
    await api.getFinanceAttention();
    await api.getFinanceBudgetStart();
    await api.getFinanceOpeningPosition("2026-11");
    await api.getFinanceBudgetStartPreview("id/ ?");
    const preview = { firstMonth: "2026-11", expectedPolicyRevision: 0, idempotencyKey: "start" };
    await api.previewFinanceBudgetStart(preview);
    const refresh = {
      sourceRefs: [{ accountId: id, expectedAccountRevision: "1" }],
      period: "2026-11",
      idempotencyKey: "refresh",
    };
    await api.prepareFinanceEvidenceRefresh(refresh);
    await api.getFinanceEvidenceRefresh("id/ ?");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://example.test/v1/finances/attention",
      "https://example.test/v1/finances/budget-start",
      "https://example.test/v1/finances/opening-position?month=2026-11",
      "https://example.test/v1/finances/budget-start/previews/id%2F%20%3F",
      "https://example.test/v1/finances/budget-start/previews",
      "https://example.test/v1/finances/evidence-refresh",
      "https://example.test/v1/finances/evidence-refresh/id%2F%20%3F",
    ]);
    expect(JSON.parse(String(fetch.mock.calls[4]?.[1]?.body))).toEqual(preview);
    expect(JSON.parse(String(fetch.mock.calls[5]?.[1]?.body))).toEqual(refresh);
    for (const [, init] of fetch.mock.calls)
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fixture");
  });
  it("declines a starting-month preview by encoded identity", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => Response.json({ kind: "budget_start_preview" }));
    const api = createApiClient({ baseUrl: "https://example.test", token: "fixture", fetch });
    await api.declineFinanceBudgetStartPreview("id/ ?");
    expect(fetch.mock.calls[0]?.[0]).toBe(
      "https://example.test/v1/finances/budget-start/previews/id%2F%20%3F/decline",
    );
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: "POST", body: "{}" });
  });
  it("records and undoes stated decisions through their own paths", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => Response.json({ recorded: [] }));
    const api = createApiClient({ baseUrl: "https://example.test", token: "fixture", fetch });
    const input = {
      decisions: [
        {
          effectId: id,
          transactionId: id,
          expectedTransactionUpdatedAt: "2026-12-01T00:00:00.000Z",
          categoryId: id,
          statement: "Joe's Pizza is Dining.",
          statedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    };
    await api.recordFinanceStatedDecisions(input);
    await api.undoFinanceStatedDecision("id/ ?", {
      expectedTransactionUpdatedAt: "2026-12-02T00:00:00.000Z",
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://example.test/v1/finances/stated-decisions",
      "https://example.test/v1/finances/stated-decisions/id%2F%20%3F/undo",
    ]);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual(input);
    expect(fetch.mock.calls[1]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ expectedTransactionUpdatedAt: "2026-12-02T00:00:00.000Z" }),
    });
  });
  it("reads and sets owner-only person facts", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => Response.json({ facts: [], missing: [], inferred: [] }));
    const api = createApiClient({ baseUrl: "https://example.test", token: "fixture", fetch });
    const input = {
      facts: [
        {
          fact: "commitments" as const,
          expectedRevision: null,
          amountCents: 10_000,
          basis: "Rent.",
        },
      ],
    };
    await api.getFinancePersonFacts();
    await api.setFinancePersonFacts(input);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://example.test/v1/finances/person-facts",
      "https://example.test/v1/finances/person-facts",
    ]);
    expect(fetch.mock.calls[1]?.[1]).toMatchObject({ method: "PUT", body: JSON.stringify(input) });
  });
  it("reads and records a month close", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => Response.json({ affected: [] }));
    const api = createApiClient({ baseUrl: "https://example.test", token: "fixture", fetch });
    const input = {
      month: "2026-12",
      operation: "close" as const,
      accountIds: ["11111111-1111-4111-8111-111111111111"],
      entitlementRevision: 1,
      expectedRevision: 0,
      idempotencyKey: "close-december",
    };
    await api.getFinanceMonthClose();
    await api.getFinanceMonthClose("2026-12");
    await api.recordFinanceMonthClose(input);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://example.test/v1/finances/budget/close",
      "https://example.test/v1/finances/budget/close?month=2026-12",
      "https://example.test/v1/finances/budget/close",
    ]);
    expect(fetch.mock.calls[2]?.[1]).toMatchObject({ method: "POST", body: JSON.stringify(input) });
  });
});
