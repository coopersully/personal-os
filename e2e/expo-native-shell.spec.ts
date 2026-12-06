import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import { renderer } from "./renderer.js";

// Captures the signed-in shell at desktop and phone widths for the Expo-native shell (NOH-140).
// Under the Vite renderer it records the current web shell for comparison; under the export host
// it records the Expo shell, which is on unless the build set the EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL=0
// kill switch. PERSONAL_OS_E2E_SHELL_SHOTS names the directory; without it the spec is skipped.
const shots = process.env.PERSONAL_OS_E2E_SHELL_SHOTS;
const flagged = renderer !== "vite" && process.env.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL !== "0";
const account = qaFixtureAccounts.find((candidate) => candidate.key === "demo-full");
if (!account) throw new Error("The demo-full QA fixture is required.");

test("captures the signed-in shell at 1280 and 390 wide", async ({ page }, info) => {
  test.skip(!shots, "Set PERSONAL_OS_E2E_SHELL_SHOTS to capture shell screenshots.");
  test.skip(info.project.name !== "desktop-chromium", "Widths are set explicitly.");
  test.setTimeout(180_000);
  const directory = shots as string;
  mkdirSync(directory, { recursive: true });
  const label = flagged ? "expo-shell" : renderer === "vite" ? "web-shell" : "expo-web-host";
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/today");
  await expect(page).toHaveURL(/\/login\?next=%2Ftoday$/, { timeout: 60_000 });
  await page.getByLabel("Email", { exact: true }).fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: /^(Log in|Sign in)$/ }).click();
  await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 600 ? 800 : 844 });
    await page.reload();
    await expect(page.getByRole("banner").first()).toBeVisible({ timeout: 30_000 });
    // Let fonts, icons and the first reads settle before the capture.
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: join(directory, `${label}-${width}.png`) });
  }
  if (flagged) {
    // The shell's own workspace navigation reaches another Expo route without a reload.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    await page.getByRole("link", { name: "tasks", exact: true }).first().click();
    await expect(page).toHaveURL(/\/tasks$/);
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: join(directory, `${label}-tasks-1280.png`) });

    // The docked manager pane stays mounted across routes, so an unsent draft survives.
    await page.getByRole("link", { name: "today", exact: true }).first().click();
    await expect(page).toHaveURL(/\/today$/);
    const pane = page.getByRole("complementary", { name: "Agent chat" });
    await expect(pane).toBeVisible({ timeout: 30_000 });
    const composer = pane.getByRole("textbox").first();
    await composer.fill("Draft kept across workspaces");
    await page.waitForTimeout(1_500);
    await page.screenshot({ path: join(directory, `${label}-pane-1280.png`) });
    await page.getByRole("link", { name: "mail", exact: true }).first().click();
    await expect(page).toHaveURL(/\/mail/);
    await expect(pane.getByRole("textbox").first()).toHaveValue("Draft kept across workspaces");
    await page.waitForTimeout(1_500);
    await page.screenshot({ path: join(directory, `${label}-pane-mail-1280.png`) });
    // The app bar toggle hides the pane and remembers it.
    await page.getByRole("button", { name: "Hide agent chat" }).click();
    await expect(pane).toBeHidden();
    await page.screenshot({ path: join(directory, `${label}-pane-hidden-1280.png`) });
    await page.getByRole("button", { name: "Open agent chat" }).click();
    await expect(pane.getByRole("textbox").first()).toHaveValue("Draft kept across workspaces");

    // A web-only page (Settings) renders in the lazily loaded web host under the same history.
    await page.goto("/settings?page=profile");
    await expect(page.getByRole("heading", { name: /profile/i }).first()).toBeVisible({
      timeout: 30_000,
    });
    await page.waitForTimeout(1_500);
    await page.screenshot({ path: join(directory, `${label}-settings-1280.png`) });
  }
});
