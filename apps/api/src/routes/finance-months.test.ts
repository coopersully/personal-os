import type { AccessScope } from "@personal-os/domain";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { AppEnv } from "../types.js";
import { registerFinanceMonthsRoutes } from "./finance-months.js";

const userId = "11111111-1111-4111-8111-111111111111";
const path = "/v1/finances/months";
function fixture(...scopes: AccessScope[]) {
  const app = new Hono<AppEnv>();
  const read = vi.fn(async () => ({ asOf: "2026-12-22", months: [] }));
  app.use("*", async (context, next) => {
    context.set("principal", { userId, scopes: new Set(scopes) } as never);
    context.set("requestId", "months-route");
    await next();
  });
  app.onError(errorResponse);
  registerFinanceMonthsRoutes({ app, months: { read } as never });
  return { app, read };
}

it("reads the owner's months without caching, and only with finance access", async () => {
  const f = fixture("finances:read");
  const response = await f.app.request(path);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ months: { asOf: "2026-12-22", months: [] } });
  expect(f.read).toHaveBeenCalledWith(userId);
  expect((await f.app.request(`${path}?userId=x`)).status).toBe(400);
  expect((await fixture().app.request(path)).status).toBe(403);
});
