import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { assertPrepared, backup, loadRuntime, pruneBackups, run, stop } from "./commands.mjs";
import { replaceApps, retire, route, warm } from "./rolling.mjs";
import { privateFile } from "./safety.mjs";

const repositoryUrl = "https://github.com/coopersully/personal-os.git";
const ownedGroups = new Set();
const killGroup = (pid) => {
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
};

export function stopOwnedChildren() {
  for (const pid of ownedGroups) killGroup(pid);
}

// The stable builder and every subprocess it creates share this process group.
// Even a failed parent cannot leave a child build running after releasing the
// operation lock. SIGKILL of this controller leaves the lock for human review.
export async function runOwned(command, args, { env = process.env, timeout = 4 * 3_600_000 } = {}) {
  const child = spawn(command, args, { env, detached: true, stdio: "ignore" });
  if (child.pid) ownedGroups.add(child.pid);
  const timer = setTimeout(() => {
    if (child.pid) killGroup(child.pid);
  }, timeout);
  try {
    await new Promise((resolve, reject) => {
      child.once("error", () => reject(new Error("Build process could not start.")));
      child.once("close", (code) =>
        code === 0 ? resolve() : reject(new Error("Build process failed.")),
      );
    });
  } finally {
    clearTimeout(timer);
    if (child.pid) {
      killGroup(child.pid);
      ownedGroups.delete(child.pid);
    }
  }
}

const releaseNamespace = "personal-os-local";
const releaseRepositories = new Set(
  ["api", "mcp", "web"].map((name) => `${releaseNamespace}/${name}`),
);
const revision = /^[a-f0-9]{40}$/;
const imageId = /^sha256:[a-f0-9]{64}$/;
// Bounded build cache keeps dependency layers warm without regrowing the disk.
export const buildCacheKeep = "3GB";

// Only commit-tagged application images in the release namespace
// are candidates. Kept revisions, configured images and any image referenced by a
// container (running or stopped) are never removed. Removal is by tag, so an
// image still carrying a kept tag is merely untagged, never deleted.
export function retentionPlan({ images, protectedIds, keep }) {
  const keepRevisions = new Set(keep.filter((sha) => revision.test(sha ?? "")));
  if (!keepRevisions.size) throw new Error("Retention requires a kept release revision.");
  const keepIds = new Set(protectedIds);
  if ([...keepIds].some((id) => !imageId.test(id))) throw new Error("Invalid protected image.");
  const remove = [];
  for (const { repository, tag, id } of images) {
    if (!releaseRepositories.has(repository) || !revision.test(tag)) continue;
    if (!imageId.test(id)) throw new Error("Invalid release image identity.");
    if (keepRevisions.has(tag) || keepIds.has(id)) continue;
    remove.push(`${repository}:${tag}`);
  }
  return remove;
}

// `df -Pk` output: header, then one row whose fourth field is available KiB.
export function parseAvailableBytes(output) {
  const lines = output.trim().split("\n");
  const fields = lines.at(-1)?.trim().split(/\s+/) ?? [];
  if (lines.length !== 2 || fields.length < 6 || !/^\d+$/.test(fields[3]))
    throw new Error("Unrecognized disk usage report.");
  return Number(fields[3]) * 1024;
}

function dockerEnvironment(socket) {
  const env = { ...process.env, DOCKER_HOST: socket };
  delete env.DOCKER_CONTEXT;
  return env;
}

