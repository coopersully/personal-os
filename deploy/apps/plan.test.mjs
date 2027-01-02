import assert from "node:assert/strict";
import { test } from "node:test";
import {
  affectsApps,
  buildNumber,
  canInstallPhone,
  canReplaceMac,
  eventually,
  hasPower,
  lostAppleConnection,
  lostConnection,
  missingApps,
  needsUnlock,
  nextStep,
  placedOn,
  recordFailure,
  recordLostConnection,
  reselect,
} from "./plan.mjs";

const a = "a".repeat(40);
const b = "b".repeat(40);

test("only files that cannot reach an app skip a build", () => {
  for (const path of ["docs/x.html", "README.md", "apps/api/src/app.ts", "e2e/a.spec.ts"])
    assert.equal(affectsApps(path), false, path);
  for (const path of [
    "apps/mobile/src/a.tsx",
    "apps/web/src/a.tsx",
    "packages/domain/src/a.ts",
    "pnpm-lock.yaml",
    "patches/a.patch",
    "something-new/file.ts",
  ])
    assert.equal(affectsApps(path), true, path);
});

test("build numbers increase through a day and across days, with three integers", () => {
  const compare = (x, y) => {
    const [left, right] = [x, y].map((value) => value.split(".").map(Number));
    const index = left.findIndex((value, at) => value !== right[at]);
    return index < 0 ? 0 : left[index] - right[index];
  };
  const early = buildNumber("24", new Date("2026-12-25T00:05:00Z"));
  const late = buildNumber("24", new Date("2026-12-25T23:59:00Z"));
  const next = buildNumber("24", new Date("2026-12-26T00:00:00Z"));
  assert.match(early, /^24\.20261225\.\d+$/);
  assert.ok(compare(early, late) < 0 && compare(late, next) < 0);
});

test("a revision is built once, installed when ready, and given up after two failures", () => {
  assert.equal(nextStep({}, a), "build");
  assert.equal(nextStep({ installed: a }, a), "none");
  assert.equal(nextStep({ installed: a, waiting: { revision: b } }, b), "install");
  assert.equal(nextStep({ installed: a }, b, { changed: false }), "record");
  let app = recordFailure({ installed: a }, b, "x");
  assert.equal(nextStep(app, b), "build");
  app = recordFailure(app, b, "x");
  assert.equal(nextStep(app, b), "none");
  // A newer merge gets a fresh start.
  assert.equal(nextStep(app, "c".repeat(40)), "build");
  assert.equal(recordFailure(app, a, "x").failure.attempts, 1);
});

test("builds wait for power, and installs wait for a moment that interrupts nobody", () => {
  assert.ok(hasPower("Now drawing from 'AC Power'\n -InternalBattery-0 12%; charging"));
  assert.ok(hasPower("Now drawing from 'Battery Power'\n -InternalBattery-0 80%; discharging"));
  assert.ok(!hasPower("Now drawing from 'Battery Power'\n -InternalBattery-0 49%; discharging"));
  assert.ok(canReplaceMac({ running: false, frontmost: false, idleMs: 0 }));
  assert.ok(canReplaceMac({ running: true, frontmost: false, idleMs: 0 }));
  assert.ok(!canReplaceMac({ running: true, frontmost: true, idleMs: 1_000 }));
  assert.ok(canReplaceMac({ running: true, frontmost: true, idleMs: 600_000 }));
  assert.ok(canInstallPhone({ locked: true, waitingMs: 0 }));
  assert.ok(!canInstallPhone({ locked: false, waitingMs: 60_000 }));
  assert.ok(canInstallPhone({ locked: false, waitingMs: 1_800_000 }));
});

test("a phone that is slow to name the new build is asked again, but not forever", async () => {
  const answers = ["old", "old", "new"];
  assert.ok(await eventually(() => answers.shift() === "new", { waitMs: 0 }));
  let asked = 0;
  const never = () => {
    asked += 1;
    return false;
  };
  assert.equal(await eventually(never, { tries: 3, waitMs: 0 }), false);
  assert.equal(asked, 3);
});

test("a dropped phone connection keeps the build and backs off; a bad build still fails", () => {
  const dropped = new Error("/usr/bin/xcrun devicectl failed: ...", {
    cause: '"Connection invalid" (IXRemoteErrorDomain error 6)',
  });
  assert.ok(lostConnection(dropped));
  assert.ok(lostConnection(Object.assign(new Error("spawnSync"), { code: "ETIMEDOUT" })));
  const unreachable = new Error("devicectl failed", {
    cause: "Failed to allocate RSD device. (com.apple.mobiledevice error -402653181 (0xE8000003))",
  });
  assert.ok(lostConnection(unreachable));
  assert.ok(!lostConnection(new Error("The phone does not report the new build.")));
  assert.ok(!lostConnection(new Error("x failed: ApplicationVerificationFailed")));
  let waiting = { revision: a, path: "x", since: 0 };
  const delays = [];
  for (let tries = 0; tries < 6; tries += 1) {
    waiting = recordLostConnection(waiting, 0);
    delays.push(waiting.retryAt / 60_000);
  }
  assert.deepEqual(delays, [5, 10, 20, 40, 60, 60]);
  assert.equal(nextStep({ waiting }, a), "install");
});

test("a phone that must be unlocked once is told apart from a bad build", () => {
  const locked = new Error("/usr/bin/xcrun devicectl failed: ...", {
    cause:
      "ERROR: The developer disk image could not be mounted on this device. The device was still locked.",
  });
  assert.ok(needsUnlock(locked));
  assert.ok(!needsUnlock(new Error("x failed: ApplicationVerificationFailed")));
  const wrongImage = new Error("/usr/bin/xcrun devicectl failed: ...", {
    cause:
      "The developer disk image could not be mounted on this device. kAMDMobileImageMounterPersonalizedBundleMissingVariantError",
  });
  assert.ok(!needsUnlock(wrongImage));
});

test("signing is retried only when the network dropped", () => {
  assert.ok(lostAppleConnection("error: exportArchive The network connection was lost."));
  assert.ok(lostAppleConnection("NSURLErrorDomain Code=-1005 listTeams.action"));
  assert.ok(lostAppleConnection("error: exportArchive No Accounts"));
  assert.ok(lostAppleConnection("error: exportArchive Unable to log in with account 'x'."));
  assert.ok(!lostAppleConnection('error: exportArchive No profiles for "app" were found'));
});

test("a workspace app deleted from the phone stays deleted", () => {
  const apps = [{ workspace: "mail" }, { workspace: "tasks" }, { workspace: "notes" }];
  const missing = (builds, placed) =>
    missingApps(apps, builds, "2", placed).map(({ workspace }) => workspace);
  assert.deepEqual(missing({}), ["mail", "tasks", "notes"]);
  assert.deepEqual(missing({ mail: "2", tasks: "1" }, ["mail", "tasks"]), ["tasks", "notes"]);
  assert.deepEqual(missing({ mail: "1" }, ["mail", "tasks", "notes"]), ["mail"]);
});

test("another phone or another choice of workspaces starts over", () => {
  const app = { installed: a, selected: ["mail"], placed: { phone: "one", apps: ["mail"] } };
  assert.deepEqual(placedOn(app, "one"), ["mail"]);
  assert.deepEqual(placedOn(app, "two"), []);
  assert.deepEqual(placedOn({}, "one"), []);
  assert.equal(reselect(app, ["mail"]), app);
  assert.equal(nextStep(reselect(app, ["mail", "tasks"]), a), "build");
});
