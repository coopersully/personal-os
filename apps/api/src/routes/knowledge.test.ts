import { Hono } from "hono";
import { errorResponse } from "../errors.js";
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
  const create = vi.fn(async () => ({
    outcome: "pending_owner_review" as const,
    receiptId: id,
    recordId: id,
    privateContent: "synthetic private value",
  }));
  type Routes = Parameters<typeof registerKnowledgeRoutes>[0];
  registerKnowledgeRoutes({
    app,
    knowledge: { create, get: vi.fn() },
    lifecycle: {} as Routes["lifecycle"],
    forget: {} as Routes["forget"],
    forgettingConfigured: false,
    learning: {} as Routes["learning"],
    search: {} as Routes["search"],
    context: {} as Routes["context"],
    export: {} as Routes["export"],
  });
  function save(body: unknown) {
    return app.request("/v1/knowledge", { method: "POST", body: JSON.stringify(body) });
  }

  const invalidInput = await save({ privateContent: true });
  expect(invalidInput.status).toBe(400);
  expect(await invalidInput.json()).toMatchObject({ error: { code: "invalid_request" } });
  expect(create).not.toHaveBeenCalled();

  const response = await save({
    mutationKey: id,
    scope: { workspace: null },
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
