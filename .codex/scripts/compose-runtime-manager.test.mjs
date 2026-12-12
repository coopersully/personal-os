import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { runManager } from "./compose-runtime-manager.mjs";

const context = {
  composeFile: "/repo/.codex/runtime/compose.yaml",
  envFile: "/repo/.env",
  overlayFile: "/repo/.env.codex.local",
  root: "/repo",
  ...{
    composeProject: "personal-os-123456789abc",
    repositoryId: "0123456789abcdef",
    runtimeId: "123456789abc",
  },
};

test("start prepares one port and attaches Compose Watch", async () => {
  const commands = [];
  const written = [];
  const code = await runManager(["start", "--root", context.root], {
    allocatePort: async () => 49152,
    canBind: async () => true,
    execAttached: async (file, args) => {
      commands.push({ args, file });
      return 0;
    },
    getContext: async () => context,
    getStoredPort: async () => null,
    projectExists: async () => false,
    reconcile: async () => [],
    writeRuntimeOverlay: async (_root, runtime) => written.push(runtime),
  });

  assert.equal(code, 0);
  assert.equal(written[0].port, 49152);
  assert.deepEqual(commands[0], {
    file: "docker",
    args: [
      "compose",
      "--env-file",
      context.envFile,
      "--env-file",
      context.overlayFile,
      "-f",
      context.composeFile,
      "-p",
      context.composeProject,
      "up",
      "--build",
      "--watch",
      "--remove-orphans",
    ],
  });
});

test("status is read-only when this worktree has never run", async () => {
  let allocated = false;
  let written = false;
  const output = [];
  const code = await runManager(["status", "--root", context.root], {
    allocatePort: async () => {
      allocated = true;
      return 49152;
    },
    getContext: async () => context,
    getStoredPort: async () => null,
    projectExists: async () => false,
    stdout: (line) => output.push(line),
    writeRuntimeOverlay: async () => {
      written = true;
    },
  });

  assert.equal(code, 0);
  assert.equal(allocated, false);
  assert.equal(written, false);
  assert.match(output.join("\n"), /State: not created/);
});

test("purge removes only the current deterministic Compose project", async () => {
  const commands = [];
  const code = await runManager(["purge", "--root", context.root, "--acknowledge-data-loss"], {
    exec: async (file, args) => {
      commands.push({ args, file });
      return { stdout: "" };
    },
    getContext: async () => context,
    projectExists: async () => true,
    removeOverlay: async () => {},
  });

  assert.equal(code, 0);
  assert.deepEqual(commands[0].args.slice(-3), ["--volumes", "--remove-orphans", "--timeout=15"]);
  assert.ok(commands[0].args.includes(context.composeProject));
});

test("purge refuses to delete data without acknowledgement", async () => {
  let executed = false;
  const code = await runManager(["purge", "--root", context.root], {
    exec: async () => {
      executed = true;
    },
    getContext: async () => context,
    projectExists: async () => true,
    stderr: () => {},
  });

  assert.equal(code, 2);
  assert.equal(executed, false);
});

test("start prunes confirmed orphan projects before launching", async () => {
  const reconciliations = [];
  await runManager(["start", "--root", context.root], {
    allocatePort: async () => 49152,
    canBind: async () => true,
    execAttached: async () => 0,
    getContext: async () => context,
    getStoredPort: async () => null,
    projectExists: async () => false,
    reconcile: async (_context, options) => reconciliations.push(options),
    stdout: () => {},
    writeRuntimeOverlay: async () => {},
  });

  assert.deepEqual(reconciliations, [{ prune: true }]);
});

const migrations = new URL("../../packages/database/migrations/", import.meta.url);
const journal = JSON.parse(readFileSync(new URL("meta/_journal.json", migrations), "utf8"));
const applied = journal.entries.map(({ tag, when }) => ({
  created_at: String(when),
  hash: createHash("sha256")
    .update(readFileSync(new URL(`${tag}.sql`, migrations)))
    .digest("hex"),
}));

// Only simulate Docker. The expected history is the actual journal for this checkout.
function fixtureRun({ ledger = null, occupied = "f", readError, exists = true } = {}) {
  const commands = [];
  const result = runManager(["fixtures", "--root", context.root], {
    allocatePort: async () => 49152,
    canBind: async () => true,
    exec: async (file, args) => {
      assert.equal(file, "docker");
      assert.equal(args[args.indexOf("-p") + 1], context.composeProject);
      commands.push(args);
      if (args.includes("psql")) {
        if (readError) throw readError;
        if (args.at(-1).includes("pg_catalog.pg_class")) return { stdout: occupied };
        return {
          stdout: args.at(-1).includes("to_regclass")
            ? ledger
              ? "t"
              : "f"
            : JSON.stringify(ledger),
        };
      }
      return { stdout: "" };
    },
    getContext: async () => ({
      ...context,
      root: fileURLToPath(new URL("../../", import.meta.url)),
    }),
    getStoredPort: async () => 49152,
    projectExists: async () => exists,
    stdout: () => {},
    writeRuntimeOverlay: async () => {},
  });
  return { commands, result };
}

