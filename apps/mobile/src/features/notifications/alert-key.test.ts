import { beforeEach, expect, it, vi } from "vitest";
import { alertKey, forgetAlerts, showWorkspace } from "./alert-key.ios";

const h = vi.hoisted(() => ({
  saved: new Map<string, string>(),
  options: vi.fn(),
  native: { dress: vi.fn(async () => {}), forgetSenders: vi.fn(async () => {}) },
}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => h.native }));
vi.mock("expo-constants", () => ({
  default: { expoConfig: { ios: { bundleIdentifier: "app.example", appleTeamId: "TEAM" } } },
}));
vi.mock("expo-crypto", () => ({ getRandomBytesAsync: async () => new Uint8Array(32).fill(10) }));
vi.mock("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: "after-first-unlock",
  getItemAsync: async (name: string) => h.saved.get(name) ?? null,
  setItemAsync: async (name: string, value: string, options: unknown) => {
    h.options(options);
    h.saved.set(name, value);
  },
  deleteItemAsync: async (name: string) => void h.saved.delete(name),
}));
beforeEach(() => {
  h.saved.clear();
  vi.clearAllMocks();
});

it("makes one key the locked extension can read, and forgets it with the senders", async () => {
  const key = await alertKey();
  expect(key).toBe("0a".repeat(32));
  expect(await alertKey()).toBe(key);
  expect(h.options).toHaveBeenCalledExactlyOnceWith({
    keychainService: "app.personal-os.alert-key",
    accessGroup: "TEAM.app.example",
    keychainAccessible: "after-first-unlock",
  });
  await forgetAlerts();
  expect(h.saved.size).toBe(0);
  expect(h.native.forgetSenders).toHaveBeenCalledOnce();
});

it("leaves scheduled alerts plain when iOS refuses the icon", async () => {
  await showWorkspace({}, "tasks");
  expect(h.native.dress).not.toHaveBeenCalled();
  h.native.dress.mockRejectedValueOnce(new Error("refused"));
  await expect(showWorkspace({ alert: 1 }, "tasks")).resolves.toBeUndefined();
  expect(h.native.dress).toHaveBeenCalledWith({ alert: 1 }, "tasks");
});
