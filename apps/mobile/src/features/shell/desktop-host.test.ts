// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest";

const tauriEvents = vi.hoisted(() => ({
  handlers: new Map<string, (event: { payload: unknown }) => void>(),
  stops: [] as string[],
  reject: false,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (event: { payload: unknown }) => void) => {
    if (tauriEvents.reject && name === "desktop-session-invalidated") throw new Error("denied");
    tauriEvents.handlers.set(name, handler);
    return () => tauriEvents.stops.push(name);
  },
}));

import {
  desktopHostFetch,
  desktopServerOrigin,
  followDesktopSession,
  isDesktopHost,
  resetDesktopServer,
} from "./desktop-host";

const invoke = vi.fn();

beforeEach(() => {
  resetDesktopServer();
  invoke.mockReset();
  invoke.mockImplementation(async (command: string) =>
    command === "desktop_settings"
      ? { settings: { serverUrl: "https://api.example.test/base" } }
      : { status: 200, body: '{"ok":true}' },
  );
  Object.assign(window, { __TAURI_INTERNALS__: { invoke } });
});

afterEach(() => {
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

it("sends requests through the native host with the selected server", async () => {
  expect(isDesktopHost()).toBe(true);
  const response = await desktopHostFetch("http://placeholder/v1/me?x=1", {
    method: "POST",
    body: '{"a":1}',
  });
  expect(await response.json()).toEqual({ ok: true });
  expect(invoke).toHaveBeenLastCalledWith("desktop_request", {
    request: {
      serverUrl: "https://api.example.test/base",
      path: "/v1/me?x=1",
      method: "POST",
      body: '{"a":1}',
    },
  });
  await desktopHostFetch("http://placeholder/v1/me");
  // The server is asked for once and reused.
  expect(invoke.mock.calls.filter(([command]) => command === "desktop_settings")).toHaveLength(1);
  expect(await desktopServerOrigin()).toBe("https://api.example.test");
});

it("returns an empty body for 204", async () => {
  invoke.mockImplementation(async (command: string) =>
    command === "desktop_settings"
      ? { settings: { serverUrl: "https://api.example.test" } }
      : { status: 204, body: "" },
  );
  const response = await desktopHostFetch("http://placeholder/v1/x", { method: "DELETE" });
  expect(response.status).toBe(204);
  expect(await response.text()).toBe("");
});

it("asks for the server again after a failed lookup", async () => {
  invoke.mockRejectedValueOnce(new Error("no settings"));
  await expect(desktopHostFetch("http://placeholder/v1/me")).rejects.toThrow("no settings");
  await expect(desktopHostFetch("http://placeholder/v1/me")).resolves.toBeInstanceOf(Response);
});

it("drops a cancelled request", async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    desktopHostFetch("http://placeholder/v1/me", { signal: controller.signal }),
  ).rejects.toMatchObject({ name: "AbortError" });
});

it("refuses outside the Mac app", async () => {
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  expect(isDesktopHost()).toBe(false);
  await expect(desktopHostFetch("http://placeholder/v1/me")).rejects.toThrow("not available");
  await expect(desktopServerOrigin()).rejects.toThrow("not available");
});

it("re-reads the account after a server change or a rejected session", async () => {
  tauriEvents.handlers.clear();
  const reread = vi.fn();
  const failed = vi.fn();
  const stop = followDesktopSession({ reread, failed });
  await vi.waitFor(() => expect(tauriEvents.handlers.size).toBe(2));
  await desktopHostFetch("http://placeholder/v1/me");
  tauriEvents.handlers.get("desktop-settings-changed")?.({ payload: { serverChanged: false } });
  expect(reread).not.toHaveBeenCalled();
  tauriEvents.handlers.get("desktop-settings-changed")?.({ payload: { serverChanged: true } });
  expect(reread).toHaveBeenCalledTimes(1);
  // The next request asks the host for its new server.
  await desktopHostFetch("http://placeholder/v1/me");
  expect(invoke.mock.calls.filter(([command]) => command === "desktop_settings")).toHaveLength(2);
  tauriEvents.handlers.get("desktop-session-invalidated")?.({ payload: null });
  expect(reread).toHaveBeenCalledTimes(2);
  stop();
  expect(tauriEvents.stops).toEqual(
    expect.arrayContaining(["desktop-settings-changed", "desktop-session-invalidated"]),
  );
  tauriEvents.handlers.get("desktop-session-invalidated")?.({ payload: null });
  expect(reread).toHaveBeenCalledTimes(2);
  expect(failed).not.toHaveBeenCalled();
});

it("reports a listener that could not register, and stops listeners after early cleanup", async () => {
  tauriEvents.reject = true;
  const failed = vi.fn();
  followDesktopSession({ reread: vi.fn(), failed });
  await vi.waitFor(() => expect(failed).toHaveBeenCalled());
  tauriEvents.reject = false;
  tauriEvents.stops.length = 0;
  const stop = followDesktopSession({ reread: vi.fn(), failed: vi.fn() });
  stop();
  await vi.waitFor(() => expect(tauriEvents.stops).toHaveLength(2));
});

it("follows nothing outside the Mac app", () => {
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  const stop = followDesktopSession({ reread: vi.fn(), failed: vi.fn() });
  expect(stop()).toBeUndefined();
});
