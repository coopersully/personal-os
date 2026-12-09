import { afterEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ fail: true }));
vi.mock("@personal-os/web/expo-host", () => {
  if (h.fail) throw new Error("chunk failed");
  return { ExpoWebHost: () => null };
});

afterEach(() => vi.resetModules());

it("forgets a failed load, so a later caller starts a new one", async () => {
  const loader = await import("./web-host-loader");
  const failed = loader.loadWebHost();
  await expect(failed).rejects.toThrow();
  expect(loader.loadedWebHost()).toBeNull();
  const retry = loader.loadWebHost();
  expect(retry).not.toBe(failed);
  await retry.catch(() => {});
});

it("keeps the loaded host and shares one load between callers", async () => {
  h.fail = false;
  const loader = await import("./web-host-loader");
  const first = loader.loadWebHost();
  expect(loader.loadWebHost()).toBe(first);
  const host = await first;
  expect(loader.loadedWebHost()).toBe(host);
});