export function controllerIO(repository, overrides = {}) {
  const command = overrides.command ?? run;
  const owned = overrides.owned ?? runOwned;
  const gitEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "/usr/bin/false",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
  };
  // Inherited Git injection must not redirect a public read to credentialed or
  // unrelated repositories. This bare repository is owned by production only.
  for (const key of Object.keys(gitEnv))
    if (
      key.startsWith("GIT_CONFIG_COUNT") ||
      key.startsWith("GIT_CONFIG_KEY_") ||
      key.startsWith("GIT_CONFIG_VALUE_") ||
      ["GIT_DIR", "GIT_WORK_TREE", "GIT_SSH_COMMAND"].includes(key)
    )
      delete gitEnv[key];
  const git = (args) =>
    command(
      "git",
      ["-c", "credential.helper=", "-c", "core.hooksPath=/dev/null", "-C", repository, ...args],
      { env: gitEnv, timeout: 120_000 },
    );
  return {
    load: loadRuntime,
    now: Date.now,
    main: async () => {
      const line = await git(["ls-remote", "--exit-code", repositoryUrl, "refs/heads/main"]);
      if (!/^[a-f0-9]{40}\trefs\/heads\/main$/.test(line))
        throw new Error("Invalid public main ref.");
      return line.slice(0, 40);
    },
    history: async (deployed, candidate) => {
      await git(["fetch", "--no-tags", repositoryUrl, "+refs/heads/main:refs/heads/main"]);
      for (const sha of [deployed, candidate]) {
        if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid release history revision.");
        try {
          if ((await git(["rev-parse", `${sha}^{commit}`])) === sha) continue;
        } catch {
          /* The initial attended commit may only exist on its public branch. */
        }
        await git(["fetch", "--no-tags", repositoryUrl, sha]);
        if ((await git(["rev-parse", `${sha}^{commit}`])) !== sha)
          throw new Error("Missing release history.");
      }
      // A failed Git command is unknown, never evidence of non-ancestry. In
      // particular bootstrap must not confuse an inspection error with safety.
      return (await git(["merge-base", deployed, candidate])) === deployed;
    },
    build: async (sha, runtime) => {
      const manifest = join(runtime.root, `build-${randomUUID()}.json`);
      try {
        await owned(
          process.execPath,
          [
            new URL("./build.mjs", import.meta.url).pathname,
            sha,
            manifest,
            "--repository",
            repository,
            "--docker-host",
            runtime.config.dockerHost,
          ],
          { env: dockerEnvironment(runtime.config.dockerHost) },
        );
        return JSON.parse(privateFile(manifest));
      } finally {
        if (existsSync(manifest)) rmSync(manifest);
      }
    },
    check: assertPrepared,
    checkImages: async (config) => {
      for (const name of ["api", "mcp", "web"]) {
        const revision = await command(
          "docker",
          [
            "--host",
            config.dockerHost,
            "image",
            "inspect",
            config.images[name],
            "--format",
            '{{ index .Config.Labels "org.opencontainers.image.revision" }}',
          ],
          { env: dockerEnvironment(config.dockerHost) },
        );
        if (revision !== config.revision) throw new Error("Candidate image provenance differs.");
      }
    },
    stop,
    backup,
    postBackup: (runtime) => backup(runtime, true),
    pruneBackups,
    warm,
    route,
    replaceApps,
    retire,
    schemaCompatible: async (from, to) => {
      const changed = await git([
        "diff",
        "--name-only",
        from,
        to,
        "--",
        "packages/database/migrations",
        "packages/database/src/baseline-migrations.ts",
        "packages/database/src/client.ts",
      ]);
      return !changed;
    },
    containers: async (runtime) => {
      const ids = (
        await runtime.docker([
          "ps",
          "--no-trunc",
          "-q",
          "--filter",
          "label=com.docker.compose.project=nohmi-production",
          "--filter",
          `label=com.docker.compose.project.working_dir=${runtime.root}`,
        ])
      )
        .split("\n")
        .filter(Boolean);
      if (ids.some((id) => !/^[a-f0-9]{64}$/.test(id)))
        throw new Error("Invalid container identity.");
      return ids.length ? JSON.parse(await runtime.docker(["inspect", ...ids])) : [];
    },
    // Measures the VM's Docker data disk through the dedicated socket, using the
    // already-pinned local PostgreSQL image: no pull, network or host mount.
    dockerFree: async (runtime) =>
      parseAvailableBytes(
        await runtime.docker(
          [
            "run",
            "--rm",
            "--pull",
            "never",
            "--network",
            "none",
            "--read-only",
            "--entrypoint",
            "df",
            "--volume",
            "/var/lib/docker:/probe:ro",
            runtime.config.images.postgres,
            "-Pk",
            "/probe",
          ],
          { timeout: 120_000 },
        ),
      ),
    // keep: { revisions: release SHAs whose tags stay, images: extra image IDs
    // (the attended-rollback release) that stay even under another tag.
    reclaim: async (runtime, keep) => {
      const images = (
        await runtime.docker([
          "image",
          "ls",
          "--no-trunc",
          "--filter",
          `reference=${releaseNamespace}/*`,
          "--format",
          "{{.Repository}}\t{{.Tag}}\t{{.ID}}",
        ])
      )
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [repository, tag, id] = line.split("\t");
          return { repository, tag, id };
        });
      const containers = (
        await runtime.docker(["container", "ls", "--all", "--quiet", "--no-trunc"])
      )
        .split("\n")
        .filter(Boolean);
      if (containers.some((id) => !/^[a-f0-9]{64}$/.test(id)))
        throw new Error("Invalid container identity.");
      // Container image identities must be exact IDs; anything else fails
      // closed rather than leaving an in-use image unprotected.
      const used = containers.length
        ? (await runtime.docker(["container", "inspect", "--format", "{{.Image}}", ...containers]))
            .split("\n")
            .filter(Boolean)
        : [];
      // Configuration may pin ancillary images as repo@sha256 digests. Those
      // can never be local release images, so only exact IDs matter.
      const configured = [...Object.values(runtime.config.images), ...keep.images].filter((value) =>
        imageId.test(value),
      );
      const remove = retentionPlan({
        images,
        protectedIds: [...used, ...configured],
        keep: keep.revisions,
      });
      // No --force: Docker refuses to delete an image a container uses. Batches
      // continue past individual failures, which are reported afterwards.
      let failed = false;
      for (let index = 0; index < remove.length; index += 50)
        await runtime
          .docker(["image", "rm", ...remove.slice(index, index + 50)], { timeout: 300_000 })
          .catch(() => {
            failed = true;
          });
      // Build cache only; never volumes, containers or other images.
      await runtime.docker(["builder", "prune", "--force", "--keep-storage", buildCacheKeep], {
        timeout: 600_000,
      });
      if (failed) throw new Error("Some release images could not be removed.");
    },
    restart: (runtime, ids) =>
      runtime.docker(["restart", "--time", "120", ...ids], { timeout: 300_000 }),
  };
}
