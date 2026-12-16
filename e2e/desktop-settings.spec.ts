import { test as base, expect, type Page } from "@playwright/test";
import { fixtureWeather } from "./weather-fixtures.js";

const test = base.extend<{ railEnabled: boolean }>({
  railEnabled: [false, { option: true }],
});

for (const width of [390, 1100, 1440]) {
  test.describe(`desktop preferences at ${width}px`, () => {
    test.beforeEach(async ({ page, railEnabled }) => {
      await page.setViewportSize({ width, height: 844 });
      // Today's weather card assertions must not depend on the external weather provider.
      await fixtureWeather(page);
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
    if (width === 1100) {
      test.describe("Mac keyboard navigation", () => {
        test.beforeEach(async ({ page }) => {
          // Decline native drawing so Chromium exercises the Mac layout with web controls.
          await page.addInitScript(() => {
            Object.assign(window, {
              webkit: {
                messageHandlers: {
                  nohmiGlass: {
                    postMessage: async (payload: { controls?: unknown }) =>
                      !!payload.controls && sessionStorage.getItem("use-titlebar") === "yes",
                  },
                },
              },
            });
          });
          await page.emulateMedia({ reducedMotion: "reduce", contrast: "more" });
          await logIn(page);
        });

        test("Mac title bar commands replace duplicate controls and preserve the conversation", async ({
          page,
        }) => {
          test.setTimeout(75_000);
          await page.evaluate(() => sessionStorage.setItem("use-titlebar", "yes"));
          await page.goto("/tasks");
          const command = async (detail: string) =>
            page.evaluate(
              (detail) => window.dispatchEvent(new CustomEvent("nohmi-command", { detail })),
              detail,
            );
          const shell = page.locator(".app-shell");
          await expect(page.locator("html")).toHaveClass(/mac-titlebar/);
          await expect(page.getByRole("button", { name: "Collapse sidebar" })).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Hide agent chat" })).toHaveCount(0);
          await command("rail");
          await expect(page.getByRole("button", { name: "Switch workspace" })).toBeVisible();
          await command("sidebar");
          await expect(shell).toHaveAttribute("data-sidebar-state", "collapsed");
          await command("sidebar");
          await expect(shell).toHaveAttribute("data-sidebar-state", "expanded");
          await command("find");
          const dialog = page.getByRole("dialog", { name: "Search nohmi" });
          await expect(dialog.getByRole("combobox")).toBeFocused();
          await expect(dialog.getByRole("button", { name: "All", exact: true })).toHaveAttribute(
            "aria-pressed",
            "true",
          );
          const fieldTop = async () =>
            dialog.getByRole("combobox").evaluate((el) => el.getBoundingClientRect().top);
          const top = await fieldTop();
          await dialog.getByRole("button", { name: "Tasks", exact: true }).click();
          await dialog.getByRole("combobox").fill("inbox");
          await expect(
            dialog.getByRole("option", { name: /All tasks Tasks/ }).first(),
          ).toBeVisible();
          await expect.poll(fieldTop).toBeCloseTo(top, 0);
          await page.keyboard.press("Escape");
          await expect(dialog).toHaveCount(0);
          await page.keyboard.press("Meta+f");
          await expect(dialog.getByRole("button", { name: "All", exact: true })).toHaveAttribute(
            "aria-pressed",
            "true",
          );
          await page.keyboard.press("Escape");
          const field = page.locator("#agent-chat-pane .chat-composer textarea");
          await field.fill("Local unsent draft");
          await expect(page.getByRole("button", { name: "Minimize agent chat" })).toHaveCount(0);
          await command("chat");
          await expect(page.locator("#agent-chat-pane")).toHaveAttribute("inert", "");
          await expect(page.getByRole("button", { name: "Open agent chat" })).toHaveCount(0);
          await command("chat");
          await expect(field).toHaveValue("Local unsent draft");
          await command("event");
          await expect(page.getByRole("dialog")).toBeVisible();
          await command("mail");
          await expect(page).toHaveURL(/\/tasks/);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await command("calendar");
          await expect(page).toHaveURL(/\/calendar\?view=day&follow=1/);
          await expect(shell).not.toHaveAttribute("data-sidebar-state");
          await expect(page.getByRole("button", { name: "Choose date" })).toHaveCount(0);
          const filters = page.getByRole("group", { name: "Calendar filters" });
          await filters.getByRole("button", { name: /View.*Day/i }).click();
          await page.getByRole("combobox", { name: "Search View" }).fill("week");
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL(/view=week/);
          await filters.getByRole("button", { name: /Date:/ }).click();
          await expect(page.getByLabel("Calendar date picker")).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await command("tasks");
          await expect(page).toHaveURL(/tasks\?view=today/);
          await expect(
            page.locator("#app-sidebar").getByRole("link", { name: /^(Inbox|Reminders)$/ }),
          ).toHaveCount(0);
          for (const area of ["mail", "finances"]) {
            await command(area);
            await expect(page).toHaveURL(new RegExp(`/${area}$`));
            // The URL can commit before the new workspace has installed its title bar.
            await expect(page.locator(".workspace-app-bar__page-title")).toContainText(
              area === "mail" ? "Conversations" : "My Finances",
            );
            await expect(page.locator("[data-workspace-automations]")).toHaveCount(1);
            await command("automations");
            await expect(page).toHaveURL(
              area === "mail" ? /mail\?managed=setup/ : /finances\/automations/,
            );
            await expect(page.locator(".workspace-app-bar__page-title")).toContainText(
              "Workspace Automations",
            );
          }
        });

        test("Mac legacy shortcuts open the pane and the finance editor in settings", async ({
          page,
        }) => {
          await page.evaluate(() => localStorage.setItem("agent-chat-hidden", "true"));
          await page.goto("/finances/chat");
          await expect(page).toHaveURL(/\/finances$/);
          await expect(page.locator("#agent-chat-pane")).toBeVisible();
          await expect(page.locator("#agent-chat-pane")).not.toHaveAttribute("inert", "");
          await expect(
            page
              .locator("#app-sidebar")
              .getByRole("link", { name: /^(Automations|Chat|Financial profile)$/ }),
          ).toHaveCount(0);
          await page.goto("/finances/setup?section=budget");
          await expect(page).toHaveURL(/page=finances/);
          const sections = page.getByRole("navigation", { name: "Financial profile sections" });
          await expect(sections.getByRole("button", { name: /Budget/ })).toHaveAttribute(
            "aria-current",
            "page",
          );
          await sections.getByRole("button", { name: /Profile/ }).click();
          await expect(page).toHaveURL(/financeSection=profile/);
          await page.goto("/messages?workspace=mail");
          await expect(page).toHaveURL(/\/mail$/);
          await expect(page.locator("#agent-chat-pane")).not.toHaveAttribute("inert", "");
          await page.goto("/reminders");
          await expect(page).toHaveURL(/view=all.*kind=reminder/);
          await page
            .locator("#app-sidebar")
            .getByRole("link", { name: "All", exact: true })
            .click();
          await expect(page).toHaveURL(/tasks\?view=all$/);
        });

        test("Mac sidebar collections remember visits, pins and disclosures separately", async ({
          page,
          browserName,
        }, testInfo) => {
          test.setTimeout(75000);
          await page.evaluate(() => sessionStorage.setItem("use-titlebar", "yes"));
          await page.goto("/tasks");
          const sidebar = page.locator("#app-sidebar");
          const group = (name: string) => sidebar.getByRole("list", { name, exact: true });
          const toggle = (name: string) => sidebar.getByRole("button", { name, exact: true });
          const field = page.locator("#agent-chat-pane .chat-composer textarea");
          await field.focus();
          await expect(field).toBeFocused();
          for (const surface of [
            field,
            page.locator("#agent-chat-pane .chat-composer"),
            page.locator("#agent-chat-pane .chat-dock"),
          ]) {
            await expect(surface).toHaveCSS("outline-style", "none");
            await expect(surface).toHaveCSS("box-shadow", "none");
          }
          for (const name of ["Lists", "Projects"]) {
            const first = group(name).getByRole("link").nth(1);
            await first.click();
            await expect(first).toHaveAttribute("aria-current", "page");
            await expect(first).toHaveAttribute("aria-description", /Recently opened|Pinned/);
          }
          await expect(
            sidebar.locator('[aria-current="page"][data-sidebar="menu-button"]'),
          ).toHaveCount(1);
          await page.mouse.move(650, 400);
          const marker = group("Projects").locator(".sidebar-collection-marker").first();
          await expect(marker).toBeVisible();
          // WebKit's default macOS Tab cycle skips links and buttons. Option-Tab includes them.
          const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
          const project = group("Projects").getByRole("link").nth(1);
          const edit = group("Projects").getByRole("button").first();
          await project.focus();
          await page.keyboard.press(tab);
          await expect(edit).toBeFocused();
          await expect(edit).toHaveCSS("opacity", "1");
          await expect(marker).toBeHidden();
          await page.keyboard.press(`Shift+${tab}`);
          await expect(project).toBeFocused();
          await expect(marker).toBeVisible();
          await expect(edit).toHaveCSS("opacity", "0");
          // Capture the restored clock after WebKit has painted the focus change.
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
              ),
          );
          await page.screenshot({
            path: testInfo.outputPath("collections2.png"),
            clip: { x: 64, y: 0, width: 209, height: 750 },
          });
          await toggle("Lists").press("Space");
          await expect(group("Lists")).toBeHidden();
          await expect(group("Projects")).toBeVisible();
          await page.reload();
          await expect(toggle("Lists")).toHaveAttribute("aria-expanded", "false");
          await toggle("Lists").click();
          await expect(group("Lists").getByRole("link").nth(1)).toHaveAttribute(
            "aria-description",
            /Recently opened|Pinned/,
          );
          await page.route("**/v1/mail/managed/state", (route) =>
            route.fulfill({
              json: {
                profile: { setupComplete: true },
                lists: [
                  {
                    id: "travel",
                    title: "Travel",
                    kind: "custom",
                    enabled: true,
                    read: true,
                    updatedAt: "2026-12-14T12:00:00Z",
                    messages: [
                      {
                        messageId: "booking",
                        threadId: "thread",
                        subject: "Travel receipt",
                        sender: "Example",
                        receivedAt: "2026-12-14T10:00:00Z",
                      },
                    ],
                  },
                  { id: "orders", title: "Orders", kind: "custom", enabled: true, read: false },
                  { id: "notes", title: "Notes", kind: "custom", enabled: false, read: true },
                ],
              },
            }),
          );
          await page.goto("/mail");
          const mail = group("Mail lists");
          await mail.getByRole("link", { name: "Orders" }).hover();
          await toggle("Pin Orders").click();
          await page.reload();
          await expect(mail.getByRole("link").nth(1)).toHaveAttribute(
            "aria-description",
            "Pinned, Unread",
          );
          await expect(mail.getByRole("link").nth(1)).toHaveAttribute(
            "href",
            "/mail?managed=lists&list=orders",
          );
          await expect(sidebar.getByRole("link", { name: "Inbox", exact: true })).toBeVisible();
          await page.mouse.move(650, 400);
          await page.screenshot({
            path: testInfo.outputPath("mail-lists0.png"),
            clip: { x: 64, y: 0, width: 209, height: 650 },
          });
          await toggle("Pinned mail lists only").click();
          await expect(mail.getByRole("link", { name: "Travel" })).toHaveCount(0);
          await expect(mail.getByRole("link", { name: "Orders" })).toBeVisible();
          await toggle("Choose icon for Orders").click();
          await page.getByRole("button", { name: "Shopping", exact: true }).click();
          await page.keyboard.press("Escape");
          await page.reload();
          await toggle("Choose icon for Orders").click();
          await expect(page.getByRole("button", { name: "Shopping", exact: true })).toHaveAttribute(
            "aria-pressed",
            "true",
          );
          await page.keyboard.press("Escape");
          await toggle("Mail lists").click();
          await expect(mail).toBeHidden();
          await page.getByRole("button", { name: "List: All" }).click();
          const filter = page.getByRole("combobox", { name: "Search List" });
          await expect(filter).toBeFocused();
          await filter.fill("travel");
          await expect(page.getByRole("option", { name: "Travel" })).toBeVisible();
          await page.keyboard.press("Enter");
          await expect(page.getByRole("link", { name: /Travel receipt/ })).toBeVisible();
          await page.getByRole("button", { name: "List: Travel" }).click();
          await page.getByRole("option", { name: "All", exact: true }).click();
          await expect(page).toHaveURL(/\/mail$/);
          await expect(page.getByRole("button", { name: "List: All" })).toBeVisible();
        });

        test("Mac sidebar pins each main view and keeps its shortcuts in reading order", async ({
          page,
        }, testInfo) => {
          test.setTimeout(75_000);
          await page.evaluate(() => sessionStorage.setItem("use-titlebar", "yes"));
          const sidebar = page.locator("#app-sidebar");
          const pinned = sidebar.getByRole("navigation", { name: "Pinned views" });
          const cards = pinned.getByRole("link");
          for (const [workspace, labels, destinations] of [
            [
              "tasks",
              ["Today", "All", "Upcoming"],
              ["/tasks?view=today", "/tasks?view=all", "/tasks?view=upcoming"],
            ],
            [
              "finances",
              ["Overview", "Spending", "Activity"],
              ["/finances", "/finances/spending", "/finances/activity"],
            ],
            ["mail", ["Inbox"], ["/mail"]],
          ] as const) {
            await page.goto(`/${workspace}`);
            await expect(cards).toHaveText([...labels]);
            await expect(sidebar).toHaveAttribute("data-state", "expanded");
            for (const label of labels)
              await expect(sidebar.getByRole("link", { name: label, exact: true })).toHaveCount(1);
            const primary = cards.first();
            const box = await primary.boundingBox();
            if (!box) throw Error("Missing primary card");
            expect(box.y).toBeLessThan(20);
            expect(box.height).toBeGreaterThan(40);
            if (labels.length > 1) {
              const left = await cards.nth(1).boundingBox();
              const right = await cards.nth(2).boundingBox();
              if (!left || !right) throw Error("Missing shortcuts");
              expect(left.y).toBeGreaterThan(box.y + box.height);
              expect(right.y).toBe(left.y);
              expect(right.x).toBeGreaterThan(left.x + left.width);
              expect(left.width).toBeCloseTo(right.width, 0);
              expect(right.x + right.width).toBeCloseTo(box.x + box.width, 0);
            }
            await page.setViewportSize({ width: 1100, height: 420 });
            const scrolling = sidebar.locator(".sidebar__content");
            await scrolling.evaluate((el) => {
              el.scrollTop = el.scrollHeight;
            });
            expect(await primary.boundingBox()).toEqual(box);
            await scrolling.evaluate((el) => {
              el.scrollTop = 0;
            });
            await page.setViewportSize({ width: 1100, height: 844 });
            for (const [index, path] of destinations.entries()) {
              const card = cards.nth(index);
              await card.press("Enter");
              await expect(card).toHaveCSS("outline-style", "none");
              await expect(card).toHaveAttribute("aria-current", "page");
              await expect(page).toHaveURL(new URL(path, page.url()).href);
              await expect(
                sidebar.locator('[data-active="true"][data-sidebar="menu-button"]'),
              ).toHaveCount(1);
              if (index === 0 || index === 2)
                await page.screenshot({
                  path: testInfo.outputPath(`${workspace}${index}.png`),
                  clip: { x: 64, y: 0, width: 209, height: 420 },
                });
            }
          }
        });

        test("Mac sidebars center one icon per destination and share page search styling", async ({
          page,
        }) => {
          await page.evaluate(() => {
            sessionStorage.setItem("use-titlebar", "yes");
            localStorage.setItem("agent-chat-hidden", "true");
            localStorage.setItem("nohmi.sidebar-width.v1", "48");
          });
          let fill: string | undefined;
          for (const route of [
            "tasks",
            "reminders",
            "mail",
            "finances/accounts",
            "finances/transactions",
            "settings?page=profile",
          ]) {
            await page.goto(`/${route}`);
            const sidebar = page.locator("#app-sidebar");
            await expect(sidebar).toHaveAttribute("data-state", "collapsed");
            const rows = sidebar.locator('[data-slot="sidebar-menu-button"]');
            await expect(rows.first()).toBeVisible();
            await expect(
              sidebar.locator('[data-slot="sidebar-menu-button"][data-active=true]'),
            ).toHaveCount(1);
            await expect(page.locator(".workspace-page-breadcrumbs")).toHaveCount(0);
            await expect
              .poll(() =>
                rows.evaluateAll((items) =>
                  items.every((row) => {
                    const box = row.getBoundingClientRect();
                    const icon = row.querySelector("svg")?.getBoundingClientRect();
                    return (
                      icon &&
                      box.width === 40 &&
                      box.height === 40 &&
                      row.scrollWidth <= row.clientWidth &&
                      Math.abs(box.x + box.width / 2 - icon.x - icon.width / 2) < 1 &&
                      Math.abs(box.y + box.height / 2 - icon.y - icon.height / 2) < 1
                    );
                  }),
                ),
              )
              .toBe(true);
            if (route.startsWith("settings") || route === "reminders") continue;
            const pill = page.locator(".workspace-app-bar .page-search");
            await page.locator(".workspace-app-bar .page-finder > button").click();
            await expect(pill.locator("input")).toBeVisible();
            await expect(pill.locator("input")).toBeFocused();
            await expect(pill).toHaveCSS("height", "36px");
            await expect(pill).toHaveCSS("border-radius", "999px");
            fill ??= await pill.evaluate((el) => getComputedStyle(el).backgroundColor);
            await expect(pill).toHaveCSS("background-color", fill);
            await page.keyboard.press("Escape");
            if (route === "mail") {
              await sidebar.getByRole("link", { name: "All Lists" }).hover();
              await expect(page.getByRole("tooltip", { name: "All Lists" })).toBeVisible();
            }
          }
        });

        test("Mac local search expands, restores focus, and finds calendar dates", async ({
          page,
        }, testInfo) => {
          test.setTimeout(90000);
          await page.evaluate(() => sessionStorage.setItem("use-titlebar", "yes"));
          await page.emulateMedia({ reducedMotion: "no-preference" });
          for (const path of [
            "tasks",
            "mail",
            "finances/accounts",
            "finances/transactions",
            "calendar",
          ]) {
            await page.goto("/" + path);
            const host = page.locator(".workspace-app-bar .page-finder");
            const trigger = host.locator(":scope > button");
            const field = host.locator(".page-search input");
            await expect(trigger).toBeVisible();
            await expect(field).toBeHidden();
            await expect(host).toHaveCSS("transition-property", "width");
            if (path === "mail") await page.keyboard.press("/");
            else if (path === "finances/accounts") await page.keyboard.press("Meta+Alt+f");
            else await trigger.click();
            await expect(field).toBeFocused();
            await expect.poll(() => host.evaluate((el) => el.clientWidth)).toBeGreaterThan(95);
            await host.evaluate((el) =>
              Promise.all(el.getAnimations().map((a) => a.finished.catch(() => null))),
            );
            await expect.poll(() => field.evaluate((el) => el.clientWidth)).toBeGreaterThan(40);
            if (path === "calendar") {
              await field.fill("tomorrow");
              await expect(page.getByRole("option", { name: /Go to/ }).first()).toBeVisible();
            }
            await page.screenshot({
              path: testInfo.outputPath(path.replace("/", "-") + "-finder.png"),
              clip: { x: 0, y: 0, width: 1100, height: 170 },
            });
            await field.press("Escape");
            await expect(trigger).toBeFocused();
            await expect(field).toBeHidden();
            await expect(host).toHaveCSS("width", "36px");
          }
        });

        test("Mac searchable filters select several values and keep grouping before sort", async ({
          page,
        }, testInfo) => {
          await page.goto("/tasks?view=today");
          const strip = page.locator(".filter-bubbles__strip");
          await expect(strip.getByRole("button", { name: "Date: Today" })).toHaveAttribute(
            "data-active",
            "true",
          );
          await expect(page.locator(".filter-bubbles__sort button").first()).toHaveAccessibleName(
            "Group by",
          );
          await strip.getByRole("button", { name: /^Priority:/ }).click();
          const field = page.getByRole("combobox", { name: "Search Priority" });
          await expect(field).toBeFocused();
          await field.fill("hi");
          await field.press("Shift+Enter");
          await expect(field).toBeFocused();
          await expect(page).toHaveURL(/priority=high/);
          await field.fill("med");
          await field.press("Enter");
          await expect(page).toHaveURL(/priority=high&priority=medium/);
          await expect(strip.getByRole("button", { name: "Priority: 2 selected" })).toBeFocused();
          const lists = strip.getByRole("button", { name: /^List:/ });
          await expect(lists.locator(".filter-entity")).toHaveCount(1);
          await lists.click();
          await expect(page.getByRole("combobox", { name: "Search List" })).toBeFocused();
          await page.screenshot({
            path: testInfo.outputPath("tasks-filter.png"),
            clip: { x: 0, y: 0, width: 1100, height: 410 },
          });
          await page.keyboard.press("Escape");
          await page.goto("/mail");
          await strip.getByRole("button", { name: /^Inboxes,/ }).click();
          await expect(page.getByRole("searchbox", { name: "Search inboxes" })).toBeFocused();
          await page.keyboard.press("Escape");
          await strip.getByRole("button", { name: /^Mailbox:/ }).click();
          const box = page.getByRole("combobox", { name: "Search Mailbox" });
          await expect(box).toBeFocused();
          await box.fill("Unread");
          await box.press("Enter");
          await expect(strip.getByRole("button", { name: "Mailbox: Unread" })).toHaveAttribute(
            "data-active",
            "true",
          );
        });

        test("Mac transaction search retains focus through rapid URL changes", async ({ page }) => {
          await page.evaluate(() => sessionStorage.setItem("use-titlebar", "yes"));
          await page.goto("/finances/transactions");
          await page.getByRole("button", { name: "Search transactions" }).click();
          const input = page.getByRole("textbox", { name: "Search transactions" });
          for (const term of ["Coffee", "Coffeehouse", "Tea"]) {
            await input.fill(term);
            await expect(page).toHaveURL(new RegExp(`search=${term}$`));
            await expect(input).toBeFocused();
            await input.clear();
            await expect(page).not.toHaveURL(/search=/);
            await expect(input).toHaveValue("");
            await expect(input).toBeFocused();
          }
          await input.fill("No matching merchant fixture");
          await expect(page.getByText("No matching transactions", { exact: true })).toBeVisible();
          await expect(input).toBeFocused();
        });

        test("Mac filters stay on one row and keep Sort reachable when a selection moves", async ({
          page,
        }, testInfo) => {
          await page.goto("/finances/accounts");
          const pills = page.locator(".filter-bubbles__strip .filter-bubble");
          const sort = page.locator(".filter-bubbles__sort button");
          await expect(pills).toHaveText(["All", "All", "Connection · All", "Planning · All"]);
          await expect(page.locator(".filter-bubble[data-active=true]")).toHaveCount(4);
          await expect(pills.first()).toHaveCSS("height", "26px");
          await expect(page.locator(".workspace-filter-slot")).toHaveCSS("height", "36px");
          await page.screenshot({
            path: testInfo.outputPath("Accounts.png"),
            clip: { x: 0, y: 0, width: 1100, height: 118 },
          });
          const fixed = await sort.boundingBox();
          const planning = pills.filter({ hasText: "Planning" });
          await planning.press("Enter");
          await page.getByRole("option", { name: "Included in planning" }).press("Enter");
          await expect(page).toHaveURL(/planning=included/);
          await expect(pills.first()).toContainText("Included in planning");
          await expect(planning).toBeFocused();
          await expect(planning).toHaveAttribute("data-active", "true");
          await expect(planning).toHaveCSS("border-top-style", "solid");
          expect(await sort.boundingBox()).toEqual(fixed);
          await page.setViewportSize({ width: 950, height: 820 });
          await expect
            .poll(() =>
              pills.evaluateAll(
                (nodes) => new Set(nodes.map((n) => n.getBoundingClientRect().top)).size,
              ),
            )
            .toBe(1);
          await pills.last().focus();
          await expect(pills.last()).toBeInViewport({ ratio: 0.95 });
          await expect(sort).toBeInViewport({ ratio: 1 });
          await planning.press("Enter");
          await page.getByRole("option", { name: "All accounts" }).press("Enter");
          await expect(pills.first()).toHaveText("All");
          await expect(planning).toHaveText("Planning · All");
          await expect(planning).toHaveAttribute("data-active", "true");
          await expect(page).not.toHaveURL(/planning=/);
          await sort.click();
          await expect(page.getByRole("menuitemradio").first()).toBeVisible();
        });

        test("Mac filters distinguish All from empty inputs across workspaces", async ({
          page,
        }, testInfo) => {
          const strip = page.locator(".filter-bubbles__strip");
          for (const [path, label] of [
            ["mail", "Inboxes"],
            ["finances/transactions", "Account"],
            ["tasks?view=all", "Type"],
          ] as const) {
            await page.goto(`/${path}`);
            const all = strip.getByRole("button", { name: new RegExp("^" + label + "[:,]") });
            await expect(all).toBeVisible();
            await expect(all).toHaveAttribute("data-active", "true");
            await expect(all).toHaveText(label === "Type" ? "Type · All" : "All");
            if (label !== "Type") await expect(all.locator(".filter-entity")).toBeVisible();
            if (path === "finances/transactions") {
              await expect(strip.getByText("From", { exact: true })).toBeVisible();
              await expect(strip.locator("button").filter({ hasText: "From" })).toHaveCSS(
                "border-top-style",
                "dotted",
              );
            }
            await page.screenshot({
              path: testInfo.outputPath(`${label}.png`),
              clip: { x: 0, y: 0, width: 1100, height: 118 },
            });
          }
        });

        test("Mac navigation stays above the page beside a full-height sidebar", async ({
          page,
        }, testInfo) => {
          await page.evaluate(() => sessionStorage.setItem("use-titlebar", "yes"));
          const command = (detail: string) =>
            page.evaluate(
              (detail) => window.dispatchEvent(new CustomEvent("nohmi-command", { detail })),
              detail,
            );
          for (const [route, title] of Object.entries({
            tasks: "To Do List",
            mail: "Conversations",
            finances: "My Finances",
          })) {
            await page.goto(`/${route}`);
            const bar = page.locator(`.workspace-app-bar[data-workspace="${route}"]`);
            const sidebar = page.locator("#app-sidebar");
            await expect(bar).toBeVisible();
            await expect(sidebar.locator('[data-slot="sidebar-header"]')).toHaveCount(0);
            await expect(bar.locator(".workspace-page-breadcrumbs")).toHaveCount(0);
            await expect(bar.locator(".workspace-app-bar__page-title")).toContainText(title);
            for (const collapsed of [false, true]) {
              if (collapsed) await command("rail");
              await expect
                .poll(async () => page.locator(".workspace-rail-container").boundingBox())
                .toEqual({
                  x: 0,
                  y: 0,
                  width: collapsed ? 0 : 64,
                  height: page.viewportSize()?.height,
                });
              const header = (await bar.boundingBox())!;
              expect(header.y).toBe(0);
              const picker = page.getByRole("button", { name: "Switch workspace" });
              if (collapsed) {
                await expect(picker).toBeVisible();
                const icon = (await picker.boundingBox())!;
                expect(
                  (await bar.locator(".workspace-app-bar__page-title").boundingBox())!.x,
                ).toBeGreaterThan(icon.x + icon.width);
              }
              const chat = (await page.locator("#agent-chat-pane").boundingBox())!;
              expect(header.x + header.width).toBeCloseTo(chat.x, 0);
              expect(chat.y).toBe(0);
              for (const state of ["expanded", "collapsed"]) {
                await expect(sidebar).toHaveAttribute("data-state", state);
                // The disclosure state updates before the two grid columns finish moving.
                await page.locator(".app-shell > .workspace").evaluate(async (workspace) => {
                  await Promise.allSettled(
                    workspace.getAnimations().map((animation) => animation.finished),
                  );
                });
                const panel = (await sidebar.boundingBox())!;
                expect(panel.x).toBe(collapsed ? 0 : 64);
                expect(panel.y).toBe(0);
                if (collapsed) {
                  const icon = (await picker.boundingBox())!;
                  const first = (await sidebar
                    .locator('[data-slot="sidebar-menu-button"]')
                    .first()
                    .boundingBox())!;
                  expect(first.y).toBeGreaterThanOrEqual(icon.y + icon.height);
                }
                // WebKit can round the Mail grid down by 1/64 CSS px. Check the rendered
                // edge in device pixels and hit-test the last whole CSS pixel row.
                const { scale, reachesBottom } = await sidebar.evaluate((element) => {
                  const scale = window.devicePixelRatio;
                  const x = element.getBoundingClientRect().left + element.clientWidth / 2;
                  const lastRow = window.innerHeight - 1;
                  return {
                    scale,
                    reachesBottom: element.contains(document.elementFromPoint(x, lastRow)),
                  };
                });
                expect(Math.round((panel.y + panel.height) * scale)).toBe(
                  Math.round((page.viewportSize()?.height ?? 0) * scale),
                );
                expect(reachesBottom).toBe(true);
                const edge = (await page
                  .getByRole("separator", { name: "Collapse or show sidebar" })
                  .boundingBox())!;
                expect(edge.y).toBe(panel.y);
                expect(edge.height).toBe(panel.height);
                expect((await page.locator("#main-content").boundingBox())!.x).toBeCloseTo(
                  edge.x + edge.width,
                  0,
                );
                const pageHeader = (await bar.boundingBox())!;
                expect(pageHeader.x).toBeCloseTo(edge.x + edge.width, 0);
                expect(pageHeader.x + pageHeader.width).toBeCloseTo(chat.x, 0);
                if (state === "expanded")
                  await page.screenshot({
                    path: testInfo.outputPath(`${route}-${collapsed ? "compact" : "rail"}.png`),
                  });
                await command("sidebar");
              }
            }
            await command("rail");
          }
        });

        test("Mac headers share a collapsed switcher and keep search in the title row", async ({
          page,
        }) => {
          await page.goto("/tasks");
          await page.getByRole("separator", { name: "Minimize workspace rail" }).press("Home");
          const picker = page.getByRole("button", { name: "Switch workspace" });
          await expect(picker).toBeFocused();
          for (const route of ["tasks", "mail", "finances", "calendar", "today"]) {
            if (route !== "tasks") {
              await page.evaluate((destination) => {
                Object.assign(window, {
                  webkit: {
                    messageHandlers: {
                      nohmiGlass: {
                        postMessage: async ({ workspaces }: { workspaces?: string[] }) =>
                          workspaces?.indexOf(destination) ?? false,
                      },
                    },
                  },
                });
              }, route);
              await picker.click();
              await expect(page).toHaveURL(new RegExp(`/${route}`));
            }
            const bar = page.locator(`.workspace-app-bar[data-workspace="${route}"]`);
            await expect(bar).toBeVisible();
            const finder = bar.locator(".workspace-finder-input");
            if (["mail", "tasks", "calendar"].includes(route)) {
              await expect(bar.locator(".page-finder > button")).toBeVisible();
              await expect(finder).toBeHidden();
            } else await expect(finder).toHaveCount(0);
            for (const size of [1100, 1440, 950]) {
              await page.setViewportSize({ width: size, height: 820 });
              await expect(picker).toHaveCount(1);
              await expect
                .poll(() => picker.boundingBox())
                .toEqual({ x: 8, y: 9, width: 34, height: 34 });
              await expect(bar).toHaveCSS("height", /^(48|52)px$/);
              await expect
                .poll(() =>
                  bar.evaluate((el) => {
                    const box = el.getBoundingClientRect();
                    const regions = [...el.children]
                      .map((child) => child.getBoundingClientRect())
                      .filter((r) => r.width && r.height);
                    return regions.every(
                      (r, i) =>
                        r.left >= (regions[i - 1]?.right ?? box.left) - 1 &&
                        r.right <= box.right + 1 &&
                        Math.abs(r.top + r.height / 2 - box.top - box.height / 2) <= 1,
                    );
                  }),
                )
                .toBe(true);
            }
          }
        });

        test("Today fits a long next event and places weather before commitments", async ({
          page,
        }, testInfo) => {
          await page.route("**/v1/me", async (route) => {
            const response = await route.fetch();
            const data = await response.json();
            data.user.email = "test@example.invalid";
            await route.fulfill({ response, json: data });
          });
          await page.route("**/v1/today/dashboard", async (route) => {
            const result = await route.fetch();
            const board = await result.json();
            await route.fulfill({
              response: result,
              json: { ...board, published: false, slots: ["schedule", "tasks"], preferences: {} },
            });
          });
          const title = "Walk through the next release with the whole design and engineering team";
          await page.route("**/v1/daily-brief", async (route) => {
            const response = await route.fetch();
            const data = await response.json();
            const now = Date.parse(data.brief.generatedAt);
            const next = {
              ...data.brief.allDay[0],
              blocks: [],
              attendees: [],
              id: "preview",
              calendarId: "local",
              title,
              allDay: false,
              provider: "local",
              startsAt: new Date(now + 60000).toISOString(),
              endsAt: new Date(now + 1200000).toISOString(),
            };
            await route.fulfill({
              response,
              json: {
                brief: {
                  ...data.brief,
                  now: [],
                  laterToday: [],
                  next,
                  tasks: data.brief.tasks.map((task: object) => ({ ...task, scheduledAt: null })),
                },
              },
            });
          });
          await page.goto("/today");
          const preview = page.getByRole("button", { name: new RegExp(title) });
          await expect(preview).toBeVisible();
          await page.screenshot({ path: testInfo.outputPath("outside-cards.png") });
          const weather = page.getByRole("region", { name: "Weather" });
          await expect(weather).toBeVisible();
          await expect(
            page.locator('[data-card="weather"] ~ [data-card="tasks"] .today-commitments'),
          ).toHaveCount(1);
          for (const size of [1100, 1440]) {
            await page.setViewportSize({ width: size, height: 844 });
            expect(
              await preview.evaluate(
                (el) =>
                  el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
              ),
            ).toBe(true);
          }
          await page.getByRole("button", { name: "Expand schedule" }).click();
          await expect(page.locator(".today-calendar-grid")).toBeVisible();
          const event = page
            .locator(".today-calendar-grid .calendar-timeline-event")
            .filter({ hasText: title });
          await expect(event).toBeVisible();
          expect(
            await event.evaluate((node) => {
              const rect = node.getBoundingClientRect();
              return [...node.children]
                .filter((child) => child.getClientRects().length)
                .every((child) => {
                  const bounds = child.getBoundingClientRect();
                  return bounds.top >= rect.top && bounds.bottom <= rect.bottom + 1;
                });
            }),
          ).toBe(true);
          const timeline = page.locator(".today-calendar-grid");
          const clock = timeline.getByRole("timer");
          await expect(clock).toBeVisible();
          expect(
            await clock.evaluate((node) => Number(getComputedStyle(node).zIndex)),
          ).toBeLessThan(await event.evaluate((node) => Number(getComputedStyle(node).zIndex)));
          expect(
            await timeline.evaluate((node) => {
              const now = node.querySelector('[role="timer"] > span')?.getBoundingClientRect();
              return (
                now &&
                [...node.querySelectorAll(".calendar-time-axis li")].every((tick) => {
                  if (getComputedStyle(tick).visibility === "hidden") return true;
                  const label = tick.getBoundingClientRect();
                  return label.top >= now.bottom || label.bottom <= now.top;
                })
              );
            }),
          ).toBe(true);
          const scheduleActions = page.locator('[data-card="schedule"]');
          const center = async (name: string) =>
            scheduleActions.getByRole("button", { name }).evaluate((node) => {
              const r = node.getBoundingClientRect();
              return r.top + r.height / 2;
            });
          expect(
            Math.abs((await center("Arrange Schedule")) - (await center("Collapse schedule"))),
          ).toBeLessThanOrEqual(1);

          await page.getByRole("button", { name: "Collapse schedule" }).click();
          await expect(preview).toBeVisible();
        });

        test("docks cards by drag and menu using the current shared layout revision", async ({
          page,
        }) => {
          const date = "2026-12-07";
          let board = {
            date,
            revision: 5,
            published: false,
            composition: { summaries: {} },
            preferences: {},
            slots: ["schedule", "tasks"],
          };
          const writes: unknown[] = [];
          await page.route("**/v1/today/dashboard", (route) => route.fulfill({ json: board }));
          await page.route("**/v1/today/preferences", (route) => {
            const body = route.request().postDataJSON();
            writes.push(body);
            board = {
              ...board,
              revision: board.revision + 1,
              preferences: body.action === "pin" ? { tasks: { pin: body.slot } } : {},
              slots: body.slot === 0 ? ["tasks", "schedule"] : ["schedule", "tasks"],
            };
            return route.fulfill({ json: board });
          });
          await page.goto("/today");
          const tasks = page.getByRole("button", { name: "Arrange Tasks & reminders" });
          const order = () =>
            page
              .locator(".board-tile")
              .evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute("data-card")));
          await expect(tasks).toBeEnabled();
          await expect(
            page.locator(".workspace-app-bar").getByRole("button", { name: "Cards", exact: true }),
          ).toBeVisible();
          await expect(page.locator(".board-card-header")).toHaveCount(3);
          await page.getByRole("button", { name: "Edit cards" }).click();
          await page
            .locator('.board-tile[data-card="tasks"] .board-card-header')
            .dragTo(page.locator('.board-tile[data-card="schedule"]'));
          await expect.poll(order).toEqual(["tasks", "schedule", "weather"]);
          await page.reload();
          await expect.poll(order).toEqual(["tasks", "schedule", "weather"]);
          await tasks.click();
          await page.getByRole("menuitem", { name: "Unpin", exact: true }).click();
          await expect.poll(order).toEqual(["schedule", "weather", "tasks"]);
          await tasks.click();
          await page.getByRole("menuitem", { name: "Move and pin" }).press("ArrowRight");
          await page.getByRole("menuitem", { name: /2.*Weather/ }).click();
          await expect.poll(order).toEqual(["schedule", "tasks", "weather"]);
          expect(writes).toEqual([
            { date, revision: 5, card: "tasks", action: "pin", slot: 0 },
            { date, revision: 6, card: "tasks", action: "unpin" },
            { date, revision: 7, card: "tasks", action: "pin", slot: 1 },
          ]);
        });

        test("answers a transfer in a short floating chat without a dialog or direction picker", async ({
          page,
        }) => {
          await page.route("**/v1/me", async (route) => {
            const response = await route.fetch();
            const data = await response.json();
            data.user.email = "test@example.invalid";
            await route.fulfill({ response, json: data });
          });
          const tx = {
            id: "a1139981-4b18-47c9-982d-03cb37edcf10",
            accountId: "ea502fc1-ea8c-4f02-8e94-ecb04a0fa184",
            merchant: "City Credit Union",
            amount: 84.25,
            direction: "transfer",
            currencyCode: null,
            date: "2026-11-22",
            updatedAt: "2026-12-01T10:00:00Z",
          };
          const id = "ec9971e1-d43c-4032-9ddc-482e823df28e";
          const writes: unknown[] = [];
          await page.route("**/v1/assistant/work-items?*", (route) =>
            route.fulfill({
              json: {
                items: writes.length
                  ? []
                  : [
                      {
                        id: `finance-review:${id}`,
                        updatedAt: tx.updatedAt,
                        action: {
                          to: `/finances/review/legacy?item=${id}`,
                          label: "Open Finance review",
                        },
                        actionAt: null,
                        source: null,
                        kind: "review",
                        priority: "person_review",
                        domain: "finances",
                        title: "Possible transfer",
                        summary: "Check this entry.",
                      },
                    ],
                filteredTotal: writes.length ? 0 : 1,
                nextCursor: null,
                unavailableDomains: [],
                snapshotAt: tx.updatedAt,
                summary: {
                  total: 1,
                  byKind: { attention: 0, review: 1 },
                  byDomain: { finances: 1, tasks: 0, mail: 0, calendar: 0 },
                },
              },
            }),
          );
          await page.route("**/v1/finances/review?*", (route) =>
            route.fulfill({
              json: {
                reviews: [{ id, reason: "possible_transfer", transaction: tx, status: "open" }],
              },
            }),
          );
          await page.route("**/v1/finances/accounts", (route) =>
            route.fulfill({
              json: {
                accounts: [
                  { name: "Checking", id: tx.accountId, provider: "manual", status: "manual" },
                ],
              },
            }),
          );
          await page.route("**/v1/finances/categories", (route) =>
            route.fulfill({ json: { categories: [{ name: "Food", id: "food" }] } }),
          );
          await page.route("**/v1/finances/provider-transaction-evidence", (route) =>
            route.fulfill({
              json: {
                observedAt: tx.updatedAt,
                providerUpdatedAt: null,
                coverage: "complete",
                reason: "exhausted",
                snapshotConsistency: "not_atomic",
                entries: [
                  {
                    transactionId: tx.id,
                    accountId: tx.accountId,
                    transactionRevision: "6",
                    accountRevision: "2",
                    sourceAmount: 84.25,
                    normalizedAmount: 84.25,
                    currencyCode: "USD",
                    date: tx.date,
                    status: "found",
                    economicDirection: "outflow",
                  },
                ],
              },
            }),
          );
          await page.route(`**/v1/finances/transactions/${tx.id}`, (route) =>
            route.fulfill({ json: { outcome: "completed", data: { ...tx, version: 6 } } }),
          );
          await page.route(`**/v1/finances/review/${id}`, (route) => {
            writes.push(route.request().postDataJSON());
            return route.fulfill({
              json: {
                result: {
                  applied: true,
                  transaction: { ...tx, direction: "expense", categoryId: "food" },
                },
              },
            });
          });
          await page.goto("/tasks");
          await page.getByRole("button", { name: "Float agent chat" }).click();
          await page.setViewportSize({ width: 950, height: 368 });
          const pane = page.locator("#agent-chat-pane");
          await pane.getByRole("button", { name: /1 decision/ }).click();
          const dock = pane.locator(".chat-dock");
          for (const label of ["Money out", "Checking", "City Credit Union", "$84.25"])
            await expect(dock.getByText(label, { exact: true })).toBeInViewport({ ratio: 1 });
          await expect(dock.getByRole("button", { name: "Yes", exact: true })).toBeEnabled();
          await dock.getByRole("button", { name: "No", exact: true }).press("Enter");
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await expect(dock.getByRole("combobox")).toHaveCount(1);
          await dock.getByRole("combobox", { name: "Category" }).selectOption("food");
          for (const locator of [
            dock.locator("textarea"),
            dock.getByRole("button", { name: "Save category" }),
            dock.getByText("Choose a category", { exact: true }).first(),
            pane.getByRole("button", { name: "Dock agent chat" }),
          ])
            await expect(locator).toBeInViewport({ ratio: 1 });
          expect(writes).toEqual([]);
          await dock.getByRole("button", { name: "Save category" }).click();
          await expect(dock.getByText("City Credit Union")).toHaveCount(0);
          expect(writes).toEqual([
            {
              action: "recategorize",
              categoryId: "food",
              nonTransferDirection: "expense",
              expectedTransactionUpdatedAt: tx.updatedAt,
              learnMerchant: "never",
              rationale: null,
            },
          ]);
        });

        test("advances a large decision queue without loading every page", async ({ page }) => {
          const requests: string[] = [];
          await page.route("**/v1/me", async (route) => {
            const response = await route.fetch();
            const data = await response.json();
            data.user.email = "test@example.invalid";
            await route.fulfill({ response, json: data });
          });
          await page.route("**/v1/today/glance", (route) =>
            route.fulfill({
              json: {
                glance: {
                  agentConnected: true,
                  needsYou: [
                    {
                      kind: "decision",
                      action: "yes_no",
                      workspace: "calendar",
                      recordId: "proposal",
                      id: "decision:calendar:proposal",
                      title: "Workshop",
                      context: "Move to Thursday?",
                      reason:
                        "A long explanation that must be visible before choosing an answer. ".repeat(
                          6,
                        ),
                    },
                  ],
                },
              },
            }),
          );
          await page.route("**/v1/assistant/work-items?*", (route) => {
            const url = new URL(route.request().url());
            const offset = Number(url.searchParams.get("cursor") ?? 0);
            requests.push(url.search);
            return route.fulfill({
              json: {
                items: Array.from({ length: 10 }, (_, index) => ({
                  id: `calendar:${offset + index}`,
                  updatedAt: "2026-12-01T10:00:00Z",
                  action: null,
                  actionAt: null,
                  source: null,
                  kind: "review",
                  priority: "normal",
                  domain: "calendar",
                  title: `Decision ${offset + index + 1}`,
                  summary: "Move the workshop to Thursday morning? ".repeat(18),
                })),
                filteredTotal: 1500,
                nextCursor: String(offset + 10),
                unavailableDomains: [],
                snapshotAt: "2026-12-01T10:00:00Z",
                summary: {
                  total: 1500,
                  byKind: { attention: 0, review: 1500 },
                  byDomain: { calendar: 1500, mail: 0, finances: 0, tasks: 0 },
                },
              },
            });
          });
          await page.goto("/tasks");
          await page.getByRole("button", { name: "Float agent chat" }).click();
          const pane = page.locator("#agent-chat-pane");
          const tab = pane.getByRole("button", { name: /1501 decisions/ });
          await expect(tab).toBeVisible();
          await tab.click();
          await expect(pane.getByText("Decision 1", { exact: true })).toBeVisible();
          expect(requests.filter((url) => url.includes("cursor"))).toHaveLength(0);
          await page.setViewportSize({ width: 950, height: 368 });
          const dock = pane.locator(".chat-dock");
          await expect(dock.locator("textarea")).toBeInViewport({ ratio: 1 });
          for (const button of await dock.locator(".decision-choice").all())
            await expect(button).toBeInViewport({ ratio: 1 });
          expect(
            await dock.evaluate(
              (el) =>
                [el, ...el.querySelectorAll("*")].filter(
                  (node) =>
                    getComputedStyle(node).overflowY === "auto" &&
                    node.scrollHeight > node.clientHeight + 1,
                ).length,
            ),
          ).toBe(0);
          for (let i = 0; i < 10; i++)
            await pane.getByRole("button", { name: "Next decision" }).click();
          await expect(dock.getByText("Workshop", { exact: true })).toBeVisible();
          const details = dock.getByRole("button", { name: /More context/ });
          await details.press("Enter");
          await expect(details).toHaveAccessibleName(/page 2 of/);
          expect(
            await dock.locator(".chat-decision-context > span").evaluate((node) => node.scrollTop),
          ).toBeGreaterThan(0);
          for (const label of ["Yes", "No"])
            await expect(dock.getByRole("button", { name: label, exact: true })).toBeInViewport({
              ratio: 1,
            });
          await expect(dock.getByRole("button", { name: /^(Review|Later)$/ })).toHaveCount(0);
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await pane.getByRole("button", { name: "Next decision" }).click();
          await expect(pane.getByText("Decision 11", { exact: true })).toBeVisible();
          expect(requests.filter((url) => url.includes("cursor"))).toHaveLength(1);
        });

        test("chat floats and docks without losing a draft or covering the create action", async ({
          page,
        }) => {
          const errors: string[] = [];
          page.on("pageerror", (error) => errors.push(error.message));
          await page.route("**/v1/manager/conversation?*", (route) =>
            route.fulfill({
              json: {
                ready: true,
                local: true,
                thinking: true,
                queued: 0,
                before: null,
                messages: [
                  ...Array.from({ length: 24 }, (_, i) => `Earlier message ${i}`),
                  "Which event is coming up?",
                  "The workshop is next.",
                  "When?",
                  "At noon.",
                  "Can I see the rest of my schedule?",
                  "Yes, open Calendar to see your full week.",
                ].map((text, index) => ({
                  text,
                  id: String(index),
                  direction: index % 2 ? "outbound" : "inbound",
                  senderKind: index % 2 ? "agent" : "human",
                  occurredAt: new Date(2026, 11, 12, 10, index).toISOString(),
                  status: "delivered",
                  workspaces: [],
                  replyToMessageIds: index === 27 ? ["26"] : index === 29 ? ["24"] : [],
                })),
              },
            }),
          );
          await page.goto("/tasks");
          await page.emulateMedia({ reducedMotion: "no-preference" });
          const field = page.getByRole("textbox", { name: "Reply to your agent" });
          await field.fill("Local unsent draft");
          const composerStyle = () =>
            field.evaluate((el) =>
              [el, el.closest(".chat-composer")].map((node) => {
                if (!node) throw Error("Missing composer");
                const style = getComputedStyle(node);
                return [
                  style.backgroundColor,
                  style.border,
                  style.borderRadius,
                  style.padding,
                  style.fontSize,
                ];
              }),
            );
          // Compare the same resting state in both modes, after the focus transition.
          await field.blur();
          await field.evaluate(async (el) => {
            const node = el.closest(".chat-composer");
            if (node)
              await Promise.allSettled(
                node
                  .getAnimations({ subtree: true })
                  .filter((motion) => motion instanceof CSSTransition)
                  .map((motion) => motion.finished),
              );
          });
          const dockedStyle = await composerStyle();
          const portrait = page.locator(".agent-chat-toolbar img");
          await expect(portrait).toHaveAttribute("src", /^\/brand\/agents\/portrait-.+\.png$/);
          const dockedPortrait = await portrait.getAttribute("src");
          await page.getByRole("button", { name: "Float agent chat" }).click();
          const floating = page.locator(".agent-chat-preview[data-floating]");
          await expect(floating).toBeVisible();
          await expect.poll(composerStyle).toEqual(dockedStyle);
          await expect(floating.locator(".agent-chat-toolbar img")).toHaveAttribute(
            "src",
            dockedPortrait!,
          );
          const log = floating.locator(".chat-scroll");
          await expect
            .poll(() => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
            .toBeLessThan(2);
          await log.evaluate((el) => {
            el.scrollTop = 80;
          });
          await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBe(80);
          await page.setViewportSize({ width: 1100, height: 580 });
          await expect.poll(() => log.evaluate((el) => el.clientHeight)).toBeLessThan(400);
          expect(await log.evaluate((el) => el.scrollTop)).toBe(80);
          await page.setViewportSize({ width: 1100, height: 844 });
          await expect(floating).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
          await expect(
            floating.getByRole("link", { name: "Reply to previous message" }),
          ).toBeVisible();
          await expect(floating.locator(".chat-reply span")).toHaveText(
            "Which event is coming up?",
          );
          await page.getByRole("button", { name: "Hide agent chat" }).click();
          const chat = page.getByRole("button", { name: "Open agent chat" });
          await expect(chat).toBeFocused();
          await expect(page.getByRole("complementary", { name: "Agent chat" })).toHaveCount(0);
          await expect(page.locator(".workspace-app-bar .chat-panel-toggle")).toBeVisible();
          await expect(
            page.locator('.floating-actions [aria-label="Open agent chat"]'),
          ).toHaveCount(0);
          await expect(page.locator('[data-mac-action="Create"]')).toBeInViewport();
          await chat.press("Enter");
          await page.getByRole("button", { name: "Dock agent chat" }).click();
          await expect(field).toHaveValue("Local unsent draft");
          expect(errors).toEqual([]);
        });

        test("floating chat resizes and snaps to the same corner across workspaces", async ({
          page,
        }) => {
          await page.goto("/tasks");
          await page.getByRole("button", { name: "Float agent chat" }).click();
          const pane = page.locator("#agent-chat-pane[data-floating]");
          const rail = page.getByRole("navigation", { name: "Workspace navigation" });
          await expect(pane).toHaveAttribute("data-corner", "bottom-right");
          const drag = async (name: string, dx: number, dy: number) => {
            const handle = pane.getByRole("button", { name });
            const box = await handle.boundingBox();
            if (!box) throw new Error("Missing chat handle");
            const x = box.x + box.width / 2,
              y = box.y + box.height / 2;
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + dx, y + dy, { steps: 6 });
            await page.mouse.up();
          };
          await expect(pane.locator(".chat-dock textarea")).toBeVisible();
          const tab = pane.getByRole("button", { name: /need.*your decision/ });
          await tab.click();
          await expect(
            pane.getByRole("region", { name: "Manager decision request" }),
          ).toBeVisible();
          await expect(pane.locator(".chat-dock .decision-card").first()).toBeVisible();
          await expect(pane.locator(".decision-choice")).toHaveCount(2);
          await expect(pane.locator("[data-chat-decisions]")).toHaveJSProperty("scrollTop", 0);
          await tab.click();
          await drag("Resize floating chat", -40, -50);
          await expect(pane).toHaveCSS("width", "384px");
          await expect(pane).toHaveCSS("height", "470px");
          for (const [corner, x, y] of [
            ["top-left", -600, -280],
            ["top-right", 600, 0],
            ["bottom-left", -600, 280],
            ["bottom-right", 600, 0],
          ] as const) {
            await drag("Move agent chat", x, y);
            await expect(pane).toHaveAttribute("data-corner", corner);
            const box = await pane.boundingBox();
            expect(box?.x).toEqual(corner.endsWith("left") ? 80 : 700);
            expect(box?.y).toEqual(
              corner.startsWith("top") ? 16 : corner === "bottom-left" ? 358 : 302,
            );
          }
          for (const name of ["Mail", "Finances", "Calendar", "Tasks"]) {
            await rail.getByRole("link", { name, exact: true }).click();
            await expect(page).toHaveURL(new RegExp(`/${name.toLowerCase()}`));
            await expect(pane).toHaveAttribute("data-corner", "bottom-right");
            await expect(pane).toHaveCSS("height", "470px");
            const composer = pane.locator(".chat-dock .chat-composer");
            await expect(composer.locator("textarea")).toBeVisible();
            await expect(composer.locator('button[type="submit"]')).toBeVisible();
            await expect(tab).toBeVisible();
            const send = await composer.locator('button[type="submit"]').boundingBox();
            expect(send?.x).toBeGreaterThan(1010);
            expect(send?.y).toBeGreaterThan(715);
          }
          await rail.getByRole("link", { name: /Today/ }).click();
          await expect(pane).toHaveCSS("bottom", "16px");
          await page.setViewportSize({ width: 950, height: 456 });
          await expect(pane).toHaveCSS("height", "424px");
          await rail.getByRole("link", { name: "Tasks", exact: true }).click();
          await expect(pane).toHaveCSS("bottom", "72px");
          await page.reload();
          await expect(pane).toHaveCSS("width", "384px");
          await expect(pane).toHaveCSS("bottom", "72px");
          await page.setViewportSize({ width: 950, height: 456 });
          await expect(pane).toHaveCSS("height", "368px");
          await expect(pane.locator(".chat-composer textarea")).toBeInViewport();
          await expect(pane.getByRole("button", { name: "Move agent chat" })).toBeInViewport();
        });

        test("the profile follows the rail and keeps account routes reachable", async ({
          page,
        }) => {
          await page.goto("/tasks");
          const profile = page.getByRole("button", { name: "Account menu" });
          const rail = page.getByRole("navigation", { name: "Workspace navigation" });
          await expect(rail.getByRole("button", { name: "Account menu" })).toBeVisible();
          await expect(rail.getByRole("link", { name: /^(Settings|Messages)$/ })).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Keep window on top" })).toHaveCount(0);
          await profile.click();
          await expect(page.getByRole("menuitem", { name: "Messages", exact: true })).toHaveCount(
            0,
          );
          await expect(page.getByRole("menuitem", { name: "Agent Settings" })).toHaveAttribute(
            "href",
            "/settings?page=connections&subpage=agent-settings",
          );
          await expect(page.getByRole("menuitem", { name: "Profile", exact: true })).toHaveCount(0);
          for (const name of [
            "Agent Chat",
            "Settings",
            "Tasks Settings",
            "Agent Settings",
            "Log out",
          ]) {
            await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
          }
          await page.keyboard.press("Escape");
          await expect(profile).toBeFocused();
          await page.getByRole("separator", { name: "Minimize workspace rail" }).press("Home");
          await expect(
            page.locator(".workspace-app-bar").getByRole("button", { name: "Account menu" }),
          ).toBeVisible();
          await profile.click();
          await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
          await expect(page).toHaveURL(/\/settings/);
          await expect(profile).toBeVisible();
        });

        test("dragging between destinations selects on release and leaves a reachable create button", async ({
          page,
        }) => {
          await page.goto("/tasks");
          const rail = page.getByRole("navigation", { name: "Workspace navigation" });
          const tasks = rail.getByRole("link", { name: "Tasks", exact: true });
          const calendar = rail.getByRole("link", { name: "Calendar", exact: true });
          await tasks.hover();
          await page.mouse.down();
          await calendar.hover();
          await expect(page).toHaveURL(/\/tasks/);
          await page.mouse.up();
          await expect(page).toHaveURL(/\/calendar/);
          const create = page.getByRole("button", { name: "New event", exact: true });
          await expect(create).toBeVisible();
          const bounds = await create.boundingBox();
          expect(bounds?.y).toBeGreaterThan(740);
          expect(bounds?.width).toBe(bounds?.height);
          await create.click();
          await expect(page.getByRole("dialog")).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(create).toBeFocused();
        });

        test("the sidebar can reopen with the rail hidden", async ({ page }) => {
          await page.goto("/tasks");
          await page.getByRole("separator", { name: "Minimize workspace rail" }).press("Home");
          await expect(page.getByRole("button", { name: "Switch workspace" })).toBeFocused();
          await page.getByRole("button", { name: "Collapse sidebar" }).press("Enter");
          const handle = page.getByRole("separator", { name: "Collapse or show sidebar" });
          await expect(handle).toBeFocused();
          await expect(handle).toHaveAttribute("aria-valuetext", "Collapsed");
          await page.keyboard.press("ArrowRight");
          await expect(handle).toHaveAttribute("aria-valuetext", "Expanded");
        });

        test("the narrow reader returns focus and restores the split", async ({ page }) => {
          await page.evaluate(() => localStorage.setItem("agent-chat-hidden", "true"));
          await page.goto("/mail");
          const list = page.getByRole("region", { name: "Conversations" });
          const thread = list.getByRole("button", { name: /Dinner reservation confirmed/ });
          const split = page.getByRole("separator", { name: "Resize conversation list" });
          await expect(thread).toBeVisible();
          await expect(split).toBeVisible();
          await expect(split).toHaveAttribute("aria-valuenow", "34");
          await page.getByRole("button", { name: "Open agent chat" }).click();
          await expect(split).toBeHidden();
          await thread.press("Enter");
          await expect(list).toBeHidden();
          await expect(page.getByRole("button", { name: "Back to conversations" })).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(thread).toBeFocused();
          await page.getByRole("button", { name: "Hide agent chat" }).click();
          await expect(split).toBeVisible();
          await expect(split).toHaveAttribute("aria-valuenow", "34");
        });

        test("a crowded week keeps appointments and search reachable", async ({ page }) => {
          await page.evaluate(() => localStorage.setItem("agent-chat-hidden", "true"));
          await page.goto("/calendar?follow=0&view=week");
          const appointment = page.getByRole("button", { name: /Design critique/ });
          await appointment.scrollIntoViewIfNeeded();
          await appointment.focus();
          await expect(page.getByRole("tooltip")).toContainText("Design critique");
          expect((await appointment.boundingBox())?.width).toBeGreaterThanOrEqual(24);
          await page.keyboard.press("Escape");
          await expect(appointment).toBeFocused();
          await expect(page.getByRole("tooltip")).toBeHidden();
          await page.keyboard.press("Enter");
          await expect(page.getByRole("dialog")).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await expect(appointment).toBeFocused();
          await page.keyboard.press("Tab");
          await expect(page.getByRole("button", { name: /Roadmap check-in/ })).toBeFocused();
          await page.keyboard.press("Meta+f");
          await expect(page.getByRole("combobox", { name: "Search nohmi" })).toBeFocused();
        });
      });
    }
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
    test("retired appearance links open Profile and wallpaper controls remain contained", async ({
      page,
    }) => {
      await logIn(page);
      await page.goto("/settings?page=appearance");
      await expect(page.getByRole("heading", { name: "Profile", level: 1 })).toBeVisible();
      await expect(page.getByRole("radio", { name: "Dark", exact: true })).toHaveCount(0);
      await expectContained(page);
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
