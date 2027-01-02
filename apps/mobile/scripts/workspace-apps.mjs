#!/usr/bin/env node
// Turns a finished nohmi archive into the app of one workspace: noMail, noTasks, noCalendar,
// noFinances or noNotes, with its own name, icon, notifications and card in the app switcher. Nothing
// is compiled again; the copy is the same app told which workspace it is. Runs on a Mac, after
// `ios-build.mjs archive`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import workspaceIcons from "../app-icons/standalone.json" with { type: "json" };

export const mainId = "app.personal-os.mobile";
/** The names under their icons. Keep them in step with packages/domain/src/workspace-apps.ts. */
export const workspaceNames = {
  mail: "noMail",
  tasks: "noTasks",
  calendar: "noCalendar",
  finances: "noFinances",
  notes: "noNotes",
};
export const workspaceAppId = (workspace) => `app.personal-os.${workspace}`;
/** nohmi asks iOS for this address to know whether the app is on the iPhone. */
export const workspaceScheme = (workspace) => `personal-os-${workspace}`;

/** What only the main app may claim: its links, its icon's shortcuts, widgets and Siri. */
const mainOnlyInfo = [
  "LSApplicationQueriesSchemes",
  "NSSupportsLiveActivities",
  "UIApplicationShortcutItems",
];
const mainOnlyParts = ["Extensions", "Metadata.appintents"];
/** Adds who wrote to a new-mail alert, so only noMail keeps it. */
const alertExtension = "NohmiNotifications.appex";
const pushEntitlements = [
  "aps-environment",
  "com.apple.developer.usernotifications.time-sensitive",
];
/** Lets an alert show the picture of whoever wrote. */
const communication = "com.apple.developer.usernotifications.communication";

/** Promote the standalone alternate that Xcode compiled into the main archive. */
function ownIcon(icons, icon) {
  const picked = icons?.CFBundleAlternateIcons?.[icon];
  if (!picked) throw new Error(`The app has no ${icon}.`);
  return { CFBundlePrimaryIcon: picked };
}

export function workspaceInfo(info, workspace) {
  const name = workspaceNames[workspace];
  const next = {
    ...info,
    CFBundleIdentifier: workspaceAppId(workspace),
    CFBundleDisplayName: name,
    CFBundleURLTypes: [{ CFBundleURLSchemes: [workspaceScheme(workspace)] }],
  };
  for (const key of mainOnlyInfo) delete next[key];
  if (workspace !== "mail") delete next.NSUserActivityTypes;
  next.CFBundleIcons = ownIcon(info.CFBundleIcons, `AppIcon-${workspaceIcons[workspace]}App`);
  // The iPad's list names only nohmi's own icon.
  delete next["CFBundleIcons~ipad"];
  return next;
}

/** Runtime code reads `workspaceApp`. */
export const workspaceConfig = (config, workspace) => ({
  ...config,
  name: workspaceNames[workspace],
  scheme: workspaceScheme(workspace),
  extra: { ...config.extra, workspaceApp: workspace },
});

/** The extension answers to its app's ID, and says which workspace that is. */
export const alertExtensionInfo = (info, workspace) => ({
  ...info,
  CFBundleIdentifier: `${workspaceAppId(workspace)}.notifications`,
  CFBundleDisplayName: workspaceNames[workspace],
  PersonalOsWorkspaceApp: workspace,
});

/**
 * The main app's Keychain group comes first, so every copy saves and reads the same sign-in. With
 * `part`, the entitlements of something inside the app, which has no alerts of its own.
 */
export function workspaceEntitlements(entitlements, workspace, part) {
  const team = entitlements["com.apple.developer.team-identifier"];
  if (!team) throw new Error("The app is not signed by a team.");
  const kept = part ? [] : [...pushEntitlements, ...(workspace === "mail" ? [communication] : [])];
  return {
    "application-identifier": `${team}.${workspaceAppId(workspace)}${part ? `.${part}` : ""}`,
    "com.apple.developer.team-identifier": team,
    "keychain-access-groups": [`${team}.${mainId}`],
    ...Object.fromEntries(
      kept.filter((key) => key in entitlements).map((key) => [key, entitlements[key]]),
    ),
    ...("get-task-allow" in entitlements && { "get-task-allow": entitlements["get-task-allow"] }),
  };
}

