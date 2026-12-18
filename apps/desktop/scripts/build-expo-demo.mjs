// Builds the local Expo desktop demo: the release host and renderer (the Expo web export, see
// expo-renderer.mjs) under a separate bundle identifier and deep-link scheme, so it never shares a
// native profile with an installed release, seeded with this worktree's local API. The build is a
// debug app with no signing, notarization or updater artifacts.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertDesktopExport, rendererDist, rendererEnvironment } from "./expo-renderer.mjs";

export { assertDesktopExport };

const desktop = resolve(import.meta.dirname, "..");
export const candidateOverlay = "src-tauri/tauri.expo-demo.conf.json";
export const candidateDist = rendererDist;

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
 * Build environment: the release renderer environment (`rendererEnvironment`), with this
 * worktree's API. `VITE_API_BASE_URL` seeds the debug host's first-run server (desktop.rs); the
 * renderer still sends every request through the native bridge.
 */
export function candidateEnvironment(origin, base = process.env) {
  return {
    ...rendererEnvironment(base),
    CARGO_BUILD_JOBS: base.CARGO_BUILD_JOBS ?? "3",
    VITE_API_BASE_URL: origin,
    EXPO_PUBLIC_API_URL: origin,
    EXPO_PUBLIC_APP_URL: origin,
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
