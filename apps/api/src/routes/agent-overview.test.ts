import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { errorResponse } from "../errors.js";
import type { AppEnv } from "../types.js";
import { registerAgentOverviewRoutes } from "./agent-overview.js";

const userId = "11111111-1111-4111-8111-111111111111";
const since = "2026-07-14T04:00:00.000Z";

function setup(actorType: "user" | "agent") {
  const read = vi.fn(async () => ({ since, asOf: since, agents: [], runs: [] }));
  const app = new Hono<AppEnv>();
  app.onError((error, context) => errorResponse(error, context));
  app.use(async (context, next) => {
    context.set("principal", { actorId: userId, actorType, scopes: new Set(), userId } as never);
    await next();
  });
  registerAgentOverviewRoutes(app, { read });
  return { app, read };
}

describe("agent overview route", () => {
  it("reads the signed-in person's agents since a moment", async () => {
    const { app, read } = setup("user");
    const response = await app.request(`/v1/agents/overview?since=${since}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(read).toHaveBeenCalledWith(userId, since);
  });

  it("refuses agent connections and a missing moment", async () => {
    const agent = setup("agent");
    expect((await agent.app.request(`/v1/agents/overview?since=${since}`)).status).toBe(403);
    expect(agent.read).not.toHaveBeenCalled();
    const person = setup("user");
    expect((await person.app.request("/v1/agents/overview")).status).toBeGreaterThanOrEqual(400);
    expect(person.read).not.toHaveBeenCalled();
  });
});
