import { beforeEach, expect, it, vi } from "vitest";
import { shareSessionWithWidgets as elsewhere } from "./mail-widget-session";
import { shareSessionWithWidgets } from "./mail-widget-session.ios";

const h = vi.hoisted(() => ({
  ios: { bundleIdentifier: "app.personal-os.mobile", appleTeamId: "TEAM" } as
    | { bundleIdentifier?: string; appleTeamId?: string }
    | undefined,
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
  set: vi.fn(),
  get: vi.fn((_key: string): string | null => null),
  remove: vi.fn(),
  groups: [] as string[],
  reloadWidget: vi.fn(),
  digest: vi.fn(async (_: string, value: string) => `digest(${value})`),
}));
vi.mock("expo-crypto", () => ({
  randomUUID: () => crypto.randomUUID(),
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digestStringAsync: (algorithm: string, value: string) => h.digest(algorithm, value),
}));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device-only",
  setItemAsync: h.setItemAsync,
  deleteItemAsync: h.deleteItemAsync,
}));
vi.mock("@bacons/apple-targets", () => ({
  ExtensionStorage: class {
    static reloadWidget = h.reloadWidget;
    constructor(group: string) {
      h.groups.push(group);
    }
    set = h.set;
    get = h.get;
    remove = h.remove;
  },
}));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { ios: h.ios };
    },
  },
}));

const keychain = {
  keychainService: "app.personal-os.widget-session",
  accessGroup: "TEAM.app.personal-os.mobile",
  keychainAccessible: "device-only",
};
beforeEach(() => {
  vi.clearAllMocks();
  h.groups = [];
  h.ios = { bundleIdentifier: "app.personal-os.mobile", appleTeamId: "TEAM" };
});

it("shares the session through the app's own groups, keeping the token unlock-only", async () => {
  await shareSessionWithWidgets("https://api.example.test", "session");
  expect(h.groups).toEqual(["group.app.personal-os.mobile"]);
  expect(h.setItemAsync).toHaveBeenCalledWith(
    "current",
    JSON.stringify({ origin: "https://api.example.test", token: "session" }),
    keychain,
  );
  // Only an identity marker reaches the App Group, never the token itself.
  expect(h.set).toHaveBeenCalledWith(
    "mailGlanceIdentity",
    "https://api.example.test|digest(session)",
  );
  expect(h.reloadWidget).toHaveBeenCalledOnce();
});

it("withdraws the marker before the token at sign-out", async () => {
  const order: string[] = [];
  h.remove.mockImplementation(() => order.push("marker"));
  h.deleteItemAsync.mockImplementation(async () => order.push("token"));
  await shareSessionWithWidgets("https://api.example.test", null);
  expect(order).toEqual(["marker", "token"]);
  expect(h.deleteItemAsync).toHaveBeenCalledWith("current", keychain);
  expect(h.setItemAsync).not.toHaveBeenCalled();
  expect(h.reloadWidget).toHaveBeenCalledOnce();
});

it("never lets an unprovisioned Keychain group fail the app's sign-in", async () => {
  h.setItemAsync.mockRejectedValue(new Error("missing entitlement"));
  await expect(shareSessionWithWidgets("https://api.example.test", "session")).resolves.toBe(
    undefined,
  );
  expect(h.set).not.toHaveBeenCalledWith("mailGlanceIdentity", expect.anything());
  expect(h.reloadWidget).toHaveBeenCalledOnce();
});

it("shares nothing without a bundle ID and team, or off iPhone", async () => {
  h.ios = { bundleIdentifier: "app.personal-os.mobile" };
  await shareSessionWithWidgets("https://api.example.test", "session");
  await elsewhere("https://api.example.test", "session");
  expect(h.setItemAsync).not.toHaveBeenCalled();
  expect(h.reloadWidget).not.toHaveBeenCalled();
});

it("lets a later withdrawal win over an earlier share that is still in flight", async () => {
  let finishDigest = () => {};
  h.digest.mockImplementationOnce(
    () => new Promise<string>((resolve) => (finishDigest = () => resolve("slow"))),
  );
  const order: string[] = [];
  h.set.mockImplementation((key) => order.push(key));
  h.remove.mockImplementation(() => order.push("withdraw marker"));
  h.deleteItemAsync.mockImplementation(async () => order.push("withdraw token"));
  h.setItemAsync.mockResolvedValue(undefined);
  const share = shareSessionWithWidgets("https://api.example.test", "old");
  const withdraw = shareSessionWithWidgets("https://api.example.test", null);
  await vi.waitFor(() => expect(h.digest).toHaveBeenCalled());
  // The withdrawal waits for the share instead of racing it.
  expect(h.remove).not.toHaveBeenCalled();
  finishDigest();
  await Promise.all([share, withdraw]);
  expect(order).toEqual([
    "withdraw marker",
    "todaySessionGeneration",
    "mailGlanceIdentity",
    "withdraw marker",
    "withdraw token",
  ]);
});

it("leaves widgets signed out, not on the previous person, when a switch cannot be written", async () => {
  const order: string[] = [];
  h.get.mockReturnValue("https://a.test|digest(token-a)");
  h.remove.mockImplementation(() => order.push("withdraw marker"));
  h.setItemAsync.mockImplementation(async () => {
    order.push("write token");
    throw new Error("Keychain is locked");
  });
  h.deleteItemAsync.mockImplementation(async () => order.push("withdraw token"));
  // The app's own sign-in is unaffected; only the widgets lose access.
  await expect(shareSessionWithWidgets("https://b.test", "token-b")).resolves.toBeUndefined();
  // The old marker goes before the write, and again with the old token after it fails.
  expect(order).toEqual(["withdraw marker", "write token", "withdraw marker", "withdraw token"]);
  expect(h.set).not.toHaveBeenCalledWith("mailGlanceIdentity", expect.anything());
  expect(h.reloadWidget).toHaveBeenCalledOnce();
});

it("keeps the same person's marker in place while refreshing their session", async () => {
  h.setItemAsync.mockResolvedValue(undefined);
  h.get.mockImplementation((key) =>
    key === "mailGlanceIdentity"
      ? "https://a.test|digest(token-a)"
      : key === "todaySessionGeneration"
        ? "stable"
        : null,
  );
  await shareSessionWithWidgets("https://a.test", "token-a");
  expect(h.remove).not.toHaveBeenCalled();
  expect(h.set).toHaveBeenCalledTimes(1);
  expect(h.set).toHaveBeenCalledWith("mailGlanceIdentity", "https://a.test|digest(token-a)");
});

it("rotates Today generations across switches and sign-out even when a token returns", async () => {
  const values = new Map<string, string>();
  h.set.mockImplementation((k, v) => values.set(k, v));
  h.get.mockImplementation((key) => values.get(key) ?? null);
  h.remove.mockImplementation((k) => values.delete(k));
  h.setItemAsync.mockResolvedValue(undefined);
  const share = async (token: string | null) => {
    await shareSessionWithWidgets("https://a.test", token);
    return values.get("todaySessionGeneration");
  };
  const a = await share("a");
  expect(a).toBeTruthy();
  expect(await share("a")).toBe(a);
  values.set("todayRejectedGeneration", a ?? "");
  expect(await share("a")).not.toBe(a);
  const b = await share("b");
  const again = await share("a");
  await share(null);
  expect(values.has("mailGlanceIdentity")).toBe(false);
  expect(new Set([a, b, again, await share("a")]).size).toBe(4);
});
