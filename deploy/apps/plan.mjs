// The decisions behind ship.mjs, kept free of side effects so they can be tested anywhere.
export const maximumAttempts = 2;
const minute = 60_000;

/** Files that cannot change either app. Anything unknown counts as a change, so a build runs. */
export function affectsApps(path) {
  if (/\.md$/.test(path) || /\.test\.[cm]?[jt]sx?$/.test(path)) return false;
  return !/^(docs|e2e|integration|deploy|infra|\.github|\.agents|\.claude|\.codex|apps\/(api|mcp))\//.test(
    path,
  );
}

/** Increasing, distinguishable in Settings, and valid as Apple's three-integer build version. */
export function buildNumber(base, date) {
  const day = date.toISOString().slice(0, 10).replaceAll("-", "");
  return `${base}.${day}.${date.getUTCHours() * 60 + date.getUTCMinutes()}`;
}

/** What to do about one app: nothing, build it, or install the build already waiting. */
export function nextStep(app, revision, { changed = true } = {}) {
  if (app.installed === revision) return "none";
  if (app.waiting?.revision === revision) return "install";
  if (!changed) return "record";
  if (app.failure?.revision === revision && app.failure.attempts >= maximumAttempts) return "none";
  return "build";
}

export function recordFailure(app, revision, message) {
  const attempts = app.failure?.revision === revision ? app.failure.attempts + 1 : 1;
  return { ...app, failure: { revision, attempts, message: String(message).slice(0, 500) } };
}

/** Building on a low battery would drain the laptop. `pmset -g batt` describes the state. */
export function hasPower(battery) {
  if (battery.includes("AC Power")) return true;
  const percent = battery.match(/(\d+)%/);
  return !percent || Number(percent[1]) >= 50;
}

/** Replacing the Mac app restarts it, so wait until nobody is looking at it. */
export function canReplaceMac({ running, frontmost, idleMs }) {
  return !running || !frontmost || idleMs >= 10 * minute;
}

/** Installing closes the phone app if it is open: prefer a locked phone, but not forever. */
export function canInstallPhone({ locked, waitingMs }) {
  return locked || waitingMs >= 30 * minute;
}

/**
 * The workspace apps still to put on the phone. One that was there before and is gone now was
 * deleted by its owner, so it does not come back.
 */
export function missingApps(apps, builds, buildNumber, placed = []) {
  return apps.filter(
    ({ workspace }) =>
      builds[workspace] !== buildNumber && (builds[workspace] || !placed.includes(workspace)),
  );
}

/** The workspace apps that have been on this phone. Another phone starts over. */
export const placedOn = (app, phone) => (app.placed?.phone === phone ? app.placed.apps : []);

/** Choosing other workspaces installs them now, without waiting for the next change to the app. */
export function reselect(app, workspaces) {
  if (!app.installed || String(app.selected) === String(workspaces)) return app;
  const { installed: _installed, ...rest } = app;
  return rest;
}

/** The phone went out of reach mid-command, which says nothing about the build. */
export function lostConnection(error) {
  return (
    error.code === "ETIMEDOUT" ||
    /connection (invalid|interrupted|reset|was (invalidated|interrupted|lost))|timed out|IXRemoteErrorDomain error 6\b|Failed to allocate RSD device/i.test(
      `${error.message} ${error.cause ?? ""}`,
    )
  );
}

/**
 * After an Xcode or iOS update the Mac loads Apple's support files onto the phone once more, which
 * iOS allows only while the phone is unlocked.
 */
export function needsUnlock(error) {
  return /developer disk image could not be mounted|device was still locked/i.test(
    `${error.message} ${error.cause ?? ""}`,
  );
}

/** Asks again for a while: the phone can name the old build for a moment after an install. */
export async function eventually(check, { tries = 10, waitMs = 3000 } = {}) {
  for (let asked = 1; ; asked += 1) {
    if (check()) return true;
    if (asked >= tries) return false;
    await new Promise((done) => setTimeout(done, waitMs));
  }
}

/** Keeps the finished build and tries again after 5, 10, 20, 40, then every 60 minutes. */
export function recordLostConnection(waiting, now) {
  const lost = (waiting.lost ?? 0) + 1;
  return { ...waiting, lost, retryAt: now + Math.min(5 * 2 ** (lost - 1), 60) * minute };
}

/**
 * Reads one export's output: true when Apple was out of reach, not when the signing setup is wrong.
 * Offline, Xcode only says it can't log in; half awake with the lid closed, it says "No Accounts".
 */
export function lostAppleConnection(output) {
  return /NSURLErrorDomain|network connection was lost|Internet connection appears to be offline|Unable to log in with account|No Accounts/i.test(
    output,
  );
}
