// @vitest-environment jsdom

import { createApiClient } from "@personal-os/api-client";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, expect, it, vi } from "vitest";
import { apiBaseUrl } from "../../api-origin.js";
import { resetDesktopConnection } from "./bridge.js";
import { expoRendererTransport } from "./expo-renderer-transport.js";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => {
  resetDesktopConnection();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("routes Expo desktop requests through the selected native server without fetching the WebView origin", async () => {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  const direct = vi.fn();
  vi.stubGlobal("fetch", direct);
  vi.mocked(invoke)
    .mockResolvedValueOnce({ settings: { serverUrl: "http://127.0.0.1:49999" } })
    .mockResolvedValueOnce({ status: 200, body: JSON.stringify({ user: { id: "demo" } }) });
  const transport = expoRendererTransport();
  const client = createApiClient({ baseUrl: transport.origin, fetch: transport.fetch });
  expect(await client.getMe()).toEqual({ id: "demo" });
  expect(invoke).toHaveBeenCalledWith("desktop_request", {
    request: { serverUrl: "http://127.0.0.1:49999", path: "/v1/me", method: "GET", body: null },
  });
  expect(direct).not.toHaveBeenCalled();
  expect(transport.kind).toBe("desktop-bridge");
});

it("scopes desktop caches by the server the native host selected, not the bundled default", async () => {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  vi.mocked(invoke)
    .mockResolvedValueOnce({ settings: { serverUrl: "http://127.0.0.1:49999/" } })
    .mockResolvedValueOnce({ status: 200, body: JSON.stringify({ user: { id: "demo" } }) });
  const transport = expoRendererTransport();
  expect(transport.origin).toBe("https://nohmi-api.coopersully.me");
  await createApiClient({ baseUrl: transport.origin, fetch: transport.fetch }).getMe();
  expect(transport.origin).toBe("http://127.0.0.1:49999");
});

it("uses the browser cookie transport outside the Mac host", () => {
  const transport = expoRendererTransport();
  expect(transport.kind).toBe("browser-cookie");
  expect(transport.origin).toBe(
    new URL(apiBaseUrl(import.meta.env.VITE_API_BASE_URL, false), window.location.origin).origin,
  );
});

it("resolves a relative proxied API base to an absolute scope origin", () => {
  vi.stubEnv("VITE_API_BASE_URL", "/");
  try {
    expect(expoRendererTransport().origin).toBe(window.location.origin);
  } finally {
    vi.unstubAllEnvs();
  }
});
