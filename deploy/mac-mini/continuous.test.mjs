import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  authorizeAdoption,
  authorizeCiOverride,
  eligibleRelease,
  healthDecision,
  newestGreenAncestor,
  tick,
} from "./continuous.mjs";
import { privateFile, withLock, writePrivate } from "./safety.mjs";

const old = "a".repeat(40),
  candidate = "76de239aa764cc0642c4b0a15375766353213c16";
const image = `sha256:${"c".repeat(64)}`;
const successfulRun = {
  id: 20,
  head_sha: candidate,
  head_branch: "main",
  event: "push",
  path: ".github/workflows/ci.yml",
  status: "completed",
  conclusion: "success",
  head_repository: { full_name: "coopersully/personal-os" },
};

test("only the latest exact-main successful push CI can authorize a descendant release", () => {
  const input = { candidate, deployed: old, descendant: true, runs: [successfulRun] };
  assert.equal(eligibleRelease(input), true);
  for (const change of [
    { head_sha: old },
    { head_branch: "feature" },
    { event: "pull_request" },
    { path: ".github/workflows/other.yml" },
    { status: "in_progress" },
    { conclusion: "failure" },
    { head_repository: { full_name: "stranger/fork" } },
  ])
    assert.equal(eligibleRelease({ ...input, runs: [{ ...successfulRun, ...change }] }), false);
  assert.equal(
    eligibleRelease({
      ...input,
      runs: [successfulRun, { ...successfulRun, id: 21, conclusion: "failure" }],
    }),
    false,
  );
  assert.equal(eligibleRelease({ ...input, descendant: false }), false);
  assert.equal(eligibleRelease({ ...input, deployed: candidate }), false);
  assert.equal(eligibleRelease({ ...input, candidate: "main" }), false);
});

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "nohmi-continuous-test-"));
  const root = join(directory, "nohmi-production");
  mkdirSync(root, { mode: 0o700 });
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const config = {
    version: 1,
    root,
    revision: old,
    postgresMajor: 17,
    backupRecipient: "age1example",
    dockerHost: "unix:///Users/nohmi-production/.colima/nohmi-production/docker.sock",
    images: Object.fromEntries(
      ["api", "mcp", "web", "postgres", "gateway", "tunnel"].map((name) => [name, image]),
    ),
  };
  const configPath = join(root, "config.json");
  writePrivate(configPath, JSON.stringify(config));
  writePrivate(
    join(root, "activation.json"),
    JSON.stringify({ revision: old, localWritesPossibleSince: "2026-09-09" }),
  );
  for (const name of ["api.env", "mcp.env", "postgres.env", "gateway.conf", "tunnel-token"])
    writePrivate(join(root, name), `preserve-${name}`);
  const calls = [],
    reclaims = [],
    pruned = [];
  const disk = { free: [] };
  const io = {
    load: () => ({ root, config: JSON.parse(privateFile(configPath)) }),
    main: async () => candidate,
    history: async () => true,
    ci: async () => [successfulRun],
    build: async () => {
      calls.push("build");
      return {
        revision: candidate,
        images: { api: `sha256:${"d".repeat(64)}`, mcp: image, web: image },
      };
    },
    check: async () => {},
    stop: async () => {
      calls.push("stop");
    },
    writersStopped: async () => {
      calls.push("drained");
    },
    backup: async () => {
      calls.push("backup");
      return "/private/backup.dump.age";
    },
    start: async () => {
      calls.push("start");
    },
    publish: async () => {
      calls.push("publish");
    },
    containers: async () => [],
    restart: async () => {
      calls.push("restart");
    },
    // Each queued measurement is consumed in order; then the disk is roomy.
    dockerFree: async () => {
      const free = disk.free.shift() ?? 10 * 1024 ** 3;
      if (free === "fail") throw new Error("probe container could not start");
      return free;
    },
    reclaim: async (_runtime, keep) => {
      reclaims.push(keep);
    },
    pruneBackups: (_runtime, latest) => {
      pruned.push(latest);
    },
  };
  return {
    root,
    configPath,
    config,
    calls,
    reclaims,
    pruned,
    disk,
    io,
    state: () => JSON.parse(privateFile(join(root, "continuous-state.json"))),
  };
}

