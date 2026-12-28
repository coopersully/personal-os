import type { KnowledgeSaveResult } from "@personal-os/domain";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import { emptyUsage } from "../knowledge/usage.js";
import type { AppEnv } from "../types.js";
import { registerKnowledgeRoutes } from "./knowledge.js";

it("redacts invalid service output and preserves request validation errors", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const app = new Hono<AppEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { actorId: id, actorType: "user", scopes: new Set(), userId: id });
    context.set("requestId", "memory-receipt-test");
    await next();
  });
  app.onError(errorResponse);
  // A readable receipt without its record is invalid output that carries private content.
  const create = vi.fn(
    async () =>
      ({
        outcome: "readable",
        receiptId: id,
        recordId: id,
        privateContent: "synthetic private value",
      }) as unknown as KnowledgeSaveResult,
  );
  const search = vi.fn(async () => ({
    schemaVersion: 1 as const,
    items: [],
    state: "available" as const,
    epoch: 1,
    nextCursor: null,
  }));
  type Routes = Parameters<typeof registerKnowledgeRoutes>[0];
  registerKnowledgeRoutes({
    app,
    knowledge: { create, get: vi.fn() },
    lifecycle: {} as Routes["lifecycle"],
    search: { search, history: vi.fn() },
    context: {} as Routes["context"],
    export: {} as Routes["export"],
    tags: {} as Routes["tags"],
  });
  function save(body: unknown) {
    return app.request("/v1/knowledge", { method: "POST", body: JSON.stringify(body) });
  }

  const privateSearch = await app.request("/v1/knowledge/search", {
    method: "POST",
    body: JSON.stringify({ purpose: "planning", text: "synthetic private search" }),
  });
  expect(privateSearch.status).toBe(200);
  expect(search).toHaveBeenCalledWith(expect.anything(), {
    purpose: "planning",
    text: "synthetic private search",
  });
  expect(
    (
      await app.request("/v1/knowledge/search", {
        method: "POST",
        body: JSON.stringify({ purpose: "planning", unknown: true }),
      })
    ).status,
  ).toBe(400);
  const invalidInput = await save({ privateContent: true });
  expect(invalidInput.status).toBe(400);
  expect(await invalidInput.json()).toMatchObject({ error: { code: "invalid_request" } });
  expect(create).not.toHaveBeenCalled();

  const response = await save({
    mutationKey: id,
    scope: { workspace: null },
    tags: ["planning"],
    purposes: ["planning"],
    content: {
      kind: "fact",
      value: { subject: "owner", predicate: "note", value: { type: "string", value: "sample" } },
    },
  });
  expect(create).toHaveBeenCalledOnce();
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({
    error: {
      code: "internal_error",
      message: "An unexpected error occurred.",
      requestId: "memory-receipt-test",
    },
  });
});

it("removed_learning_and_forgetting_routes_are_gone", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const app = new Hono<AppEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { actorId: id, actorType: "user", scopes: new Set(), userId: id });
    context.set("requestId", "removed-learning-routes-test");
    await next();
  });
  app.onError(errorResponse);
  type Routes = Parameters<typeof registerKnowledgeRoutes>[0];
  registerKnowledgeRoutes({
    app,
    knowledge: {} as Routes["knowledge"],
    lifecycle: {} as Routes["lifecycle"],
    search: {} as Routes["search"],
    context: {} as Routes["context"],
    export: {} as Routes["export"],
    tags: {} as Routes["tags"],
  });
  const body = JSON.stringify({});
  for (const [method, path] of [
    ["GET", "/v1/knowledge/settings"],
    ["POST", "/v1/knowledge/selections"],
    ["POST", "/v1/knowledge/selection-interactions"],
    ["POST", "/v1/knowledge/learning-reset"],
    ["POST", "/v1/knowledge/forget"],
    ["GET", "/v1/knowledge/operations"],
    ["GET", `/v1/knowledge/operations/${id}`],
    ["POST", `/v1/knowledge/operations/${id}/retry`],
    ["POST", `/v1/knowledge/${id}/forget-preview`],
  ] as const) {
    const response = await app.request(path, { method, ...(method === "POST" ? { body } : {}) });
    expect(response.status, `${method} ${path}`).toBe(404);
  }
});

it("explain_context_route_is_gone", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const app = new Hono<AppEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { actorId: id, actorType: "user", scopes: new Set(), userId: id });
    context.set("requestId", "explain-context-route-test");
    await next();
  });
  app.onError(errorResponse);
  type Routes = Parameters<typeof registerKnowledgeRoutes>[0];
  registerKnowledgeRoutes({
    app,
    knowledge: {} as Routes["knowledge"],
    lifecycle: {} as Routes["lifecycle"],
    search: {} as Routes["search"],
    context: {} as Routes["context"],
    export: {} as Routes["export"],
    tags: {} as Routes["tags"],
  });
  const response = await app.request(`/v1/knowledge/context/${id}`);
  expect(response.status).toBe(404);
});

