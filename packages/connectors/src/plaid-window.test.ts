import { describe, expect, it } from "vitest";
import { ConnectorError, createPlaidConnector } from "./index.js";

const input = {
  accessToken: "sensitive-window-token",
  itemId: "item-1",
  accountId: "account-1",
  startDate: "2026-01-01",
  endDate: "2026-01-14",
};
const item = {
  item: { item_id: "item-1", billed_products: ["transactions"] },
  status: { transactions: { last_successful_update: "2026-11-01T12:00:00Z" } },
};
function tx(id: string, overrides: Record<string, unknown> = {}) {
  return {
    transaction_id: id,
    account_id: "account-1",
    amount: 12.5,
    iso_currency_code: "USD",
    date: "2026-01-05",
    merchant_name: "Corner Store",
    name: "CORNER STORE 123",
    pending: false,
    pending_transaction_id: null,
    personal_finance_category: { primary: "FOOD_AND_DRINK", detailed: null },
    ...overrides,
  };
}
function page(transactions: unknown[], total = transactions.length, overrides = {}) {
  return {
    item: { item_id: "item-1" },
    accounts: [{ account_id: "account-1" }],
    transactions,
    total_transactions: total,
    ...overrides,
  };
}
function connector(pages: unknown[], metadata: unknown = item, status = 200) {
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  const value = createPlaidConnector({
    clientId: "client",
    secret: "secret",
    environment: "sandbox",
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname;
      requests.push({ path, body: JSON.parse(String(init?.body)) });
      return Response.json(path === "/item/get" ? metadata : pages.shift(), { status });
    },
  });
  const read = value.readTransactionWindow;
  if (!read) throw new Error("window reader unavailable");
  return { read, requests };
}