test("release switch quiesces writers and preserves all non-application configuration", async (t) => {
  const f = fixture(t);
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, ["build", "stop", "drained", "backup", "start", "publish"]);
  const next = JSON.parse(privateFile(f.configPath));
  assert.equal(next.revision, candidate);
  assert.deepEqual({ ...next, revision: old, images: f.config.images }, f.config);
  for (const name of ["postgres", "gateway", "tunnel"]) assert.equal(next.images[name], image);
  for (const name of ["api.env", "mcp.env", "postgres.env", "gateway.conf", "tunnel-token"])
    assert.equal(readFileSync(join(f.root, name), "utf8"), `preserve-${name}`);
  const activation = JSON.parse(privateFile(join(f.root, "activation.json")));
  assert.equal(activation.localWritesPossibleSince, "2026-09-09");
  assert.equal(activation.revision, candidate);
  assert.equal(f.state().phase, "idle");
  assert.equal(f.state().deployed, candidate);
});

test("failed builds leave the old release running and defer a retry", async (t) => {
  const f = fixture(t);
  f.io.build = async () => {
    throw new Error("secret-canary");
  };
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, []);
  assert.equal(JSON.parse(privateFile(f.configPath)).revision, old);
  assert.equal(f.state().phase, "idle");
  assert.equal(f.state().error, "prepare-failed");
  assert.ok(f.state().nextPollAt > 1_000_000);
  assert.ok(!privateFile(join(f.root, "continuous-state.json")).includes("secret-canary"));
});

test("stale main or maintenance arriving during build prevents the switch", async (t) => {
  for (const maintenance of [false, true]) {
    const f = fixture(t);
    let reads = 0;
    f.io.main = async () => (++reads === 1 || maintenance ? candidate : "e".repeat(40));
    // A rewritten main no longer contains the candidate.
    f.io.history = async (from, to) => !(from === candidate && to === "e".repeat(40));
    if (maintenance)
      f.io.build = async () => {
        writePrivate(join(f.root, "maintenance.json"), "{}");
        return { revision: candidate, images: { api: image, mcp: image, web: image } };
      };
    await tick(f.configPath, f.io, 1_000_000);
    assert.ok(!f.calls.includes("stop"));
    assert.equal(JSON.parse(privateFile(f.configPath)).revision, old);
  }
});

test("a failed migration blocks every subsequent automatic action without rollback", async (t) => {
  const f = fixture(t);
  f.io.start = async () => {
    throw new Error("migration failed");
  };
  await tick(f.configPath, f.io, 1_000_000);
  assert.equal(f.state().phase, "blocked");
  assert.equal(f.state().deployed, old);
  assert.equal(JSON.parse(privateFile(f.configPath)).revision, candidate);
  assert.equal(f.calls.filter((call) => call === "stop").length, 2);
  const calls = [...f.calls];
  await tick(f.configPath, f.io, 9_000_000);
  assert.deepEqual(f.calls, calls);
  assert.ok(!f.calls.includes("publish"));
});

test("interrupted quiesce and torn config switches require attended reconciliation", async (t) => {
  const f = fixture(t);
  writePrivate(
    join(f.root, "continuous-state.json"),
    JSON.stringify({ version: 1, phase: "switching", deployed: old, candidate }),
  );
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, []);
  assert.equal(f.state().phase, "blocked");
});

test("maintenance and an orphan operation lock exclude both deployment and watchdog", async (t) => {
  const f = fixture(t);
  writePrivate(join(f.root, "maintenance.json"), "{}");
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, []);
  rmSync(join(f.root, "maintenance.json"));
  mkdirSync(join(f.root, "operation.lock"));
  await assert.rejects(tick(f.configPath, f.io, 1_000_000), /locked/);
  assert.deepEqual(f.calls, []);
  assert.ok(existsSync(join(f.root, "operation.lock")));
});

test("concurrent controller ticks cannot build or switch concurrently", async (t) => {
  const f = fixture(t);
  await withLock(f.root, async () => {
    await assert.rejects(tick(f.configPath, f.io, 1_000_000), /locked/);
  });
  assert.deepEqual(f.calls, []);
});

function unhealthy(id = "f".repeat(64)) {
  return {
    Id: id,
    Config: {
      Labels: {
        "com.docker.compose.project": "nohmi-production",
        "com.docker.compose.project.working_dir": "/private/nohmi-production",
        "com.docker.compose.service": "api",
      },
    },
    State: { Running: true, Health: { Status: "unhealthy" } },
  };
}

