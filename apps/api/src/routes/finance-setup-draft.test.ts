import type { AccessScope, FinanceSetupDraft } from "@personal-os/domain";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { FinanceMutationContext } from "../finance/context.js";
import type { AppEnv, Principal } from "../types.js";
import { registerFinanceSetupDraftRoutes } from "./finance-setup-draft.js";

const owner = "11111111-1111-4111-8111-111111111111";
const draft: FinanceSetupDraft = {
  asOf: "2026-12-06",
  currencyCode: "USD",
  source: "ready",
  history: { months: 0 },
  verdict: { state: "unknown", reason: "no_payday" },
  pay: [],
  bills: [],
  notSpending: { items: [], transferCount: 0, cardPaymentCount: 0, refundCount: 0 },
  plan: {
    period: "monthly",
    incomeMonthlyCents: null,
    billsMonthlyCents: 0,
    flexibleMonthlyCents: null,
    basisMonths: 0,
    categories: [],
    setAsides: [],
  },
};
function fixture(scopes: AccessScope[] = ["finances:read", "finances:write"]) {
  const app = new Hono<AppEnv>();
  const principal: Principal = {
    userId: owner,
    actorId: owner,
    actorType: "user",
    scopes: new Set(scopes),
  };
  const context: FinanceMutationContext = {
    userId: owner,
    actorId: owner,
    actorType: "user",
    requestId: "setup-draft-route",
    canMutate: true,
    canSelfApprove: false,
    bypassEnabled: false,
  };
  const setup = {
    getFinanceSetupDraft: vi.fn().mockResolvedValue(draft),
    confirmFinanceSetupDraft: vi.fn().mockResolvedValue({ draft, profileVersion: 3 }),
    addFinanceSetupBill: vi.fn().mockResolvedValue({ added: true }),
  };
  const authorize = vi.fn().mockResolvedValue(context);
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    c.set("requestId", "setup-draft-route");
    await next();
  });
  app.onError(errorResponse);
  registerFinanceSetupDraftRoutes({ app, setup, authorize });
  return { app, setup, context };
}
const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

it("reads the authenticated owner's draft without caching or owner overrides", async () => {
  const f = fixture();
  const response = await f.app.request("/v1/finances/setup/draft");
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ draft });
  expect(f.setup.getFinanceSetupDraft).toHaveBeenCalledWith(owner);
  expect((await f.app.request("/v1/finances/setup/draft?userId=foreign")).status).toBe(400);
});

it("confirms answers with the authorized mutation context", async () => {
  const f = fixture();
  const input = {
    reviewRevision: "a".repeat(64),
    idempotencyKey: "setup-key-1",
    pay: [],
    bills: [],
  };
  const response = await f.app.request("/v1/finances/setup/draft/confirm", post(input));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ draft, profileVersion: 3 });
  expect(f.setup.confirmFinanceSetupDraft).toHaveBeenCalledWith(input, f.context);
  expect(
    (await f.app.request("/v1/finances/setup/draft/confirm", post({ ...input, extra: 1 }))).status,
  ).toBe(400);
});

it("adds a bill from a charge with the authorized mutation context", async () => {
  const f = fixture();
  const input = {
    idempotencyKey: "add-bill-1",
    transactionId: "00000000-0000-4000-8000-000000000012",
    cadence: "monthly",
  };
  const response = await f.app.request("/v1/finances/setup/draft/bills", post(input));
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ added: true });
  expect(f.setup.addFinanceSetupBill).toHaveBeenCalledWith(input, f.context);
  expect(
    (
      await f.app.request(
        "/v1/finances/setup/draft/bills",
        post({ ...input, cadence: "irregular" }),
      )
    ).status,
  ).toBe(400);
});

it("requires finance scopes", async () => {
  const f = fixture([]);
  expect((await f.app.request("/v1/finances/setup/draft")).status).toBe(403);
  expect((await f.app.request("/v1/finances/setup/draft/confirm", post({}))).status).toBe(403);
  expect((await f.app.request("/v1/finances/setup/draft/bills", post({}))).status).toBe(403);
});
