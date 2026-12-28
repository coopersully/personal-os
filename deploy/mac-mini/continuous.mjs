import { existsSync } from "node:fs";
import { join } from "node:path";
import { composeModel, validateConfig } from "./compose.mjs";
import { privateFile, withLock, writePrivate } from "./safety.mjs";

const commit = /^[a-f0-9]{40}$/;
const pollInterval = 5 * 60_000;
const GiB = 1024 ** 3;
// The 2026-11-14 outage: PostgreSQL hit ENOSPC on a full 24 GiB VM disk while
// a deploy was quiescing. Writers are never stopped below this free space.
export const minimumDockerFree = 4 * GiB;
// Building three images grows images and cache while live PostgreSQL writes
// to the same disk; a build only starts with this additional allowance.
export const buildAllowance = 2 * GiB;

class InsufficientDockerDisk extends Error {}

async function measureDockerFree(io, runtime) {
  try {
    return await io.dockerFree(runtime);
  } catch {
    return null; // A full disk can make the probe container itself fail.
  }
}

// Reclaims unused release images outside `keep` whenever space is short or
// unmeasurable, then lets a fresh measurement decide. The live release is
// never stopped for space; a shortfall defers the release instead.
async function ensureDockerHeadroom(io, runtime, state, keep, minimum, now) {
  let free = await measureDockerFree(io, runtime);
  if (free === null || free < minimum) {
    try {
      await io.reclaim(runtime, keep);
      delete state.retentionError;
    } catch {
      state.retentionError = "image-retention-failed";
    }
    free = await measureDockerFree(io, runtime);
  }
  if (free === null) throw new Error("Docker disk headroom could not be measured.");
  state.dockerFree = { bytes: free, at: new Date(now).toISOString() };
  if (free < minimum)
    throw new InsufficientDockerDisk("Docker disk headroom is below the release minimum.");
}

// The last successfully replaced release, retained for attended rollback. It is
// set only at completion, so a resumed or failed attempt never overwrites it.
// State written before this record existed falls back to its completed
// transaction's previous configuration, which then names a different release.
function rollbackKeep(state, ...revisions) {
  const rollback =
    state.rollback ??
    (state.completedAt && state.previousConfig?.revision !== state.deployed
      ? state.previousConfig
      : undefined);
  const images = rollback?.images ?? {};
  return {
    revisions: [...revisions, rollback?.revision].filter(Boolean),
    images: ["api", "mcp", "web"].map((name) => images[name]).filter(Boolean),
  };
}

/** A candidate stays releasable while it is main or an ancestor of current main. */
export async function stillOnMain(io, candidate) {
  const main = await io.main();
  if (!commit.test(main)) throw new Error("Invalid main ref.");
  return main === candidate || (await io.history(candidate, main));
}

/**
 * The newest commit with successful exact-SHA main push CI between the deployed
 * release (exclusive) and current main (inclusive). Checks one candidate's full
 * run history so a later failed re-run still blocks it; bounded for anonymous API use.
 */
export async function newestGreenAncestor(io, deployed, main) {
  for (const sha of await io.greenMain()) {
    if (!commit.test(sha) || sha === deployed || sha === main) continue;
    if (!(await io.history(deployed, sha)) || !(await io.history(sha, main))) continue;
    const runs = await io.ci(sha);
    return eligibleRelease({ candidate: sha, deployed, descendant: true, runs }) ? sha : null;
  }
  return null;
}

export function eligibleRelease({ candidate, deployed, descendant, runs }) {
  if (!commit.test(candidate) || !commit.test(deployed) || candidate === deployed || !descendant)
    return false;
  const latest = runs
    .filter(
      (run) =>
        run.head_sha === candidate &&
        run.head_branch === "main" &&
        run.event === "push" &&
        run.path === ".github/workflows/ci.yml" &&
        run.head_repository?.full_name === "coopersully/personal-os",
    )
    .sort((a, b) => b.id - a.id)[0];
  return latest?.status === "completed" && latest.conclusion === "success";
}

// Attempts survive healthy observations, but expire after one hour. A changing
// container ID cannot inherit another container's consecutive failure count.
export function healthDecision(previous, containers, root, now) {
  const health = {},
    restart = [];
  for (const row of containers) {
    const labels = row.Config?.Labels;
    if (
      !/^[a-f0-9]{64}$/.test(row.Id) ||
      !row.State?.Running ||
      labels?.["com.docker.compose.project"] !== "nohmi-production" ||
      labels?.["com.docker.compose.project.working_dir"] !== root ||
      !["api", "mcp"].includes(labels?.["com.docker.compose.service"])
    )
      continue;
    const before = previous[row.Id] ?? { observations: 0, attempts: [] };
    const attempts = before.attempts.filter((at) => at > now - 3_600_000);
    let observations = row.State.Health?.Status === "unhealthy" ? before.observations + 1 : 0;
    if (observations >= 3 && attempts.length < 3 && (attempts.at(-1) ?? 0) <= now - 600_000) {
      restart.push(row.Id);
      attempts.push(now);
      observations = 0;
    }
    health[row.Id] = { observations, attempts };
  }
  return { health, restart };
}

