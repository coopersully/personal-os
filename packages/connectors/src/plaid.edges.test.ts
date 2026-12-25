import { createPlaidConnector } from "./plaid.js";

const historyInput = {
  accessToken: "sensitive-history-token",
  itemId: "item-1",
  startDate: "2023-01-01",
  endDate: "2023-01-31",
  targets: [{ accountId: "account-1", transactionId: "target-1" }],
};
const initializedItem = {
  item: { item_id: "item-1", billed_products: ["transactions"] },
  status: { transactions: { last_successful_update: "2026-11-01T12:00:00Z" } },
};
function tx(id: string, amount = -12.5) {
  return {
    transaction_id: id,
    account_id: "account-1",
    amount,
    iso_currency_code: "USD",
    date: "2023-01-10",
  };
}
function page(transactions: unknown[], total = transactions.length) {
  return {
    item: { item_id: "item-1" },
    accounts: [{ account_id: "account-1" }],
    transactions,
    total_transactions: total,
  };
}
type Responder = (path: string) => Response | Promise<Response>;
function reader(respond: Responder) {
  const plaid = createPlaidConnector({
    clientId: "client",
    secret: "secret",
    environment: "sandbox",
    fetch: async (url) => respond(new URL(String(url)).pathname),
  });
  const read = plaid.readTransactionHistory;
  if (!read) throw new Error("Historical evidence reader is unavailable.");
  return read;
}

describe("bounded Plaid historical evidence failures", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the platform fetch when no transport is injected", async () => {
    const fetch = vi.fn(async (url: string) =>
      Response.json(
        new URL(url).pathname === "/item/get" ? initializedItem : page([tx("target-1")]),
      ),
    );
    vi.stubGlobal("fetch", fetch);
    const plaid = createPlaidConnector({ clientId: "c", secret: "s", environment: "sandbox" });
    const result = await plaid.readTransactionHistory?.(historyInput);
    expect(result?.coverage).toMatchObject({ state: "complete", reason: "exhausted" });
    expect(fetch).toHaveBeenCalledWith("https://sandbox.plaid.com/item/get", expect.anything());
  });

  it("reports a provider error for a rejected Plaid response", async () => {
    const result = await reader(() => new Response("{}", { status: 500 }))(historyInput);
    expect(result.coverage).toMatchObject({ state: "unavailable", reason: "provider_error" });
  });

  it("reports an invalid response for unparseable JSON", async () => {
    const result = await reader(() => new Response("{not json"))(historyInput);
    expect(result.coverage).toMatchObject({ state: "unavailable", reason: "invalid_response" });
  });

  it("reports an invalid response for a transactions page of the wrong shape", async () => {
    const result = await reader((path) =>
      Response.json(path === "/item/get" ? initializedItem : { transactions: "none" }),
    )(historyInput);
    expect(result.coverage).toMatchObject({ state: "unavailable", reason: "invalid_response" });
    expect(result.providerUpdatedAt).toBe("2026-11-01T12:00:00Z");
  });

  it("reports the caller's cancellation when it lands during the request", async () => {
    const controller = new AbortController();
    const result = await reader(() => {
      controller.abort();
      return Response.json(initializedItem);
    })({ ...historyInput, signal: controller.signal });
    expect(result.coverage).toMatchObject({ state: "unavailable", reason: "aborted" });
  });

  it("marks a conflict when Plaid changes the total between pages", async () => {
    const first = [tx("target-1"), ...Array.from({ length: 99 }, (_, i) => tx(`other-${i}`))];
    const pages = [page(first, 150), page([tx("later")], 151)];
    const result = await reader((path) =>
      Response.json(path === "/item/get" ? initializedItem : pages.shift()),
    )(historyInput);
    expect(result.coverage).toMatchObject({
      state: "conflict",
      reason: "changed_total",
      pages: 2,
      returnedTransactions: 100,
    });
    expect(result.entries[0]?.status).toBe("found");
  });

  it("marks a conflict for a duplicated untargeted transaction", async () => {
    const result = await reader((path) =>
      Response.json(
        path === "/item/get" ? initializedItem : page([tx("other"), tx("other"), tx("target-1")]),
      ),
    )(historyInput);
    expect(result.coverage).toMatchObject({ state: "conflict", reason: "duplicate_identity" });
    expect(result.entries[0]).toMatchObject({ status: "found", economicDirection: "inflow" });
  });
});

