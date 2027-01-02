#!/usr/bin/env node
// Builds and installs the Mac and iPhone apps for the revision production serves. launchd runs one
// pass every few minutes; each pass resumes from state.json. See README.md.
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  affectsApps,
  buildNumber,
  canInstallPhone,
  canReplaceMac,
  eventually,
  hasPower,
  lostAppleConnection,
  lostConnection,
  maximumAttempts,
  missingApps,
  needsUnlock,
  nextStep,
  placedOn,
  recordFailure,
  recordLostConnection,
  reselect,
} from "./plan.mjs";

const home =
  process.env.NOHMI_SHIP_HOME ?? join(homedir(), "Library/Application Support/nohmi-app-ship");
const files = {
  config: join(home, "config.json"),
  state: join(home, "state.json"),
  hold: join(home, "hold"),
  lock: join(home, "lock"),
  log: join(home, "build.log"),
};
const desktopId = "app.personal-os.desktop";
const phoneId = "app.personal-os.mobile";
const minute = 60_000;
/** Which revision the archive in the worktree holds, for the workspace apps made from it. */
const archiveRecord = "build/archive.json";

const readJson = (path, fallback) =>
  existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback;
function saveState(state) {
  const next = `${files.state}.next`;
  writeFileSync(next, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  renameSync(next, files.state);
}
const say = (message) => console.log(`${new Date().toISOString()} ${message}`);

/** Short commands whose output matters. Throws with stderr when the command fails. */
function read(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: 2 * minute,
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} ${args[0] ?? ""} failed: ${result.stderr.trim().slice(-300)}`, {
      cause: result.stderr,
    });
  return result.stdout.trim();
}

/** Long builds run at low priority, log to build.log and are stopped as a group on timeout. */
function build(command, args, { cwd, env = {}, timeout = 60 * minute }) {
  const log = openSync(files.log, "a", 0o600);
  return new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/nice", ["-n", "10", command, ...args], {
      cwd,
      env: { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8", CI: "1", ...env },
      detached: true,
      stdio: ["ignore", log, log],
    });
    const timer = setTimeout(() => process.kill(-child.pid, "SIGKILL"), timeout);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else
        reject(new Error(`${command} ${args.slice(0, 3).join(" ")} ended with ${code ?? signal}`));
    });
  });
}

/** Signing asks Apple's servers, so a short network drop should not throw away a compiled app. */
async function buildOnline(command, args, options) {
  for (let tries = 1; ; tries += 1) {
    const start = existsSync(files.log) ? statSync(files.log).size : 0;
    try {
      return await build(command, args, options);
    } catch (error) {
      const output = readFileSync(files.log).subarray(start).toString("utf8");
      error.appleUnreachable = lostAppleConnection(output);
      if (tries >= 3 || !error.appleUnreachable) throw error;
      say(`Lost the connection to Apple while signing (${tries}). Trying again in a minute.`);
      await new Promise((done) => setTimeout(done, minute));
    }
  }
}

function notify(message) {
  spawnSync("/usr/bin/osascript", [
    "-e",
    "on run argv",
    "-e",
    'display notification (item 1 of argv) with title "nohmi app builds"',
    "-e",
    "end run",
    message,
  ]);
}

/** The revision the hosted API runs. An app must never be ahead of the server it talks to. */
async function servedRevision(config) {
  const response = await fetch(`${config.apiOrigin}/health/ready`, {
    signal: AbortSignal.timeout(15_000),
  });
  const { revision } = await response.json();
  if (!response.ok || !/^[a-f0-9]{40}$/.test(revision ?? ""))
    throw new Error("Production did not report a revision.");
  return revision;
}

const git = (config, ...args) => read("git", ["-C", config.worktree, ...args]);

function appsChanged(config, from, to) {
  if (!from) return true;
  try {
    return git(config, "diff", "--name-only", from, to)
      .split("\n")
      .filter(Boolean)
      .some(affectsApps);
  } catch {
    return true;
  }
}

async function checkout(config, revision) {
  // The worktree belongs to this job alone, so discarding its generated changes is safe.
  git(config, "checkout", "--force", "--detach", revision);
  await build("pnpm", ["install", "--frozen-lockfile"], { cwd: config.worktree });
}

async function buildMac(config, revision) {
  const desktop = join(config.worktree, "apps/desktop");
  const bundle = join(desktop, "src-tauri/target/release/bundle/macos/nohmi.app");
  rmSync(bundle, { recursive: true, force: true });
  await build("pnpm", ["exec", "tauri", "build", "--bundles", "app", "--ci"], {
    cwd: desktop,
    env: {
      CARGO_PROFILE_RELEASE_STRIP: "none",
      CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_STRIP: "none",
    },
  });
  await build("/bin/bash", [join(desktop, "macos/scripts/embed-widgets.sh"), bundle], {
    cwd: config.worktree,
    env: config.macSigning,
  });
  const staged = join(home, "waiting/nohmi.app");
  rmSync(staged, { recursive: true, force: true });
  mkdirSync(join(home, "waiting"), { recursive: true });
  read("/usr/bin/ditto", [bundle, staged]);
  return { revision, path: staged, since: Date.now() };
}

async function buildPhone(config, revision) {
  const mobile = join(config.worktree, "apps/mobile");
  const manifest = join(mobile, "app.json");
  const app = JSON.parse(readFileSync(manifest, "utf8"));
  const number = buildNumber(app.expo.ios.buildNumber, new Date());
  app.expo.ios.buildNumber = number;
  writeFileSync(manifest, `${JSON.stringify(app, null, 2)}\n`);
  rmSync(join(mobile, "build/nohmi.xcarchive"), { recursive: true, force: true });
  // Until this build is done there is an archive of nothing.
  mkdirSync(join(mobile, "build"), { recursive: true });
  writeFileSync(join(mobile, archiveRecord), JSON.stringify({ revision: null }));
  await build(process.execPath, ["scripts/ios-build.mjs", "archive"], {
    cwd: mobile,
    env: { PERSONAL_OS_IOS_JOBS: "8" },
  });
  writeFileSync(join(mobile, archiveRecord), JSON.stringify({ revision, buildNumber: number }));
  return { revision, since: Date.now(), buildNumber: number };
}

/**
 * Mail, Calendar and the others as apps of their own: copies of the iPhone app just built, so they
 * take minutes. The copying is the revision's own script (apps/mobile/scripts/workspace-apps.mjs).
 */
async function buildWorkspaces(config, revision) {
  const mobile = join(config.worktree, "apps/mobile");
  // No record means the archive is from before they were kept.
  const record = readJson(join(mobile, archiveRecord)) ?? (await buildPhone(config, revision));
  if (record.revision !== revision && appsChanged(config, record.revision, revision))
    throw new Error("The iPhone app they are copied from was not built.");
  for (const workspace of config.workspaceApps)
    await build(process.execPath, ["scripts/workspace-apps.mjs", workspace], { cwd: mobile });
  return {
    revision,
    since: Date.now(),
    buildNumber: record.buildNumber,
    apps: config.workspaceApps.map((workspace) => ({ workspace })),
  };
}

/**
 * Signs an archive and stages it to install. Returns its path, or null while Apple is out of reach;
 * the archive is kept.
 */
async function signArchive(config, waiting, archive, name) {
  const mobile = join(config.worktree, "apps/mobile");
  // Release testing keeps production push notifications, which a development export would break.
  // Each workspace app has its own ID at Apple, which the first export registers.
  const options = join(mobile, "build/DeviceExport.plist");
  writeFileSync(
    options,
    readFileSync(join(mobile, "ExportOptions.plist"), "utf8")
      .replace("<string>app-store-connect</string>", "<string>release-testing</string>")
      .replace(/\s*<key>testFlightInternalTestingOnly<\/key><true\/>/, ""),
  );
  const output = join(mobile, "build/device");
  rmSync(output, { recursive: true, force: true });
  try {
    await buildOnline(
      "/usr/bin/xcodebuild",
      [
        "-exportArchive",
        "-archivePath",
        `build/${archive}.xcarchive`,
        "-exportOptionsPlist",
        options,
        "-exportPath",
        output,
        "-allowProvisioningUpdates",
      ],
      { cwd: mobile },
    );
  } catch (error) {
    if (!error.appleUnreachable) throw error;
    Object.assign(waiting, recordLostConnection(waiting, Date.now()));
    say(
      `${name}: can't sign it (${waiting.lost}): Apple is out of reach, or this Mac is locked. Keeping the build.`,
    );
    if (waiting.lost === 5)
      notify(
        `${name} is built, but can't be signed. Unlock this Mac, and check that Xcode is still signed in.`,
      );
    return null;
  }
  const staged = join(home, `waiting/${archive}.ipa`);
  mkdirSync(join(home, "waiting"), { recursive: true });
  const [exported] = readdirSync(output).filter((file) => file.endsWith(".ipa"));
  read("/bin/cp", [join(output, exported ?? "nohmi.ipa"), staged]);
  if (archive !== "nohmi")
    rmSync(join(mobile, `build/${archive}.xcarchive`), { recursive: true, force: true });
  return staged;
}

