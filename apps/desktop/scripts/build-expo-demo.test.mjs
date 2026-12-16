import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  assertDesktopExport,
  candidateEnvironment,
  candidateOverlay,
  candidateTauriArgs,
  worktreeOrigin,
} from "./build-expo-demo.mjs";

const desktop = resolve(import.meta.dirname, "..");
const config = (path) => JSON.parse(readFileSync(resolve(desktop, path), "utf8"));

test("the release configuration still embeds the Vite bundle", () => {
  const release = config("src-tauri/tauri.conf.json");
  assert.equal(release.identifier, "app.personal-os.desktop");
  assert.equal(release.build.frontendDist, "../../web/dist");
  assert.match(release.build.beforeBuildCommand, /--filter @personal-os\/web build/);
  assert.deepEqual(release.plugins["deep-link"].desktop.schemes, ["nohmi"]);
});

test("the Expo candidate swaps only the renderer and the native identity", () => {
  const release = config("src-tauri/tauri.conf.json");
  const overlay = config(candidateOverlay);
  assert.deepEqual(Object.keys(overlay).sort(), [
    "$schema",
    "build",
    "identifier",
    "plugins",
    "productName",
  ]);
  assert.equal(overlay.build.frontendDist, "../../mobile/dist");
  assert.match(overlay.build.beforeBuildCommand, /--filter @personal-os\/mobile run export:web/);
  assert.notEqual(overlay.identifier, release.identifier);
  assert.ok(overlay.identifier.startsWith(`${release.identifier}.`));
  assert.notDeepEqual(overlay.plugins["deep-link"].desktop.schemes, ["nohmi"]);
  // CSP, windows, macOS private API and the updater key are inherited from the release config.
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
  assert.equal(env.PATH, "/bin");
  assert.equal(env.TAURI_SIGNING_PRIVATE_KEY, undefined);
});

test("the worktree origin comes from the runtime overlay", () => {
  assert.equal(worktreeOrigin("A=1\nLOCAL_WEB_PORT=52426\n"), "http://127.0.0.1:52426");
  assert.throws(() => worktreeOrigin("LOCAL_WEB_PORT=0\n"), /pnpm env:start/);
  assert.throws(() => worktreeOrigin(""), /pnpm env:start/);
});

function exportDir({ files = {}, html = "<html><head></head><body></body></html>" } = {}) {
  const dist = mkdtempSync(join(tmpdir(), "nohmi-expo-desktop-"));
  mkdirSync(join(dist, "_expo/static/js/web"), { recursive: true });
  writeFileSync(join(dist, "_expo/static/js/web/entry-abc.js"), "");
  writeFileSync(join(dist, "index.html"), html);
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dist, name), body);
  return dist;
}

test("a desktop export without the browser worker passes", () => {
  assert.doesNotThrow(() => assertDesktopExport(exportDir()));
});

test("a browser export with its worker or manifest is rejected for the webview", () => {
  assert.throws(
    () => assertDesktopExport(exportDir({ files: { "expo-sw.js": "" } })),
    /expo-sw\.js is present/,
  );
  assert.throws(
    () =>
      assertDesktopExport(
        exportDir({
          html: '<head><link rel="manifest" href="/manifest.webmanifest"><script src="/register-pwa.js" defer></script></head>',
        }),
      ),
    /registers the browser worker/,
  );
  assert.throws(
    () => assertDesktopExport(mkdtempSync(join(tmpdir(), "nohmi-empty-"))),
    /No Expo web export/,
  );
});
