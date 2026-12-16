import { expect, test } from "@playwright/test";
import { fixtureWeather } from "./weather-fixtures.js";

test.beforeEach(async ({ page }) => {
  await fixtureWeather(page);
});

for (const width of [320, 390, 1100]) {
  test(`Today and Settings navigation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo+full@nohmi.test");
    await page.getByLabel("Password", { exact: true }).fill("#%YxqD2Kz%8S#3");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("heading", { name: "up next" })).toBeVisible();
    const header = page.getByRole("navigation", { name: "Top navigation", exact: true });
    await expect(header.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
    await expect(page.getByText("Done today", { exact: true })).toHaveCount(0);
    if (width < 768) {
      await expect(page.getByRole("button", { name: "Expand schedule" })).toBeVisible();
      const schedule = page.getByRole("region", { name: "Today's calendar", exact: true });
      const preview = schedule.locator(".today-schedule-preview");
      await expect(preview).toHaveCount(1);
      await expect(preview).toBeVisible();
      await expect(preview.locator("time")).toHaveAttribute("datetime", /.+/);
      await expect(preview.locator("strong")).toHaveText(/\S/);
      const title = await preview.locator("strong").innerText();
      await expect(schedule.locator(".today-calendar-grid")).toHaveCount(0);
      await page.getByRole("button", { name: "Expand schedule" }).click();
      await expect(page.getByRole("button", { name: "Collapse schedule" })).toBeVisible();
      await expect(preview).toHaveCount(0);
      await expect(schedule.locator(".today-calendar-grid")).toBeVisible();
      await expect(
        schedule.locator(".today-calendar-grid").getByText(title, { exact: true }).first(),
      ).toBeVisible();
      const grid = schedule.locator(".today-calendar-grid");
      const clock = await grid
        .getByRole("timer")
        .evaluate((node) => Number(getComputedStyle(node).zIndex));
      const entry = grid
        .locator(".today-timeline__task, .calendar-timeline-event")
        .filter({ hasText: title })
        .first();
      expect(await entry.evaluate((node) => Number(getComputedStyle(node).zIndex))).toBeGreaterThan(
        clock,
      );
      await page.screenshot({
        path: `.context/today-expanded-${width}.png`,
        animations: "disabled",
      });
      await page.getByRole("button", { name: "Collapse schedule" }).click();
      await expect(preview).toBeVisible();
      await expect(schedule.locator(".today-calendar-grid")).toHaveCount(0);
    } else await expect(page.getByRole("button", { name: "Collapse schedule" })).toBeVisible();
    await page.screenshot({ path: `.context/today-refresh-${width}.png` });
    await page.goto("/settings?page=appearance");
    await expect(header.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Appearance", exact: true })).toHaveCount(0);
    const search = header.getByRole("searchbox", { name: "Search settings", exact: true });
    await expect(page.getByRole("searchbox", { name: "Search settings", exact: true })).toHaveCount(
      1,
    );
    await search.fill("calendar");
    const searchResults = page.getByRole("navigation", { name: "Settings search results" });
    await expect(searchResults).toBeVisible();
    await expect(searchResults.getByRole("link", { name: /^Calendar/ }).first()).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: "Settings search", exact: true }),
    ).toHaveAttribute("data-slot", "popover-content");
    await expect(page.locator('[data-responsive-slot="content"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(searchResults).toHaveCount(0);
    await expect(search).toBeFocused();
    if (width < 768) {
      const dock = page.getByRole("navigation", { name: "Workspace sections" });
      await expect(dock.getByRole("link")).toHaveCount(4);
      await dock.getByRole("link", { name: "workspaces", exact: true }).click();
      await expect(page.getByRole("heading", { name: "workspaces", exact: true })).toBeVisible();
      await page.getByRole("main").getByRole("link", { name: "Calendar", exact: true }).click();
      await expect(header.getByRole("heading", { name: "Calendar", exact: true })).toBeVisible();
    }
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      .toBe(false);
    expect(await header.evaluate((element) => getComputedStyle(element).textTransform)).toBe(
      "none",
    );
    await page.screenshot({ path: `.context/settings-refresh-${width}.png` });
  });
}