test("health recovery requires repeated owned running unhealthy observations and is bounded", () => {
  const root = "/private/nohmi-production",
    row = unhealthy();
  let result = healthDecision({}, [row], root, 1_000_000);
  assert.deepEqual(result.restart, []);
  result = healthDecision(result.health, [row], root, 1_060_000);
  assert.deepEqual(result.restart, []);
  result = healthDecision(result.health, [row], root, 1_120_000);
  assert.deepEqual(result.restart, [row.Id]);
  for (let i = 1; i <= 5; i++) {
    result = healthDecision(result.health, [row], root, 1_120_000 + i * 60_000);
    assert.deepEqual(result.restart, []);
  }
  for (let minute = 6; minute <= 35; minute++)
    result = healthDecision(result.health, [row], root, 1_120_000 + minute * 60_000);
  assert.equal(result.health[row.Id].attempts.length, 3);
  assert.deepEqual(result.restart, []);
});

test("watchdog never restarts stopped, foreign, healthy or non-API/MCP containers", () => {
  for (const mutate of [
    (row) => {
      row.State.Running = false;
    },
    (row) => {
      row.State.Health.Status = "healthy";
    },
    (row) => {
      row.Config.Labels["com.docker.compose.project"] = "halara";
    },
    (row) => {
      row.Config.Labels["com.docker.compose.project.working_dir"] = "/elsewhere";
    },
    (row) => {
      row.Config.Labels["com.docker.compose.service"] = "postgres";
    },
    (row) => {
      row.Id = "invalid";
    },
  ]) {
    const row = unhealthy();
    mutate(row);
    const result = healthDecision(
      { [row.Id]: { observations: 10, attempts: [] } },
      [row],
      "/private/nohmi-production",
      1_000_000,
    );
    assert.deepEqual(result.restart, []);
  }
});

test("GitHub failures cannot stop the live application and idle polling avoids request bursts", async (t) => {
  const f = fixture(t);
  let requests = 0;
  f.io.ci = async () => {
    requests++;
    throw new Error("network");
  };
  await tick(f.configPath, f.io, 1_000_000);
  await tick(f.configPath, f.io, 1_060_000);
  assert.equal(requests, 1);
  assert.deepEqual(f.calls, []);
});

test("a lost restart response consumes its persisted retry budget", async (t) => {
  const f = fixture(t);
  const row = unhealthy();
  row.Config.Labels["com.docker.compose.project.working_dir"] = f.root;
  f.io.containers = async () => [row];
  f.io.main = async () => old;
  let restarts = 0;
  f.io.restart = async () => {
    restarts++;
    throw new Error("lost response");
  };
  for (let minute = 0; minute < 35; minute++)
    await tick(f.configPath, f.io, 1_000_000 + minute * 60_000);
  assert.equal(restarts, 3);
  assert.equal(f.state().health[row.Id].attempts.length, 3);
});

test("rapid manual ticks cannot count as consecutive minute health observations", async (t) => {
  const f = fixture(t);
  const row = unhealthy();
  row.Config.Labels["com.docker.compose.project.working_dir"] = f.root;
  f.io.containers = async () => [row];
  f.io.main = async () => old;
  for (let i = 0; i < 5; i++) await tick(f.configPath, f.io, 1_000_000 + i);
  assert.ok(!f.calls.includes("restart"));
});

test("a main change during backup safely resumes the untouched old release", async (t) => {
  const f = fixture(t);
  let reads = 0;
  f.io.main = async () => (++reads <= 2 ? candidate : "e".repeat(40));
  f.io.history = async (from, to) => !(from === candidate && to === "e".repeat(40));
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, ["build", "stop", "drained", "backup", "start", "publish"]);
  assert.equal(JSON.parse(privateFile(f.configPath)).revision, old);
  assert.equal(f.state().phase, "idle");
  assert.equal(f.state().deployed, old);
});

test("main advancing past a candidate during build or backup keeps the release going", async (t) => {
  const f = fixture(t);
  let reads = 0;
  f.io.main = async () => (++reads === 1 ? candidate : "e".repeat(40));
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, ["build", "stop", "drained", "backup", "start", "publish"]);
  assert.equal(f.state().deployed, candidate);
});

