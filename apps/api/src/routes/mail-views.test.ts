import { managedMailHostScopes } from "@personal-os/domain";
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

describe("Mail settings and decisions from an agent", () => {
  const calls: [method: string, path: string, body?: unknown][] = [
    ["PATCH", "/v1/mail/managed/profile", { goal: "Inbox zero" }],
    ["PATCH", `/v1/mail/managed/decisions/${id}`, { action: "dismiss", expectedVersion: 1 }],
    ["PATCH", `/v1/mail/managed/lists/${id}/read`, { read: true }],
    ["DELETE", `/v1/mail/managed/lists/${id}`],
    ["DELETE", "/v1/mail/managed/preferences/p"],
    ["POST", "/v1/mail/managed/suggestions/s/adopt"],
    ["POST", `/v1/mail/rules/${id}/decline`, { expectedVersion: 1 }],
  ];
  function app(scopes: Principal["scopes"]) {
    const done = vi.fn().mockResolvedValue({});
    const server = new Hono<AppEnv>();
    server.use("*", async (c, next) => {
      c.set("principal", { actorId: "agent", actorType: "agent", userId: id, scopes });
      await next();
    });
    registerMailRoutes({
      app: server,
      mail: {
        declineRule: done,
        managed: {
          updateProfile: done,
          change: done,
          readList: done,
          deleteList: done,
          removePreference: done,
          adopt: done,
          send: done,
        },
      } as never,
      mutationContext: (c) => ({ principal: c.get("principal"), requestId: "test" }),
    });
    server.onError((error, c) => errorResponse(error, c));
    const send = async ([method, path, body]: (typeof calls)[number]) =>
      (
        await server.request(path, {
          method,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })
      ).status;
    return { send, done };
  }

  it("takes them with change access, and keeps the person's own words and sending to them", async () => {
    const { send, done } = app(new Set(["mail:read", "mail:write", "tasks:read"]));
    for (const call of calls) expect(await send(call), call[1]).toBeLessThan(300);
    expect(done).toHaveBeenCalledTimes(calls.length);
    const reply = { id: "write_my_own", label: "Mine", segments: [{ type: "text", text: "Yes" }] };
    const edit = { action: "edit", expectedVersion: 1, candidates: [reply] };
    expect(await send(["PATCH", `/v1/mail/managed/decisions/${id}`, edit])).toBeGreaterThan(399);
    for (const action of ["accept", "reopen"])
      expect(
        await send(["PATCH", `/v1/mail/managed/decisions/${id}`, { action, expectedVersion: 1 }]),
      ).toBe(403);
    const body = { expectedVersion: 1, body: "Yes" };
    expect(await send(["POST", `/v1/mail/managed/decisions/${id}/send`, body])).toBe(403);
    expect(done).toHaveBeenCalledTimes(calls.length);
  });

  it("refuses them with read access, and keeps the Mail agent off its instructions and deleting lists", async () => {
    const reader = app(new Set(["mail:read"]));
    for (const call of calls) expect(await reader.send(call), call[1]).toBe(403);
    expect(reader.done).not.toHaveBeenCalled();
    const host = app(new Set(managedMailHostScopes));
    const kept = ([method, path]: (typeof calls)[number]) =>
      path.endsWith("/profile") || (method === "DELETE" && path.includes("/lists/"));
    expect(calls.filter(kept)).toHaveLength(2);
    for (const call of calls)
      expect((await host.send(call)) === 403, `${call[0]} ${call[1]}`).toBe(kept(call));
  });
});
