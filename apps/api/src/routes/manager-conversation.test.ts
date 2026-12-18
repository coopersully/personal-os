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
    mail: { chatHistory: vi.fn(), sendChat: vi.fn() },
    texting: { conversation },
    agent: { status, postMessage },
  });
  const path = "/v1/manager/conversation";
  const attached = await app.request(path + "/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: userId,
      workspace: "mail",
      text: `Mail conversation: Friday [mail-thread:${userId}]`,
    }),
  });
  expect(attached.status).toBe(403);
  expect(postMessage).not.toHaveBeenCalled();
  const locked = await app.request(path);
  expect(await locked.json()).toMatchObject({ ready: false, local: false, messages: [] });
  expect(locked.headers.get("Cache-Control")).toBe("no-store");
  expect(conversation).not.toHaveBeenCalled();
  expect((await app.request(path + "?owner=other")).status).toBe(400);
  expect((await app.request(path + "?timeZone=invented")).status).toBe(400);
  const nextCheckAt = "2026-12-01T15:00:00Z";
  status.mockResolvedValue({
    chatReady: true,
    runs: [{ state: "running" }],
    pendingCount: 2,
    nextCheckAt,
  });
  conversation.mockResolvedValue({ messages: [{ id: userId }], hasEarlierMessages: false });
  expect(await (await app.request(path + "?timeZone=UTC")).json()).toMatchObject({
    ready: true,
    thinking: true,
    queued: 2,
    nextCheckAt,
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

it("pages only the local owner's visible transcript while counting durable host jobs, then falls back after fixture disconnection", async () => {
  const userId = crypto.randomUUID(),
    before = crypto.randomUUID();
  const principal: Principal = {
    userId,
    actorId: userId,
    actorType: "user",
    scopes: new Set(["texting:read", "texting:write", "mail:read"]),
  };
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  app.onError(errorResponse);
  const local = {
    available: vi.fn().mockResolvedValue(true),
    authorizeHost: vi.fn(),
    claim: vi.fn().mockResolvedValue(null),
    finish: vi.fn().mockResolvedValue({ id: userId }),
    post: vi.fn().mockResolvedValue({ id: userId }),
    notifyDashboard: vi.fn(),
  };
  const visible = { direction: "inbound", status: "delivered", text: "Hello" };
  const conversation = vi.fn().mockResolvedValue({
    messages: [
      visible,
      { direction: "outbound", status: "queued", text: "" },
      { direction: "outbound", status: "sending", text: "" },
    ],
    earlierCursor: before,
    hasEarlierMessages: true,
  });
  const agent = {
    status: vi.fn().mockResolvedValue({ chatReady: false, runs: [], pendingCount: 0 }),
    postMessage: vi.fn().mockResolvedValue({ id: userId }),
  };
  const mail = {
    chatHistory: vi.fn().mockResolvedValue({ messages: [] }),
    sendChat: vi.fn().mockResolvedValue({ id: userId }),
  };
  registerManagerConversationRoutes(app, { texting: { conversation }, agent, local, mail });
  const path = "/v1/manager/conversation";
  expect(await (await app.request(path + "?before=" + before)).json()).toEqual({
    ready: true,
    local: true,
    thinking: true,
    queued: 1,
    messages: [visible],
    before,
  });
  expect(conversation).toHaveBeenLastCalledWith(principal, "UTC", {
    limit: 60,
    beforeCursor: before,
  });
  const post = (url: string, body: unknown) =>
    app.request(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-nohmi-local-host": "local-test" },
      body: JSON.stringify(body),
    });
  await post(path + "/messages", { id: userId, text: "Yes", recordOnly: true });
  expect(local.post).toHaveBeenCalledWith(userId, userId, "Yes", true, undefined);
  await post(path + "/messages", { id: userId, text: "Mail question", workspace: "mail" });
  expect(mail.sendChat).toHaveBeenCalledWith(userId, userId, "Mail question");
  await app.request(path + "?workspace=mail");
  expect(mail.chatHistory).toHaveBeenCalledWith(userId, undefined);
  const host = "/v1/manager/local-host";
  expect(await (await post(host + "/claim", {})).json()).toEqual({ claim: null });
  const lease = "2026-11-22T12:00:00Z";
  expect((await post(host + "/finish", { id: userId, lease, answer: "  Done " })).status).toBe(200);
  expect(local.finish).toHaveBeenCalledWith(userId, userId, lease, "Done");
  expect(local.authorizeHost).toHaveBeenLastCalledWith("local-test");
  local.available.mockResolvedValue(false);
  expect(await (await app.request(path)).json()).toMatchObject({
    ready: false,
    local: false,
    thinking: false,
    queued: 0,
    messages: [],
  });
  await post(path + "/messages", { id: userId, text: "Hello" });
  expect(agent.postMessage).toHaveBeenCalledWith(
    principal,
    { id: userId, text: "Hello" },
    undefined,
  );
});

it("requires Mail read access for the Mail transcript and reports an idle manager when no status exists", async () => {
  const userId = crypto.randomUUID();
  const principal: Principal = {
    userId,
    actorId: userId,
    actorType: "user",
    scopes: new Set(["texting:read", "texting:write"]),
  };
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  app.onError(errorResponse);
  const chatHistory = vi.fn().mockResolvedValue({ messages: [] });
  const conversation = vi.fn();
  registerManagerConversationRoutes(app, {
    mail: { chatHistory, sendChat: vi.fn() },
    texting: { conversation },
    agent: { status: vi.fn().mockResolvedValue(undefined), postMessage: vi.fn() },
  });
  const denied = await app.request("/v1/manager/conversation?workspace=mail");
  expect(denied.status).toBe(403);
  await expect(denied.json()).resolves.toMatchObject({
    error: { code: "forbidden", message: "Mail access is required." },
  });
  expect(chatHistory).not.toHaveBeenCalled();
  const idle = await app.request("/v1/manager/conversation");
  expect(idle.status).toBe(200);
  await expect(idle.json()).resolves.toEqual({
    ready: false,
    local: false,
    thinking: false,
    queued: 0,
    messages: [],
    before: null,
  });
  expect(conversation).not.toHaveBeenCalled();
});