test("busy main deploys the newest green descendant when its tip CI is not finished", async (t) => {
  const f = fixture(t);
  const tip = "f".repeat(40);
  const seen = [];
  f.io.main = async () => tip;
  f.io.ci = async (sha) =>
    sha === tip
      ? [{ ...successfulRun, head_sha: tip, status: "in_progress", conclusion: null }]
      : [successfulRun];
  f.io.greenMain = async () => [candidate];
  f.io.history = async (from, to) => {
    seen.push([from, to]);
    return true;
  };
  await tick(f.configPath, f.io, 1_000_000);
  assert.equal(f.state().deployed, candidate);
  assert.equal(JSON.parse(privateFile(f.configPath)).revision, candidate);
  assert.ok(seen.some(([from, to]) => from === old && to === candidate));
  assert.ok(seen.some(([from, to]) => from === candidate && to === tip));
});

test("the green fallback never downgrades, skips the tip and honours a later failed run", async () => {
  const tip = "f".repeat(40),
    older = "b".repeat(40);
  const io = (overrides) => ({
    greenMain: async () => [candidate],
    history: async () => true,
    ci: async () => [successfulRun],
    ...overrides,
  });
  assert.equal(await newestGreenAncestor(io({}), old, tip), candidate);
  // Not a descendant of the deployed release: never a downgrade.
  assert.equal(
    await newestGreenAncestor(io({ history: async (from) => from !== old }), old, tip),
    null,
  );
  // No longer on main.
  assert.equal(
    await newestGreenAncestor(io({ history: async (from) => from === old }), old, tip),
    null,
  );
  assert.equal(
    await newestGreenAncestor(io({ greenMain: async () => [old, tip] }), old, tip),
    null,
  );
  assert.equal(
    await newestGreenAncestor(
      io({ ci: async () => [successfulRun, { ...successfulRun, id: 21, conclusion: "failure" }] }),
      old,
      tip,
    ),
    null,
  );
  // Only the newest descendant is considered, bounding anonymous API use.
  let checks = 0;
  await newestGreenAncestor(
    io({
      greenMain: async () => [candidate, older],
      ci: async () => {
        checks++;
        return [];
      },
    }),
    old,
    tip,
  );
  assert.equal(checks, 1);
});

test("maintenance during backup keeps the untouched old release intentionally stopped", async (t) => {
  const f = fixture(t);
  f.io.backup = async () => {
    writePrivate(join(f.root, "maintenance.json"), "{}");
    return "/private/backup.age";
  };
  await tick(f.configPath, f.io, 1_000_000);
  assert.ok(!f.calls.includes("start"));
  assert.ok(!f.calls.includes("publish"));
  assert.equal(JSON.parse(privateFile(f.configPath)).revision, old);
  assert.equal(f.state().phase, "idle");
});

for (const resumingPrevious of [false, true]) {
  test(`maintenance during ${resumingPrevious ? "old-release resumption" : "new-release publication"} stops writers under the held lock`, async (t) => {
    const f = fixture(t);
    let running = true;
    const stoppedRevisions = [];
    f.io.stop = async (runtime) => {
      assert.equal(existsSync(join(f.root, "operation.lock")), true);
      stoppedRevisions.push(runtime.config.revision);
      running = false;
    };
    f.io.start = async () => {
      running = true;
    };
    f.io.publish = async () => {
      writePrivate(join(f.root, "maintenance.json"), "{}");
      await assert.rejects(
        withLock(f.root, async () => {}),
        /locked/,
      );
    };
    if (resumingPrevious) {
      let reads = 0;
      f.io.main = async () => (++reads <= 2 ? candidate : "e".repeat(40));
      f.io.history = async (from, to) => !(from === candidate && to === "e".repeat(40));
    }
    await tick(f.configPath, f.io, 1_000_000);
    assert.equal(running, false);
    assert.deepEqual(stoppedRevisions, [old, resumingPrevious ? old : candidate]);
    assert.equal(f.state().phase, "idle");
    assert.equal(f.state().deployed, resumingPrevious ? old : candidate);
    assert.equal(
      JSON.parse(privateFile(f.configPath)).revision,
      resumingPrevious ? old : candidate,
    );
    assert.equal(existsSync(join(f.root, "maintenance.json")), true);
    await tick(f.configPath, f.io, 2_000_000);
    assert.equal(running, false);
    assert.equal(stoppedRevisions.length, 2);
  });
}

