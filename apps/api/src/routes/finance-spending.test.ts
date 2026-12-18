import type { AccessScope } from "@personal-os/domain";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { errorResponse } from "../errors.js";
import type { AppEnv } from "../types.js";
import { registerFinanceSpendingRoute } from "./finance-spending.js";

function setup() {
  const app = new Hono<AppEnv>();
  let scopes = new Set<AccessScope>(["finances:read"]);
  const readSpending = vi.fn(async () => ({ schemaVersion: 1 }));
  app.use("*", async (c, next) => {
    c.set("principal", { actorId: "owner", actorType: "user", userId: "owner", scopes });
    await next();
  });
  app.onError(errorResponse);
  registerFinanceSpendingRoute({ app, spending: { readSpending } as never });
  return {
    app,
    readSpending,
    deny: () => {
      scopes = new Set();
    },
  };
}
const url = "/v1/finances/spending?from=2026-03-07&through=2026-03-09&timezone=America%2FNew_York";
describe("Spending read route", () => {
  it("uses only authenticated owner, preserves all/no/uncategorized filters, never caches", async () => {
    const { app, readSpending } = setup();
    const response = await app.request(
      `${url}&userId=foreign&accountIdsSelection=none&categoryIdsSelection=selected&categoryIds=uncategorized`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(readSpending).toHaveBeenCalledWith(
      "owner",
      expect.objectContaining({
        scope: expect.objectContaining({ accountIds: [], categoryIds: [null] }),
      }),
    );
    await app.request(url);
    expect(readSpending).toHaveBeenLastCalledWith(
      "owner",
      expect.objectContaining({
        scope: expect.objectContaining({ accountIds: null, categoryIds: null }),
      }),
    );
  });
  it("denies missing read scope before loading any evidence", async () => {
    const { app, readSpending, deny } = setup();
    deny();
    expect((await app.request(url)).status).toBe(403);
    expect(readSpending).not.toHaveBeenCalled();
  });
  it("rejects malformed booleans, dates/timezones and selection modes", async () => {
    const { app, readSpending } = setup();
    for (const suffix of [
      "&includePending=yes",
      "&accountIdsSelection=oops",
      "&timezone=bad",
      "&through=2026-02-30",
    ]) {
      const requestUrl = new URL(url, "http://localhost");
      for (const [key, value] of new URLSearchParams(suffix.slice(1)))
        requestUrl.searchParams.set(key, value);
      expect((await app.request(requestUrl.pathname + requestUrl.search)).status).toBe(400);
    }
    expect(readSpending).not.toHaveBeenCalled();
  });
});

it("revalidates exact references for authenticated owner and rejects concurrent row changes", async () => {
  const { buildFinanceSpendingDashboard } = await import("../finance/spending-service.js");
  const timestamp = "2026-03-10T12:00:00.000Z";
  const query = {
    scope: {
      from: "2026-03-07",
      through: "2026-03-09",
      timezone: "America/New_York",
      accountIds: null,
      categoryIds: null,
      basis: "personal_cost" as const,
      includePending: true,
      subtractRefunds: true,
    },
    grouping: "categories" as const,
    includeUncategorized: true,
  };
  const dashboard = buildFinanceSpendingDashboard(
    {
      userId: "owner",
      asOf: timestamp,
      coverage: "unknown",
      accounts: [
        {
          id: "cash",
          userId: "owner",
          currencyCode: "USD",
          includeInPlanning: true,
          kind: "cash",
          ownershipType: "individual",
          ownershipShareBps: 10000,
        },
      ],
      transactions: [
        {
          id: "purchase",
          userId: "owner",
          accountId: "cash",
          amount: 123,
          category: null,
          categoryId: null,
          currencyCode: "USD",
          direction: "expense",
          providerDirection: null,
          pending: false,
          pendingTransactionId: null,
          providerTransactionId: null,
          reconciliationStatus: "not_applicable",
          transactionDate: "2026-03-08",
          transferGroupId: null,
        },
      ],
      allocations: [],
      relationships: [],
      matches: [],
      reimbursements: [],
    },
    query,
    {
      accounts: [{ id: "cash", label: "Cash" }],
      categories: [],
      buckets: [],
      transactions: [
        {
          id: "purchase",
          accountId: "cash",
          merchant: "Store",
          date: "2026-03-08",
          pending: false,
          updatedAt: timestamp,
        },
      ],
      source: { freshness: "unknown", lastSyncedAt: null, reasons: [] },
    },
  );
  const app = new Hono<AppEnv>();
  let scopes = new Set<AccessScope>(["finances:read"]);
  app.use("*", async (c, next) => {
    c.set("principal", { actorId: "owner", actorType: "user", userId: "owner", scopes });
    await next();
  });
  app.onError(errorResponse);
  const readSpending = vi.fn(async () => dashboard);
  const readTransaction = vi.fn(async () => [
    { id: "purchase", accountId: "cash", updatedAt: timestamp },
  ]);
  registerFinanceSpendingRoute({
    app,
    spending: { readSpending, withSnapshot: (fn: (tx: object) => unknown) => fn({}) } as never,
    readTransactions: readTransaction as never,
  });
  const filter = {
    query,
    referenceRevision: dashboard.referenceRevision,
    groupId: null,
    from: query.scope.from,
    through: query.scope.through,
  };
  const request = () =>
    app.request("/v1/finances/spending/transactions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ filter, limit: 1 }),
    });
  const result = await request();
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(await result.json()).toMatchObject({
    netCents: 123,
    totalTransactions: 1,
    contributions: [{ transactionId: "purchase", netCents: 123 }],
  });
  expect(readTransaction).toHaveBeenCalledWith("owner", ["purchase"], {});
  readTransaction.mockResolvedValueOnce([
    { id: "purchase", accountId: "cash", updatedAt: "2026-03-11T12:00:00.000Z" },
  ]);
  expect((await request()).status).toBe(409);
  scopes = new Set();
  expect((await request()).status).toBe(403);
  expect(readSpending).toHaveBeenCalledTimes(2);
});

