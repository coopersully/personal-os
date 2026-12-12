import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  store: new Map<string, string>(),
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  randomUUID: vi.fn(() => "generated-device"),
}));
vi.mock("expo-crypto", () => ({ randomUUID: h.randomUUID }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: h.getItemAsync,
  setItemAsync: h.setItemAsync,
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  h.store.clear();
  h.getItemAsync.mockImplementation(async (key: string) => h.store.get(key) ?? null);
  h.setItemAsync.mockImplementation(async (key: string, value: string) => {
    h.store.set(key, value);
  });
});

it("reuses the stored ritual device id without minting a new one", async () => {
  h.store.set("ritual-settings-device", "stored-device");
  const { ritualDeviceId } = await import("./device");
  await expect(ritualDeviceId()).resolves.toBe("stored-device");
  expect(h.randomUUID).not.toHaveBeenCalled();
  expect(h.setItemAsync).not.toHaveBeenCalled();
});

it("mints and stores one id for this installation, shared by every caller", async () => {
  const { ritualDeviceId } = await import("./device");
  const [first, second] = await Promise.all([ritualDeviceId(), ritualDeviceId()]);
  expect(first).toBe("generated-device");
  expect(second).toBe("generated-device");
  await expect(ritualDeviceId()).resolves.toBe("generated-device");
  expect(h.randomUUID).toHaveBeenCalledOnce();
  expect(h.setItemAsync).toHaveBeenCalledExactlyOnceWith(
    "ritual-settings-device",
    "generated-device",
  );
});

it("forgets a failed read so the next caller tries the keychain again", async () => {
  h.getItemAsync.mockRejectedValueOnce(new Error("Keychain locked"));
  const { ritualDeviceId } = await import("./device");
  await expect(ritualDeviceId()).rejects.toThrow("Keychain locked");
  await expect(ritualDeviceId()).resolves.toBe("generated-device");
  expect(h.getItemAsync).toHaveBeenCalledTimes(2);
});
