import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const desktop = resolve(import.meta.dirname, "..");
const overlay = readFileSync(resolve(desktop, "../../.env.codex.local"), "utf8");
const port = Number(/^LOCAL_WEB_PORT=(\d+)$/m.exec(overlay)?.[1]);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Start the local worktree with pnpm env:start before building the desktop demo.");
}
const origin = `http://127.0.0.1:${port}`;
const result = spawnSync(
  "pnpm",
  [
    "exec",
    "tauri",
    "build",
    "--debug",
    "--ci",
    "--no-sign",
    "--bundles",
    "app",
    "--config",
    "src-tauri/tauri.expo-demo.conf.json",
  ],
  {
    cwd: desktop,
    stdio: "inherit",
    env: {
      ...process.env,
      CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS ?? "3",
      VITE_API_BASE_URL: origin,
      PERSONAL_OS_EXPO_DESKTOP: "1",
      EXPO_PUBLIC_API_BASE_URL: "",
      EXPO_PUBLIC_API_URL: origin,
      EXPO_PUBLIC_APP_URL: origin,
      EXPO_NO_DOTENV: "1",
      EXPO_NO_TELEMETRY: "1",
    },
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