/** The wait for a locked phone, and its own retries, start once signing is done. */
const signed = (waiting, more) =>
  Object.assign(waiting, { ...more, since: Date.now(), lost: 0, retryAt: 0 });

const macExecutable = "/Applications/nohmi.app/Contents/MacOS/";
const macProcesses = () =>
  spawnSync("/usr/bin/pgrep", ["-f", `^${macExecutable}`], { encoding: "utf8" })
    .stdout.split("\n")
    .filter(Boolean)
    .map(Number);

function macActivity() {
  const front = read("/usr/bin/lsappinfo", ["front"]);
  const idle = read("/usr/sbin/ioreg", ["-c", "IOHIDSystem", "-d", "4"]).match(
    /"HIDIdleTime" = (\d+)/,
  );
  return {
    running: macProcesses().length > 0,
    frontmost: read("/usr/bin/lsappinfo", ["info", "-only", "bundleid", front]).includes(
      `"${desktopId}"`,
    ),
    idleMs: idle ? Number(idle[1]) / 1e6 : 0,
  };
}

async function installMac(waiting) {
  const activity = macActivity();
  if (!canReplaceMac(activity)) return false;
  const target = "/Applications/nohmi.app";
  const next = `${target}.new`;
  const backup = join(home, "previous/nohmi.app");
  read("/usr/bin/codesign", ["--verify", "--deep", "--strict", waiting.path]);
  rmSync(next, { recursive: true, force: true });
  read("/usr/bin/ditto", [waiting.path, next]);
  for (const pid of macProcesses()) process.kill(pid, "SIGTERM");
  for (let tries = 0; macProcesses().length && tries < 20; tries += 1)
    await new Promise((done) => setTimeout(done, 500));
  if (macProcesses().length) throw new Error("nohmi did not quit, so it was not replaced.");
  rmSync(backup, { recursive: true, force: true });
  mkdirSync(join(home, "previous"), { recursive: true });
  if (existsSync(target)) read("/bin/mv", [target, backup]);
  try {
    renameSync(next, target);
    read("/usr/bin/codesign", ["--verify", "--deep", "--strict", target]);
  } catch (error) {
    rmSync(target, { recursive: true, force: true });
    if (existsSync(backup)) read("/usr/bin/ditto", [backup, target]);
    throw error;
  } finally {
    if (activity.running) spawnSync("/usr/bin/open", ["-g", target]);
  }
  return true;
}

