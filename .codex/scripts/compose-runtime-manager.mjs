#!/usr/bin/env node
import { execFile as execFileCallback, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, readFile, rm } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { planBaselineMigrations } from "../../packages/database/src/baseline-ledger.mjs";
import {
  deriveRuntimeIdentity,
  projectsFromDockerInspect,
  reconcileOrphans,
  selectRuntimePort,
  worktreeRootsFromPorcelain,
  writeRuntimeOverlay,
} from "./worktree-runtime.mjs";

const execFile = promisify(execFileCallback);

async function command(file, args, options = {}) {
  return execFile(file, args, { encoding: "utf8", maxBuffer: 10 * 1024 * 1024, ...options });
}

async function execAttached(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: "inherit", ...options });
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

async function allocatePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : null;
      server.close((error) =>
        error || !port ? reject(error ?? new Error("No port")) : resolve(port),
      );
    });
  });
}

async function canBind(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen({ host: "127.0.0.1", port }, () => server.close(() => resolve(true)));
  });
}

async function getContext(rootArgument) {
  const rootResult = await command("git", ["-C", rootArgument, "rev-parse", "--show-toplevel"]);
  const root = path.resolve(rootResult.stdout.trim());
  const commonResult = await command("git", [
    "-C",
    root,
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]);
  const context = {
    ...deriveRuntimeIdentity({ commonDir: commonResult.stdout.trim(), root }),
    composeFile: path.join(root, ".codex/runtime/compose.yaml"),
    envFile: path.join(root, ".env"),
    overlayFile: path.join(root, ".env.codex.local"),
  };
  await assertNoLegacyRuntime(context);
  return context;
}

// Refuse an implicit database cutover, including when only the old volume survives.
export async function assertNoLegacyRuntime(context, exec = command) {
  const projectLabel = "com.docker.compose.project";
  const projectFormat = [
    "--filter",
    `label=${projectLabel}`,
    "--format",
    `{{.Label "${projectLabel}"}}`,
  ];
  const [containers, volumes] = await Promise.all([
    exec("docker", ["ps", "-a", ...projectFormat]),
    exec("docker", ["volume", "ls", ...projectFormat]),
  ]);
  const previousProject = [containers.stdout, volumes.stdout]
    .flatMap((output) => output.split(/\r?\n/))
    .find(
      (project) => project !== context.composeProject && project.endsWith(`-${context.runtimeId}`),
    );
  if (previousProject) {
    throw new Error(
      `Legacy runtime ${previousProject} still exists. Follow the runtime-name cutover in docs/local-development.md before using personal-os actions; existing data has not been changed.`,
    );
  }
}