describe("bounded Plaid transaction window", () => {
  it("enumerates one account's window in small pages and maps every transaction", async () => {
    const first = Array.from({ length: 25 }, (_, i) => tx(`t-${i}`));
    const { read, requests } = connector([page(first, 26), page([tx("t-25")], 26)]);
    const result = await read(input);
    expect(requests.map((r) => r.path)).toEqual([
      "/item/get",
      "/transactions/get",
      "/transactions/get",
    ]);
    expect(requests[1]?.body).toMatchObject({
      start_date: "2026-01-01",
      end_date: "2026-01-14",
      options: { account_ids: ["account-1"], count: 25, offset: 0 },
    });
    expect(requests[2]?.body.options).toMatchObject({ offset: 25 });
    expect(result.coverage).toMatchObject({ state: "complete", reason: "exhausted", pages: 2 });
    expect(result.providerUpdatedAt).toBe("2026-11-01T12:00:00Z");
    expect(result.transactions).toHaveLength(26);
    expect(result.transactions[0]).toEqual({
      accountId: "account-1",
      amount: 12.5,
      currencyCode: "USD",
      date: "2026-01-05",
      merchantName: "Corner Store",
      name: "CORNER STORE 123",
      pending: false,
      pendingTransactionId: null,
      personalFinanceCategory: { confidenceLevel: null, detailed: null, primary: "FOOD_AND_DRINK" },
      transactionId: "t-0",
    });
    expect(JSON.stringify(result)).not.toContain("sensitive-window-token");
  });

  it("rejects an invalid request without calling the provider", async () => {
    const { read, requests } = connector([]);
    await expect(read({ ...input, endDate: "2025-12-01" })).rejects.toBeInstanceOf(ConnectorError);
    await expect(read({ ...input, endDate: "2027-06-01" })).rejects.toBeInstanceOf(ConnectorError);
    expect(requests).toHaveLength(0);
  });

  it.each([
    { item: { item_id: "other", billed_products: ["transactions"] } },
    { item: { item_id: "item-1", billed_products: [] } },
  ])("stops before listing when Transactions is not initialized for the Item", async (metadata) => {
    const { read, requests } = connector([], { ...item, ...metadata });
    const result = await read(input);
    expect(requests.map((r) => r.path)).toEqual(["/item/get"]);
    expect(result.coverage).toMatchObject({ state: "unavailable", reason: "not_initialized" });
  });

  it("reports page-limit coverage as partial so the caller splits the window", async () => {
    const pages = Array.from({ length: 16 }, (_, p) =>
      page(
        Array.from({ length: 25 }, (_, i) => tx(`p${p}-${i}`)),
        1_000,
      ),
    );
    const result = await connector(pages).read(input);
    expect(result.coverage).toMatchObject({ state: "partial", reason: "page_limit", pages: 16 });
    expect(result.transactions).toHaveLength(400);
  });

  it.each([
    [
      "changed_total",
      [
        page(
          Array.from({ length: 25 }, (_, i) => tx(`a${i}`)),
          30,
        ),
        page([tx("b")], 31),
      ],
    ],
    ["inconsistent_page", [page([tx("a")], 3)]],
    ["duplicate_identity", [page([tx("a"), tx("a")], 2)]],
  ])("labels %s as conflicting coverage", async (reason, pages) => {
    const result = await connector(pages).read(input);
    expect(result.coverage).toMatchObject({ state: "conflict", reason });
  });

  it.each([
    page([tx("a", { account_id: "account-2" })]),
    page([tx("a", { date: "2025-12-31" })]),
    page([tx("a")], 1, { item: { item_id: "other" } }),
    page([tx("a")], 1, { accounts: [{ account_id: "account-2" }] }),
  ])(
    "discards every observation when the provider identity or window mismatches",
    async (value) => {
      const result = await connector([value]).read(input);
      expect(result.coverage).toMatchObject({ state: "unavailable", reason: "identity_mismatch" });
      expect(result.transactions).toEqual([]);
    },
  );

  it("keeps earlier observations as partial when a later page fails", async () => {
    const first = Array.from({ length: 25 }, (_, i) => tx(`t-${i}`));
    const result = await connector([page(first, 30), { malformed: true }]).read(input);
    expect(result.coverage).toMatchObject({ state: "partial", reason: "invalid_response" });
    expect(result.transactions).toHaveLength(25);
  });

  it("reports a provider HTTP failure as unavailable", async () => {
    const result = await connector([], item, 500).read(input);
    expect(result.coverage).toMatchObject({ state: "unavailable", reason: "provider_error" });
  });

  it("honors caller cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await connector([]).read({ ...input, signal: controller.signal });
    expect(result.coverage).toMatchObject({ state: "unavailable", reason: "aborted" });
  });

  it.each([
    ["ITEM_LOGIN_REQUIRED", "reconnect_required"],
    ["INSTITUTION_DOWN", "provider_error"],
    [undefined, "provider_error"],
  ])("maps an Item error %s to %s instead of 'not ready'", async (code, reason) => {
    const metadata = { ...item, item: { ...item.item, error: code ? { error_code: code } : "x" } };
    const { read, requests } = connector([], metadata);
    const result = await read(input);
    expect(requests.map((r) => r.path)).toEqual(["/item/get"]);
    expect(result.coverage).toMatchObject({ state: "unavailable", reason });
  });

  it("skips /item/get when the caller already checked the Item this pass", async () => {
    const { read, requests } = connector([page([tx("a")])]);
    const result = await read({ ...input, preflight: false });
    expect(requests.map((r) => r.path)).toEqual(["/transactions/get"]);
    expect(result).toMatchObject({ providerUpdatedAt: null, coverage: { state: "complete" } });
  });

  it("stops at the caller's page budget and reports the window as partial", async () => {
    const pages = Array.from({ length: 4 }, (_, p) =>
      page(
        Array.from({ length: 25 }, (_, i) => tx(`p${p}-${i}`)),
        1_000,
      ),
    );
    const { read, requests } = connector(pages);
    const result = await read({ ...input, maxPages: 2 });
    expect(requests.filter((r) => r.path === "/transactions/get")).toHaveLength(2);
    expect(result.coverage).toMatchObject({ state: "partial", reason: "page_limit", pages: 2 });
    await expect(read({ ...input, maxPages: 17 })).rejects.toBeInstanceOf(ConnectorError);
  });

  function scripted(responses: Response[]) {
    const paths: string[] = [];
    const value = createPlaidConnector({
      clientId: "client",
      secret: "secret",
      environment: "sandbox",
      fetch: async (url) => {
        paths.push(new URL(String(url)).pathname);
        const next = responses.shift();
        if (!next) throw new Error("unexpected request");
        return next;
      },
    });
    return { paths, read: (extra = {}) => value.readTransactionWindow?.({ ...input, ...extra }) };
  }

  it("labels a Plaid rate limit as rate_limited and drops a half-read window", async () => {
    const first = Array.from({ length: 25 }, (_, i) => tx(`t-${i}`));
    const { read } = scripted([
      Response.json(item),
      Response.json(page(first, 40)),
      Response.json(
        { error_type: "RATE_LIMIT_EXCEEDED", error_code: "RATE_LIMIT_EXCEEDED" },
        { status: 429 },
      ),
    ]);
    const result = await read();
    expect(result?.coverage).toMatchObject({ state: "unavailable", reason: "rate_limited" });
    expect(result?.transactions).toEqual([]);
  });

  it("labels an ITEM_LOGIN_REQUIRED listing failure as reconnect_required", async () => {
    const { read } = scripted([
      Response.json(
        { error_type: "ITEM_ERROR", error_code: "ITEM_LOGIN_REQUIRED" },
        { status: 400 },
      ),
    ]);
    const result = await read({ preflight: false });
    expect(result?.coverage).toMatchObject({ state: "unavailable", reason: "reconnect_required" });
  });

  it("keeps other rejected listing requests as provider errors", async () => {
    const { read } = scripted([Response.json({ error_code: "INVALID_FIELD" }, { status: 400 })]);
    const result = await read({ preflight: false });
    expect(result?.coverage).toMatchObject({ state: "unavailable", reason: "provider_error" });
  });

  it("treats a thrown transport error as a provider error", async () => {
    const value = createPlaidConnector({
      clientId: "client",
      secret: "secret",
      environment: "sandbox",
      fetch: async () => {
        throw new Error("socket closed");
      },
    });
    const result = await value.readTransactionWindow?.(input);
    expect(result?.coverage).toMatchObject({ state: "unavailable", reason: "provider_error" });
  });
});
