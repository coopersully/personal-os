import { test as base, expect, type Page } from "@playwright/test";

const test = base.extend<{ railEnabled: boolean }>({
  railEnabled: [false, { option: true }],
});

for (const width of [390, 1100, 1440]) {
  test.describe(`desktop preferences at ${width}px`, () => {
    test.beforeEach(async ({ page, railEnabled }) => {
      await page.setViewportSize({ width, height: 844 });
      // Keep the real application/API flow; stub only the native process boundary.
      await page.addInitScript((enabled: boolean) => {
        let accountId: string | null = null;
        const settings = {
          serverUrl: "https://nohmi-api.coopersully.me",
          launchAtLogin: false,
          petEnabled: enabled,
          petColor: "#c7d23c",
          petWorkspaces: ["tasks"],
          widgetWorkspaces: ["tasks"],
          notifications: {
            enabled: false,
            tasks: true,
            reminders: true,
            calendar: true,
            mail: false,
            advanceMinutes: 10,
            sound: true,
            preview: false,
            quietStart: null,
            quietEnd: null,
            mailAccountIds: [],
            calendarIds: [],
          },
        };
        const savedSettings = localStorage.getItem("desktop-test-settings");
        if (savedSettings) Object.assign(settings, JSON.parse(savedSettings));
        Object.assign(window, {
          isTauri: true,
          __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
          __TAURI_INTERNALS__: {
            metadata: { currentWindow: { label: "main" } },
            transformCallback: () => 1,
            invoke: async (
              command: string,
              args: {
                settings?: typeof settings;
                request?: { path: string; method: string; body: string | null };
              },
            ) => {
              if (command === "desktop_save_settings" && args.settings) {
                Object.assign(settings, args.settings);
                localStorage.setItem("desktop-test-settings", JSON.stringify(settings));
                return {
                  accountId,
                  settings,
                  native: { loginStatus: "notRegistered", notificationPermission: "denied" },
                };
              }
              if (command === "desktop_update_restart")
                sessionStorage.setItem("unexpected-restart", "yes");
              if (command === "desktop_update_status" && enabled)
                return {
                  phase: "ready",
                  startupBlocking: false,
                  installedVersion: "0.1.0",
                  availableVersion: "0.2.0",
                };
              if (command === "desktop_update_status")
                return { phase: "unavailable", startupBlocking: false, installedVersion: "0.1.0" };
              if (command === "desktop_settings")
                return {
                  accountId,
                  settings,
                  native: {
                    loginStatus: "notRegistered",
                    notificationPermission: "denied",
                    widgetsAvailable: false,
                  },
                };
              if (command === "ritual_local")
                return { enabled: false, queue: [], localHistory: [] };
              if (command === "desktop_request" && args.request) {
                const response = await fetch(args.request.path, {
                  method: args.request.method,
                  body: args.request.body,
                  headers: { "content-type": "application/json" },
                });
                const body = await response.text();
                if (response.ok && ["/v1/me", "/v1/auth/login"].includes(args.request.path))
                  accountId = JSON.parse(body).user.id;
                return { status: response.status, body };
              }
              return null;
            },
          },
        });
      }, railEnabled);
    });
    test("server connection is discoverable and contained", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("button", { name: "Server settings" })).toBeVisible();
      await expect(page.getByText("Hosted nohmi", { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Server settings" }).click();
      const server = page.getByRole("dialog", { name: "Server connection" });
      await expect(server).toBeVisible();
      await expect(server.getByLabel("Custom API server")).toBeVisible();
      await expectContained(page);
      await page.screenshot({ path: `/tmp/nohmi-server-${width}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Server settings" })).toBeFocused();
      await expect(server).toHaveCount(0);
      await page.screenshot({ path: `/tmp/nohmi-login-${width}.png` });
    });
    if (width >= 1100) {
      test.describe("enabled pet and ready update", () => {
        test.use({ railEnabled: true });
        test("the desktop rail opens pet settings and asks before restarting", async ({ page }) => {
          await logIn(page);
          const rail = page.getByRole("navigation", { name: "Workspace navigation" });
          const update = rail.getByRole("button", { name: "Install nohmi 0.2.0" });
          const pet = rail.getByRole("link", { name: "Pet settings" });
          await expect(pet).toBeVisible();
          await update.focus();
          await page.keyboard.press("Enter");
          await expect(page.getByRole("dialog", { name: "Restart to update?" })).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(update).toBeFocused();
          expect(
            await page.evaluate(() => sessionStorage.getItem("unexpected-restart")),
          ).toBeNull();
          await pet.click();
          await expect(page).toHaveURL(/settings\?page=pet/);
          await expect(page.getByRole("heading", { name: "Desktop Pet", level: 1 })).toBeVisible();
          await expectContained(page);
        });
      });
    }
    test("desktop, pet, and ritual sections are discoverable and contained", async ({ page }) => {
      await logIn(page);
      for (const section of ["desktop", "pet", "rituals"]) {
        await page.goto(`/settings?page=${section}`);
        await expect(
          page.getByRole("heading", {
            name:
              section === "desktop" ? "Desktop App" : section === "pet" ? "Desktop Pet" : "Rituals",
            level: 1,
          }),
        ).toBeVisible();
        await expect(page.getByText("Make room for your morning and evening")).toHaveCount(0);
        if (section === "desktop")
          await expect(page.getByRole("switch", { name: "Open at login" })).toBeVisible();
        if (section === "pet")
          await expect(page.getByRole("switch", { name: "Show desktop pet" })).toBeVisible();
        if (section === "rituals") {
          await expect(
            page.getByRole("link", { name: "Background settings" }).first(),
          ).toBeVisible();
          await page
            .getByRole("link", { name: "Background settings" })
            .first()
            .scrollIntoViewIfNeeded();
        } else {
          await expect(page.getByText("Checking", { exact: true })).toHaveCount(0);
        }
        if (section === "pet" && width >= 1100) {
          await expect(
            page
              .locator('[data-slot="sidebar"]')
              .getByRole("link", { name: "Desktop Pet", exact: true }),
          ).toBeVisible();
        }
        await expectContained(page);
        await page.screenshot({ path: `/tmp/nohmi-${section}-${width}.png`, fullPage: true });
      }
    });
    test("appearance and wallpaper controls remain contained", async ({ page }) => {
      await logIn(page);
      await page.goto("/settings?page=appearance");
      const themeCards = page.locator(".appearance-picker .choice-card");
      for (const card of await themeCards.all()) {
        const label = await card.locator(".choice-card__label").boundingBox();
        const preview = await card.locator(".choice-card__preview").boundingBox();
        expect(label!.y + label!.height).toBeLessThanOrEqual(preview!.y);
      }
      await page.goto("/settings?page=wallpaper");
      await expect(page.getByRole("heading", { name: "Wallpaper", exact: true })).toBeVisible();
      for (const title of ["Layout", "Appearance", "Framing"]) {
        await expect(page.getByRole("region", { name: title, exact: true })).toHaveCount(1);
      }
      if (width === 1100) {
        await expect(page.getByRole("complementary", { name: "Agent chat" })).toBeVisible();
        await expect
          .poll(() =>
            page.locator(".wallpaper-editor").evaluate((editor) => {
              const settings = editor
                .querySelector(".wallpaper-editor__settings")!
                .getBoundingClientRect();
              const preview = editor
                .querySelector(".wallpaper-editor__preview")!
                .getBoundingClientRect();
              return settings.top >= preview.bottom;
            }),
          )
          .toBe(true);
        await page.getByRole("button", { name: "Hide agent chat" }).click();
      }
      if (width >= 1100) {
        const settingsBounds = await page.locator(".wallpaper-editor__settings").boundingBox();
        const previewBounds = await page.locator(".wallpaper-editor__preview").boundingBox();
        expect(previewBounds!.x).toBeGreaterThanOrEqual(settingsBounds!.x + settingsBounds!.width);
        expect(Math.abs(previewBounds!.y - settingsBounds!.y)).toBeLessThan(2);
      }
      const preview = page.getByRole("region", { name: "Wallpaper preview" });
      const save = page.getByRole("button", { name: "Save board" });
      await expect(page.locator('[data-slot="input-group"]').filter({ has: save })).toHaveCount(1);
      for (const slider of await page.getByRole("slider").all()) {
        await slider.focus();
        await slider.press("End");
        await expectContained(page);
        await slider.press("Home");
        await expectContained(page);
      }
      for (const group of await page.locator(".wallpaper-editor .segmented-control").all()) {
        expect(
          await group.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
        ).toBe(true);
      }
      await page.getByText(/^Link edge padding/).scrollIntoViewIfNeeded();
      if (width < 1100) await preview.scrollIntoViewIfNeeded();
      const bounds = await preview.boundingBox();
      expect(bounds!.y).toBeGreaterThanOrEqual(0);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844);
      const tracks = await page
        .locator('[data-slot="slider-track"]')
        .evaluateAll((elements) =>
          elements.map((element) => element.getBoundingClientRect().height),
        );
      expect(tracks.every((height) => height > 0)).toBe(true);
      await page.screenshot({ path: `/tmp/nohmi-wallpaper-page-${width}.png` });
      const refresh = page.getByRole("button", { name: "Refresh wallpaper" });
      await expect(
        page
          .locator(".wallpaper-editor__preview")
          .getByRole("button", { name: "Refresh wallpaper" }),
      ).toBeVisible();
      // This fixture board is deliberately fictional; failures must not permit applying it.
      await expect(refresh).toBeDisabled();
    });
    test("notification preferences autosave and link to workspace settings", async ({ page }) => {
      await logIn(page);
      await page.goto("/settings?page=notifications");
      await expect(page.getByRole("switch", { name: "Enable notifications" })).toBeVisible();
      const fromBounds = await page
        .getByRole("combobox", { name: "Quiet hours start" })
        .boundingBox();
      const untilBounds = await page
        .getByRole("combobox", { name: "Quiet hours end" })
        .boundingBox();
      expect(untilBounds!.y).toBeGreaterThan(fromBounds!.y + fromBounds!.height);
      expect(
        Math.abs(untilBounds!.x + untilBounds!.width - fromBounds!.x - fromBounds!.width),
      ).toBeLessThan(2);
      await expect(page.getByRole("switch", { name: "Tasks due" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Save preferences" })).toHaveCount(0);
      await page.getByRole("switch", { name: "Enable notifications" }).click();
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              JSON.parse(localStorage.getItem("desktop-test-settings") ?? "{}").notifications
                ?.enabled,
          ),
        )
        .toBe(true);
      for (const workspace of ["Calendar", "Tasks", "Mail", "Finances"]) {
        await page.goto("/settings?page=notifications");
        await expect(page.getByRole("switch", { name: "Enable notifications" })).toBeChecked();
        await page
          .getByRole("region", { name: /Workspace notifications/i })
          .getByRole("link", { name: workspace, exact: true })
          .click();
        await expect(page).toHaveURL(new RegExp(`page=${workspace.toLowerCase()}&field=`));
        const heading = page.getByRole("heading", { name: "Notifications", exact: true });
        await expect(heading).toBeFocused();
        const box = await heading.boundingBox();
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y).toBeLessThan(844);
        await expect(page.getByRole("button", { name: "Save preferences" })).toHaveCount(0);
      }
    });
  });
}

async function logIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email").fill("demo+full@nohmi.test");
  await page.getByLabel("Password", { exact: true }).fill("#%YxqD2Kz%8S#3");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "up next" })).toBeVisible();
}

async function expectContained(page: Page) {
  const overflow = await page.evaluate(() => {
    const clipped = [...document.querySelectorAll("button,input,a[role=button]")]
      .filter((element) => {
        const bounds = element.getBoundingClientRect();
        if (
          !bounds.width ||
          !bounds.height ||
          getComputedStyle(element).opacity === "0" ||
          element.closest('[aria-hidden="true"]')
        )
          return false;
        const owner = element.closest('[data-slot="card"], [role="dialog"]');
        if (!owner) return false;
        const box = owner.getBoundingClientRect();
        return bounds.left < box.left - 1 || bounds.right > box.right + 1;
      })
      .map((element) => ({
        tag: element.tagName,
        id: element.id,
        text: element.textContent,
        type: element.getAttribute("type"),
      }));
    return { page: document.documentElement.scrollWidth > innerWidth, clipped };
  });
  expect(overflow).toEqual({ page: false, clipped: [] });
}