function run(command, args, input) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    input,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} ${args[0]} failed: ${result.stderr.trim().slice(-300)}`);
  return result.stdout;
}
const readPlist = (path) =>
  JSON.parse(run("/usr/bin/plutil", ["-convert", "json", "-o", "-", path]));
function writePlist(path, value, format = "binary1") {
  writeFileSync(path, JSON.stringify(value));
  run("/usr/bin/plutil", ["-convert", format, path]);
}

function appConfigs(directory) {
  return readdirSync(directory, { recursive: true })
    .filter((path) => path.endsWith("EXConstants.bundle/app.config"))
    .map((path) => join(directory, path));
}

/** Rewrites an app in place and signs it with `identity` ("-" for a simulator). */
export function makeWorkspaceApp(app, workspace, identity) {
  if (!Object.hasOwn(workspaceNames, workspace)) throw new Error(`No app for "${workspace}".`);
  const signed = readSignature(app);
  for (const part of mainOnlyParts) rmSync(join(app, part), { recursive: true, force: true });
  const extension = keepAlertExtension(app, workspace);
  const info = join(app, "Info.plist");
  writePlist(info, workspaceInfo(readPlist(info), workspace));
  const configs = appConfigs(app);
  if (configs.length !== 1) throw new Error("The app's own configuration was not found.");
  writeFileSync(
    configs[0],
    JSON.stringify(workspaceConfig(JSON.parse(readFileSync(configs[0], "utf8")), workspace)),
  );
  // Its profile is the main app's. Exporting gives it one of its own.
  rmSync(join(app, "embedded.mobileprovision"), { force: true });
  // Inside first: the app's signature covers what it holds.
  if (extension) {
    const inner = readSignature(extension);
    const own = join(extension, "Info.plist");
    writePlist(own, alertExtensionInfo(readPlist(own), workspace));
    rmSync(join(extension, "embedded.mobileprovision"), { force: true });
    sign(extension, identity, workspaceEntitlements(inner, workspace, "notifications"));
  }
  sign(app, identity, workspaceEntitlements(signed, workspace));
}

/** Removes every extension but the one noMail's alerts need, and returns where that one is. */
function keepAlertExtension(app, workspace) {
  const plugins = join(app, "PlugIns");
  if (!existsSync(plugins)) return null;
  const kept = workspace === "mail" ? alertExtension : null;
  for (const name of readdirSync(plugins))
    if (name !== kept) rmSync(join(plugins, name), { recursive: true, force: true });
  if (kept && existsSync(join(plugins, kept))) return join(plugins, kept);
  rmSync(plugins, { recursive: true, force: true });
  return null;
}

function sign(bundle, identity, entitlements) {
  const file = join(tmpdir(), `nohmi-entitlements-${process.pid}.plist`);
  try {
    writePlist(file, entitlements, "xml1");
    run("/usr/bin/codesign", [
      "--force",
      "--sign",
      identity,
      "--entitlements",
      file,
      "--generate-entitlement-der",
      bundle,
    ]);
  } finally {
    rmSync(file, { force: true });
  }
}

function readSignature(app) {
  const xml = run("/usr/bin/codesign", ["-d", "--entitlements", "-", "--xml", app]);
  return JSON.parse(run("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], xml));
}

/** Copies the archive beside the original as `nohmi-<workspace>.xcarchive` and returns its path. */
export function makeWorkspaceArchive(archive, workspace) {
  const target = join(archive, "..", `nohmi-${workspace}.xcarchive`);
  rmSync(target, { recursive: true, force: true });
  // A clone: only what changes takes disk space.
  run("/bin/cp", ["-cR", archive, target]);
  const manifest = join(target, "Info.plist");
  const value = (key) =>
    run("/usr/bin/plutil", ["-extract", `ApplicationProperties.${key}`, "raw", manifest]).trim();
  const app = join(target, "Products", value("ApplicationPath"));
  if (!existsSync(app)) throw new Error("The archive has no app.");
  makeWorkspaceApp(app, workspace, value("SigningIdentity"));
  run("/usr/bin/plutil", [
    "-replace",
    "ApplicationProperties.CFBundleIdentifier",
    "-string",
    workspaceAppId(workspace),
    manifest,
  ]);
  return target;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [workspace, archive = resolve(import.meta.dirname, "../build/nohmi.xcarchive")] =
    process.argv.slice(2);
  if (!Object.hasOwn(workspaceNames, workspace ?? "")) {
    console.error(`Usage: workspace-apps.mjs ${Object.keys(workspaceNames).join("|")} [archive]`);
    process.exit(1);
  }
  console.log(makeWorkspaceArchive(resolve(archive), workspace));
}
