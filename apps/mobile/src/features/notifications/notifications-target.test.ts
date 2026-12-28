import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const require = createRequire(import.meta.url);
const mobile = resolve(import.meta.dirname, "../../..");
type Target = (config: { ios?: { bundleIdentifier?: string } }) => {
  type: string;
  bundleIdentifier: string;
  entitlements: Record<string, string[]>;
};
const target: Target = require("../../../targets/notifications/expo-target.config.js");

it("builds a notification extension that can read the alert key", () => {
  const built = target({ ios: { bundleIdentifier: "app.personal-os.mobile" } });
  expect(built.type).toBe("notification-service");
  expect(built.bundleIdentifier).toBe(".notifications");
  const group = "$(AppIdentifierPrefix)app.personal-os.mobile";
  expect(built.entitlements["keychain-access-groups"]).toEqual([group]);
  const info = readFileSync(resolve(mobile, "targets/notifications/Info.plist"), "utf8");
  expect(info).toContain(`<string>${group}</string>`);
  expect(() => target({})).toThrow("ios.bundleIdentifier is required");
});

it("has a picture for every workspace that can notify, and one the app itself can use", () => {
  for (const name of ["today", "mail", "tasks", "calendar", "finances", "notes"])
    expect(existsSync(resolve(mobile, `targets/notifications/assets/workspace-${name}.png`))).toBe(
      true,
    );
  expect(existsSync(resolve(mobile, "modules/workspace-alerts/ios/workspace-tasks.png"))).toBe(
    true,
  );
});
