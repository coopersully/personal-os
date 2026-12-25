import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { exportUsesNativeShell } from "../e2e/release-shell.mjs";
import {
  buildEnvironment,
  publicConfig,
  releaseStamp,
  resolveRevision,
} from "./build-web-release.mjs";
import {
  checkWebRelease,
  inspectStamp,
  inspectText,
  parseEnvFile,
  privateValues,
  webArtifactDigest,
} from "./check-web-release.mjs";

const artifactDigest = "a".repeat(64);
const revision = "0123456789abcdef0123456789abcdef01234567";

test("only public configuration reaches the bundler", () => {
  const config = publicConfig("e2e", { DATABASE_URL: "postgres://u:p@h/db" });
  assert.deepEqual(Object.keys(config).sort(), [
    "EXPO_PUBLIC_API_BASE_URL",
    "EXPO_PUBLIC_API_URL",
    "EXPO_PUBLIC_APP_URL",
  ]);
  assert.throws(() => publicConfig("production", {}), /EXPO_PUBLIC_API_BASE_URL is required/);
  const environment = buildEnvironment(config, {
    PATH: "/bin",
    DATABASE_URL: "postgres://u:p@h/db",
    PLAID_SECRET: "secret",
  });
  assert.equal(environment.PATH, "/bin");
  assert.equal(environment.EXPO_NO_DOTENV, "1");
  assert.equal(environment.DATABASE_URL, undefined);
  assert.equal(environment.PLAID_SECRET, undefined);
});

test("the release stamp names revision, target and a digest of the public configuration", () => {
  const config = publicConfig("e2e", {});
  const stamp = releaseStamp({ artifactDigest, revision, target: "e2e", config });
  assert.equal(stamp.channel, "web");
  assert.equal(stamp.shell, "expo-native");
  assert.match(inspectStamp({ ...stamp, configDigest: "0".repeat(64) }).join(), /configDigest/);
  assert.match(inspectStamp({ ...stamp, shell: "web-compat" }).join(), /shell/);
  assert.deepEqual(inspectStamp(stamp), []);
  assert.equal(
    stamp.configDigest,
    releaseStamp({ artifactDigest, revision, target: "x", config }).configDigest,
  );
  assert.notEqual(
    stamp.configDigest,
    releaseStamp({
      artifactDigest,
      revision,
      target: "e2e",
      config: { ...config, EXPO_PUBLIC_APP_URL: "x" },
    }).configDigest,
  );
  assert.match(inspectStamp({ ...stamp, revision: "abc" }).join(), /revision/);
  assert.match(
    inspectStamp({ ...stamp, publicConfig: { SECRET_KEY: "x" } }).join(),
    /non-public key SECRET_KEY/,
  );
  assert.deepEqual(inspectStamp(null), ["/release.json is missing or not JSON"]);
});

test("releases use the native shell; the compatibility host is never a production build", () => {
  const env = { ...publicConfig("e2e", {}), EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL: "0" };
  const production = publicConfig("production", publicConfig("e2e", {}));
  assert.deepEqual(
    inspectStamp(
      releaseStamp({ artifactDigest, revision, target: "production", config: production }),
    ),
    [],
  );
  const config = publicConfig("e2e", env);
  assert.equal(buildEnvironment(config, {}).EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL, "0");
  const stamp = releaseStamp({ artifactDigest, revision, target: "e2e", config });
  assert.equal(stamp.shell, "web-compat");
  assert.equal(stamp.renderer, "expo-export");
  assert.deepEqual(inspectStamp(stamp), []);
  assert.throws(() => publicConfig("production", env), /native shell/);
  assert.match(inspectStamp({ ...stamp, target: "production" }).join(), /native shell/);
});

test("an internally consistent digest cannot bless an invalid release contract", () => {
  const config = publicConfig("e2e", {});
  const stamp = (config) => releaseStamp({ revision, target: "e2e", config, artifactDigest });
  assert.match(inspectStamp({ ...stamp(config), version: 1 }).join(), /version/);
  assert.match(inspectStamp({ ...stamp(config), channel: "mac-signed" }).join(), /channel/);
  for (const key of Object.keys(config)) {
    const missing = { ...config };
    delete missing[key];
    assert.match(inspectStamp(stamp(missing)).join(), new RegExp(key));
  }
  for (const extra of [
    { EXPO_PUBLIC_FUTURE: "yes" },
    { EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL: "yes" },
  ])
    assert.match(inspectStamp(stamp({ ...config, ...extra })).join(), /unexpected/);
});