async function getStoredPort(overlayFile) {
  try {
    const content = await readFile(overlayFile, "utf8");
    const match = content.match(/^LOCAL_WEB_PORT=(\d+)$/m);
    return match ? Number.parseInt(match[1], 10) : null;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function projectExists(project) {
  const result = await command("docker", [
    "ps",
    "-a",
    "--filter",
    `label=com.docker.compose.project=${project}`,
    "--format",
    "{{.ID}}",
  ]);
  return result.stdout.trim().length > 0;
}

async function listProjects(context) {
  const result = await command("docker", [
    "ps",
    "-a",
    "--filter",
    `label=app.personal-os.runtime.repository=${context.repositoryId}`,
    "--format",
    "{{.ID}}",
  ]);
  const ids = result.stdout.trim().split(/\s+/).filter(Boolean);
  if (ids.length === 0) return [];
  const inspected = await command("docker", ["inspect", ...ids]);
  return projectsFromDockerInspect(JSON.parse(inspected.stdout));
}

async function listWorktreeRoots(context) {
  const result = await command("git", [
    "-C",
    context.root,
    "worktree",
    "list",
    "--porcelain",
    "-z",
  ]);
  return worktreeRootsFromPorcelain(result.stdout);
}

async function removeLabeledResources(type, project, repositoryId) {
  const noun = type === "container" ? "ps" : type;
  const args = type === "container" ? ["ps", "-a", "-q"] : [noun, "ls", "-q"];
  const result = await command("docker", [
    ...args,
    "--filter",
    `label=com.docker.compose.project=${project}`,
    "--filter",
    `label=app.personal-os.runtime.repository=${repositoryId}`,
  ]);
  const ids = result.stdout.trim().split(/\s+/).filter(Boolean);
  if (ids.length === 0) return;
  if (type === "container") await command("docker", ["rm", "-f", ...ids]);
  else await command("docker", [noun, "rm", ...ids]);
}

async function removeProject(project) {
  await removeLabeledResources("container", project.project, project.repositoryId);
  await removeLabeledResources("network", project.project, project.repositoryId);
  await removeLabeledResources("volume", project.project, project.repositoryId);
}

async function reconcile(context, { prune = false } = {}) {
  return reconcileOrphans({
    listProjects: () => listProjects(context),
    listWorktreeRoots: () => listWorktreeRoots(context),
    prune,
    removeProject,
    repositoryId: context.repositoryId,
  });
}

function composeArgs(context) {
  return [
    "compose",
    "--env-file",
    context.envFile,
    "--env-file",
    context.overlayFile,
    "-f",
    context.composeFile,
    "-p",
    context.composeProject,
  ];
}

function fixtureHistoryError(reason, cause) {
  return new Error(
    [
      reason,
      "Fixture loading stopped before starting the app. Keep this worktree and its database volume intact.",
      "To test committed HEAD in a fresh worktree, choose an unused path and run",
      "  git worktree add --detach ../finance-qa-local HEAD",
      "  cd ../finance-qa-local",
      "  pnpm fixtures:load",
      "See docs/local-development.md for recovery.",
    ].join("\n"),
    { cause },
  );
}

// Check before Compose waits for the API's health check. A stopped worktree or
// retained volume may have history even when no API container currently exists.
async function checkFixtureHistory(context, exec) {
  const compose = composeArgs(context);
  await exec("docker", [...compose, "up", "-d", "--no-recreate", "--wait", "postgres"]);
  const query = async (sql) => {
    const { stdout } = await exec("docker", [
      ...compose,
      "exec",
      "-T",
      "-e",
      "PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=5000",
      "postgres",
      "psql",
      "-X",
      "-w",
      "-h",
      "/var/run/postgresql",
      "-U",
      "personal_os",
      "-d",
      "personal_os",
      "-v",
      "ON_ERROR_STOP=1",
      "-qAtc",
      sql,
    ]);
    return stdout.trim();
  };
  const tracked = await query("SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL");
  if (tracked !== "f" && tracked !== "t")
    throw new Error("Could not read the local migration ledger.");
  const rows =
    tracked === "f"
      ? []
      : JSON.parse(
          await query(
            "SELECT coalesce(json_agg(m ORDER BY id), '[]') FROM (SELECT id, hash, created_at::text FROM drizzle.__drizzle_migrations) m",
          ),
        );
  if (!Array.isArray(rows)) throw new Error("Could not read the local migration ledger.");
  if (!rows.length) {
    // The baseline migrator refuses to initialize a database with untracked public objects.
    const occupied = await query(`SELECT EXISTS (
      SELECT FROM pg_catalog.pg_class WHERE relnamespace = to_regnamespace('public')
      UNION ALL
      SELECT FROM pg_catalog.pg_proc WHERE pronamespace = to_regnamespace('public')
      UNION ALL
      SELECT FROM pg_catalog.pg_type WHERE typnamespace = to_regnamespace('public')
    )`);
    if (occupied === "f") return;
    if (occupied !== "t") throw new Error("Could not inspect the local public schema.");
    throw fixtureHistoryError(
      `Untracked public schema in ${context.composeProject}. The database has objects but no recorded migrations.`,
    );
  }

  // Fixture loading works in a detached checkout before installing host dependencies.
  const folder = path.join(context.root, "packages/database/migrations");
  const archive = JSON.parse(await readFile(path.join(folder, "previous-ledger.json"), "utf8"));
  const journal = JSON.parse(await readFile(path.join(folder, "meta/_journal.json"), "utf8"));
  const migrations = await Promise.all(
    journal.entries.map(async ({ tag, when }) => {
      if (!/^[0-9a-z_]+$/.test(tag)) throw new Error("Invalid migration tag.");
      const source = await readFile(path.join(folder, `${tag}.sql`), "utf8");
      return { tag, createdAt: when, hash: createHash("sha256").update(source).digest("hex") };
    }),
  );
  try {
    planBaselineMigrations(rows, archive, migrations);
  } catch (error) {
    if (!(error instanceof Error) || !/migration history/i.test(error.message)) throw error;
    const conflict = migrations.find((file) =>
      rows.some((row) => row.created_at === String(file.createdAt) && row.hash !== file.hash),
    );
    throw fixtureHistoryError(
      `Local migration history mismatch in ${context.composeProject}${conflict ? ` at ${conflict.tag}` : ""}.`,
      error,
    );
  }
}

function rootArgument(args) {
  const index = args.indexOf("--root");
  return index >= 0 && args[index + 1] ? args[index + 1] : process.cwd();
}

export async function runManager(args, overrides = {}) {
  const deps = {
    allocatePort,
    canBind,
    exec: command,
    execAttached,
    getContext,
    getStoredPort,
    projectExists,
    reconcile,
    removeOverlay: (file) => rm(file, { force: true }),
    stderr: (line) => process.stderr.write(`${line}\n`),
    stdout: (line) => process.stdout.write(`${line}\n`),
    writeRuntimeOverlay,
    ...overrides,
  };
  const action = args[0];
  const context = await deps.getContext(rootArgument(args));
  const exists = await deps.projectExists(context.composeProject);

  if (action === "status" && !exists) {
    deps.stdout(`Runtime: ${context.composeProject}\nState: not created`);
    return 0;
  }

  if (action === "purge") {
    if (!args.includes("--acknowledge-data-loss")) {
      deps.stderr("Refusing to delete the worktree database without --acknowledge-data-loss.");
      return 2;
    }
    if (exists) {
      await deps.exec("docker", [
        ...composeArgs(context),
        "down",
        "--volumes",
        "--remove-orphans",
        "--timeout=15",
      ]);
    }
    await deps.removeOverlay(context.overlayFile);
    deps.stdout(`Deleted ${context.composeProject} containers, network, and volumes.`);
    return 0;
  }

  if (action === "start") {
    await deps.reconcile(context, { prune: true });
    const storedPort = await deps.getStoredPort(context.overlayFile);
    const port = await selectRuntimePort({
      allocatePort: deps.allocatePort,
      canBind: deps.canBind,
      projectExists: exists,
      storedPort,
    });
    await deps.writeRuntimeOverlay(context.root, { ...context, port });
    deps.stdout(`App, API, and MCP: http://127.0.0.1:${port}`);
    return deps.execAttached("docker", [
      ...composeArgs(context),
      "up",
      "--build",
      "--watch",
      "--remove-orphans",
    ]);
  }

  if (action === "fixtures") {
    const storedPort = await deps.getStoredPort(context.overlayFile);
    const port = await selectRuntimePort({
      allocatePort: deps.allocatePort,
      canBind: deps.canBind,
      projectExists: exists,
      storedPort,
    });
    await deps.writeRuntimeOverlay(context.root, { ...context, port });
    await checkFixtureHistory(context, deps.exec);
    await deps.exec("docker", [...composeArgs(context), "up", "-d", "--build", "--wait"]);
    await deps.exec("docker", [
      ...composeArgs(context),
      "exec",
      "-T",
      "-e",
      "MIGRATIONS_DIR=/workspace/packages/database/migrations",
      "-e",
      "QA_FIXTURES_DOCKER_LOCAL=true",
      "api",
      "pnpm",
      "exec",
      "tsx",
      "scripts/qa-fixtures.ts",
      "load",
    ]);
    deps.stdout(`Loaded QA fixtures into ${context.composeProject}.`);
    return 0;
  }

  if (action === "gc") {
    const prune = args.includes("--prune");
    const orphans = await deps.reconcile(context, { prune });
    if (orphans.length === 0) deps.stdout("No orphaned worktree projects found.");
    else {
      for (const orphan of orphans) {
        deps.stdout(`${prune ? "Removed" : "Would remove"}: ${orphan.project} (${orphan.root})`);
      }
    }
    return 0;
  }

  if (action === "stop") {
    if (exists) await deps.exec("docker", [...composeArgs(context), "stop", "--timeout=15"]);
    return 0;
  }

  if (action === "status") {
    const result = await deps.exec("docker", [...composeArgs(context), "ps"]);
    deps.stdout(result.stdout.trimEnd());
    return 0;
  }

  if (action === "logs") {
    return deps.execAttached("docker", [...composeArgs(context), "logs", "--tail=160", "--follow"]);
  }

  if (action === "config") {
    const storedPort = await deps.getStoredPort(context.overlayFile);
    deps.stdout(
      storedPort
        ? `Compose: ${context.composeProject}\nURL: http://127.0.0.1:${storedPort}`
        : `Compose: ${context.composeProject}\nURL: not assigned until first start`,
    );
    return 0;
  }

  deps.stderr(`Unknown runtime action: ${action ?? ""}`);
  return 2;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    await access(process.cwd());
    process.exitCode = await runManager(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `[personal-os] error: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
