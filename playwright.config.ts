import { defineConfig, devices } from "@playwright/test";

import { webUrl } from "./e2e/renderer.js";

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
    // The standard runners install Chromium. Opt in to replay Safari-specific layout checks.
    ...(process.env.PERSONAL_OS_E2E_WEBKIT === "1"
      ? [{ name: "mobile-webkit", use: devices["iPhone 13"] }]
      : []),
  ],
  // The list reporter records each test's duration in the hosted job log.
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : "list",
  retries: process.env.CI ? 1 : 0,
  testDir: "e2e",
  timeout: 45_000,
  use: {
    baseURL: webUrl,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm exec tsx e2e/serve.ts",
    reuseExistingServer: false,
    timeout: 240_000,
    url: webUrl,
  },
  workers: 1,
});
