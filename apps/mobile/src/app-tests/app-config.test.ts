import { afterEach, expect, it, vi } from "vitest";
import appConfig from "../../app.config";
import base from "../../app.json";

const config = () => appConfig({ config: base.expo } as never);
afterEach(() => {
  vi.unstubAllEnvs();
});

it("claims record links only on an HTTPS web origin baked into the build", () => {
  vi.stubEnv("EXPO_PUBLIC_APP_URL", "https://nohmi.example");
  expect(config().ios?.associatedDomains).toEqual(["applinks:nohmi.example"]);
  expect(config().ios?.bundleIdentifier).toBe("app.personal-os.mobile");
  vi.stubEnv("EXPO_PUBLIC_APP_URL", "https://app.nohmi.xyz");
  expect(config().ios?.associatedDomains).toEqual([
    "applinks:app.nohmi.xyz",
    "applinks:nohmi.xyz",
    "applinks:nohmi.coopersully.me",
  ]);
  vi.stubEnv("EXPO_PUBLIC_APP_URL", "http://localhost:8081");
  expect(config().ios?.associatedDomains).toBeUndefined();
  vi.stubEnv("EXPO_PUBLIC_APP_URL", undefined);
  expect(config().ios?.associatedDomains).toBeUndefined();
});

it("lets the app show the due ritual as a Live Activity", () => {
  expect(config().ios?.infoPlist?.NSSupportsLiveActivities).toBe(true);
});

it("lets the alert for a broken connection through a Focus", () => {
  expect(config().ios?.entitlements?.["com.apple.developer.usernotifications.time-sensitive"]).toBe(
    true,
  );
});

it("lets notifications show a workspace's icon or a sender's picture", () => {
  expect(config().ios?.infoPlist?.NSUserActivityTypes).toEqual(["INSendMessageIntent"]);
  expect(config().ios?.entitlements?.["com.apple.developer.usernotifications.communication"]).toBe(
    true,
  );
});
