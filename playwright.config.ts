import { defineConfig, devices } from "@playwright/test";

import { renderer, webUrl } from "./e2e/renderer.js";

export default defineConfig({
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: false,
  outputDir: "test-results",
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile-chromium",
      use: { ...devices["iPhone 13"], browserName: "chromium" },
    },
  ],
  // The list reporter records each test's duration in the hosted job log.
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : "list",
  retries: process.env.CI ? 1 : 0,
  testDir: "e2e",
  testIgnore: renderer === "vite" ? "**/expo-workstation.spec.ts" : [],
  timeout: 45_000,
  use: {
    baseURL: webUrl,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm exec tsx e2e/serve.ts",
    reuseExistingServer: false,
    timeout: renderer !== "vite" ? 240_000 : 120_000,
    url: webUrl,
  },
  workers: 1,
});