test("attended squash adoption permits only one exact reviewed main SHA and retains truthful deployment state", async (t) => {
  const f = fixture(t);
  f.io.history = async () => false;
  await authorizeAdoption(f.configPath, f.io, old, candidate, "--attended-bootstrap");
  assert.equal(f.state().deployed, old);
  assert.deepEqual(f.state().adoption, { expectedDeployed: old, target: candidate });
  await tick(f.configPath, f.io, 1_000_000);
  assert.equal(f.state().deployed, candidate);
  assert.equal(f.state().adoption, undefined);
  assert.equal(f.state().bootstrapConsumed, true);
  await assert.rejects(
    authorizeAdoption(f.configPath, f.io, candidate, "e".repeat(40), "--attended-bootstrap"),
  );
});

test("adoption cannot authorize a different candidate, existing ancestor, stale release or missing owner acknowledgement", async (t) => {
  for (const invalid of ["ancestor", "ack", "deployed", "target"]) {
    const f = fixture(t);
    f.io.history = async () => invalid === "ancestor";
    await assert.rejects(
      authorizeAdoption(
        f.configPath,
        f.io,
        invalid === "deployed" ? "c".repeat(40) : old,
        invalid === "target" ? "c".repeat(40) : candidate,
        invalid === "ack" ? "" : "--attended-bootstrap",
      ),
    );
    assert.deepEqual(f.calls, []);
  }
  const f = fixture(t);
  f.io.history = async () => false;
  await authorizeAdoption(f.configPath, f.io, old, candidate, "--attended-bootstrap");
  f.io.main = async () => "c".repeat(40);
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, []);
  assert.equal(f.state().deployed, old);
});

test("attended CI override consumes one exact release attempt and retains normal transaction", async (t) => {
  const f = fixture(t);
  f.io.ci = async () => [];
  await authorizeCiOverride(
    f.configPath,
    f.io,
    old,
    candidate,
    "--attended-ci-override",
    "Cooper authorized one release",
  );
  assert.equal(f.state().deployed, old);
  assert.equal(f.state().ciOverride.consumedAt, undefined);
  f.io.build = async () => {
    assert.ok(f.state().ciOverride.consumedAt);
    f.calls.push("build");
    return { revision: candidate, images: { api: image, mcp: image, web: image } };
  };
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, ["build", "stop", "drained", "backup", "start", "publish"]);
  assert.equal(f.state().deployed, candidate);
  assert.equal(f.state().ciOverride.target, candidate);
  assert.equal(f.state().ciOverride.reason, "Cooper authorized one release");
  assert.equal(f.state().releaseEligibility, "attended-ci-override");
  f.io.main = async () => "e".repeat(40);
  await tick(f.configPath, f.io, 2_000_000);
  assert.equal(f.state().error, "awaiting-successful-main-ci");
  await assert.rejects(
    authorizeCiOverride(
      f.configPath,
      f.io,
      candidate,
      "e".repeat(40),
      "--attended-ci-override",
      "Another attempt",
    ),
  );
});

test("override cannot authorize stale activation, maintenance, non-descendant or missing acknowledgement", async (t) => {
  for (const invalid of [
    "activation",
    "maintenance",
    "history",
    "ack",
    "expected",
    "target",
    "reason",
    "phase",
  ]) {
    const f = fixture(t);
    f.io.ci = async () => [];
    if (invalid === "activation")
      writePrivate(join(f.root, "activation.json"), JSON.stringify({ revision: candidate }));
    if (invalid === "maintenance") writePrivate(join(f.root, "maintenance.json"), "{}");
    if (invalid === "history") f.io.history = async () => false;
    if (invalid === "phase")
      writePrivate(
        join(f.root, "continuous-state.json"),
        JSON.stringify({ version: 1, deployed: old, phase: "blocked" }),
      );
    await assert.rejects(
      authorizeCiOverride(
        f.configPath,
        f.io,
        invalid === "expected" ? "e".repeat(40) : old,
        invalid === "target" ? "e".repeat(40) : candidate,
        invalid === "ack" ? "" : "--attended-ci-override",
        invalid === "reason" ? "" : "Explicit one release",
      ),
    );
    assert.deepEqual(f.calls, []);
    assert.equal(JSON.parse(privateFile(f.configPath)).revision, old);
  }
});

