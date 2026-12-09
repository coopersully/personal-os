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
  remove: vi.fn(),
  groups: [] as string[],
  reloadWidget: vi.fn(),
  digest: vi.fn(async (_: string, value: string) => `digest(${value})`),
}));
vi.mock("expo-crypto", () => ({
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
  expect(h.set).not.toHaveBeenCalled();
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
  h.set.mockImplementation(() => order.push("share marker"));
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
  expect(order).toEqual(["share marker", "withdraw marker", "withdraw token"]);
});
