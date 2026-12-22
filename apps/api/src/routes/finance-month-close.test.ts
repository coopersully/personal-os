import type { AccessScope } from "@personal-os/domain";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { errorResponse } from "../errors.js";
import type { AppEnv } from "../types.js";
import { registerFinanceMonthCloseRoutes } from "./finance-month-close.js";

const url = "/v1/finances/budget/close";
const accountId = "11111111-1111-4111-8111-111111111111";
const input = {
  month: "2026-12",
  operation: "close",
  accountIds: [accountId],
  entitlementRevision: 1,
  expectedRevision: 0,
  idempotencyKey: "close-december",
};

function setup(scopes: AccessScope[]) {
  const app = new Hono<AppEnv>();
  const service = {
    status: vi.fn(async () => ({ state: "ready" })),
    record: vi.fn(async () => ({ affected: [] })),
  };
  app.use("*", async (c, next) => {
    c.set("requestId", "request");
    c.set("principal", {
      actorId: "owner",
      actorType: "user",
      userId: "owner",
      scopes: new Set(scopes),
    });
    await next();
  });
  app.onError(errorResponse);
  const db = {
    query: { executionPolicySettings: { findFirst: async () => ({ reviewBypassEnabled: false }) } },
  };
  registerFinanceMonthCloseRoutes({ app, db: db as never, service: service as never });
  const post = (body: unknown) =>
    app.request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { app, service, post };
}

describe("month close routes", () => {
  it("reads the signed-in owner's month, never cached", async () => {
    const { app, service } = setup(["finances:read"]);
    const response = await app.request(`${url}?month=2026-12`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(service.status).toHaveBeenCalledWith("owner", "2026-12");
    await app.request(url);
    expect(service.status).toHaveBeenLastCalledWith("owner", undefined);
    expect((await app.request(`${url}?month=2026-13`)).status).toBe(400);
    expect((await app.request(`${url}?userId=other`)).status).toBe(400);
  });

  it("closes only with write access and a consistent selection", async () => {
    const readOnly = setup(["finances:read"]);
    expect((await readOnly.post(input)).status).toBe(403);
    expect(readOnly.service.record).not.toHaveBeenCalled();
    const { service, post } = setup(["finances:read", "finances:write"]);
    expect((await post(input)).status).toBe(200);
    expect(service.record).toHaveBeenCalledWith(
      { ...input, startFresh: false },
      expect.objectContaining({ userId: "owner", actorType: "user", requestId: "request" }),
    );
    for (const invalid of [
      { ...input, operation: "reopen" },
      { ...input, expectedRevision: 2 },
      { ...input, accountIds: [] },
      { ...input, userId: "other" },
    ])
      expect((await post(invalid)).status).toBe(400);
    expect(service.record).toHaveBeenCalledTimes(1);
  });

  it("needs read access for either route", async () => {
    const { app, service } = setup([]);
    expect((await app.request(url)).status).toBe(403);
    expect(service.status).not.toHaveBeenCalled();
  });
});
