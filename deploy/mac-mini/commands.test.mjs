import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { activate, backupPlan, execute, pruneBackups, run, stop } from "./commands.mjs";
import { writePrivate } from "./safety.mjs";

test("stop works without release images, environment files or gateway config", async () => {
  const root = mkdtempSync(join(tmpdir(), "personal-os-stop-test-"));
  try {
    const calls = [];
    await stop({
      root,
      docker: async (args) => {
        calls.push(args);
        return args[0] === "ps" ? "a".repeat(12) : "";
      },
    });
    assert.equal(calls.filter((args) => args[0] === "stop").length, 5);
    for (const args of calls.filter((args) => args[0] === "ps")) {
      assert.ok(args.includes(`label=com.docker.compose.project.working_dir=${root}`));
      assert.ok(args.includes("label=com.docker.compose.project=nohmi-production"));
      assert.ok(!args.includes("label=com.docker.compose.service=postgres"));
    }
    await assert.rejects(stop({ root, docker: async () => "invalid-container" }), /identity/);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("recovery activation requires a matching receipt and no previous writer", async () => {
  const root = mkdtempSync(join(tmpdir(), "personal-os-recovery-test-"));
  try {
    const config = { revision: "a".repeat(40), images: { postgres: "test-postgres" } };
    const calls = [];
    let running = "api";
    const runtime = {
      root,
      config,
      postgres: async () => "0",
      compose: async (args) => {
        calls.push(args);
        return args[0] === "ps" ? running : "";
      },
    };
    const acknowledgement = "--previous-writers-stopped";
    await assert.rejects(activate(runtime, undefined), /previous-writers-stopped/);

    const receipt = {
      mode: "final-frozen",
      status: "restored",
      revision: config.revision,
      postgresImage: config.images.postgres,
      dumpSha256: "b".repeat(64),
    };
    const receiptPath = join(root, "restore.json");
    writePrivate(receiptPath, JSON.stringify(receipt));
    await assert.rejects(activate(runtime, acknowledgement), /successful restore receipt/);
    assert.deepEqual(calls, []);

    writePrivate(receiptPath, JSON.stringify({ ...receipt, mode: "recovery" }));
    await assert.rejects(activate(runtime, acknowledgement), /Stop the application/);
    assert.equal(existsSync(join(root, "activation.json")), false);

    running = "postgres";
    await activate(runtime, acknowledgement);
    assert.equal(existsSync(join(root, "activation.json")), true);
    assert.ok(calls.some((args) => args[0] === "up" && args.includes("api")));
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("successful header-only consumers may close input early", async () => {
  const root = mkdtempSync(join(tmpdir(), "personal-os-pipe-test-"));
  const input = join(root, "archive");
  try {
    writePrivate(input, "x".repeat(8 * 1024 * 1024));
    await run(process.execPath, ["-e", "process.stdin.once('data',()=>process.exit(0))"], {
      input,
    });
    await assert.rejects(
      run(process.execPath, ["-e", "process.stdin.once('data',()=>process.exit(3))"], { input }),
    );
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("command output is complete and failures never reveal stderr", async () => {
  assert.equal(
    await run(process.execPath, ["-e", "process.stdout.write('x'.repeat(1000000))"]),
    "x".repeat(1000000),
  );
  await assert.rejects(
    run(process.execPath, ["-e", "console.error('sensitive-canary');process.exit(2)"]),
    (error) => !error.message.includes("sensitive-canary") && error.message.includes("failed (2)"),
  );
  await assert.rejects(
    run(process.execPath, ["-e", "setInterval(()=>{},1000)"], { timeout: 50 }),
    /failed/,
  );
});

test("a timeout settles even while a descendant holds the output open", async () => {
  const started = Date.now();
  const parent = `require("node:child_process").spawn("sleep", ["5"], { stdio: "inherit" });
setTimeout(() => {}, 5000);`;
  await assert.rejects(run(process.execPath, ["-e", parent], { timeout: 500 }), /signal/);
  assert.ok(Date.now() - started < 3_000);
});

test("explicit stop records maintenance even while a controller owns the operation lock", async () => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "nohmi-maintenance-test-")));
  const root = join(directory, "nohmi-production");
  mkdirSync(root, { mode: 0o700 });
  try {
    const image = `sha256:${"a".repeat(64)}`;
    const configPath = join(root, "config.json");
    writePrivate(
      configPath,
      JSON.stringify({
        version: 1,
        root,
        revision: "b".repeat(40),
        postgresMajor: 17,
        backupRecipient: "age1example",
        dockerHost: "unix:///Users/nohmi-production/.colima/nohmi-production/docker.sock",
        images: Object.fromEntries(
          ["api", "mcp", "web", "postgres", "gateway", "tunnel"].map((name) => [name, image]),
        ),
      }),
    );
    mkdirSync(join(root, "operation.lock"));
    await assert.rejects(execute("stop", configPath), /locked/);
    assert.ok(existsSync(join(root, "maintenance.json")));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

const backupAt = (day, time, id = "0123abcd") => `2026-12-${day}T${time}-00.000Z-${id}.dump.age`;
const evening = Date.parse("2026-12-26T20:00:00Z");

test("backups kept are the newest five and the newest of each of the last seven days", () => {
  const names = [
    ...["10-00", "11-00", "12-00", "13-00", "14-00", "15-00"].map((time) => backupAt(26, time)),
    ...[25, 24, 23, 20, 19].flatMap((day) => [backupAt(day, "08-00"), backupAt(day, "22-00")]),
  ];
  assert.deepEqual(backupPlan(names, evening), [
    backupAt(26, "10-00"),
    backupAt(25, "08-00"),
    backupAt(24, "08-00"),
    backupAt(23, "08-00"),
    backupAt(20, "08-00"),
    backupAt(19, "22-00"),
    backupAt(19, "08-00"),
  ]);
  // After a quiet month the newest five stay, however old.
  const old = ["01-00", "02-00", "03-00", "04-00", "05-00"].map((time) => backupAt("01", time));
  assert.deepEqual(backupPlan(old, evening), []);
  assert.throws(() => backupPlan(["notes.txt"], evening), /Invalid/);
});

test("pruning removes a backup with its manifest and leaves everything it doesn't know", (t) => {
  const root = mkdtempSync(join(tmpdir(), "personal-os-backups-test-"));
  t.after(() => rmSync(root, { recursive: true }));
  const dir = join(root, "backups");
  mkdirSync(dir);
  const put = (name) => writeFileSync(join(dir, name), "x");
  const times = ["09-00", "10-00", "11-00", "12-00", "13-00", "14-00"];
  for (const time of times) {
    put(backupAt(26, time));
    put(`${backupAt(26, time)}.json`);
  }
  // No manifest, a plain dump, someone's note, and a link named like a backup.
  const unfinished = backupAt(26, "15-00");
  const others = [unfinished, "2026-12-14.dump", "notes.txt"];
  for (const name of others) put(name);
  const link = backupAt("01", "01-00");
  symlinkSync(join(dir, "notes.txt"), join(dir, link));
  put(`${link}.json`);
  const before = readdirSync(dir).length;

  const missing = join(dir, backupAt(26, "16-00"));
  assert.throws(() => pruneBackups({ root }, missing, evening), /latest backup is missing/);
  assert.throws(() => pruneBackups({ root }, join(dir, unfinished), evening), /missing/);
  assert.equal(readdirSync(dir).length, before);

  const latest = join(dir, backupAt(26, "14-00"));
  assert.deepEqual(pruneBackups({ root }, latest, evening), [backupAt(26, "09-00")]);
  const left = readdirSync(dir);
  assert.equal(left.length, before - 2);
  for (const name of [...others, link]) assert.ok(left.includes(name));
  assert.deepEqual(pruneBackups({ root }, latest, evening), []);
});
