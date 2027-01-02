import { randomUUID } from "node:crypto";
import { defaultWorkspaceAlerts } from "@personal-os/domain";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { createNativePushService } from "../notifications/native-push-service.js";
import type { WorkspaceAlertsService } from "../notifications/workspace-alerts.js";
import type { AppEnv, Principal } from "../types.js";
import { registerNativePushRoutes } from "./native-push.js";

it("validates device identity and installation-bound private event resolution", async () => {
  const installationId = randomUUID(),
    eventId = randomUUID();
  const principal: Principal = {
    actorType: "user",
    actorId: randomUUID(),
    userId: randomUUID(),
    sessionId: randomUUID(),
    scopes: new Set(),
  };
  const service = {
    register: vi.fn(async () => ({ audience: "private", installationId })),
    disable: vi.fn(async () => ({ disabled: true })),
    resolve: vi.fn(async () => ({ audience: "private", destination: "finance_chat" })),
  };
  const app = new Hono<AppEnv>();
  app.onError(errorResponse);
  app.use("*", async (context, next) => {
    context.set("principal", principal);
    await next();
  });
  const alerts = {
    list: vi.fn(async () => ({ workspaces: {} })),
    update: vi.fn(async () => defaultWorkspaceAlerts("mail")),
    badge: vi.fn(async () => ({ badge: 3 })),
  };
  registerNativePushRoutes(
    app,
    service as unknown as ReturnType<typeof createNativePushService>,
    alerts as unknown as WorkspaceAlertsService,
  );
  const body = {
    installationId,
    token: "ab".repeat(32),
    environment: "production",
    financeEnabled: true,
  };
  const register = await app.request(`/v1/native-push/devices/${installationId}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(register.status).toBe(200);
  expect(register.headers.get("cache-control")).toBe("no-store");
  expect(service.register).toHaveBeenCalledWith(principal, body);
  const wrong = await app.request(`/v1/native-push/devices/${randomUUID()}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(wrong.status).toBe(400);
  expect(
    (await app.request(`/v1/native-push/devices/${installationId}`, { method: "DELETE" })).status,
  ).toBe(200);
  expect(service.disable).toHaveBeenCalledWith(principal, installationId);
  expect(
    (await app.request(`/v1/native-push/events/${eventId}?installationId=${installationId}`))
      .status,
  ).toBe(200);
  expect(service.resolve).toHaveBeenCalledWith(principal, eventId, installationId);
  expect((await app.request(`/v1/native-push/events/${eventId}`)).status).toBe(400);
  expect((await app.request("/v1/native-push/events/bad?installationId=bad")).status).toBe(400);

  const send = (path: string, method: string, input: unknown) =>
    app.request(`/v1/native-push/${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  expect((await app.request("/v1/native-push/alerts")).status).toBe(200);
  expect(await (await send("alerts/mail", "PATCH", { decisions: "off" })).json()).toEqual({
    alerts: defaultWorkspaceAlerts("mail"),
  });
  expect(alerts.update).toHaveBeenCalledWith(principal, "mail", { decisions: "off" });
  for (const input of [{}, { decisions: "hourly" }, { eventMinutes: 7 }, { extra: true }])
    expect((await send("alerts/calendar", "PATCH", input)).status).toBe(400);
  expect((await send("alerts/today", "PATCH", { badge: false })).status).toBe(400);
  const counted = await send("badge", "POST", { installationId, app: "mail" });
  expect(await counted.json()).toEqual({ badge: 3 });
});

it("links an installed app to the website it was built for", async () => {
  const detail = { webPath: "/finances/review?case=a", webUrl: "https://app.test/finances/review" };
  const resolve = vi.fn(
    async (): Promise<unknown> => ({ destination: "finance_attention", detail }),
  );
  const app = new Hono<AppEnv>();
  registerNativePushRoutes(
    app,
    { resolve } as unknown as ReturnType<typeof createNativePushService>,
    {} as WorkspaceAlertsService,
    { apiBaseUrl: "https://old-api.test", appBaseUrl: "https://old-app.test" },
  );
  const path = `/v1/native-push/events/${randomUUID()}?installationId=${randomUUID()}`;
  const read = async (origin: string) => (await app.request(`${origin}${path}`)).json();
  expect(await read("https://old-api.test")).toEqual({
    destination: "finance_attention",
    detail: { ...detail, webUrl: "https://old-app.test/finances/review?case=a" },
  });
  expect(await read("https://api.test")).toEqual({ destination: "finance_attention", detail });
  resolve.mockResolvedValueOnce({ destination: "finance_chat" });
  expect(await read("https://old-api.test")).toEqual({ destination: "finance_chat" });
});
