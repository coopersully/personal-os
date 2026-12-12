import { expect, test } from "@playwright/test";
import type { WorkspaceSettings } from "../packages/domain/src/workspace-settings.js";
import { revealWorkspaceOptions } from "./workspace-header-controls.js";

for (const width of [320, 390, 1100]) {
  test(`shared Tasks workspace remains usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo+full@nohmi.test");
    await page.getByLabel("Password", { exact: true }).fill("#%YxqD2Kz%8S#3");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("region", { name: "Today briefing" })).toBeVisible();
    const settingsPath = "/v1/workspaces/tasks/settings";
    const originalResponse = await page.request.get(settingsPath);
    expect(originalResponse.ok()).toBe(true);
    const original = (await originalResponse.json()) as WorkspaceSettings<"tasks">;
    const savedPreference = () =>
      page.waitForResponse(
        (response) =>
          response.url().endsWith(settingsPath) && response.request().method() === "PATCH",
      );
    let testFailed = false;
    let testError: unknown;
    try {
      await page.goto("/tasks?sort=default&group=none");
      const bar = page.getByRole("navigation", { name: "Top navigation" });
      const view = bar.getByRole("button", { name: /^Tasks view:/ });
      await expect(view).toHaveAccessibleName("Tasks view: Inbox");
      await expect(
        page.getByRole("button", { name: "Open Compare renters insurance renewals" }),
      ).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Tasks page controls" })).toHaveCount(0);
      const primary = await bar.boundingBox();
      const picker = await view.boundingBox();
      if (!primary || !picker) throw new Error("Missing Tasks header controls");
      expect(picker.y).toBeGreaterThanOrEqual(primary.y);
      expect(picker.y + picker.height).toBeLessThanOrEqual(primary.y + primary.height);
      await view.click();
      for (const name of [
        "Inbox",
        "Today",
        "Upcoming",
        "All Lists",
        "Projects",
        "History",
        "Trash",
        "Archive",
      ])
        await expect(page.getByRole("menuitemradio", { name, exact: true })).toBeVisible();
      await page.getByRole("menuitemradio", { name: "Projects", exact: true }).click();
      await expect(view).toHaveAccessibleName("Tasks view: Projects");
      const pin = page.getByRole("button", { name: "Pin Autumn program opening", exact: true });
      const unpin = page.getByRole("button", { name: "Unpin Autumn program opening", exact: true });
      await expect(pin.or(unpin)).toBeEnabled();
      if (await pin.isVisible()) {
        const saved = savedPreference();
        await pin.click();
        expect((await saved).ok()).toBe(true);
      }
      await expect(unpin).toHaveAttribute("aria-pressed", "true");
      const mobile = width <= 900;
      const dock = page.getByRole("navigation", { name: "Workspace sections" });
      if (mobile) {
        await dock.getByRole("link", { name: "pinned", exact: true }).click();
        await expect(page.getByRole("heading", { name: "pinned", exact: true })).toBeVisible();
      }
      const navigation = mobile
        ? page.getByRole("main")
        : page.getByRole("complementary", { name: "Tasks Sidebar" });
      const pins = navigation.getByRole("navigation", { name: "Pinned lists and projects" });
      const pinnedProject = pins.getByRole("link", { name: "Autumn program opening", exact: true });
      await expect(pinnedProject).toBeVisible();
      await expect(pins.locator('[data-slot="sidebar-menu-sub"]')).toHaveCount(0);
      await expect(
        navigation.getByRole("button", { name: /More views|Expand|Collapse/ }),
      ).toHaveCount(0);
      if (mobile) {
        await pinnedProject.click();
        await expect(view).toHaveAccessibleName("Tasks view: Autumn program opening");
        await dock.getByRole("link", { name: "views", exact: true }).click();
        await expect(page.getByRole("heading", { name: "views", exact: true })).toBeVisible();
      }
      await navigation.getByRole("link", { name: "All", exact: true }).click();
      await expect(view).toHaveAccessibleName("Tasks view: All tasks");
      await page.goto("/tasks?view=all&sort=default&group=none");
      await expect(page.getByRole("button", { name: "Open Call Mom" })).toBeVisible();
      await bar.getByRole("button", { name: "Filters", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Task filters" });
      await expect(dialog).toHaveAttribute("data-presentation", width < 768 ? "drawer" : "dialog");
      await dialog.getByLabel("Type", { exact: true }).selectOption("reminder");
      await expect(dialog.getByLabel("Reserved time", { exact: true })).toBeDisabled();
      await dialog.getByRole("button", { name: "Apply filters" }).click();
      await expect(page).toHaveURL(/kind=reminder/);
      await expect(page.getByRole("button", { name: "Open Call Mom" })).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Open Compare renters insurance renewals" }),
      ).toHaveCount(0);
      await bar.getByRole("button", { name: /Filters/ }).click();
      await dialog.getByRole("button", { name: "Clear", exact: true }).click();
      await revealWorkspaceOptions(page);
      await page.getByRole("button", { name: /^Sort(?:$|:)/ }).click();
      const sorted = savedPreference();
      await page.getByRole("menuitemradio", { name: "Priority", exact: true }).click();
      expect((await sorted).ok()).toBe(true);
      await expect(page).toHaveURL(/sort=priority/);
      await revealWorkspaceOptions(page);
      await page.getByRole("button", { name: "Display", exact: true }).click();
      const grouped = savedPreference();
      await page.getByRole("menuitemradio", { name: "Date", exact: true }).click();
      expect((await grouped).ok()).toBe(true);
      await expect(page).toHaveURL(/group=date/);
      await expect(page.getByRole("heading", { name: "No date" })).toBeVisible();
      await page.getByRole("button", { name: "Select items", exact: true }).click();
      await page.getByRole("checkbox", { name: "Select Call Mom", exact: true }).click();
      await page
        .getByRole("checkbox", { name: "Select Compare renters insurance renewals", exact: true })
        .click();
      await expect(page.getByText(/• 2 selected/)).toBeVisible();
      await expect(
        page
          .getByRole("group", { name: "Selected item actions" })
          .getByRole("button", { name: "Complete", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Done selecting", exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.goto("/tasks?view=scheduled");
      await expect(page).toHaveURL(/view=all&reserved=scheduled/);
      await expect(
        page.getByRole("button", { name: "Open Review monthly subscriptions" }),
      ).toBeVisible();
      await view.click();
      await page.getByRole("menuitemradio", { name: "History", exact: true }).click();
      // View changes preserve active filters; clear the legacy reserved-time filter.
      await bar.getByRole("button", { name: /Filters/ }).click();
      await dialog.getByRole("button", { name: "Clear", exact: true }).click();
      await expect(view).toHaveAccessibleName("Tasks view: History");
      await expect(
        page.getByRole("button", { name: "Open Book dentist appointment" }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Archived lists & projects" })).toBeVisible();
      await page.goto("/reminders");
      await expect(page).toHaveURL(/\/tasks\?view=all&kind=reminder/);
      await expect(page.getByRole("button", { name: "Open Call Mom" })).toBeVisible();
      await page.goto("/calendar?view=week");
      await expect(
        page.getByRole("navigation", { name: "Calendar week navigation" }),
      ).toBeVisible();
      await expect(bar.getByRole("button", { name: /^Tasks view:/ })).toHaveCount(0);
    } catch (error) {
      testFailed = true;
      testError = error;
    }
    try {
      const latestResponse = await page.request.get(settingsPath);
      expect(latestResponse.ok()).toBe(true);
      const latest = (await latestResponse.json()) as WorkspaceSettings<"tasks">;
      const restored = await page.request.patch(settingsPath, {
        headers: { origin: new URL(page.url()).origin },
        data: {
          expectedRevision: latest.revision,
          // PATCH cannot remove optional keys; restore their effective defaults if absent.
          preferences: {
            taskSort: original.preferences.taskSort ?? "default",
            taskGroup: original.preferences.taskGroup ?? "none",
            pinnedProjectIds: original.preferences.pinnedProjectIds ?? [],
          },
        },
      });
      expect(restored.ok()).toBe(true);
    } catch (error) {
      if (!testFailed) throw error;
      test.info().annotations.push({
        type: "preference cleanup failed",
        description: String(error),
      });
    }
    if (testFailed) throw testError;
  });
}