test("normal CI wins and an override cannot retry a failed build or follow changing main", async (t) => {
  const normal = fixture(t);
  await assert.rejects(
    authorizeCiOverride(
      normal.configPath,
      normal.io,
      old,
      candidate,
      "--attended-ci-override",
      "Already eligible",
    ),
  );
  for (const mode of ["failed-build", "changed-main", "ci-now-green", "network"]) {
    const f = fixture(t);
    f.io.ci = async () => [];
    await authorizeCiOverride(
      f.configPath,
      f.io,
      old,
      candidate,
      "--attended-ci-override",
      "Explicit one release",
    );
    if (mode === "failed-build")
      f.io.build = async () => {
        f.calls.push("failed-build");
        throw new Error("build failed");
      };
    if (mode === "changed-main") f.io.main = async () => "e".repeat(40);
    if (mode === "ci-now-green") f.io.ci = async () => [successfulRun];
    if (mode === "network")
      f.io.ci = async () => {
        throw new Error("network");
      };
    await tick(f.configPath, f.io, 1_000_000);
    if (mode === "failed-build") {
      await tick(f.configPath, f.io, 2_000_000);
      assert.deepEqual(f.calls, ["failed-build"]);
      assert.equal(f.state().error, "awaiting-successful-main-ci");
    } else if (mode === "changed-main") assert.deepEqual(f.calls, []);
    else
      assert.equal(
        f.state().releaseEligibility,
        mode === "ci-now-green" ? "successful-main-ci" : "attended-ci-override",
      );
  }
});

const GiB = 1024 ** 3;
const previousImages = { api: image, mcp: image, web: image };

test("a successful switch retains only the new and previous release images", async (t) => {
  const f = fixture(t);
  await tick(f.configPath, f.io, 1_000_000);
  assert.equal(f.state().deployed, candidate);
  assert.deepEqual(f.state().rollback, { revision: old, images: previousImages });
  // Roomy disk: no preflight reclaim, then exactly one post-switch retention.
  assert.deepEqual(f.reclaims, [{ revisions: [candidate, old], images: [image, image, image] }]);
  assert.equal(f.state().retentionError, undefined);
  assert.equal(f.state().dockerFree.bytes, 10 * GiB);
});

test("retention failure after a switch is recorded without blocking the release", async (t) => {
  const f = fixture(t);
  f.io.reclaim = async () => {
    throw new Error("image rm failed");
  };
  await tick(f.configPath, f.io, 1_000_000);
  assert.equal(f.state().phase, "idle");
  assert.equal(f.state().deployed, candidate);
  assert.equal(f.state().error, null);
  assert.equal(f.state().retentionError, "image-retention-failed");
  assert.deepEqual(f.calls, ["build", "stop", "drained", "backup", "start", "publish"]);
});

test("old backups go only after a completed switch, and a failure never blocks it", async (t) => {
  const f = fixture(t);
  f.io.pruneBackups = (_runtime, latest) => {
    assert.equal(f.state().deployed, candidate);
    f.pruned.push(latest);
    throw new Error("disk error");
  };
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.pruned, ["/private/backup.dump.age"]);
  assert.equal(f.state().phase, "idle");
  assert.equal(f.state().backupRetentionError, "backup-retention-failed");

  const failed = fixture(t);
  failed.io.start = async () => {
    throw new Error("startup failed");
  };
  await tick(failed.configPath, failed.io, 1_000_000);
  assert.equal(failed.state().phase, "blocked");
  assert.deepEqual(failed.pruned, []);
});

test("maintenance requested during publication skips post-switch retention", async (t) => {
  const f = fixture(t);
  f.io.publish = async () => {
    f.calls.push("publish");
    writePrivate(join(f.root, "maintenance.json"), "{}");
  };
  await tick(f.configPath, f.io, 1_000_000);
  assert.equal(f.state().deployed, candidate);
  assert.deepEqual(f.reclaims, []);
  assert.deepEqual(f.pruned, []);
});