describe("Spending route selections and availability", () => {
  it("forwards explicitly selected account and category IDs and parsed booleans", async () => {
    const { app, readSpending } = setup();
    const response = await app.request(
      `${url}&accountIdsSelection=selected&categoryIdsSelection=selected&categoryIds=groceries&categoryIds=uncategorized&includePending=false&subtractRefunds=true&includeUncategorized=false`,
    );
    expect(response.status).toBe(200);
    expect(readSpending).toHaveBeenCalledWith(
      "owner",
      expect.objectContaining({
        includeUncategorized: false,
        scope: expect.objectContaining({
          accountIds: [],
          categoryIds: ["groceries", null],
          includePending: false,
          subtractRefunds: true,
        }),
      }),
    );
  });

  it("reports Spending as unavailable when its read service is not registered", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", {
        actorId: "owner",
        actorType: "user",
        userId: "owner",
        scopes: new Set<AccessScope>(["finances:read"]),
      });
      await next();
    });
    app.onError(errorResponse);
    registerFinanceSpendingRoute({ app });
    const read = await app.request(url);
    expect(read.status).toBe(503);
    await expect(read.json()).resolves.toMatchObject({
      error: { code: "service_unavailable", message: "Spending is unavailable." },
    });
    const query = {
      scope: {
        from: "2026-03-07",
        through: "2026-03-09",
        timezone: "America/New_York",
        accountIds: null,
        categoryIds: null,
        basis: "personal_cost",
        includePending: true,
        subtractRefunds: true,
      },
      grouping: "categories",
      includeUncategorized: true,
    };
    const detail = await app.request("/v1/finances/spending/transactions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        filter: {
          query,
          referenceRevision: "a".repeat(64),
          groupId: null,
          from: "2026-03-07",
          through: "2026-03-09",
        },
      }),
    });
    expect(detail.status).toBe(503);
    await expect(detail.json()).resolves.toMatchObject({
      error: {
        code: "service_unavailable",
        message: "Spending transaction detail is unavailable.",
      },
    });
  });
});

it("requires a human with both scopes and keeps statement authority on the authenticated owner", async () => {
  const app = new Hono<AppEnv>();
  const scopes = new Set<AccessScope>(["finances:read"]);
  let asAgent = false;
  const manageStatement = vi.fn(async () => ({ statements: [], next: null, preview: null }));
  app.use("*", async (c, next) => {
    c.set("principal", {
      actorId: "caller",
      actorType: asAgent ? "agent" : "user",
      userId: "owner",
      scopes,
    });
    c.set("requestId", "statement-test");
    await next();
  });
  app.onError(errorResponse);
  registerFinanceSpendingRoute({ app, spending: { manageStatement } as never });
  const accountId = crypto.randomUUID();
  const call = (other: Record<string, unknown> = {}) =>
    app.request("/v1/finances/spending/statements?userId=someone-else", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "list", accountId, ...other }),
    });
  expect((await call()).status).toBe(403);
  scopes.add("finances:write");
  asAgent = true;
  expect((await call()).status).toBe(403);
  asAgent = false;
  scopes.delete("finances:read");
  expect((await call()).status).toBe(403);
  scopes.add("finances:read");
  expect((await call({ userId: "someone-else" })).status).toBe(400);
  expect((await call({ action: "confirm", allPostingsMatch: false })).status).toBe(400);
  expect(manageStatement).not.toHaveBeenCalled();
  const result = await call();
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(manageStatement).toHaveBeenCalledWith(
    "owner",
    { action: "list", accountId },
    "statement-test",
  );
});