function readState(root, deployed) {
  const path = join(root, "continuous-state.json");
  if (!existsSync(path)) return { version: 1, phase: "idle", deployed, health: {}, nextPollAt: 0 };
  const state = JSON.parse(privateFile(path));
  if (state.version !== 1 || !commit.test(state.deployed))
    throw new Error("Invalid controller state.");
  return state;
}

function nextConfig(config, manifest, candidate) {
  if (
    manifest.revision !== candidate ||
    Object.keys(manifest.images ?? {})
      .sort()
      .join() !== "api,mcp,web"
  )
    throw new Error("Build manifest differs from candidate.");
  return validateConfig({
    ...config,
    revision: candidate,
    images: { ...config.images, ...manifest.images },
  });
}

// Squash merges do not retain the commit identity of the attended migration
// release. An operator may authorize exactly one reviewed main SHA, without
// claiming that the currently running images already contain that revision.
export async function authorizeAdoption(configPath, io, expectedDeployed, target, acknowledgement) {
  if (
    acknowledgement !== "--attended-bootstrap" ||
    !commit.test(expectedDeployed) ||
    !commit.test(target) ||
    target === expectedDeployed
  )
    throw new Error("Explicit bootstrap revisions and acknowledgement required.");
  const initial = io.load(configPath);
  return withLock(initial.root, async () => {
    const runtime = io.load(configPath);
    const state = readState(runtime.root, runtime.config.revision);
    const activation = JSON.parse(privateFile(join(runtime.root, "activation.json")));
    if (
      state.phase !== "idle" ||
      state.completedAt ||
      state.bootstrapConsumed ||
      state.deployed !== expectedDeployed ||
      runtime.config.revision !== expectedDeployed ||
      activation.revision !== expectedDeployed
    )
      throw new Error("Bootstrap requires the exact initial active release.");
    if ((await io.main()) !== target || (await io.history(target, expectedDeployed)))
      throw new Error(
        "Bootstrap target must be current main and must not downgrade to an ancestor.",
      );
    if (
      !eligibleRelease({
        candidate: target,
        deployed: expectedDeployed,
        descendant: true,
        runs: await io.ci(target),
      })
    )
      throw new Error("Bootstrap target requires exact successful main push CI.");
    await io.check(runtime);
    state.adoption = { expectedDeployed, target };
    state.nextPollAt = 0;
    state.updatedAt = new Date().toISOString();
    writePrivate(join(runtime.root, "continuous-state.json"), JSON.stringify(state, null, 2));
  });
}

// This attended exception is pinned to the one release Cooper authorized. It
// changes eligibility only, never the build/switch/recovery transaction below.
const attendedCiTarget = "76de239aa764cc0642c4b0a15375766353213c16";

export async function authorizeCiOverride(
  configPath,
  io,
  expectedDeployed,
  target,
  acknowledgement,
  reason,
) {
  if (
    acknowledgement !== "--attended-ci-override" ||
    !commit.test(expectedDeployed) ||
    target !== attendedCiTarget ||
    target === expectedDeployed ||
    typeof reason !== "string" ||
    !reason.trim() ||
    reason.length > 240 ||
    /[\r\n]/.test(reason)
  )
    throw new Error("Exact one-release revisions, reason and acknowledgement required.");
  const initial = io.load(configPath);
  return withLock(initial.root, async () => {
    const runtime = io.load(configPath);
    const state = readState(runtime.root, runtime.config.revision);
    const activation = JSON.parse(privateFile(join(runtime.root, "activation.json")));
    if (
      existsSync(join(runtime.root, "maintenance.json")) ||
      state.phase !== "idle" ||
      state.ciOverride ||
      state.deployed !== expectedDeployed ||
      runtime.config.revision !== expectedDeployed ||
      activation.revision !== expectedDeployed ||
      (await io.main()) !== target ||
      !(await io.history(expectedDeployed, target))
    )
      throw new Error(
        "Override requires the exact idle serving release and descendant current main.",
      );
    let runs = [];
    let ciObservation = "unavailable";
    try {
      runs = await io.ci(target);
      ciObservation = "not-successful";
    } catch {
      /* Availability is the explicitly attended eligibility exception. */
    }
    if (eligibleRelease({ candidate: target, deployed: expectedDeployed, descendant: true, runs }))
      throw new Error("Exact main CI already succeeded; use the normal controller path.");
    await io.check(runtime);
    state.ciOverride = {
      expectedDeployed,
      target,
      reason: reason.trim(),
      authorizedAt: new Date().toISOString(),
      ciObservation,
    };
    state.nextPollAt = 0;
    state.updatedAt = new Date().toISOString();
    writePrivate(join(runtime.root, "continuous-state.json"), JSON.stringify(state, null, 2));
  });
}

