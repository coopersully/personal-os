import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import {
  workspaceAppId,
  workspaceConfig,
  workspaceEntitlements,
  workspaceInfo,
  workspaceNames,
} from "../../apps/mobile/scripts/workspace-apps.mjs";

const icon = (name) => ({ CFBundleIconFiles: [`${name}60x60`], CFBundleIconName: name });
const info = {
  CFBundleIdentifier: "app.personal-os.mobile",
  CFBundleDisplayName: "nohmi",
  CFBundleVersion: "24.20261230.1",
  CFBundleURLTypes: [{ CFBundleURLSchemes: ["personal-os"] }],
  UIApplicationShortcutItems: [{}],
  CFBundleIcons: {
    CFBundlePrimaryIcon: icon("AppIcon"),
    CFBundleAlternateIcons: { "AppIcon-Mail": icon("AppIcon-Mail") },
  },
  "CFBundleIcons~ipad": { CFBundlePrimaryIcon: icon("AppIcon") },
};

test("a workspace app has its own name, icon and ID, and answers no nohmi links", () => {
  assert.deepEqual(workspaceInfo(info, "mail"), {
    CFBundleIdentifier: "app.personal-os.mail",
    CFBundleDisplayName: "Mail",
    CFBundleVersion: "24.20261230.1",
    CFBundleIcons: { CFBundlePrimaryIcon: icon("AppIcon-Mail") },
  });
  assert.throws(() => workspaceInfo(info, "notes"), /no AppIcon-Notes/);
});

test("it knows its workspace and never registers for push", () => {
  assert.deepEqual(
    workspaceConfig({ name: "nohmi", extra: { apnsEnvironment: "production", a: 1 } }, "tasks"),
    { name: "nohmi", extra: { apnsEnvironment: null, a: 1, workspaceApp: "tasks" } },
  );
});

test("it shares the main app's sign-in and claims nothing else of it", () => {
  const signed = {
    "application-identifier": "TEAM.app.personal-os.mobile",
    "com.apple.developer.team-identifier": "TEAM",
    "com.apple.developer.associated-domains": ["applinks:nohmi.example"],
    "com.apple.security.application-groups": ["group.app.personal-os.mobile"],
    "aps-environment": "production",
    "get-task-allow": false,
  };
  assert.deepEqual(workspaceEntitlements(signed, "finances"), {
    "application-identifier": "TEAM.app.personal-os.finances",
    "com.apple.developer.team-identifier": "TEAM",
    "keychain-access-groups": ["TEAM.app.personal-os.mobile"],
    "get-task-allow": false,
  });
  assert.throws(() => workspaceEntitlements({}, "mail"), /not signed/);
});

test("every workspace app has its icon drawn", () => {
  for (const [workspace, name] of Object.entries(workspaceNames)) {
    assert.equal(workspaceAppId(workspace), `app.personal-os.${workspace}`);
    assert.ok(
      existsSync(new URL(`../../apps/mobile/app-icons/${name}.png`, import.meta.url)),
      name,
    );
  }
});