test("insufficient Docker disk before building defers the release without stopping it", async (t) => {
  const f = fixture(t);
  // 5 GiB passes the quiesce minimum but not the extra build allowance.
  f.disk.free.push(5 * GiB, 5 * GiB);
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, []);
  // The candidate's images are kept so a retry need not rebuild them.
  assert.deepEqual(f.reclaims, [{ revisions: [old, candidate], images: [] }]);
  const state = f.state();
  assert.equal(state.phase, "idle");
  assert.equal(state.error, "insufficient-docker-disk");
  assert.equal(state.dockerFree.bytes, 5 * GiB);
  assert.equal(state.nextPollAt, 1_000_000 + 15 * 60_000);
  assert.equal(JSON.parse(privateFile(f.configPath)).revision, old);
});

test("a build that exhausts headroom never quiesces the live release", async (t) => {
  const f = fixture(t);
  f.disk.free.push(10 * GiB, 2 * GiB, 2 * GiB);
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, ["build"]);
  assert.deepEqual(f.reclaims, [{ revisions: [old, candidate], images: [] }]);
  assert.equal(f.state().phase, "idle");
  assert.equal(f.state().error, "insufficient-docker-disk");
  assert.equal(f.state().previousConfig, undefined);
  assert.equal(JSON.parse(privateFile(join(f.root, "activation.json"))).revision, old);
});

test("reclaiming enough space lets the release continue", async (t) => {
  const f = fixture(t);
  f.disk.free.push(1 * GiB, 8 * GiB);
  await tick(f.configPath, f.io, 1_000_000);
  assert.equal(f.state().deployed, candidate);
  assert.equal(f.reclaims.length, 2);
});

test("a full disk that breaks the probe is reclaimed before measuring again", async (t) => {
  const f = fixture(t);
  f.disk.free.push("fail", 8 * GiB);
  await tick(f.configPath, f.io, 1_000_000);
  assert.equal(f.state().deployed, candidate);
  assert.deepEqual(f.reclaims[0], { revisions: [old, candidate], images: [] });
});

test("an unmeasurable Docker disk fails preparation before any writer stops", async (t) => {
  const f = fixture(t);
  f.disk.free.push("fail", "fail");
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.calls, []);
  assert.equal(f.reclaims.length, 1);
  assert.equal(f.state().phase, "idle");
  assert.equal(f.state().error, "prepare-failed");
});

test("a partial reclaim failure still lets a fresh measurement decide", async (t) => {
  const f = fixture(t);
  let failures = 1;
  f.io.reclaim = async (_runtime, keep) => {
    f.reclaims.push(keep);
    if (failures-- > 0) throw new Error("one tag could not be removed");
  };
  f.disk.free.push(1 * GiB, 8 * GiB);
  await tick(f.configPath, f.io, 1_000_000);
  assert.equal(f.state().deployed, candidate);
  // The later post-switch retention succeeded and cleared the recorded failure.
  assert.equal(f.state().retentionError, undefined);
});

test("a resumed attempt never displaces the recorded rollback release", async (t) => {
  const f = fixture(t);
  const rollback = { revision: "e".repeat(40), images: { api: `sha256:${"e".repeat(64)}` } };
  writePrivate(
    join(f.root, "continuous-state.json"),
    JSON.stringify({
      version: 1,
      phase: "idle",
      deployed: old,
      health: {},
      nextPollAt: 0,
      // A resumed transaction leaves previousConfig equal to the serving release.
      previousConfig: f.config,
      rollback,
    }),
  );
  f.disk.free.push(1 * GiB, 1 * GiB);
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.reclaims, [
    { revisions: [old, candidate, rollback.revision], images: [rollback.images.api] },
  ]);
  assert.deepEqual(f.state().rollback, rollback);
});

test("state from an earlier controller keeps its completed predecessor for rollback", async (t) => {
  const f = fixture(t);
  const earlier = "e".repeat(40);
  const earlierImage = `sha256:${"e".repeat(64)}`;
  writePrivate(
    join(f.root, "continuous-state.json"),
    JSON.stringify({
      version: 1,
      phase: "idle",
      deployed: old,
      health: {},
      nextPollAt: 0,
      completedAt: "2026-11-01T00:00:00.000Z",
      previousConfig: {
        ...f.config,
        revision: earlier,
        images: { ...f.config.images, api: earlierImage },
      },
    }),
  );
  f.disk.free.push(1 * GiB, 1 * GiB);
  await tick(f.configPath, f.io, 1_000_000);
  assert.deepEqual(f.reclaims, [
    { revisions: [old, candidate, earlier], images: [earlierImage, image, image] },
  ]);
});
