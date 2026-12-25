import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  assertDesktopExport,
  rendererDevPort,
  rendererDist,
  rendererEnvironment,
  rendererExportArgs,
  rendererOutput,
} from "./expo-renderer.mjs";

const desktop = resolve(import.meta.dirname, "..");
const config = (path) => JSON.parse(readFileSync(resolve(desktop, path), "utf8"));

test("the release configuration packages the Expo desktop export", () => {
  const release = config("src-tauri/tauri.conf.json");
  assert.equal(release.identifier, "app.personal-os.desktop");
  assert.equal(resolve(desktop, "src-tauri", release.build.frontendDist), rendererDist);
  assert.equal(release.build.beforeBuildCommand, "node scripts/expo-renderer.mjs build");
  assert.equal(release.build.beforeDevCommand, "node scripts/expo-renderer.mjs dev");
  assert.equal(release.build.devUrl, `http://localhost:${rendererDevPort}`);
  assert.deepEqual(release.plugins["deep-link"].desktop.schemes, ["nohmi"]);
});

test("the interface may hand any web or email address to the system", () => {
  const { permissions } = config("src-tauri/capabilities/default.json");
  const opener = permissions.find((entry) => entry.identifier === "opener:allow-open-url");
  // Links in mail, chat and events, call links, directions and provider sign-in go anywhere.
  assert.deepEqual(opener.allow, [{ url: "https://*" }, { url: "http://*" }, { url: "mailto:*" }]);
});

test("the release CSP lets Mail show the sender icons it asks for", () => {
  const { csp } = config("src-tauri/tauri.conf.json").app.security;
  const images = csp
    .split(";")
    .map((directive) => directive.trim().split(" "))
    .find(([name]) => name === "img-src");
  const avatar = readFileSync(
    resolve(desktop, "../mobile/src/features/mail/sender-avatar.tsx"),
    "utf8",
  );
  const [, origin] = avatar.match(/return `(https:\/\/[^/`]+)\//);
  assert.ok(images.includes(origin), `${origin} is missing from img-src`);
});

test("the Vite overlay restores only the previous renderer build", () => {
  const vite = config("src-tauri/tauri.vite.conf.json");
  assert.deepEqual(Object.keys(vite).sort(), ["$schema", "build"]);
  assert.equal(vite.build.frontendDist, "../../web/dist");
  assert.match(vite.build.beforeBuildCommand, /--filter @personal-os\/web build/);
  assert.match(vite.build.beforeDevCommand, /--filter @personal-os\/web dev/);
  assert.equal(vite.build.devUrl, `http://localhost:${rendererDevPort}`);
});

test("the export is kept apart from the browser export and built with the shell on", () => {
  assert.notEqual(rendererOutput, "dist");
  assert.equal(rendererExportArgs[rendererExportArgs.indexOf("--output-dir") + 1], rendererOutput);
  assert.deepEqual(rendererExportArgs.slice(1, 3), ["--platform", "web"]);
  const env = rendererEnvironment({
    PATH: "/bin",
    EXPO_PUBLIC_API_BASE_URL: "https://elsewhere.test",
    EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL: "0",
  });
  assert.equal(env.PERSONAL_OS_EXPO_DESKTOP, "1");
  assert.equal(env.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL, "1");
  assert.equal(env.EXPO_PUBLIC_API_BASE_URL, "");
  assert.equal(env.EXPO_NO_DOTENV, "1");
  assert.equal(env.PATH, "/bin");
  assert.equal(env.NODE_OPTIONS, "--max-old-space-size=4096");
  assert.equal(
    rendererEnvironment({ NODE_OPTIONS: "--max-old-space-size=8192" }).NODE_OPTIONS,
    "--max-old-space-size=8192",
  );
  assert.equal(
    rendererEnvironment({ NODE_OPTIONS: "--enable-source-maps" }).NODE_OPTIONS,
    "--enable-source-maps --max-old-space-size=4096",
  );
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
  assert.doesNotThrow(() =>
    assertDesktopExport(
      exportDir({
        html: '<html><head><script src="/_expo/static/js/web/entry-abc.js" defer></script></head></html>',
      }),
    ),
  );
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

test("an inline script, which the release CSP refuses, is rejected", () => {
  assert.throws(
    () => assertDesktopExport(exportDir({ html: "<head><script>window.x = 1</script></head>" })),
    /inline script/,
  );
  assert.throws(
    () => assertDesktopExport(exportDir({ html: "<HEAD><SCRIPT>window.x = 1</SCRIPT></HEAD>" })),
    /inline script/,
  );
  // Look-alike attributes are not the real ones.
  assert.throws(
    () =>
      assertDesktopExport(
        exportDir({ html: '<script data-src="/a.js" data-type="application/json">x()</script>' }),
      ),
    /inline script/,
  );
  // Real external scripts and JSON data blocks stay allowed.
  assert.doesNotThrow(() =>
    assertDesktopExport(
      exportDir({
        html: '<script defer src="/_expo/a.js"></script><script type="application/ld+json">{}</script>',
      }),
    ),
  );
});

async function browserAvailable() {
  try {
    const { chromium } = await import("@playwright/test");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

// Needs Playwright's Chromium (CI's desktop job installs it before `expo-renderer.mjs smoke`).
test("the smoke start fails an export that throws while it initializes", {
  skip: !(await browserAvailable()) && "Playwright Chromium is not installed",
}, async () => {
  const { smokeExport } = await import("./expo-renderer-smoke.mjs");
  const dist = exportDir({
    html: '<html><head><script src="/_expo/static/js/web/entry-abc.js" defer></script></head><body><div id="root"></div></body></html>',
  });
  // The shape of the sonner-native 0.28 failure: a worklet closure reads a later `const`.
  writeFileSync(
    join(dist, "_expo/static/js/web/entry-abc.js"),
    "const early = [late];\nconst late = 1;\n",
  );
  const problems = await smokeExport(dist, { timeout: 2_000 });
  assert.ok(
    problems.some((problem) => /before initialization/.test(problem)),
    problems.join("\n"),
  );
  assert.ok(problems.some((problem) => /never rendered/.test(problem)));
  writeFileSync(
    join(dist, "_expo/static/js/web/entry-abc.js"),
    'document.getElementById("root").innerHTML = "<p>Sign in to your account</p><button>Server settings</button>";',
  );
  assert.deepEqual(await smokeExport(dist, { timeout: 5_000 }), []);
});
