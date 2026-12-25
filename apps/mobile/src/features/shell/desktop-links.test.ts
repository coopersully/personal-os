// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ linking: {} as { openURL: (url: string) => Promise<unknown> } }));
vi.mock("react-native", () => ({ Linking: h.linking }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

import { openLinksInSystemBrowser } from "./desktop-links";

const windowOpen = vi.fn(async (_url: string) => {});

beforeEach(() => {
  windowOpen.mockClear();
  h.linking.openURL = windowOpen;
});
afterEach(() => {
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

it("opens every outside link of the Mac app in the system browser", async () => {
  const invoke = vi.fn(async () => {});
  Object.assign(window, { __TAURI_INTERNALS__: { invoke } });
  openLinksInSystemBrowser();
  await h.linking.openURL("https://example.test/agenda");
  expect(invoke).toHaveBeenCalledWith("plugin:opener|open_url", {
    url: "https://example.test/agenda",
  });
  expect(windowOpen).not.toHaveBeenCalled();
});

it("tells the caller when the Mac app refuses an address", async () => {
  Object.assign(window, {
    __TAURI_INTERNALS__: { invoke: vi.fn(async () => Promise.reject(new Error("not allowed"))) },
  });
  openLinksInSystemBrowser();
  await expect(h.linking.openURL("https://example.test")).rejects.toThrow("not allowed");
});

it("leaves a browser's links alone", async () => {
  openLinksInSystemBrowser();
  await h.linking.openURL("https://example.test");
  expect(windowOpen).toHaveBeenCalledWith("https://example.test");
});
