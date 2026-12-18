// The Mac app's renderer (NOH-300): the Expo web export, built for the webview with the
// Expo-native shell on. `tauri.conf.json` runs `build` before packaging and `dev` for
// `tauri dev`; `check` validates an existing export and `smoke` also starts it in headless
// Chromium. `src-tauri/tauri.vite.conf.json` keeps the
// Vite renderer for the release workflows until the desktop cutover is approved.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const desktop = resolve(import.meta.dirname, "..");
const mobile = resolve(desktop, "../mobile");

/** Kept apart from the browser export (`apps/mobile/dist`), which carries the service worker. */
export const rendererOutput = "dist-desktop";
export const rendererDist = resolve(mobile, rendererOutput);

/** The development server `tauri dev` opens; AppKit's glass bridge allows this origin in debug. */
export const rendererDevPort = 5173;

/**
 * Bundler environment for the desktop renderer. `PERSONAL_OS_EXPO_DESKTOP` keeps the browser
 * service worker, registration script and install manifest out of the export, and
 * `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL` opens the Expo-native shell instead of the compatibility
 * web host. The renderer talks to the API only through the native bridge, which owns the server
 * and the Keychain session, so no browser API origin is compiled in, and `.env` loading stays off
 * so a developer's local configuration never reaches a packaged app. `EXPO_PUBLIC_API_URL` and
 * `EXPO_PUBLIC_APP_URL` pass through when set; otherwise the hosted origins apply.
 */
export function rendererEnvironment(base = process.env) {
  return {
    ...base,
    // Metro's web export outgrows Node's default heap, as in the other Expo export jobs.
    NODE_OPTIONS: base.NODE_OPTIONS?.includes("--max-old-space-size")
      ? base.NODE_OPTIONS
      : [base.NODE_OPTIONS, "--max-old-space-size=4096"].filter(Boolean).join(" "),
    PERSONAL_OS_EXPO_DESKTOP: "1",
    EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL: "1",
    EXPO_PUBLIC_API_BASE_URL: "",
    EXPO_NO_DOTENV: "1",
    EXPO_NO_TELEMETRY: "1",
  };
}

/** Window entries the smoke test opens signed out; each must reach the sign-in screen. */
export const rendererSmokePaths = ["/", "/today"];

/** `scripts/export-app.mjs` arguments, run from apps/mobile. `--clear` drops Metro's cache. */
export const rendererExportArgs = [
  "scripts/export-app.mjs",
  "--platform",
  "web",
  "--output-dir",
  rendererOutput,
  "--clear",
];

/**
 * Rejects an export the webview must not load. The browser worker would cache the authenticated
 * shell outside the native host's account and server boundary, and the release CSP
 * (`script-src 'self'`) refuses inline scripts, so every script must be a bundled file.
 */
/** The attributes of one opening `<script …>` tag, by lowercase name; a bare attribute maps to "". */
function scriptAttributes(tag) {
  const attributes = new Map();
  const body = tag.replace(/^<script/i, "").replace(/\/?>$/, "");
  for (const [, name, double, single, bare] of body.matchAll(
    /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
  ))
    attributes.set(name.toLowerCase(), (double ?? single ?? bare ?? "").trim());
  return attributes;
}

export function assertDesktopExport(dist) {
  const index = join(dist, "index.html");
  if (!existsSync(index)) throw new Error(`No Expo web export at ${dist}.`);
  const problems = [];
  for (const file of ["expo-sw.js", "register-pwa.js", "manifest.webmanifest"])
    if (existsSync(join(dist, file))) problems.push(`${file} is present`);
  const html = readFileSync(index, "utf8");
  if (/register-pwa|serviceWorker|rel="manifest"/.test(html))
    problems.push("index.html registers the browser worker or manifest");
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    const attributes = scriptAttributes(tag);
    const json = /^application\/(?:ld\+)?json$/i.test(attributes.get("type") ?? "");
    if (!attributes.get("src") && !json)
      problems.push("index.html has an inline script the CSP refuses");
  }
  const bundles = join(dist, "_expo/static/js/web");
  if (!existsSync(bundles) || readdirSync(bundles).every((name) => !name.endsWith(".js")))
    problems.push("the export has no web JavaScript bundle");
  if (problems.length > 0)
    throw new Error(
      `The Expo desktop export is not webview-safe: ${[...new Set(problems)].join("; ")}.`,
    );
}

function run(args, env) {
  const result = spawnSync(process.execPath, args, { cwd: mobile, stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  const env = rendererEnvironment();
  if (mode === "build") {
    run(rendererExportArgs, env);
    assertDesktopExport(rendererDist);
  } else if (mode === "check") {
    assertDesktopExport(rendererDist);
  } else if (mode === "smoke") {
    // Loads the export in headless Chromium: a bundle that throws while it starts leaves the
    // window blank, which no static check sees.
    assertDesktopExport(rendererDist);
    const { smokeExport } = await import("./expo-renderer-smoke.mjs");
    const problems = [];
    for (const path of rendererSmokePaths)
      problems.push(...(await smokeExport(rendererDist, { path })));
    if (problems.length > 0) {
      console.error(`The Expo desktop export does not start:\n- ${problems.join("\n- ")}`);
      process.exit(1);
    }
    console.log(`The Expo desktop export renders sign-in at ${rendererSmokePaths.join(", ")}.`);
  } else if (mode === "dev") {
    run(["scripts/sync-web-public.mjs"], env);
    const cli = createRequire(join(mobile, "package.json")).resolve("expo/bin/cli");
    const server = spawn(
      process.execPath,
      [cli, "start", "--web", "--port", String(rendererDevPort)],
      { cwd: mobile, stdio: "inherit", env },
    );
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
    server.on("exit", (code) => process.exit(code ?? 0));
  } else {
    console.error("Usage: node scripts/expo-renderer.mjs <build|check|smoke|dev>");
    process.exit(2);
  }
}
