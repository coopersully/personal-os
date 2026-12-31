import { expect, type Page, test } from "@playwright/test";
import { submitSignIn } from "./session.js";
import { todayHeading } from "./today.js";
import { fixtureWeather } from "./weather-fixtures.js";

for (const width of [390, 1100, 1440]) {
  test.describe(`desktop preferences at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      // Today's weather card assertions must not depend on the external weather provider.
      await fixtureWeather(page);
      // Keep the real application/API flow; stub only the native process boundary.
      await page.addInitScript(() => {
        const settings = {
          serverUrl: "https://api.nohmi.xyz",
          launchAtLogin: false,
          petEnabled: false,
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
                  settings,
                  native: { loginStatus: "notRegistered", notificationPermission: "denied" },
                };
              }
              if (command === "desktop_update_status")
                return { phase: "unavailable", startupBlocking: false, installedVersion: "0.1.0" };
              if (command === "desktop_settings")
                return {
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
                return { status: response.status, body: await response.text() };
              }
              return null;
            },
          },
        });
      });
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
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Server settings" })).toBeFocused();
      await expect(server).toHaveCount(0);
    });
    test("asks its questions itself, where the web view answers no without showing them", async ({
      page,
    }) => {
      // What the Mac app's web view does: no box, and the answer is no.
      await page.addInitScript(() => {
        window.confirm = () => false;
      });
      await page.route("**/v1/connectors", (route) =>
        route.request().method() === "GET"
          ? route.fulfill({
              json: {
                accounts: [
                  {
                    id: "f1000000-0000-4000-8000-000000000001",
                    provider: "google",
                    label: "Sam Carter",
                    email: "sam@example.com",
                    avatarUrl: null,
                    mailEnabled: true,
                    calendarEnabled: true,
                    capabilities: {},
                    health: {
                      state: "reconnect",
                      message: null,
                      recovery: "reconnect",
                      nextSyncAt: null,
                    },
                    lastSyncAttemptAt: null,
                    lastSyncedAt: null,
                    nextSyncAt: null,
                    syncError: null,
                    syncStatus: "error",
                  },
                ],
              },
            })
          : route.fallback(),
      );
      await logIn(page);
      await page.goto("/settings/connections/account?id=f1000000-0000-4000-8000-000000000001");
      await expect(page.getByText("Google signed nohmi out")).toBeVisible();
      await page.getByRole("button", { name: "Disconnect account" }).click();
      await expect(page.getByText("Disconnect Sam Carter?")).toBeVisible();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.getByText("Disconnect Sam Carter?")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Reconnect in browser" })).toBeEnabled();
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
        await expect(page).toHaveURL(new RegExp(`workspace=${workspace.toLowerCase()}$`));
        await expect(page.getByRole("heading", { level: 1, name: workspace })).toBeVisible();
        const heading = page.getByRole("heading", { name: "Notifications", exact: true });
        await expect(heading).toBeVisible();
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
  await submitSignIn(page, { email: "demo+full@nohmi.test", password: "#%YxqD2Kz%8S#3" });
  await expect(todayHeading(page)).toBeVisible({ timeout: 30_000 });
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
