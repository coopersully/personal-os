import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { createTextingAgentService } from "../texting-agent-service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerTextingAgentRoutes } from "./texting-agent.js";

it("reads agent status for the owner with an optional validated run cursor", async () => {
  const userId = crypto.randomUUID();
  const principal: Principal = {
    userId,
    actorId: userId,
    actorType: "user",
    scopes: new Set(["texting:read"]),
  };
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  app.onError(errorResponse);
  const status = vi.fn(async () => ({ chatReady: true, runs: [], pendingCount: 0 }));
  registerTextingAgentRoutes(app, { status } as unknown as ReturnType<
    typeof createTextingAgentService
  >);
  const latest = await app.request("/v1/texting/agent");
  expect(latest.status).toBe(200);
  await expect(latest.json()).resolves.toEqual({ chatReady: true, runs: [], pendingCount: 0 });
  expect(status).toHaveBeenLastCalledWith(principal, undefined);
  const beforeRun = crypto.randomUUID();
  expect((await app.request(`/v1/texting/agent?beforeRun=${beforeRun}`)).status).toBe(200);
  expect(status).toHaveBeenLastCalledWith(principal, beforeRun);
  expect((await app.request("/v1/texting/agent?beforeRun=not-a-run")).status).toBe(400);
  expect(status).toHaveBeenCalledTimes(2);
  principal.actorType = "agent";
  expect((await app.request("/v1/texting/agent")).status).toBe(403);
  expect(status).toHaveBeenCalledTimes(2);
});
