import type { AccessScope, FinanceGlance } from "@personal-os/domain";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { AppEnv, Principal } from "../types.js";
import { registerFinanceGlanceRoutes } from "./finance-glance.js";

const owner = "11111111-1111-4111-8111-111111111111";
const glance: FinanceGlance = {
  state: "okay",
  headline: "You’re okay",
  reason: "$310 left until Friday",
  reasonCode: "okay",
  currencyCode: "USD",
  leftToSpend: { amountCents: 31_000, untilDate: "2026-12-11" },
  categories: [],
  nextBill: null,
  openQuestions: 0,
  goal: null,
  computedAt: "2026-12-07T16:00:00.000Z",
  lastVerdictChange: null,
};
function fixture(scopes: AccessScope[] = ["finances:read"]) {
  const app = new Hono<AppEnv>();
  const principal: Principal = {
    userId: owner,
    actorId: owner,
    actorType: "user",
    scopes: new Set(scopes),
  };
  const service = {
    getFinanceGlance: vi.fn().mockResolvedValue(glance),
    getFinanceNeedsYou: vi.fn().mockResolvedValue({ question: null, openQuestions: 2 }),
  };
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    c.set("requestId", "finance-glance-route");
    await next();
  });
  app.onError(errorResponse);
  registerFinanceGlanceRoutes({ app, glance: service });
  return { app, service };
}

it("reads the authenticated owner's glance and never lets it be cached", async () => {
  const f = fixture();
  const response = await f.app.request("/v1/finances/glance");
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ glance });
  expect(f.service.getFinanceGlance).toHaveBeenCalledWith(owner);
  const override = await f.app.request("/v1/finances/glance?userId=foreign");
  expect(override.status).toBe(400);
  expect(override.headers.get("cache-control")).toBe("no-store");
  expect(f.service.getFinanceGlance).toHaveBeenCalledTimes(1);
});

it("requires finances:read", async () => {
  const f = fixture(["tasks:read"]);
  const response = await f.app.request("/v1/finances/glance");
  expect(response.status).toBe(403);
  expect(f.service.getFinanceGlance).not.toHaveBeenCalled();
});

it("reads the owner's next yes-or-no question with the same authority and no cache", async () => {
  const path = "/v1/finances/glance/needs-you";
  const f = fixture();
  const response = await f.app.request(path);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ question: null, openQuestions: 2 });
  expect(f.service.getFinanceNeedsYou).toHaveBeenCalledWith(owner);
  expect((await f.app.request(`${path}?userId=foreign`)).status).toBe(400);
  expect((await fixture(["tasks:read"]).app.request(path)).status).toBe(403);
});
