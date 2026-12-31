import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { run } from "./commands.mjs";

test("builder archives the explicit commit and routes every Docker call to the dedicated socket", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "nohmi-build-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const source = join(directory, "source"),
    bin = join(directory, "bin");
  mkdirSync(source);
  mkdirSync(bin);
  writeFileSync(join(source, "Dockerfile"), "FROM scratch\n");
  mkdirSync(join(source, "apps/api/src"), { recursive: true });
  writeFileSync(
    join(source, ".gitattributes"),
    readFileSync(new URL("../../.gitattributes", import.meta.url)),
  );
  writeFileSync(
    join(source, "apps/api/src/release-revision.ts"),
    readFileSync(new URL("../../apps/api/src/release-revision.ts", import.meta.url)),
  );
  // Stands in for the Expo export: records its environment and writes an unreadable-by-others page.
  mkdirSync(join(source, "scripts"));
  const exportPath = join(directory, "export.json");
  writeFileSync(
    join(source, "scripts/build-web-release.mjs"),
    `import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
// The real script does nothing when it is started through a linked path.
if (process.argv[1] !== fileURLToPath(import.meta.url)) process.exit();
const args = process.argv.slice(2);
const output = args[args.indexOf("--output") + 1];
mkdirSync(output);
writeFileSync(output + "/index.html", "export");
writeFileSync(${JSON.stringify(exportPath)}, JSON.stringify({ args, env: process.env }));
`,
  );
  await run("git", ["init", source]);
  await run("git", [
    "-C",
    source,
    "add",
    "Dockerfile",
    ".gitattributes",
    "scripts/build-web-release.mjs",
    "apps/api/src/release-revision.ts",
  ]);
  await run("git", [
    "-C",
    source,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-m",
    "fixture",
  ]);
  const revision = await run("git", ["-C", source, "rev-parse", "HEAD"]);
  writeFileSync(join(source, ".env"), "PRIVATE_CANARY=true");
  const socket = "unix:///Users/nohmi-production/.colima/nohmi-production/docker.sock";
  const callsPath = join(directory, "calls.jsonl");
  const installs = join(directory, "installs.txt");
  writeFileSync(
    join(bin, "corepack"),
    `#!/bin/sh\necho "$(basename "$PWD"): $@" >> '${installs}'\n`,
  );
  chmodSync(join(bin, "corepack"), 0o700);
  const executable = join(bin, "docker");
  writeFileSync(
    executable,
    `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
if (args[0] !== '--host' || args[1] !== ${JSON.stringify(socket)} || process.env.DOCKER_CONTEXT) process.exit(4);
if (args[2] === 'version') { console.log(process.env.TEST_PLATFORM); process.exit(0); }
if (args[2] === 'build' && fs.existsSync(path.join(args.at(-1), '.env'))) process.exit(5);
if (args[2] === 'build' && !fs.readFileSync(path.join(args.at(-1), 'apps/api/src/release-revision.ts'), 'utf8').includes(${JSON.stringify(`const archivedRevision = "${revision}";`)})) process.exit(6);
fs.appendFileSync(${JSON.stringify(callsPath)}, JSON.stringify(args)+'\\n');
const web = args.find((arg) => arg.startsWith('web-export='))?.slice('web-export='.length);
if (web && (fs.statSync(web).mode & 0o005) !== 0o005) process.exit(7);
if (web && (fs.statSync(path.join(web, 'index.html')).mode & 0o004) !== 0o004) process.exit(8);
if (args[2] === 'image') console.log('sha256:'+'d'.repeat(64));
`,
  );
  chmodSync(executable, 0o700);
  const output = join(directory, "images.json");
  // The stand-ins need no real space, so the test decides what the disk check reads.
  const disk = join(directory, "disk.mjs");
  writeFileSync(
    disk,
    `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
fs.statfsSync = () => ({ bavail: Number(process.env.TEST_FREE_GIB), bsize: 1024 ** 3 });
syncBuiltinESMExports();
`,
  );
  // macOS's own temporary folder is reached through a link.
  const linked = join(directory, "linked");
  mkdirSync(join(directory, "temporary"));
  symlinkSync(join(directory, "temporary"), linked);
  const build = (freeGib, platform = "linux/arm64") =>
    run(
      process.execPath,
      [
        "--import",
        disk,
        new URL("./build.mjs", import.meta.url).pathname,
        revision,
        output,
        "--repository",
        source,
        "--docker-host",
        socket,
      ],
      {
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          DOCKER_CONTEXT: "desktop-linux",
          DOCKER_HOST: "unix:///shared.sock",
          TEST_FREE_GIB: String(freeGib),
          TEST_PLATFORM: platform,
          TMPDIR: linked,
        },
      },
    );
  await assert.rejects(build(5));
  assert.ok(!existsSync(installs) && !existsSync(callsPath), "a full disk stops before any work");
  await assert.rejects(build(6, "windows/amd64"));
  assert.ok(!existsSync(installs) && !existsSync(callsPath));
  await build(6);
  const manifest = JSON.parse(readFileSync(output, "utf8"));
  assert.equal(manifest.revision, revision);
  assert.deepEqual(Object.keys(manifest.images).sort(), ["api", "mcp", "web"]);
  const calls = readFileSync(callsPath, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(calls.length, 6);
  for (const call of calls.filter((args) => args[2] === "build")) {
    assert.ok(call.includes(`org.opencontainers.image.revision=${revision}`));
    assert.ok(call.includes("linux/arm64"));
    // Only the web image takes the export built on the host, readable by unprivileged nginx.
    const web = call[call.indexOf("--target") + 1] === "web";
    assert.equal(call.includes("--build-context"), web);
    assert.ok(!call.some((arg) => arg.startsWith("WEB_OUTPUT")));
  }
  assert.match(readFileSync(installs, "utf8"), /^source: pnpm install --frozen-lockfile$/m);
  const built = JSON.parse(readFileSync(exportPath, "utf8"));
  assert.equal(built.args[built.args.indexOf("--target") + 1], "production");
  assert.equal(built.args[built.args.indexOf("--revision") + 1], revision);
  assert.equal(built.env.EXPO_PUBLIC_API_BASE_URL, "https://api.nohmi.xyz");
  assert.equal(built.env.EXPO_PUBLIC_APP_URL, "https://app.nohmi.xyz");
  rmSync(output);
  rmSync(callsPath);
  await build(6, "linux/amd64");
  const rebuilt = readFileSync(callsPath, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((args) => args[2] === "build");
  assert.equal(rebuilt.length, 3);
  for (const call of rebuilt) assert.equal(call[call.indexOf("--platform") + 1], "linux/amd64");
});

test("builder refuses an implicit or shared Docker engine before running commands", async () => {
  for (const dockerHost of [undefined, "unix:///var/run/docker.sock"]) {
    await assert.rejects(
      run(
        process.execPath,
        [new URL("./build.mjs", import.meta.url).pathname, "a".repeat(40), "/unused/images.json"],
        {
          env: { ...process.env, DOCKER_HOST: dockerHost },
        },
      ),
    );
  }
});