function devicectl(...args) {
  const output = join(tmpdir(), `nohmi-ship-${process.pid}.json`);
  try {
    read("/usr/bin/xcrun", ["devicectl", ...args, "--quiet", "--json-output", output], {
      timeout: 5 * minute,
    });
    return JSON.parse(readFileSync(output, "utf8")).result;
  } finally {
    rmSync(output, { force: true });
  }
}

const phoneBuild = (config, id = phoneId) =>
  devicectl("device", "info", "apps", "--device", config.phone, "--bundle-id", id).apps?.[0]
    ?.bundleVersion;

/** Whether the phone's passcode is on, or null while the phone is out of reach. */
function phoneLocked(config) {
  try {
    return devicectl("device", "info", "lockState", "--device", config.phone).passcodeRequired;
  } catch {
    return null;
  }
}

/**
 * After an install needed the phone unlocked: asks the phone something harmless, which has the Mac
 * load Apple's support files as soon as it is unlocked, until the next pass is due. Once loaded they
 * serve every app, so this also passes on a locked phone. The next pass installs as usual.
 */
async function loadSupport(config, waiting) {
  for (const end = Date.now() + 2.5 * minute; ; ) {
    try {
      phoneBuild(config);
      waiting.needsUnlock = false;
      return;
    } catch (error) {
      if (!needsUnlock(error)) throw error;
    }
    if (Date.now() >= end) return;
    await new Promise((done) => setTimeout(done, 10_000));
  }
}

