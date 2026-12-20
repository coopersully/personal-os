import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { AppEnv, Principal } from "../types.js";
import { registerMailRoutes } from "./mail.js";

const id = "11111111-1111-4111-8111-111111111111";
const view = { id, accountIds: [id], query: "from:alice intent:receipt", name: "Invoices" };
const input = { expectedRevision: 0, view };
const path = "/v1/mail/managed/views";

function setup(actorType: Principal["actorType"], scopes: Principal["scopes"]) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", { actorId: id, actorType, userId: id, scopes });
    await next();
  });
  const managed = {
    views: vi.fn().mockResolvedValue({ revision: 0, views: [] }),
    updateViews: vi.fn().mockResolvedValue({ revision: 1, views: [view] }),
  };
  registerMailRoutes({
    app,
    mail: { managed } as never,
    mutationContext: (c) => ({ principal: c.get("principal"), requestId: "test" }),
  });
  app.onError((error, c) => errorResponse(error, c));
  const patch = (body: unknown = input) =>
    app.request(path, { method: "PATCH", body: JSON.stringify(body) });
  return { app, managed, patch };
}

describe("private saved Mail views", () => {
  it("binds scoped agent reads and edits to the authenticated principal", async () => {
    const { app, managed, patch } = setup("agent", new Set(["mail:read", "mail:write"]));
    expect((await app.request(path)).status).toBe(200);
    expect((await patch()).status).toBe(200);
    const principal = expect.objectContaining({ userId: id, actorType: "agent", actorId: id });
    expect(managed.views).toHaveBeenCalledExactlyOnceWith(principal);
    expect(managed.updateViews).toHaveBeenCalledExactlyOnceWith(
      { principal, requestId: "test" },
      input,
    );
  });
  it("requires both scopes for a change and read for the list", async () => {
    const writeOnly = setup("user", new Set(["mail:write"]));
    expect((await writeOnly.app.request(path)).status).toBe(403);
    expect((await writeOnly.patch()).status).toBe(403);
    const reader = setup("user", new Set(["mail:read"]));
    const response = await reader.app.request(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect((await reader.patch()).status).toBe(403);
  });
  it("requires stable scope and revision, never accepts a caller-supplied owner", async () => {
    const { managed, patch } = setup("user", new Set(["mail:read", "mail:write"]));
    for (const invalid of [
      { view },
      { ...input, userId: id },
      { ...input, view: { ...view, accountIds: [] } },
    ]) {
      expect((await patch(invalid)).status).toBe(400);
    }
    expect(managed.updateViews).not.toHaveBeenCalled();
    const result = await patch();
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(managed.updateViews).toHaveBeenCalledExactlyOnceWith(
      { principal: expect.objectContaining({ userId: id, actorType: "user" }), requestId: "test" },
      input,
    );
    expect(await result.json()).toEqual({ revision: 1, views: [view] });
  });
});
