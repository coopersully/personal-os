import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { AppEnv, Principal } from "../types.js";
import { registerManagerConversationRoutes } from "./manager-conversation.js";

it("opens only a ready owner transcript and never accepts an alternate owner or host in production", async () => {
  const app = new Hono<AppEnv>();
  const userId = crypto.randomUUID();
  const principal: Principal = {
    userId,
    actorId: userId,
    actorType: "user",
    scopes: new Set(["texting:read", "texting:write"]),
  };
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  app.onError(errorResponse);
  const conversation = vi.fn(),
    status = vi.fn().mockResolvedValue({ chatReady: false, runs: [], pendingCount: 0 }),
    postMessage = vi.fn().mockResolvedValue({ id: userId });
  registerManagerConversationRoutes(app, {
    texting: { conversation },
    agent: { status, postMessage },
  });
  const path = "/v1/manager/conversation";
  const locked = await app.request(path);
  expect(await locked.json()).toMatchObject({ ready: false, local: false, messages: [] });
  expect(locked.headers.get("Cache-Control")).toBe("no-store");
  expect(conversation).not.toHaveBeenCalled();
  expect((await app.request(path + "?owner=other")).status).toBe(400);
  expect((await app.request(path + "?timeZone=invented")).status).toBe(400);
  status.mockResolvedValue({ chatReady: true, runs: [{ state: "running" }], pendingCount: 2 });
  conversation.mockResolvedValue({ messages: [{ id: userId }], hasEarlierMessages: false });
  expect(await (await app.request(path + "?timeZone=UTC")).json()).toMatchObject({
    ready: true,
    thinking: true,
    queued: 2,
    messages: [{ id: userId }],
  });
  expect(conversation).toHaveBeenLastCalledWith(principal, "UTC", { limit: 60 });
  const params = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: userId, text: "Yes", recordOnly: true }),
  };
  expect((await app.request(path + "/messages", params)).status).toBe(201);
  expect(postMessage).toHaveBeenLastCalledWith(
    principal,
    expect.objectContaining({ id: userId, text: "Yes" }),
    true,
  );
  expect((await app.request("/v1/manager/local-host/claim", params)).status).toBe(404);
  principal.actorType = "agent";
  expect((await app.request(path)).status).toBe(403);
});