/** Keeps a finished build whose install lost the phone. Any other error is thrown again. */
function keepForLater(error, waiting, name) {
  if (needsUnlock(error)) {
    if (!waiting.needsUnlock) notify(`${name} is built. Unlock the iPhone once near this Mac.`);
    waiting.needsUnlock = true;
    say(`${name}: the phone has to be unlocked once. Keeping the build.`);
    return false;
  }
  if (!lostConnection(error)) throw error;
  Object.assign(waiting, recordLostConnection(waiting, Date.now()));
  say(`${name}: lost the phone while installing (${waiting.lost}). Keeping the build.`);
  if (waiting.lost === 5) notify(`${name} is built, but the phone keeps dropping the connection.`);
  return false;
}

/** Returns false while Apple or the phone is out of reach, or the phone is in use: not a failure. */
async function installPhone(config, waiting) {
  if (Date.now() < (waiting.retryAt ?? 0)) return false;
  if (!waiting.path) {
    const path = await signArchive(config, waiting, "nohmi", "iPhone app");
    if (!path) return false;
    signed(waiting, { path });
  }
  const locked = phoneLocked(config);
  if (locked === null) return false;
  try {
    if (waiting.needsUnlock) {
      await loadSupport(config, waiting);
      return false;
    }
    // An install whose connection dropped may have finished on the phone anyway.
    if (waiting.lost && phoneBuild(config) === waiting.buildNumber) return true;
    if (!canInstallPhone({ locked, waitingMs: Date.now() - waiting.since })) return false;
    devicectl("device", "install", "app", "--device", config.phone, waiting.path);
    if (!(await eventually(() => phoneBuild(config) === waiting.buildNumber)))
      throw new Error("The phone does not report the new build.");
    return true;
  } catch (error) {
    return keepForLater(error, waiting, "iPhone app");
  }
}

/** The same for the workspace apps, which arrive together. `app` keeps which ones ever have. */
async function installWorkspaces(config, waiting, app) {
  const name = targets.workspaces.name;
  if (Date.now() < (waiting.retryAt ?? 0)) return false;
  for (const copy of waiting.apps) {
    if (copy.path) continue;
    const path = await signArchive(config, waiting, `nohmi-${copy.workspace}`, name);
    if (!path) return false;
    signed(copy, { path });
    signed(waiting);
  }
  const locked = phoneLocked(config);
  if (locked === null) return false;
  const id = (workspace) => `app.personal-os.${workspace}`;
  try {
    if (waiting.needsUnlock) {
      await loadSupport(config, waiting);
      return false;
    }
    const builds = Object.fromEntries(
      waiting.apps.map(({ workspace }) => [workspace, phoneBuild(config, id(workspace))]),
    );
    const placed = new Set([
      ...placedOn(app, config.phone),
      ...Object.keys(builds).filter((workspace) => builds[workspace]),
    ]);
    const missing = missingApps(waiting.apps, builds, waiting.buildNumber, [...placed]);
    if (missing.length && !canInstallPhone({ locked, waitingMs: Date.now() - waiting.since }))
      return false;
    for (const { workspace, path } of missing) {
      devicectl("device", "install", "app", "--device", config.phone, path);
      if (!(await eventually(() => phoneBuild(config, id(workspace)) === waiting.buildNumber)))
        throw new Error(`The phone does not report the new ${workspace} app.`);
      placed.add(workspace);
      app.placed = { phone: config.phone, apps: [...placed] };
    }
    return true;
  } catch (error) {
    return keepForLater(error, waiting, name);
  }
}

const targets = {
  mac: { name: "Mac app", build: buildMac, install: (_config, waiting) => installMac(waiting) },
  phone: { name: "iPhone app", build: buildPhone, install: installPhone },
  // After the iPhone app, whose archive they are copied from.
  workspaces: { name: "Workspace apps", build: buildWorkspaces, install: installWorkspaces },
};

