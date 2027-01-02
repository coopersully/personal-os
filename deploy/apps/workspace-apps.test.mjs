import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  alertExtensionInfo,
  workspaceAppId,
  workspaceConfig,
  workspaceEntitlements,
  workspaceInfo,
  workspaceNames,
  workspaceScheme,
} from "../../apps/mobile/scripts/workspace-apps.mjs";

const icon = (name) => ({ CFBundleIconFiles: [`${name}60x60`], CFBundleIconName: name });
const info = {
  CFBundleIdentifier: "app.personal-os.mobile",
  CFBundleDisplayName: "nohmi",
  CFBundleVersion: "24.20261230.1",
  CFBundleURLTypes: [{ CFBundleURLSchemes: ["personal-os"] }],
  LSApplicationQueriesSchemes: ["personal-os-mail"],
  NSUserActivityTypes: ["INSendMessageIntent"],
  UIApplicationShortcutItems: [{}],
  CFBundleIcons: {
    CFBundlePrimaryIcon: icon("AppIcon"),
    CFBundleAlternateIcons: {
      "AppIcon-Mail": icon("AppIcon-Mail"),
      "AppIcon-MailApp": icon("AppIcon-MailApp"),
      "AppIcon-TasksApp": icon("AppIcon-TasksApp"),
      "AppIcon-Notes": icon("AppIcon-Notes"),
    },
  },
  "CFBundleIcons~ipad": { CFBundlePrimaryIcon: icon("AppIcon") },
};

test("a workspace app has its own name, icon and ID, and answers no nohmi links", () => {
  assert.deepEqual(workspaceInfo(info, "mail"), {
    CFBundleIdentifier: "app.personal-os.mail",
    CFBundleDisplayName: "noMail",
    CFBundleVersion: "24.20261230.1",
    CFBundleURLTypes: [{ CFBundleURLSchemes: ["personal-os-mail"] }],
    NSUserActivityTypes: ["INSendMessageIntent"],
    CFBundleIcons: { CFBundlePrimaryIcon: icon("AppIcon-MailApp") },
  });
  // Only a new email shows who wrote.
  assert.equal("NSUserActivityTypes" in workspaceInfo(info, "tasks"), false);
  assert.throws(() => workspaceInfo(info, "notes"), /no AppIcon-NotesApp/);
});

test("it knows its workspace, and keeps the push setting it was built with", () => {
  assert.deepEqual(
    workspaceConfig({ name: "nohmi", extra: { apnsEnvironment: "production", a: 1 } }, "tasks"),
    {
      name: "noTasks",
      scheme: "personal-os-tasks",
      extra: { apnsEnvironment: "production", a: 1, workspaceApp: "tasks" },
    },
  );
});

test("it shares the main app's sign-in, keeps its own alerts and claims nothing else", () => {
  const signed = {
    "application-identifier": "TEAM.app.personal-os.mobile",
    "com.apple.developer.team-identifier": "TEAM",
    "com.apple.developer.associated-domains": ["applinks:nohmi.example"],
    "com.apple.security.application-groups": ["group.app.personal-os.mobile"],
    "aps-environment": "production",
    "com.apple.developer.usernotifications.time-sensitive": true,
    "com.apple.developer.usernotifications.communication": true,
    "get-task-allow": false,
  };
  assert.deepEqual(workspaceEntitlements(signed, "finances"), {
    "application-identifier": "TEAM.app.personal-os.finances",
    "com.apple.developer.team-identifier": "TEAM",
    "keychain-access-groups": ["TEAM.app.personal-os.mobile"],
    "aps-environment": "production",
    "com.apple.developer.usernotifications.time-sensitive": true,
    "get-task-allow": false,
  });
  assert.equal(
    workspaceEntitlements(signed, "mail")["com.apple.developer.usernotifications.communication"],
    true,
  );
  assert.deepEqual(workspaceEntitlements(signed, "mail", "notifications"), {
    "application-identifier": "TEAM.app.personal-os.mail.notifications",
    "com.apple.developer.team-identifier": "TEAM",
    "keychain-access-groups": ["TEAM.app.personal-os.mobile"],
    "get-task-allow": false,
  });
  assert.throws(() => workspaceEntitlements({}, "mail"), /not signed/);
});

test("the part that adds who wrote belongs to noMail", () => {
  assert.deepEqual(alertExtensionInfo({ CFBundleIdentifier: "x", a: 1 }, "mail"), {
    CFBundleIdentifier: "app.personal-os.mail.notifications",
    CFBundleDisplayName: "noMail",
    PersonalOsWorkspaceApp: "mail",
    a: 1,
  });
});

test("every workspace app has its icon drawn and the name the rest of nohmi uses", () => {
  const domain = readFileSync(
    new URL("../../packages/domain/src/workspace-apps.ts", import.meta.url),
    "utf8",
  );
  for (const [workspace, name] of Object.entries(workspaceNames)) {
    assert.ok(domain.includes(`${workspace}: "${name}"`), name);
    assert.equal(workspaceScheme(workspace), `personal-os-${workspace}`);
    assert.equal(workspaceAppId(workspace), `app.personal-os.${workspace}`);
    const id = `${name.slice(2)}App`;
    const alternate = `AppIcon-${id}`;
    const archive = {
      ...info,
      CFBundleIcons: { CFBundleAlternateIcons: { [alternate]: icon(alternate) } },
    };
    assert.deepEqual(workspaceInfo(archive, workspace).CFBundleIcons, {
      CFBundlePrimaryIcon: icon(alternate),
    });
    assert.ok(existsSync(new URL(`../../apps/mobile/app-icons/${id}.png`, import.meta.url)), name);
  }
});
