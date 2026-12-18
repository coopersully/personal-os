import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  candidateDist,
  candidateEnvironment,
  candidateOverlay,
  candidateTauriArgs,
  worktreeOrigin,
} from "./build-expo-demo.mjs";
import { rendererDist } from "./expo-renderer.mjs";

const desktop = resolve(import.meta.dirname, "..");
const config = (path) => JSON.parse(readFileSync(resolve(desktop, path), "utf8"));

test("the Expo demo swaps only the native identity and packages the release renderer", () => {
  const release = config("src-tauri/tauri.conf.json");
  const overlay = config(candidateOverlay);
  assert.deepEqual(Object.keys(overlay).sort(), [
    "$schema",
    "identifier",
    "plugins",
    "productName",
  ]);
  assert.equal(candidateDist, rendererDist);
  assert.notEqual(overlay.identifier, release.identifier);
  assert.ok(overlay.identifier.startsWith(`${release.identifier}.`));
  assert.notDeepEqual(overlay.plugins["deep-link"].desktop.schemes, ["nohmi"]);
  // The renderer build, CSP, windows, macOS private API and the updater key come from the
  // release configuration.
  assert.equal(overlay.build, undefined);
  assert.equal(overlay.app, undefined);
  assert.equal(overlay.plugins.updater, undefined);
});

test("the candidate build is an unsigned debug app with a webview-only export", () => {
  assert.ok(candidateTauriArgs.includes("--debug"));
  assert.ok(candidateTauriArgs.includes("--no-sign"));
  assert.deepEqual(candidateTauriArgs.slice(candidateTauriArgs.indexOf("--bundles"), -2), [
    "--bundles",
    "app",
  ]);
  const env = candidateEnvironment("http://127.0.0.1:5555", { PATH: "/bin" });
  assert.equal(env.PERSONAL_OS_EXPO_DESKTOP, "1");
  assert.equal(env.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL, "1");
  assert.equal(env.VITE_API_BASE_URL, "http://127.0.0.1:5555");
  assert.equal(env.EXPO_PUBLIC_API_BASE_URL, "");
  assert.equal(env.EXPO_PUBLIC_API_URL, "http://127.0.0.1:5555");
  assert.equal(env.PATH, "/bin");
  assert.equal(env.TAURI_SIGNING_PRIVATE_KEY, undefined);
});

test("the worktree origin comes from the runtime overlay", () => {
  assert.equal(worktreeOrigin("A=1\nLOCAL_WEB_PORT=52426\n"), "http://127.0.0.1:52426");
  assert.throws(() => worktreeOrigin("LOCAL_WEB_PORT=0\n"), /pnpm env:start/);
  assert.throws(() => worktreeOrigin(""), /pnpm env:start/);
});
