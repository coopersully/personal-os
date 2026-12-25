import assert from "node:assert/strict";
import { test } from "node:test";
import {
  affectsApps,
  buildNumber,
  canInstallPhone,
  canReplaceMac,
  hasPower,
  nextStep,
  recordFailure,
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
  assert.match(early, /^13\.20261225\.\d+$/);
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
