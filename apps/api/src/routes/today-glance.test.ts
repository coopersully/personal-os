import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { AppEnv } from "../types.js";
import { registerTodayGlance } from "./today-glance.js";

it("answers on the clock where the person is, else the account's, and refuses an unknown zone", async () => {
  const glance = vi.fn(async () => ({}));
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", {
      actorId: "user",
      actorType: "user",
      scopes: new Set(["today:read"]),
      userId: "user",
    } as never);
    await next();
  });
  app.onError((_error, c) => c.json({}, 400));
  registerTodayGlance(app, {
    getTimeZone: async () => "America/New_York",
    glance: { glance } as never,
  });
  expect((await app.request("/v1/today/glance")).status).toBe(200);
  expect((await app.request("/v1/today/glance?timeZone=America%2FChicago")).status).toBe(200);
  expect(glance.mock.calls.map((call: unknown[]) => call[1])).toEqual([
    "America/New_York",
    "America/Chicago",
  ]);
  expect((await app.request("/v1/today/glance?timeZone=Mars%2FBase")).status).toBe(400);
  expect(glance).toHaveBeenCalledTimes(2);
});
