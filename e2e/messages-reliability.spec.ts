import { expect } from "@playwright/test";
import { test } from "./recovery-fixtures.js";
import { signInAs } from "./session.js";

test("Messages search covers the viewport without widening the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, "demo-full");
  await page.goto("/messages");
  const open = page.getByRole("banner").getByRole("button", { name: "Search all workspaces" });
  await open.click();
  const search = page.locator("#nohmi-search");
  await search.fill("review");
  const backdrop = page.getByLabel("Dismiss search", { exact: true });
  await expect(backdrop).toBeVisible();

  // WebKit scrolls to the oversized backdrop. Chromium also exposes its out-of-bounds box.
  for (const width of [390, 375, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect.poll(() => backdrop.boundingBox()).toEqual({ x: 0, y: 0, width, height: 844 });
    await expect(search).toHaveValue("review");
    await expect(search).toBeFocused();
  }

  await page.mouse.click(8, 820);
  await expect(backdrop).toBeHidden();
  await expect(open).toBeFocused();
});
