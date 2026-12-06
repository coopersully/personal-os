import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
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
} from "./check-web-release.mjs";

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
  const stamp = releaseStamp({ revision, target: "e2e", config });
  assert.deepEqual(inspectStamp(stamp), []);
  assert.equal(stamp.configDigest, releaseStamp({ revision, target: "x", config }).configDigest);
  assert.notEqual(
    stamp.configDigest,
    releaseStamp({ revision, target: "e2e", config: { ...config, EXPO_PUBLIC_APP_URL: "x" } })
      .configDigest,
  );
  assert.match(inspectStamp({ ...stamp, revision: "abc" }).join(), /revision/);
  assert.match(
    inspectStamp({ ...stamp, publicConfig: { SECRET_KEY: "x" } }).join(),
    /non-public key SECRET_KEY/,
  );
  assert.deepEqual(inspectStamp(null), ["/release.json is missing or not JSON"]);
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
    JSON.stringify(releaseStamp({ revision, target: "e2e", config: publicConfig("e2e", {}) })),
  );
  assert.deepEqual(checkWebRelease(root, [envFile]), []);
  writeFileSync(join(root, "_expo/leak.js"), "const s='a-very-private-session-secret'");
  assert.deepEqual(checkWebRelease(root, [envFile]), [
    "/_expo/leak.js: contains the value of SESSION_SECRET",
  ]);
});

test("production stamping needs a commit; only other targets may record a local identity", () => {
  assert.deepEqual(resolveRevision("production", revision), { revision });
  assert.match(resolveRevision("production", "local").error, /production build requires/);
  assert.match(resolveRevision("production", undefined).error, /full commit SHA/);
  assert.deepEqual(resolveRevision("local", "local"), { revision: "local" });
  assert.match(resolveRevision("local", "abc").error, /full commit SHA or `local`/);
  const config = publicConfig("e2e", {});
  assert.deepEqual(inspectStamp(releaseStamp({ revision: "local", target: "local", config })), []);
  assert.match(
    inspectStamp(releaseStamp({ revision: "local", target: "production", config })).join(),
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