describe("Plaid hosted link edges", () => {
  function connector(response: unknown) {
    const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      Response.json(response),
    );
    return {
      fetch,
      plaid: createPlaidConnector({ clientId: "c", secret: "s", environment: "sandbox", fetch }),
    };
  }

  it("opens update mode for an existing item without requesting products or history", async () => {
    const { plaid, fetch } = connector({
      link_token: "update-link",
      hosted_link_url: "https://secure.plaid.com/hl/update",
      expiration: "2026-10-11T15:30:00Z",
    });
    await expect(
      plaid.createHostedLink?.({
        accessToken: "existing-item-token",
        clientName: "nohmi",
        countryCodes: ["US"],
        language: "en",
        linkCustomizationName: "default",
        products: ["transactions"],
        transactions: { daysRequested: 730 },
        userId: "fixture",
      } as never),
    ).resolves.toMatchObject({ linkToken: "update-link" });
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
    expect(body.access_token).toBe("existing-item-token");
    expect(body).not.toHaveProperty("products");
    expect(body).not.toHaveProperty("transactions");
  });

  it("keeps sparse consent receipts without inventing institutions or accounts", async () => {
    const { plaid } = connector({
      link_token: "private-link",
      link_sessions: [
        {},
        { results: {} },
        {
          results: {
            item_add_results: [
              { public_token: "bare-token" },
              { public_token: "unmasked-token", accounts: [{ name: "Savings", mask: null }] },
            ],
          },
        },
      ],
    });
    await expect(plaid.getHostedLinkResult?.("private-link")).resolves.toEqual({
      accountMetadata: {
        "bare-token": { institutionId: null, accounts: [] },
        "unmasked-token": { institutionId: null, accounts: [{ name: "Savings", mask: null }] },
      },
      institutions: {},
      publicTokens: ["bare-token", "unmasked-token"],
    });
  });

  it("reports data that changed between pages as a restart, not a rejected request", async () => {
    const plaid = createPlaidConnector({
      clientId: "c",
      environment: "sandbox",
      fetch: async () =>
        Response.json(
          {
            error_type: "TRANSACTIONS_ERROR",
            error_code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION",
            error_message: "raw provider message",
          },
          { status: 400 },
        ),
      secret: "s",
    });
    await expect(
      plaid.syncTransactions({ accessToken: "token", cursor: "page-one" }),
    ).rejects.toMatchObject({
      category: "temporary",
      code: "plaid_sync_mutated_during_pagination",
      disposition: "retry",
      message: "Plaid changed transactions while nohmi was reading them.",
    });
  });

  it.each(["ITEM_LOCKED", "NO_ACCOUNTS", "USER_SETUP_REQUIRED", "INVALID_CREDENTIALS"])(
    "asks the person to reconnect when the bank refuses with %s",
    async (errorCode) => {
      const plaid = createPlaidConnector({
        clientId: "c",
        environment: "sandbox",
        fetch: async () =>
          Response.json(
            {
              error_type: "ITEM_ERROR",
              error_code: errorCode,
              error_message: "raw provider message",
            },
            { status: 400 },
          ),
        secret: "s",
      });
      await expect(
        plaid.syncTransactions({ accessToken: "token", cursor: "cursor" }),
      ).rejects.toMatchObject({
        category: "authorization",
        code: "plaid_authorization_failed",
        disposition: "reconnect",
        message: "Plaid authorization is no longer valid.",
      });
    },
  );
});