test("private values are the non-public, secret-shaped entries of an env file", () => {
  const environment = parseEnvFile(
    [
      "# comment",
      "DATABASE_URL=postgres://user:hunter2hunter2@db/app",
      'PLAID_SECRET="0123456789abcdef0123"',
      "EXPO_PUBLIC_API_URL=https://api.example.test",
      "PUBLIC_ORIGIN=https://api.example.test",
      "PORT=8787",
      "NODE_ENV=production",
      "SHORT=abc",
    ].join("\n"),
  );
  assert.equal(environment.PLAID_SECRET, "0123456789abcdef0123");
  assert.deepEqual(
    privateValues(environment).map(({ key }) => key),
    ["DATABASE_URL", "PLAID_SECRET"],
  );
});

test("bundled secrets, native-only modules and foreign Tauri plugins are reported", () => {
  const secrets = [{ key: "PLAID_SECRET", value: "0123456789abcdef0123" }];
  assert.deepEqual(inspectText("/a.js", "const ok = 1;", secrets), []);
  assert.match(inspectText("/a.js", 'x="0123456789abcdef0123"', secrets)[0], /PLAID_SECRET/);
  assert.match(
    inspectText("/a.css", "-----BEGIN PRIVATE KEY-----", [])[0],
    /contains a private key/,
  );
  assert.match(
    inspectText("/a.js", 'requireNativeModule("ExpoSecureStore")', [])[0],
    /native module \(ExpoSecureStore\)/,
  );
  assert.match(
    inspectText("/a.js", "TurboModuleRegistry.getEnforcing('RNPlaid')", [])[0],
    /TurboModule \(RNPlaid\)/,
  );
  // The runtimes' own definitions take a variable and are not module loads.
  assert.deepEqual(inspectText("/a.js", "e.requireNativeModule=function(n){}", []), []);
  assert.deepEqual(
    inspectText("/a.js", "invoke('plugin:opener|open_url');invoke('plugin:window|close')", []),
    [],
  );
  assert.deepEqual(
    inspectText("/a.js", "invoke('plugin:updater|check');invoke('plugin:updater|x')", []),
    ["/a.js: carries the Tauri plugin updater"],
  );
  // Native signatures apply to scripts; a markdown page may mention them.
  assert.deepEqual(inspectText("/a.md", 'requireNativeModule("ExpoSecureStore")', []), []);
});

