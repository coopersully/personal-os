import { createRequire } from "node:module";
import { expect, it } from "vitest";

// The App Intents extension runs Mail's Focus filter while nohmi isn't running, so it must share
// the widgets' App Group (where the Focus account choice lives) and session Keychain group.
const require = createRequire(import.meta.url);
type Target = (config: { ios?: { bundleIdentifier?: string } }) => {
  type: string;
  bundleIdentifier: string;
  entitlements: Record<string, string[]>;
};
const intents: Target = require("../../../targets/intents/expo-target.config.js");
const widgets: Target = require("../../../targets/widgets/expo-target.config.js");

it("builds an App Intents extension that shares the widgets' groups", () => {
  const config = { ios: { bundleIdentifier: "app.personal-os.mobile" } };
  const target = intents(config);
  expect(target.type).toBe("app-intent");
  expect(target.bundleIdentifier).toBe(".intents");
  expect(target.entitlements).toEqual(widgets(config).entitlements);
  expect(target.entitlements["com.apple.security.application-groups"]).toEqual([
    "group.app.personal-os.mobile",
  ]);
});

it("refuses to build without the app's bundle ID", () => {
  expect(() => intents({})).toThrow("ios.bundleIdentifier is required");
});