async function pass() {
  if (existsSync(files.hold)) return say("On hold.");
  const config = readJson(files.config);
  if (!config) throw new Error(`Missing ${files.config}.`);
  const revision = await servedRevision(config);
  const state = readJson(files.state, {});
  let prepared = false;
  for (const [key, target] of Object.entries(targets)) {
    if (key === "workspaces" && !config.workspaceApps?.length) continue;
    let app = state[key] ?? {};
    if (key === "workspaces") app = reselect(app, config.workspaceApps);
    const save = (next) => {
      app = next;
      state[key] = next;
      saveState(state);
    };
    try {
      // Fetching only when something is new keeps an idle pass to one small request.
      if (app.installed === revision) continue;
      git(config, "fetch", "--quiet", "origin", "main");
      const built = app.waiting?.revision ?? app.installed;
      const changed = appsChanged(config, built, revision);
      if (!changed && app.waiting) save({ ...app, waiting: { ...app.waiting, revision } });
      const step = nextStep(app, revision, { changed });
      if (step === "none") continue;
      if (step === "record") {
        save({ ...app, installed: revision });
        say(`${target.name}: nothing it uses changed in ${revision.slice(0, 8)}.`);
        continue;
      }
      if (step === "build") {
        if (!hasPower(read("/usr/bin/pmset", ["-g", "batt"]))) {
          say("Waiting for power before building.");
          continue;
        }
        say(`${target.name}: building ${revision.slice(0, 8)}.`);
        if (!prepared) {
          writeFileSync(files.log, "", { mode: 0o600 });
          await checkout(config, revision);
          prepared = true;
        }
        save({ ...app, waiting: await target.build(config, revision) });
      }
      if (await target.install(config, app.waiting, app)) {
        const { waiting, failure: _failure, ...rest } = app;
        save({
          ...rest,
          installed: revision,
          installedAt: new Date().toISOString(),
          ...(waiting.buildNumber ? { buildNumber: waiting.buildNumber } : {}),
          ...(waiting.apps ? { selected: waiting.apps.map(({ workspace }) => workspace) } : {}),
        });
        for (const { path } of waiting.apps ?? [waiting])
          rmSync(path, { recursive: true, force: true });
        say(`${target.name}: installed ${revision.slice(0, 8)}.`);
      } else {
        save(app);
        say(`${target.name}: ${revision.slice(0, 8)} is built and waiting to install.`);
      }
    } catch (error) {
      // Drop the staged build too: a retry starts clean instead of repeating a bad install.
      const { waiting: _waiting, ...rest } = app;
      save(recordFailure(rest, revision, error.message));
      say(`${target.name}: ${error.message}`);
      if (app.failure.attempts >= maximumAttempts)
        notify(
          `${target.name} ${revision.slice(0, 8)} failed twice. It retries on the next merge.`,
        );
    }
  }
}

/** launchd never overlaps passes, but a pass run by hand could. */
async function locked(work) {
  if (existsSync(files.lock)) {
    const pid = Number(readFileSync(files.lock, "utf8"));
    try {
      process.kill(pid, 0);
      // A reused process number would otherwise block builds forever.
      if (Date.now() - statSync(files.lock).mtimeMs < 6 * 60 * minute)
        return say("Another pass is running.");
    } catch {
      // The pass that held the lock is gone.
    }
    unlinkSync(files.lock);
  }
  writeFileSync(files.lock, String(process.pid), { flag: "wx", mode: 0o600 });
  try {
    await work();
  } finally {
    unlinkSync(files.lock);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const command = process.argv[2] ?? "pass";
  if (command === "hold") writeFileSync(files.hold, process.argv[3] ?? "", { mode: 0o600 });
  else if (command === "resume") rmSync(files.hold, { force: true });
  else if (command === "status")
    console.log(
      JSON.stringify({ hold: existsSync(files.hold), ...readJson(files.state, {}) }, null, 2),
    );
  else if (command === "pass")
    await locked(pass).catch((error) => {
      say(error.message);
      process.exitCode = 1;
    });
  else {
    console.error("Usage: ship.mjs [pass|status|hold|resume]");
    process.exitCode = 1;
  }
}
