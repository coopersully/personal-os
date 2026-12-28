#!/usr/bin/env node
// Builds and installs the Mac and iPhone apps for the revision production serves. launchd runs one
// pass every few minutes; each pass resumes from state.json. See README.md.
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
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
  hasPower,
  lostAppleConnection,
  lostConnection,
  maximumAttempts,
  nextStep,
  recordFailure,
  recordLostConnection,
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
  await build(process.execPath, ["scripts/ios-build.mjs", "archive"], {
    cwd: mobile,
    env: { PERSONAL_OS_IOS_JOBS: "8" },
  });
  return { revision, since: Date.now(), buildNumber: number };
}

/** Signs the archive the last build left. Returns false while Apple is out of reach; it is kept. */
async function signPhone(config, waiting) {
  const mobile = join(config.worktree, "apps/mobile");
  // Release testing keeps production push notifications, which a development export would break.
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
        "build/nohmi.xcarchive",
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
    say(`iPhone app: can't reach Apple to sign it (${waiting.lost}). Keeping the build.`);
    if (waiting.lost === 5)
      notify(
        "The iPhone app is built, but Apple can't sign it. Check that Xcode is still signed in.",
      );
    return false;
  }
  const staged = join(home, "waiting/nohmi.ipa");
  mkdirSync(join(home, "waiting"), { recursive: true });
  read("/bin/cp", [join(output, "nohmi.ipa"), staged]);
  // The wait for a locked phone, and its own retries, start now.
  Object.assign(waiting, { path: staged, since: Date.now(), lost: 0, retryAt: 0 });
  return true;
}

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

const phoneBuild = (config) =>
  devicectl("device", "info", "apps", "--device", config.phone, "--bundle-id", phoneId).apps?.[0]
    ?.bundleVersion;

/** Returns false while Apple or the phone is out of reach, or the phone is in use: not a failure. */
async function installPhone(config, waiting) {
  if (Date.now() < (waiting.retryAt ?? 0)) return false;
  if (!waiting.path && !(await signPhone(config, waiting))) return false;
  let locked;
  try {
    locked = devicectl("device", "info", "lockState", "--device", config.phone).passcodeRequired;
  } catch {
    return false;
  }
  try {
    // An install whose connection dropped may have finished on the phone anyway.
    if (waiting.lost && phoneBuild(config) === waiting.buildNumber) return true;
    if (!canInstallPhone({ locked, waitingMs: Date.now() - waiting.since })) return false;
    devicectl("device", "install", "app", "--device", config.phone, waiting.path);
    if (phoneBuild(config) !== waiting.buildNumber)
      throw new Error("The phone does not report the new build.");
    return true;
  } catch (error) {
    if (!lostConnection(error)) throw error;
    Object.assign(waiting, recordLostConnection(waiting, Date.now()));
    say(`iPhone app: lost the phone while installing (${waiting.lost}). Keeping the build.`);
    if (waiting.lost === 5)
      notify("The iPhone app is built, but the phone keeps dropping the connection.");
    return false;
  }
}

const targets = {
  mac: { name: "Mac app", build: buildMac, install: (_config, waiting) => installMac(waiting) },
  phone: { name: "iPhone app", build: buildPhone, install: installPhone },
};

async function pass() {
  if (existsSync(files.hold)) return say("On hold.");
  const config = readJson(files.config);
  if (!config) throw new Error(`Missing ${files.config}.`);
  const revision = await servedRevision(config);
  const state = readJson(files.state, {});
  let prepared = false;
  for (const [key, target] of Object.entries(targets)) {
    let app = state[key] ?? {};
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
      if (await target.install(config, app.waiting)) {
        const { waiting, failure: _failure, ...rest } = app;
        save({
          ...rest,
          installed: revision,
          installedAt: new Date().toISOString(),
          ...(waiting.buildNumber ? { buildNumber: waiting.buildNumber } : {}),
        });
        rmSync(waiting.path, { recursive: true, force: true });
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
