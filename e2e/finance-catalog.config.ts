import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";
import base from "../playwright.config.js";
import { renderer, webUrl } from "./renderer.js";

// This suite enters fixture credentials and depends on a freshly seeded, disposable server.
if (renderer !== "expo" || !/^http:\/\/127\.0\.0\.1:\d+$/.test(webUrl)) {
  throw new Error("Run pnpm test:e2e:finance against the isolated Expo loopback server.");
}
if (!base.webServer || Array.isArray(base.webServer)) throw new Error("Expected e2e/serve.ts");

export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "**/finance-catalog.smoke.ts",
  outputDir: "../test-results/finance",
  reporter: "list",
  webServer: {
    ...base.webServer,
    cwd: resolve(import.meta.dirname, ".."),
    reuseExistingServer: false,
  },
  // Independent contexts and read-only checks let the two Chromium projects share one API.
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 30_000 },
});