test("an output is checked file by file with its stamp", (t) => {
  const root = mkdtempSync(join(tmpdir(), "nohmi-web-release-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const envFile = join(root, "..", `${basename(root)}.env`);
  writeFileSync(envFile, "SESSION_SECRET=a-very-private-session-secret\n");
  t.after(() => rmSync(envFile, { force: true }));
  mkdirSync(join(root, "_expo"));
  writeFileSync(join(root, "_expo/entry.js"), "console.log('nohmi')");
  writeFileSync(join(root, "logo.png"), "a-very-private-session-secret");
  writeFileSync(
    join(root, "release.json"),
    JSON.stringify(
      releaseStamp({
        artifactDigest: webArtifactDigest(root),
        revision,
        target: "e2e",
        config: publicConfig("e2e", {}),
      }),
    ),
  );
  assert.deepEqual(checkWebRelease(root, [envFile]), []);
  writeFileSync(join(root, "logo.png"), "modified non-text payload");
  assert.match(checkWebRelease(root).join(), /artifactDigest/);
  writeFileSync(join(root, "_expo/leak.js"), "const s='a-very-private-session-secret'");
  assert.deepEqual(checkWebRelease(root, [envFile]), [
    "/release.json: artifactDigest does not match the web payload",
    "/_expo/leak.js: contains the value of SESSION_SECRET",
  ]);
});

test("CI rejects a self-consistent candidate from another checkout or target", (t) => {
  const root = mkdtempSync(join(tmpdir(), "nohmi-candidate-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "index.html"), "<html></html>");
  const config = publicConfig("e2e", {});
  const stamp = (target) =>
    writeFileSync(
      join(root, "release.json"),
      JSON.stringify(
        releaseStamp({ revision, config, target, artifactDigest: webArtifactDigest(root) }),
      ),
    );
  const check = (sha) =>
    spawnSync(
      process.execPath,
      [join(import.meta.dirname, "check-web-release.mjs"), root, "--ci-candidate"],
      { encoding: "utf8", env: sha ? { GITHUB_SHA: sha } : {} },
    );
  stamp("e2e");
  assert.equal(check(revision).status, 0);
  for (const wrong of ["a".repeat(40), undefined]) {
    const result = check(wrong);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /GITHUB_SHA/);
  }
  stamp("production");
  assert.deepEqual(checkWebRelease(root), []);
  const wrongTarget = check(revision);
  assert.equal(wrongTarget.status, 1);
  assert.match(wrongTarget.stderr, /target e2e/);
});

for (const key of ["EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_API_URL", "EXPO_PUBLIC_APP_URL"]) {
  test(`CI rejects a recomputed candidate pointing ${key} outside the test host`, (t) => {
    const root = mkdtempSync(join(tmpdir(), "nohmi-origin-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const config = publicConfig("e2e", { [key]: "https://wrong.example.test" });
    writeFileSync(join(root, "index.html"), "<html></html>");
    writeFileSync(
      join(root, "release.json"),
      JSON.stringify(
        releaseStamp({ revision, target: "e2e", config, artifactDigest: webArtifactDigest(root) }),
      ),
    );
    assert.deepEqual(checkWebRelease(root), []);
    assert.match(checkWebRelease(root, [], revision).join(), new RegExp(key));
  });
}

for (const entry of ["file", "dir", "fifo"]) {
  test(`the release checker and build reject a ${entry} ${entry === "fifo" ? "entry" : "symlink"}`, {
    skip: process.platform === "win32",
  }, (t) => {
    const parent = mkdtempSync(join(tmpdir(), "nohmi-entry-"));
    t.after(() => rmSync(parent, { recursive: true, force: true }));
    const root = join(parent, "web");
    mkdirSync(root);
    const config = publicConfig("e2e", {});
    writeFileSync(
      join(root, "release.json"),
      JSON.stringify(
        releaseStamp({ revision, target: "e2e", config, artifactDigest: webArtifactDigest(root) }),
      ),
    );
    const path = join(root, "asset");
    if (entry === "fifo") {
      assert.equal(spawnSync("mkfifo", [path]).status, 0);
    } else {
      const outside = join(parent, "outside");
      if (entry === "dir") mkdirSync(outside);
      else writeFileSync(outside, "outside the candidate");
      symlinkSync(outside, path, entry);
    }
    assert.match(checkWebRelease(root, [], revision).join(), /unsupported.*asset/);
    assert.throws(() => webArtifactDigest(root), /unsupported.*asset/);
  });
}

test("a missing stamp is allowed only for local export:web reuse", () => {
  for (const localNative of [true, false]) {
    const local = { ciCandidate: false, localNative };
    assert.equal(exportUsesNativeShell(404, "", local), localNative);
    assert.throws(() => exportUsesNativeShell(404, "", { ...local, ciCandidate: true }), /404/);
    assert.throws(() => exportUsesNativeShell(500, "", local), /500/);
  }
});

test("a served stamp overrides the runner shell and must be valid even locally", () => {
  const config = publicConfig("e2e", { EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL: "0" });
  const stamp = releaseStamp({ revision, target: "e2e", config, artifactDigest });
  for (const ciCandidate of [true, false]) {
    const options = { ciCandidate, localNative: true };
    assert.equal(exportUsesNativeShell(200, JSON.stringify(stamp), options), false);
    assert.throws(() => exportUsesNativeShell(200, "<html>", options), SyntaxError);
    assert.throws(
      () => exportUsesNativeShell(200, JSON.stringify({ ...stamp, version: 1 }), options),
      /version/,
    );
    assert.throws(
      () => exportUsesNativeShell(200, JSON.stringify({ ...stamp, target: "dev" }), options),
      /target/,
    );
  }
});

test("production stamping needs a commit; only other targets may record a local identity", () => {
  assert.deepEqual(resolveRevision("production", revision), { revision });
  assert.match(resolveRevision("production", "local").error, /production build requires/);
  assert.match(resolveRevision("production", undefined).error, /full commit SHA/);
  assert.deepEqual(resolveRevision("local", "local"), { revision: "local" });
  assert.match(resolveRevision("local", "abc").error, /full commit SHA or `local`/);
  const config = publicConfig("e2e", {});
  assert.deepEqual(
    inspectStamp(releaseStamp({ artifactDigest, revision: "local", target: "local", config })),
    [],
  );
  assert.match(
    inspectStamp(
      releaseStamp({ artifactDigest, revision: "local", target: "production", config }),
    ).join(),
    /revision/,
  );
});

test("quoted env values keep inner # and drop trailing comments", () => {
  assert.deepEqual(
    parseEnvFile(
      [
        'A="value" # note',
        "B='with # hash' # note",
        'C="with # hash"',
        "D=plain # note",
        "E=plain#not-a-comment",
        "F=#",
      ].join("\n"),
    ),
    { A: "value", B: "with # hash", C: "with # hash", D: "plain", E: "plain#not-a-comment", F: "" },
  );
});

test("secret URLs are matched; only known-public keys are exempt", () => {
  const keys = privateValues({
    SLACK_WEBHOOK_URL: "https://hooks.example.test/services/T000/B000/abcdef",
    DATABASE_URL: "postgres://db.example.test/app",
    API_BASE_URL: "https://api.example.test",
    APP_BASE_URL: "https://app.example.test",
    MCP_ALLOWED_ORIGINS: "https://mcp.example.test",
    GOOGLE_REDIRECT_URI: "https://api.example.test/oauth/google/callback",
  }).map(({ key }) => key);
  assert.deepEqual(keys, ["SLACK_WEBHOOK_URL", "DATABASE_URL"]);
});