function unusedCiOverride(state, candidate) {
  const receipt = state.ciOverride;
  return (
    candidate === attendedCiTarget &&
    receipt?.target === candidate &&
    receipt.expectedDeployed === state.deployed &&
    !receipt.consumedAt &&
    typeof receipt.reason === "string" &&
    Boolean(receipt.reason.trim()) &&
    typeof receipt.authorizedAt === "string"
  );
}

// io owns only external process/network boundaries. Receipts, eligibility,
// locking and the release switch are exercised against real files in tests.
export async function tick(configPath, io, now = Date.now()) {
  const initial = io.load(configPath);
  const root = initial.root;
  const maintenance = () => existsSync(join(root, "maintenance.json"));
  if (maintenance()) return;
  return withLock(root, async () => {
    if (maintenance()) return;
    let runtime = io.load(configPath);
    const state = readState(root, runtime.config.revision);
    const save = () => {
      state.updatedAt = new Date(now).toISOString();
      writePrivate(join(root, "continuous-state.json"), JSON.stringify(state, null, 2));
    };
    if (!["idle", "building"].includes(state.phase) || state.deployed !== runtime.config.revision) {
      state.phase = "blocked";
      state.error ??= "interrupted-switch-or-release-drift";
      save();
      return;
    }
    // A leftover build receipt without an operation lock is safe to retry: no
    // application writes were stopped or release files changed in this phase.
    state.phase = "idle";
    if (now < (state.nextHealthAt ?? 0)) return;
    state.nextHealthAt = now + 60_000;
    try {
      const decision = healthDecision(state.health ?? {}, await io.containers(runtime), root, now);
      state.health = decision.health;
      save(); // Budget a restart before issuing it, including a lost response.
      if (decision.restart.length && !maintenance()) await io.restart(runtime, decision.restart);
    } catch {
      // A gap is not consecutive, but a lost restart response still consumes
      // the saved attempt: forgetting it would create an unbounded restart loop.
      for (const row of Object.values(state.health ?? {})) row.observations = 0;
      state.error = "health-check-failed";
      save();
      return;
    }
    if (maintenance() || now < (state.nextPollAt ?? 0)) return;
    state.nextPollAt = now + pollInterval;
    save(); // A crash/relaunch must not burst anonymous GitHub requests.
    let candidate, next;
    try {
      candidate = await io.main();
      if (candidate === state.deployed) {
        state.error = null;
        save();
        return;
      }
      if (!commit.test(candidate)) throw new Error("Invalid main ref.");
      const descendant =
        (await io.history(state.deployed, candidate)) ||
        (!state.bootstrapConsumed &&
          state.adoption?.expectedDeployed === state.deployed &&
          state.adoption?.target === candidate);
      if (!descendant) {
        state.error = "main-is-not-a-descendant";
        save();
        return;
      }
      const override = unusedCiOverride(state, candidate);
      let runs;
      try {
        runs = await io.ci(candidate);
      } catch (error) {
        if (!override) throw error;
        runs = [];
      }
      let normalEligibility = eligibleRelease({
        candidate,
        deployed: state.deployed,
        descendant,
        runs,
      });
      // Busy main rarely has green CI at its tip. Fall back to the newest main commit
      // with green push CI that is still a descendant of the release and an ancestor
      // of main, so frequent merges cannot starve deployment.
      if (!normalEligibility && !override && io.greenMain) {
        const fallback = await newestGreenAncestor(io, state.deployed, candidate);
        if (fallback) {
          candidate = fallback;
          normalEligibility = true;
        }
      }
      if (!normalEligibility && !override) {
        state.error = "awaiting-successful-main-ci";
        save();
        return;
      }
      // Consume before external work: a crash, failed check/build or lost
      // response cannot silently turn an attended attempt into a retry loop.
      if (override) {
        state.ciOverride.consumedAt = new Date(now).toISOString();
        state.ciOverride.disposition = normalEligibility ? "normal-ci-won" : "attempt-authorized";
        save();
      }
      state.releaseEligibility = normalEligibility ? "successful-main-ci" : "attended-ci-override";
      await io.check(runtime);
      // Keeping the candidate stops a tight disk from deleting and rebuilding
      // the same release every backoff interval.
      const retained = rollbackKeep(state, state.deployed, candidate);
      await ensureDockerHeadroom(
        io,
        runtime,
        state,
        retained,
        minimumDockerFree + buildAllowance,
        now,
      );
      state.phase = "building";
      state.candidate = candidate;
      save();
      next = nextConfig(runtime.config, await io.build(candidate, runtime), candidate);
      // Validate the new image provenance before stopping anything. Keep all
      // existing runtime files; this check does not use a prepared next config.
      if (io.checkImages) await io.checkImages(next);
      // The build consumed space; measure again before stopping any writer.
      await ensureDockerHeadroom(io, runtime, state, retained, minimumDockerFree, now);
      if (maintenance() || !(await stillOnMain(io, candidate))) {
        state.phase = "idle";
        state.error = "candidate-superseded-or-maintenance";
        save();
        return;
      }
    } catch (error) {
      state.phase = "idle";
      state.error =
        error instanceof InsufficientDockerDisk ? "insufficient-docker-disk" : "prepare-failed";
      state.nextPollAt = now + 15 * 60_000;
      save();
      return;
    }
    // From this durable boundary onward any failure needs attended diagnosis.
    // Never roll back configuration/schema or retry startup automatically.
    state.phase = "quiescing";
    state.previousConfig = runtime.config;
    state.nextConfig = next;
    state.error = null;
    save();
    try {
      await io.stop(runtime);
      await io.writersStopped(runtime);
      state.backup = await io.backup(runtime);
      // No release/schema mutation has happened yet. A new main or failed Git
      // recheck can safely resume the exact old release; maintenance keeps it
      // intentionally stopped. Save the phase before any startup attempt.
      let onMain;
      try {
        onMain = await stillOnMain(io, candidate);
      } catch {
        onMain = false;
      }
      if (maintenance() || !onMain) {
        state.phase = "resuming-previous";
        state.error = "candidate-superseded-or-maintenance";
        save();
        if (!maintenance()) {
          await io.start(runtime);
          if (maintenance()) await io.stop(runtime);
          else {
            await io.publish(runtime);
            if (maintenance()) await io.stop(runtime);
          }
        }
        state.phase = "idle";
        save();
        return;
      }
      state.phase = "switching";
      const activation = JSON.parse(privateFile(join(root, "activation.json")));
      if (activation.revision !== state.deployed) throw new Error("Activation drift.");
      state.previousActivation = activation;
      save();
      writePrivate(configPath, JSON.stringify(next, null, 2));
      writePrivate(join(root, "compose.json"), JSON.stringify(composeModel(next), null, 2));
      writePrivate(
        join(root, "activation.json"),
        JSON.stringify({ ...activation, revision: candidate }, null, 2),
      );
      runtime = io.load(configPath);
      await io.check(runtime);
      await io.start(runtime);
      if (maintenance()) throw new Error("Maintenance requested during startup.");
      await io.publish(runtime);
      // A manual stop can signal maintenance while publication owns the lock.
      // Honor it before completion; the successfully installed revision stays
      // recorded, but its writers and ingress are intentionally stopped.
      if (maintenance()) await io.stop(runtime);
      state.deployed = candidate;
      state.rollback = {
        revision: state.previousConfig.revision,
        images: Object.fromEntries(
          ["api", "mcp", "web"].map((name) => [name, state.previousConfig.images[name]]),
        ),
      };
      if (state.adoption) {
        state.bootstrapConsumed = true;
        delete state.adoption;
      }
      state.phase = "idle";
      state.health = {};
      state.completedAt = new Date().toISOString();
      // Retain one completed transaction/backup for operator reconciliation.
      save();
    } catch {
      state.phase = "blocked";
      state.error = "deployment-failed-attended-recovery-required";
      save();
      // An unsuccessful startup must not leave its Docker restart policy
      // repeatedly attempting migrations while the controller reports blocked.
      try {
        await io.stop(runtime);
      } catch {
        state.cleanupError = "writers-stop-failed";
        save();
      }
      return;
    }
    // The release is complete. Retention failure is recorded, never a reason
    // to block or roll back: the next reclaim retries it. Attended maintenance
    // keeps the lock free of Docker cleanup work.
    if (maintenance()) return;
    try {
      await io.reclaim(runtime, rollbackKeep(state, candidate));
      delete state.retentionError;
    } catch {
      state.retentionError = "image-retention-failed";
    }
    save();
    // Backups live on the Mac's own disk, so they are cleaned up on their own.
    if (maintenance()) return;
    try {
      await io.pruneBackups(runtime, state.backup, now);
      delete state.backupRetentionError;
    } catch {
      state.backupRetentionError = "backup-retention-failed";
    }
    save();
  });
}
