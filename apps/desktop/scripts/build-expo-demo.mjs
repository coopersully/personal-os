// Builds the local Expo desktop candidate: the unchanged Tauri/Rust host and Swift companion
// embedding the Expo web export instead of the Vite bundle. The overlay keeps a separate bundle
// identifier and deep-link scheme, so it never shares a native profile with an installed release,
// and the build is a debug app with no signing, notarization or updater artifacts.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const desktop = resolve(import.meta.dirname, "..");
export const candidateOverlay = "src-tauri/tauri.expo-demo.conf.json";
export const candidateDist = resolve(desktop, "../mobile/dist");

/** Reads the worktree runtime's loopback origin written by `pnpm env:start`. */
export function worktreeOrigin(overlay) {
  const port = Number(/^LOCAL_WEB_PORT=(\d+)$/m.exec(overlay)?.[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error(
      "Start the local worktree with pnpm env:start before building the desktop demo.",
    );
  return `http://127.0.0.1:${port}`;
}

/**
 * Build environment. `VITE_API_BASE_URL` seeds the debug host's first-run server (desktop.rs);
 * `PERSONAL_OS_EXPO_DESKTOP` keeps the browser service worker out of the export, and
 * `EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL` opens the Expo-native desktop shell (NOH-300) instead of the
 * compatibility web host. The renderer always talks through the native bridge, which owns the
 * server and credentials.
 */
export function candidateEnvironment(origin, base = process.env) {
  return {
    ...base,
    CARGO_BUILD_JOBS: base.CARGO_BUILD_JOBS ?? "3",
    VITE_API_BASE_URL: origin,
    PERSONAL_OS_EXPO_DESKTOP: "1",
    EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL: "1",
    EXPO_PUBLIC_API_BASE_URL: "",
    EXPO_PUBLIC_API_URL: origin,
    EXPO_PUBLIC_APP_URL: origin,
    EXPO_NO_DOTENV: "1",
    EXPO_NO_TELEMETRY: "1",
  };
}

export const candidateTauriArgs = [
  "exec",
  "tauri",
  "build",
  "--debug",
  "--ci",
  "--no-sign",
  "--bundles",
  "app",
  "--config",
  candidateOverlay,
];

/**
 * Rejects an export that would register the browser worker or a PWA manifest inside the webview.
 * The worker is browser-only: inside Tauri it would cache the authenticated shell outside the
 * native host's account and server boundary.
 */
export function assertDesktopExport(dist) {
  const index = join(dist, "index.html");
  if (!existsSync(index)) throw new Error(`No Expo web export at ${dist}.`);
  const problems = [];
  for (const file of ["expo-sw.js", "register-pwa.js", "manifest.webmanifest"])
    if (existsSync(join(dist, file))) problems.push(`${file} is present`);
  const html = readFileSync(index, "utf8");
  if (/register-pwa|serviceWorker|rel="manifest"/.test(html))
    problems.push("index.html registers the browser worker or manifest");
  const bundles = join(dist, "_expo/static/js/web");
  if (!existsSync(bundles) || readdirSync(bundles).every((name) => !name.endsWith(".js")))
    problems.push("the export has no web JavaScript bundle");
  if (problems.length > 0)
    throw new Error(`The Expo desktop export is not webview-safe: ${problems.join("; ")}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const origin = worktreeOrigin(readFileSync(resolve(desktop, "../../.env.codex.local"), "utf8"));
  const result = spawnSync("pnpm", candidateTauriArgs, {
    cwd: desktop,
    stdio: "inherit",
    env: candidateEnvironment(origin),
  });
  if (result.error) throw result.error;
  if (result.status === 0) assertDesktopExport(candidateDist);
  process.exitCode = result.status ?? 1;
}
