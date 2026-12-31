import type { AccessScope } from "@personal-os/domain";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { AppEnv } from "../types.js";
import { registerFinancePaydayRoutes } from "./finance-payday.js";

const id = "11111111-1111-4111-8111-111111111111";
const change = { id, expectedRevision: 1 };
const answer = { id, expectedRevision: 0, answer: "hold", amountCents: 5_000 };

function fixture(...scopes: AccessScope[]) {
  const app = new Hono<AppEnv>();
  const payday = {
    read: vi.fn(async () => "read"),
    answer: vi.fn(async () => "answer"),
    markMoved: vi.fn(async () => "moved"),
    undo: vi.fn(async () => "undo"),
    undoCorrection: vi.fn(async () => "corrected"),
  };
  const principal = {
    userId: id,
    actorId: id,
    actorType: "agent" as const,
    scopes: new Set(scopes),
  };
  app.use("*", async (context, next) => {
    context.set("principal", principal as never);
    context.set("requestId", "payday-route");
    await next();
  });
  app.onError(errorResponse);
  registerFinancePaydayRoutes({ app, payday: payday as never });
  const post = (path: string, body: unknown) =>
    app.request(`/v1/finances/payday/${path}`, { method: "POST", body: JSON.stringify(body) });
  return { app, payday, post, context: { principal, requestId: "payday-route" } };
}

it("reads without caching and refuses unknown filters", async () => {
  const f = fixture("finances:read");
  const response = await f.app.request("/v1/finances/payday");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ payday: "read" });
  expect(f.payday.read).toHaveBeenCalledWith(id);
  expect((await f.app.request("/v1/finances/payday?userId=x")).status).toBe(400);
  expect((await fixture().app.request("/v1/finances/payday")).status).toBe(403);
});

it("records each answer under the caller, only with write access", async () => {
  const f = fixture("finances:read", "finances:write");
  expect(await (await f.post("answer", answer)).json()).toEqual({ payday: "answer" });
  expect(f.payday.answer).toHaveBeenCalledWith(f.context, answer);
  expect(await (await f.post("moved", change)).json()).toEqual({ payday: "moved" });
  expect(f.payday.markMoved).toHaveBeenCalledWith(f.context, change);
  expect(await (await f.post("undo", change)).json()).toEqual({ payday: "undo" });
  expect(f.payday.undo).toHaveBeenCalledWith(f.context, change);
  expect(await (await f.post("schedule/undo", change)).json()).toEqual({ payday: "corrected" });
  expect(f.payday.undoCorrection).toHaveBeenCalledWith(f.context, change);
  expect((await f.post("answer", { ...answer, amountCents: 0 })).status).toBe(400);
  const reader = fixture("finances:read");
  for (const [path, body] of [
    ["answer", answer],
    ["moved", change],
    ["undo", change],
    ["schedule/undo", change],
  ] as const)
    expect((await reader.post(path, body)).status).toBe(403);
});
