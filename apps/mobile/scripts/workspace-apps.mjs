#!/usr/bin/env node
// Turns a finished nohmi archive into the app of one workspace: Mail, Tasks, Calendar, Finances or
// Notes, with its own name, icon and card in the app switcher. Nothing is compiled again; the copy
// is the same app told which workspace it is. Runs on a Mac, after `ios-build.mjs archive`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const mainId = "app.personal-os.mobile";
export const workspaceNames = {
  mail: "Mail",
  tasks: "Tasks",
  calendar: "Calendar",
  finances: "Finances",
  notes: "Notes",
};
export const workspaceAppId = (workspace) => `app.personal-os.${workspace}`;

/** What only the main app may claim: its links, its icon's shortcuts, widgets, alerts and Siri. */
const mainOnlyInfo = [
  "CFBundleURLTypes",
  "NSSupportsLiveActivities",
  "NSUserActivityTypes",
  "UIApplicationShortcutItems",
];
const mainOnlyParts = ["PlugIns", "Extensions", "Metadata.appintents"];

/** The workspace's icon is already in the app, among the ones a person can pick. */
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
  };
  for (const key of mainOnlyInfo) delete next[key];
  for (const key of Object.keys(info).filter((name) => /^CFBundleIcons(~|$)/.test(name)))
    next[key] = ownIcon(info[key], `AppIcon-${name}`);
  if (!next.CFBundleIcons) throw new Error("The app names no icons.");
  return next;
}

/**
 * Runtime code reads `workspaceApp`. Without an APNs environment the copy never registers for push,
 * so an alert arrives once, from the main app.
 */
export const workspaceConfig = (config, workspace) => ({
  ...config,
  extra: { ...config.extra, workspaceApp: workspace, apnsEnvironment: null },
});

/** The main app's Keychain group comes first, so every copy saves and reads the same sign-in. */
export function workspaceEntitlements(entitlements, workspace) {
  const team = entitlements["com.apple.developer.team-identifier"];
  if (!team) throw new Error("The app is not signed by a team.");
  return {
    "application-identifier": `${team}.${workspaceAppId(workspace)}`,
    "com.apple.developer.team-identifier": team,
    "keychain-access-groups": [`${team}.${mainId}`],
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
  const entitlements = join(tmpdir(), `nohmi-${workspace}-${process.pid}.plist`);
  try {
    writePlist(entitlements, workspaceEntitlements(signed, workspace), "xml1");
    run("/usr/bin/codesign", [
      "--force",
      "--sign",
      identity,
      "--entitlements",
      entitlements,
      "--generate-entitlement-der",
      app,
    ]);
  } finally {
    rmSync(entitlements, { force: true });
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