it("adapts tag index, merge, unmerge and tag search requests", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const app = new Hono<AppEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { actorId: id, actorType: "user", scopes: new Set(), userId: id });
    context.set("requestId", "memory-tags-test");
    await next();
  });
  app.onError(errorResponse);
  const merge = { mergeId: id, from: "money", into: "finances", undoneAt: null };
  const tags = {
    resolve: vi.fn(),
    index: vi.fn(async () => ({ tags: [{ name: "finances", count: 2 }], aliases: [] })),
    merge: vi.fn(async () => merge),
    unmerge: vi.fn(async () => ({ ...merge, undoneAt: "2026-11-15T12:00:00.000Z" })),
  };
  const search = vi.fn(async () => ({
    schemaVersion: 1 as const,
    items: [],
    state: "available" as const,
    epoch: 1,
    nextCursor: null,
  }));
  type Routes = Parameters<typeof registerKnowledgeRoutes>[0];
  registerKnowledgeRoutes({
    app,
    knowledge: {} as Routes["knowledge"],
    lifecycle: {} as Routes["lifecycle"],
    search: { search, history: vi.fn() },
    context: {} as Routes["context"],
    export: {} as Routes["export"],
    tags,
  });

  const index = await app.request("/v1/knowledge/tags?limit=5");
  expect(index.status).toBe(200);
  expect(tags.index).toHaveBeenCalledWith(expect.anything(), { limit: 5 });
  expect((await app.request("/v1/knowledge/tags?limit=0")).status).toBe(400);
  expect((await app.request("/v1/knowledge/tags?other=1")).status).toBe(400);

  const post = (path: string, body: unknown) =>
    app.request(path, { method: "POST", body: JSON.stringify(body) });
  const merged = await post("/v1/knowledge/tags/merge", {
    from: "Money",
    into: "finances",
    mutationKey: id,
  });
  expect(merged.status).toBe(200);
  expect(await merged.json()).toEqual(merge);
  expect(tags.merge).toHaveBeenCalledWith(expect.anything(), {
    from: "money",
    into: "finances",
    mutationKey: id,
  });
  expect(
    (await post("/v1/knowledge/tags/merge", { from: "!!", into: "a", mutationKey: id })).status,
  ).toBe(400);
  const undone = await post("/v1/knowledge/tags/unmerge", { mergeId: id, mutationKey: id });
  expect(undone.status).toBe(200);
  expect(tags.unmerge).toHaveBeenCalledWith(expect.anything(), { mergeId: id, mutationKey: id });

  expect((await app.request("/v1/knowledge?tags=Money&tagMatch=all")).status).toBe(200);
  expect(search).toHaveBeenLastCalledWith(expect.anything(), {
    tags: ["money"],
    tagMatch: "all",
  });
});

it("folds from/to query bounds into one time window and refuses a body-supplied path ID", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const app = new Hono<AppEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { actorId: id, actorType: "user", scopes: new Set(), userId: id });
    context.set("requestId", "memory-window-test");
    await next();
  });
  app.onError(errorResponse);
  const search = vi.fn(async () => ({
    schemaVersion: 1 as const,
    items: [],
    state: "available" as const,
    epoch: 1,
    nextCursor: null,
  }));
  const mutate = vi.fn();
  type Routes = Parameters<typeof registerKnowledgeRoutes>[0];
  registerKnowledgeRoutes({
    app,
    knowledge: {} as Routes["knowledge"],
    lifecycle: { mutate } as unknown as Routes["lifecycle"],
    search: { search, history: vi.fn() },
    context: {} as Routes["context"],
    export: {} as Routes["export"],
    tags: {} as Routes["tags"],
  });
  const from = "2026-11-01T00:00:00.000Z";
  const to = "2026-11-02T00:00:00.000Z";
  const windowed = await app.request(
    `/v1/knowledge?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  expect(windowed.status).toBe(200);
  expect(search).toHaveBeenCalledWith(expect.anything(), { timeWindow: { from, to } });
  const reversed = await app.request(
    `/v1/knowledge?from=${encodeURIComponent(to)}&to=${encodeURIComponent(from)}`,
  );
  expect(reversed.status).toBe(400);
  expect(search).toHaveBeenCalledOnce();

  const smuggled = await app.request(`/v1/knowledge/${id}/actions`, {
    method: "POST",
    body: JSON.stringify({ recordId: id, action: "archive" }),
  });
  expect(smuggled.status).toBe(400);
  await expect(smuggled.json()).resolves.toMatchObject({
    error: { code: "invalid_request", message: "The ID must come from the path." },
  });
  expect(mutate).not.toHaveBeenCalled();
});

it("reads the person's overview and one memory's usage", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const app = new Hono<AppEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { actorId: id, actorType: "user", scopes: new Set(), userId: id });
    context.set("requestId", "memory-overview-test");
    await next();
  });
  app.onError(errorResponse);
  const overview = {
    total: 0,
    newThisWeek: 0,
    sensitive: 0,
    clusters: [],
    memories: [],
    questions: [],
    questionCount: 0,
  };
  const context = {
    overview: vi.fn(async () => overview),
    usage: vi.fn(async () => emptyUsage()),
  };
  type Routes = Parameters<typeof registerKnowledgeRoutes>[0];
  registerKnowledgeRoutes({
    app,
    knowledge: {} as Routes["knowledge"],
    lifecycle: {} as Routes["lifecycle"],
    search: {} as Routes["search"],
    context: context as unknown as Routes["context"],
    export: {} as Routes["export"],
    tags: {} as Routes["tags"],
  });
  expect(await (await app.request("/v1/knowledge/overview")).json()).toEqual(overview);
  const usage = await app.request(`/v1/knowledge/${id}/usage`);
  expect(await usage.json()).toEqual(emptyUsage());
  expect(context.usage).toHaveBeenCalledWith(expect.anything(), id);
  expect((await app.request("/v1/knowledge/nope/usage")).status).toBe(404);
});
