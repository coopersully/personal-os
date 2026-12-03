// @vitest-environment jsdom

import { createApiClient } from "@personal-os/api-client";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, expect, it, vi } from "vitest";
import { expoRendererTransport } from "./expo-renderer-transport.js";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => {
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
});
