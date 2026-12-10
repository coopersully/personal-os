import { beforeEach, expect, it, vi } from "vitest";
import { sessionStorage } from "./storage";

const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
  share: vi.fn(),
}));
vi.mock("react-native", () => ({ Platform: h.platform }));
vi.mock("../widgets/mail-widget-session", () => ({ shareSessionWithWidgets: h.share }));
vi.mock("expo-secure-store", () => ({ ...h, WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device-only" }));
beforeEach(() => {
  vi.clearAllMocks();
  h.platform.OS = "ios";
});
it("keeps native session tokens in origin-scoped, device-only Keychain entries", async () => {
  h.getItemAsync.mockResolvedValue("session");
  const storage = sessionStorage("https://api.example.test");
  await storage.write("session");
  const key = h.setItemAsync.mock.calls[0][0];
  expect(key).toMatch(/^personal-os\.session\.v1\./);
  expect(h.setItemAsync).toHaveBeenCalledWith(key, "session", {
    keychainAccessible: "device-only",
  });
  expect(await storage.read()).toBe("session");
  expect(h.getItemAsync).toHaveBeenCalledWith(key);
  await storage.write(null);
  expect(h.deleteItemAsync).toHaveBeenCalledWith(key);
  // Widgets receive the same session, and lose it at sign-out.
  expect(h.share.mock.calls).toEqual([
    ["https://api.example.test", "session"],
    ["https://api.example.test", "session"],
    ["https://api.example.test", null],
  ]);
  await sessionStorage("https://different.example.test").write("other");
  expect(h.setItemAsync.mock.calls[1][0]).not.toBe(key);
});
it("keeps browser preview tokens in memory only and discards them with the instance", async () => {
  h.platform.OS = "web";
  const storage = sessionStorage("https://api.example.test");
  expect(await storage.read()).toBeNull();
  await storage.write("session");
  expect(await storage.read()).toBe("session");
  expect(await sessionStorage("https://api.example.test").read()).toBeNull();
  await storage.write(null);
  expect(await storage.read()).toBeNull();
  expect(h.setItemAsync).not.toHaveBeenCalled();
  expect(h.getItemAsync).not.toHaveBeenCalled();
  expect(h.deleteItemAsync).not.toHaveBeenCalled();
  expect(h.share).not.toHaveBeenCalled();
});

it("withdraws widget access when this origin has no saved session", async () => {
  h.getItemAsync.mockResolvedValue(null);
  expect(await sessionStorage("https://api.example.test").read()).toBeNull();
  // A session another origin left with the widgets does not outlive the switch.
  expect(h.share.mock.calls).toEqual([["https://api.example.test", null]]);
});

it("finishes the widget handoff before restore returns the token", async () => {
  h.getItemAsync.mockResolvedValue("session");
  let finish = () => {};
  h.share.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
  let restored = false;
  const read = sessionStorage("https://api.example.test")
    .read()
    .then(() => (restored = true));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(restored).toBe(false);
  finish();
  await read;
  expect(restored).toBe(true);
});

it("withdraws widget access at sign-out even when deleting the token fails", async () => {
  const failure = new Error("Keychain unavailable");
  h.deleteItemAsync.mockRejectedValueOnce(failure);
  await expect(sessionStorage("https://api.example.test").write(null)).rejects.toBe(failure);
  expect(h.share.mock.calls).toEqual([["https://api.example.test", null]]);
});
