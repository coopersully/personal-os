import type { AccessScope } from "@personal-os/domain";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { AppEnv, Principal } from "../types.js";
import { registerFinanceRepairRoutes } from "./finance-repair.js";

const owner = "11111111-1111-4111-8111-111111111111";
const accountId = "22222222-2222-4222-8222-222222222222";
const repairId = "33333333-3333-4333-8333-333333333333";

function fixture(
  scopes: AccessScope[] = ["finances:read", "finances:write", "finances:execute"],
  withDiagnostics = true,
) {
  const app = new Hono<AppEnv>();
  const principal: Principal = {
    userId: owner,
    actorId: owner,
    actorType: "user",
    scopes: new Set(scopes),
  };
  const repair = { id: repairId, accountId, status: "queued" };
  const repairs = {
    requestRepair: vi.fn().mockResolvedValue(repair),
    getLatestRepair: vi.fn().mockResolvedValue(null),
    getRepair: vi.fn().mockResolvedValue(repair),
    applyRepair: vi.fn().mockResolvedValue({ ...repair, status: "applied" }),
  };
  const diagnostics = {
    explainUpkeep: vi.fn().mockResolvedValue({ state: "clear" }),
    leftoverAccounts: vi.fn().mockResolvedValue({ accounts: [] }),
    missingSourceFacts: vi.fn().mockResolvedValue({ total: 0 }),
    staleBalances: vi.fn().mockResolvedValue({ accounts: [] }),
    connectionHealth: vi.fn().mockResolvedValue({ connections: [] }),
  };
  const financeContext = vi.fn().mockResolvedValue({ userId: owner });
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    c.set("requestId", "repair-route");
    await next();
  });
  app.onError(errorResponse);
  registerFinanceRepairRoutes({
    app,
    db: undefined,
    diagnostics: withDiagnostics ? (diagnostics as never) : undefined,
    financeContext,
    repairs: repairs as never,
  });
  return { app, diagnostics, financeContext, repairs };
}
const post = (body: unknown) => ({
  method: "POST",
  body: JSON.stringify(body),
  headers: { "content-type": "application/json" },
});

it("accepts a repair request as background work and applies with the preview revision", async () => {
  const f = fixture();
  const requested = await f.app.request(`/v1/finances/accounts/${accountId}/repair`, post({}));
  expect(requested.status).toBe(202);
  expect(f.repairs.requestRepair).toHaveBeenCalledWith(
    accountId,
    { months: 12 },
    { userId: owner },
  );
  expect(await (await f.app.request(`/v1/finances/accounts/${accountId}/repair`)).json()).toEqual({
    repair: null,
  });
  expect(f.repairs.getLatestRepair).toHaveBeenCalledWith(owner, accountId);
  const read = await f.app.request(`/v1/finances/repairs/${repairId}`);
  expect(read.status).toBe(200);
  const input = { revision: "c".repeat(64), idempotencyKey: "apply" };
  const applied = await f.app.request(`/v1/finances/repairs/${repairId}/apply`, post(input));
  expect(await applied.json()).toMatchObject({ repair: { status: "applied" } });
  expect(f.repairs.applyRepair).toHaveBeenCalledWith(repairId, input, { userId: owner });
  expect(
    (await f.app.request(`/v1/finances/accounts/${accountId}/repair`, post({ months: 99 }))).status,
  ).toBe(400);
  expect((await f.app.request("/v1/finances/repairs/not-an-id")).status).toBe(400);
});

it("requires finances:execute to apply a repair", async () => {
  const f = fixture(["finances:read", "finances:write"]);
  const response = await f.app.request(
    `/v1/finances/repairs/${repairId}/apply`,
    post({ revision: "c".repeat(64), idempotencyKey: "apply" }),
  );
  expect(response.status).toBe(403);
  expect(f.repairs.applyRepair).not.toHaveBeenCalled();
});

it("serves each diagnosis uncached", async () => {
  const f = fixture();
  for (const [path, method] of [
    ["upkeep", "explainUpkeep"],
    ["leftover-accounts", "leftoverAccounts"],
    ["missing-source-facts", "missingSourceFacts"],
    ["stale-balances?thresholdDays=7", "staleBalances"],
    ["connections", "connectionHealth"],
  ] as const) {
    const response = await f.app.request(`/v1/finances/diagnostics/${path}`);
    expect(response.status, path).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(f.diagnostics[method]).toHaveBeenCalled();
  }
  expect(f.diagnostics.staleBalances).toHaveBeenCalledWith(owner, 7);
  expect(
    (await f.app.request("/v1/finances/diagnostics/stale-balances?thresholdDays=0")).status,
  ).toBe(400);
  expect(
    (await fixture(undefined, false).app.request("/v1/finances/diagnostics/upkeep")).status,
  ).toBe(500);
});
