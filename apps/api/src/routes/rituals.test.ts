import { Hono } from "hono";
import { AppError } from "../errors.js";
import type { createRitualService } from "../today/ritual-service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerRitualRoutes } from "./rituals.js";

it("lets an agent read rituals and set one up, and keeps answering to the person", async () => {
  let principal: Principal = {
    userId: crypto.randomUUID(),
    actorId: "test",
    actorType: "agent",
    scopes: new Set(),
  };
  const current = vi.fn().mockResolvedValue({ current: null });
  const ritual = `/v1/rituals/${crypto.randomUUID()}`;
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  app.onError((e, c) => c.json({ error: e.message }, e instanceof AppError ? e.status : 500));
  registerRitualRoutes({
    app,
    rituals: { current } as unknown as ReturnType<typeof createRitualService>,
    mutationContext: () => ({ principal, requestId: "test" }),
  });
  expect((await app.request("/v1/rituals/current")).status).toBe(403);
  principal = { ...principal, scopes: new Set(["tracking:write"]) };
  expect((await app.request("/v1/rituals/current")).status).toBe(403);
  principal = { ...principal, scopes: new Set(["tracking:read", "tracking:write"]) };
  expect((await app.request("/v1/rituals/current")).status).toBe(200);
  // Past the gate: an empty body fails to read, it is not refused.
  expect((await app.request(ritual, { method: "PUT", body: "{}" })).status).toBe(500);
  const occurrence = "/v1/rituals/occurrences/2026-12-25";
  expect(
    (await app.request(`${occurrence}/responses/teeth`, { method: "PUT", body: "{}" })).status,
  ).toBe(403);
  expect((await app.request(`${occurrence}/actions`, { method: "POST", body: "{}" })).status).toBe(
    403,
  );
  expect((await app.request(`${ritual}/data`, { method: "DELETE" })).status).toBe(403);
  expect((await app.request("/v1/rituals/export")).status).toBe(403);
  principal = { ...principal, actorType: "user", scopes: new Set(["tracking:read"]) };
  expect((await app.request(ritual, { method: "PUT", body: "{}" })).status).toBe(403);
});

it("validates every part of a ritual history cursor before reading history", async () => {
  const principal: Principal = {
    userId: crypto.randomUUID(),
    actorId: "test",
    actorType: "user",
    scopes: new Set(["tracking:read"]),
  };
  const history = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  app.onError((e, c) => c.json({ error: e.message }, e instanceof AppError ? e.status : 400));
  registerRitualRoutes({
    app,
    rituals: { history } as unknown as ReturnType<typeof createRitualService>,
    mutationContext: () => ({ principal, requestId: "test" }),
  });
  const time = "2026-08-01T12:00:00.000Z";
  const id = crypto.randomUUID();
  const read = (cursor: string) =>
    app.request(`/v1/rituals/history?cursor=${encodeURIComponent(cursor)}`);
  for (const cursor of [`${time}|${id}`, `${time}|`, time]) {
    const response = await read(cursor);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ items: [], nextCursor: null });
  }
  expect(history).toHaveBeenLastCalledWith(
    { principal, requestId: "test" },
    { limit: 50, cursor: time },
  );
  for (const cursor of [`yesterday|${id}`, `${time}|not-a-uuid`, `${time}|${id}|extra`]) {
    const response = await read(cursor);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("Invalid history cursor"),
    });
  }
  expect(history).toHaveBeenCalledTimes(3);
});