test("fixtures run inside the isolated application container with fresh, pending and current histories", async () => {
  for (const ledger of [null, [], applied.slice(0, -1), applied]) {
    const { commands, result } = fixtureRun({ ledger, exists: !!ledger });
    assert.equal(await result, 0);
    assert.ok(
      commands.some(
        (args) => args.includes("up") && args.includes("--build") && args.includes("--wait"),
      ),
    );
    assert.ok(
      commands.at(-1).includes("api") && commands.at(-1).includes("scripts/qa-fixtures.ts"),
    );
  }
});

test("fixtures refuse untracked public objects with an absent or empty migration ledger", async () => {
  for (const ledger of [null, []]) {
    const { commands, result } = fixtureRun({ ledger, occupied: "t" });
    await assert.rejects(result, (error) => {
      assert.match(error.message, /untracked public schema/i);
      assert.match(error.message, /git worktree add --detach/);
      assert.match(error.message, /pnpm fixtures:load/);
      assert.doesNotMatch(error.message, /purge|--volumes/);
      return true;
    });
    assert.ok(commands.every((args) => !args.includes("--build") && !args.includes("api")));
    const probe = commands.at(-1);
    assert.match(probe.join(" "), /default_transaction_read_only=on/);
    for (const name of ["pg_class", "pg_proc", "pg_type"]) {
      assert.ok(probe.at(-1).includes(`pg_catalog.${name}`));
    }
  }
});

test("an unreadable schema check stops loading, while an applied baseline may have public objects", async () => {
  const { result, commands } = fixtureRun({ occupied: "" });
  await assert.rejects(result, /could not inspect the local public schema/i);
  assert.ok(commands.every((args) => !args.includes("api")));
  const tracked = fixtureRun({ ledger: applied.slice(0, 1), occupied: "t" });
  assert.equal(await tracked.result, 0);
  assert.ok(tracked.commands.every((args) => !args.at(-1).includes("pg_catalog.pg_class")));
});

test("divergent fixture histories stop before building, waiting for the API or loading named users", async () => {
  const i = journal.entries.findIndex((entry) => entry.tag === "0189_finance_source_recovery");
  assert.ok(i > 0);
  const ledger = applied.slice(0, i + 1);
  // Previous branch checksum at 3ef6a7bf, reproduced without using a worktree database.
  ledger[i] = {
    ...ledger[i],
    hash: "a2d2c9b3d1fd030b8bfa3ef400f24fbd656249c387a6a7ba22bbd6ff6216cdcf",
  };
  for (const exists of [false, true]) {
    const { commands, result } = fixtureRun({ ledger, exists });
    await assert.rejects(result, (error) => {
      assert.match(error.message, /migration history/i);
      assert.match(error.message, /0189_finance_source_recovery/);
      assert.match(error.message, /git worktree add --detach/);
      assert.match(error.message, /pnpm fixtures:load/);
      assert.match(error.message, /volume/i);
      assert.doesNotMatch(error.message, /purge|--volumes|[a-f0-9]{64}/);
      return true;
    });
    assert.equal(commands[0].at(-1), "postgres");
    assert.ok(commands[0].includes("--no-recreate"));
    assert.equal(commands.length, 3);
    for (const args of commands.slice(1)) {
      assert.ok(args.includes("exec") && args.includes("postgres") && args.includes("psql"));
      assert.match(args.join(" "), /default_transaction_read_only=on/);
      assert.match(args.at(-1), /^SELECT /);
      assert.doesNotMatch(
        args.join(" "),
        /--build|--volumes|scripts\/qa-fixtures|DELETE|DROP|INSERT|UPDATE/i,
      );
    }
  }
});

test("incomplete archived fixture history fails without naming an unrelated active migration", async () => {
  const { commands, result } = fixtureRun({ ledger: [{ created_at: "0", hash: "unrecognized" }] });
  await assert.rejects(result, (error) => {
    assert.match(error.message, /migration history mismatch/i);
    assert.doesNotMatch(error.message, /0189_finance_source_recovery/);
    return true;
  });
  assert.ok(commands.every((args) => !args.includes("api")));
});

test("fixtures preserve the underlying database error when the migration ledger cannot be read", async () => {
  const readError = new Error("database connection failed");
  const { commands, result } = fixtureRun({ readError });
  await assert.rejects(result, (error) => error === readError);
  assert.ok(commands.every((args) => !args.includes("api")));
});

test("runtime cutover refuses legacy containers or a retained database volume", async () => {
  const { assertNoLegacyRuntime } = await import("./compose-runtime-manager.mjs");
  for (const resource of ["ps", "volume"]) {
    await assert.rejects(
      assertNoLegacyRuntime(context, async (_file, args) => ({
        stdout: args[0] === resource ? `previous-${context.runtimeId}\n` : "",
      })),
      /existing data has not been changed/,
    );
  }
  await assertNoLegacyRuntime(context, async () => ({
    stdout: `${context.composeProject}\nother-worktree-fedcba987654\n`,
  }));
});
