import { expect } from "@playwright/test";
import { applyProductionStyles } from "./production-styles.js";
import { cleanupRitual, deleteTemplateRitualData, test } from "./recovery-fixtures.js";
import { selectSetting, setSettingTime } from "./settings-controls.js";

test("settings support field search, ritual history, and resumable setup replay", async ({
  page,
  cleanup,
}) => {
  // This compound acceptance flow performs nine hard loads/reloads; CI traces
  // spend about31s on those alone. Keep individual assertions at10s.
  test.setTimeout(90_000);
  await page.goto("/login");
  await page.getByLabel("Email").fill("demo+full@nohmi.test");
  await page.getByLabel("Password", { exact: true }).fill("#%YxqD2Kz%8S#3");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("region", { name: "Today briefing" })).toBeVisible();
  await cleanupRitual(page, cleanup, "morning");
  await page.goto("/settings?page=rituals");
  await expect(page.getByRole("heading", { name: "Rituals", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Top navigation" })).toHaveCount(1);
  const search = page.getByRole("searchbox", { name: "Search settings", exact: true });
  await search.fill("time zone");
  const results = page.getByRole("navigation", { name: "Settings search results" });
  await expect(results.getByRole("link", { name: /^Time zone Profile/ })).toBeVisible();
  await expect(results.getByRole("link", { name: /Appearance/ })).toHaveCount(0);
  // Exercise real result focus in both themes; a text-only unit test cannot catch
  // foreground/background collisions from the shared CSS cascade.
  for (const theme of ["light", "dark"]) {
    await page.evaluate(
      (mode) => document.documentElement.classList.toggle("dark", mode === "dark"),
      theme,
    );
    const result = results.getByRole("link").first();
    await search.focus();
    await search.press("ArrowDown");
    await expect(result).toBeFocused();
    await result.press("Tab");
    await expect(results.getByRole("link").nth(1)).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(result).toBeFocused();
    const colors = await result.evaluate((element) => {
      const style = getComputedStyle(element);
      const probe = document.createElement("span");
      document.body.append(probe);
      const token = (name: string) => {
        probe.style.backgroundColor = `var(--${name})`;
        return getComputedStyle(probe).backgroundColor;
      };
      const values = {
        foreground: style.color,
        selected: style.backgroundColor,
        canvas: token("background"),
        card: token("card"),
        overlay: token("popover"),
        sidebar: token("sidebar"),
        muted: getComputedStyle(element.querySelector(".text-muted-foreground") ?? element).color,
      };
      probe.remove();
      return values;
    });
    const contrast = (a: string, b: string) => {
      const luminance = (color: string) => {
        const channels = (color.match(/[\d.]+/g) ?? [])
          .slice(0, 3)
          .map(Number)
          .map((n) => n / 255)
          .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
        return (
          (channels[0] ?? 0) * 0.2126 + (channels[1] ?? 0) * 0.7152 + (channels[2] ?? 0) * 0.0722
        );
      };
      const values = [luminance(a), luminance(b)].sort((a, b) => b - a);
      return ((values[0] ?? 0) + 0.05) / ((values[1] ?? 0) + 0.05);
    };
    expect(contrast(colors.foreground, colors.selected)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.muted, colors.selected)).toBeGreaterThanOrEqual(4.5);
    // Card and canvas follow the iPhone grouped-surface pair (about 1.10:1), which wins on conflict.
    expect(contrast(colors.card, colors.canvas)).toBeGreaterThanOrEqual(1.1);
    for (const behind of [colors.card, colors.canvas, colors.sidebar]) {
      expect(contrast(colors.overlay, behind)).toBeGreaterThanOrEqual(1.1);
    }
    const shape = await search.evaluate((element) => {
      const input = element.closest('[data-slot="input-group"]') ?? element;
      const panel = document.querySelector(
        '[data-slot="popover-content"][aria-label="Settings search"]',
      );
      if (!panel) throw new Error("Missing settings search results popover");
      const panelBounds = panel.getBoundingClientRect();
      return {
        control: parseFloat(getComputedStyle(input).borderTopLeftRadius),
        panel: parseFloat(getComputedStyle(panel).borderTopLeftRadius),
        height: input.getBoundingClientRect().height,
        panelLeft: panelBounds.left,
        panelRight: panelBounds.right,
        viewport: window.innerWidth,
      };
    });
    expect(shape.control).toBeGreaterThanOrEqual(shape.height / 2 - 1);
    expect(shape.panel).toBeGreaterThan(0);
    expect(shape.panel).toBeLessThan(shape.control);
    expect(shape.panelLeft).toBeGreaterThanOrEqual(0);
    expect(shape.panelRight).toBeLessThanOrEqual(shape.viewport);
    await search.focus();
  }
  await page.evaluate(() => document.documentElement.classList.remove("dark"));

  await results.getByRole("link", { name: /^Time zone Profile/ }).click();
  await expect(page.locator("#profile-timezone")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Daily Defaults" })).toBeVisible();
  await search.fill("rituals");
  await page
    .getByRole("navigation", { name: "Settings search results" })
    .getByRole("link", { name: /^Rituals Shape/ })
    .click();
  const morning = page.getByRole("region", { name: "Morning Ritual", exact: true });
  const evening = page.getByRole("region", { name: "Evening Ritual", exact: true });
  await expect(morning.getByRole("combobox", { name: "Available from" })).toHaveValue("6:00 AM");
  await expect(evening.getByRole("combobox", { name: "Available from" })).toHaveValue("9:00 PM");
  await morning.getByRole("link", { name: "Steps" }).click();
  await page.getByRole("button", { name: "Edit step 1" }).click();
  await page.getByLabel("Prompt", { exact: true }).fill("Morning water");
  await page.getByRole("switch", { name: "Required", exact: true }).uncheck();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Edit step 2" }).click();
  await page.getByRole("switch", { name: "Required", exact: true }).uncheck();
  await selectSetting(page, "Include on", "Weekdays");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/v1/rituals")).json()).rituals.find(
          (r: { template: string | null }) => r.template === "morning",
        )?.steps,
    )
    .toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Morning water", optional: true }),
        expect.objectContaining({ optional: true, days: [1, 2, 3, 4, 5] }),
      ]),
    );
  await page.goto("/settings?page=rituals");
  const saved = page.waitForResponse(
    (r) =>
      // Definitions are saved by UUID, not by template.
      /\/v1\/rituals\/[0-9a-f-]{36}$/.test(r.url()) &&
      r.request().method() === "PUT" &&
      r.request().postDataJSON().enabled === true,
  );
  await morning.getByRole("switch", { name: "Enable morning ritual" }).check();
  expect((await saved).ok()).toBe(true);
  const liveState = await (await page.request.get("/v1/rituals/current")).json();
  if (
    liveState.current?.status === "pending" &&
    Date.parse(liveState.current.dueAt) <= Date.parse(liveState.serverNow)
  ) {
    const live = page.getByRole("dialog", { name: "Morning ritual", exact: true });
    await expect(live).toBeVisible({ timeout: 15000 });
    await live.getByRole("button", { name: "Done", exact: true }).click();
    await live.getByRole("button", { name: "Done", exact: true }).click();
    await expect(live).toHaveCount(0);
  }
  await setSettingTime(page, "Morning reminder time", "1:30 PM");
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/v1/rituals")).json()).rituals.find(
          (ritual: { template: string | null }) => ritual.template === "morning",
        ).reminderTime,
    )
    .toBe("13:30");
  await page.reload();
  const definitions = await (await page.request.get("/v1/rituals")).json();
  expect(
    definitions.rituals.find((r: { template: string | null }) => r.template === "morning").steps,
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ label: "Morning water", optional: true }),
      expect.objectContaining({ optional: true, days: [1, 2, 3, 4, 5] }),
    ]),
  );
  await expect(morning.getByRole("switch", { name: "Enable morning ritual" })).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Morning reminder time" })).toHaveValue(
    "1:30 PM",
  );
  await page.getByRole("button", { name: "Preview Morning Ritual" }).click();
  const preview = page.getByRole("dialog", { name: "Ritual preview" });
  await expect(preview.getByRole("button", { name: "Close Preview" })).toBeEnabled();
  await expect(preview.getByRole("button", { name: "Done", exact: true })).toHaveCount(0);
  const questions = preview.getByRole("region", { name: "Ritual questions" });
  await expect(questions).toBeVisible();
  await expect
    .poll(() =>
      questions.evaluate(
        (element) =>
          getComputedStyle(element).opacity === "1" &&
          element
            .getAnimations()
            .every((animation) => !animation.pending && animation.playState !== "running"),
      ),
    )
    .toBe(true);
  await expect.poll(() => preview.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  for (const control of [questions, preview.getByRole("button", { name: "Close Preview" })]) {
    const bounds = await control.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
  }
  await preview.getByRole("button", { name: "Close Preview" }).click();
  await expect(preview).toHaveCount(0);
  await page.getByRole("link", { name: "Ritual History", exact: true }).click();
  await expect(page.getByRole("region", { name: "Ritual history" })).toBeVisible();
  expect(await page.locator("html").evaluate((e) => e.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.goto("/settings?page=rituals");
  await page.getByRole("button", { name: "Delete Data", exact: true }).first().click();
  const deleted = page.waitForResponse(
    (response) =>
      /\/v1\/rituals\/[0-9a-f-]{36}\/data$/.test(response.url()) &&
      response.request().method() === "DELETE",
  );
  await page.getByRole("button", { name: "Delete permanently" }).click();
  expect((await deleted).ok()).toBe(true);
  await page.reload();
  await expect(morning.getByRole("switch", { name: "Enable morning ritual" })).not.toBeChecked();
  await page.goto("/settings?page=profile&subpage=setup");
  await expect(page.getByRole("heading", { name: "Setup", level: 1 })).toBeVisible();
  const setupSaved = page.waitForResponse(
    (response) => response.url().endsWith("/v1/setup") && response.request().method() === "PATCH",
  );
  await page.getByRole("switch", { name: "Tasks", exact: true }).click();
  expect((await setupSaved).ok()).toBe(true);
  await page.getByRole("link", { name: "View setup experience" }).click();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: /What should nohmi help with/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /What should nohmi help with/ })).toBeVisible();
  await page.getByRole("button", { name: "exit setup" }).click();
  await expect(page.getByRole("heading", { name: "Setup", level: 1 })).toBeVisible();
  await page.goto("/today");
  await expect(page.getByRole("region", { name: "Today briefing" })).toBeVisible();
});

test("the desktop ritual rests as a card and skips with one tap", async ({ page }) => {
  await page.addInitScript(() => {
    const state = {
      definitions: [],
      serverNow: new Date().toISOString(),
      streakCount: 1,
      syncStatus: "saved",
      current: {
        id: "hold-test",
        revision: 1,
        status: "pending",
        responses: [],
        actions: [],
        definition: {
          owner: "today",
          template: "morning",
          time: "06:00",
          title: "Good morning",
          steps: [{ id: "brush", label: "Brush teeth", kind: "checkbox" }],
        },
      },
    };
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        invoke: async (
          command: string,
          args?: { body?: { kind?: string }; expanded?: boolean },
        ) => {
          if (command === "ritual_state") return structuredClone(state);
          if (command === "ritual_set_expanded")
            localStorage.setItem("ritual-test-expanded", String(args?.expanded));
          if (command === "ritual_mutate" && args?.body?.kind === "skip") {
            state.current.status = "skipped";
            localStorage.setItem("ritual-test-skipped", "true");
            return { outcome: "applied", state: structuredClone(state) };
          }
          return null;
        },
      },
    });
  });
  await page.goto("/#ritual");
  // A due ritual rests as a card and never opens by itself.
  const card = page.getByRole("button", { name: "Open Good morning" });
  await expect(card).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Brush teeth" })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("ritual-test-expanded"))).toBeNull();
  await card.click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("ritual-test-expanded")))
    .toBe("true");
  await expect(page.getByRole("button", { name: "Snooze" })).toHaveCount(0);
  // The streak stays as a quiet number; the seven-day strip is gone.
  await expect(page.getByRole("button", { name: "1-day Good morning streak" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Past 7 ritual days" })).toHaveCount(0);
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 844 });
  expect(
    await page
      .getByRole("region", { name: "Ritual progress" })
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("ritual-progress.png"),
    animations: "disabled",
  });
  if (viewport) await page.setViewportSize(viewport);
  // Skip is one tap: no dialog, no hold.
  await page.getByRole("button", { name: /^Skip$/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Hold to skip/ })).toHaveCount(0);
  await expect(page.getByText("You’re up to date.")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("ritual-test-skipped"))).toBe("true");
  // Sonner confirms the skip with a ten-second Undo.
  await expect(page.getByText("Skipped Good morning")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
});

test("a due ritual is a card at the top of Today that opens in place and saves real answers", async ({
  page,
  cleanup,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("demo+full@nohmi.test");
  await page.getByLabel("Password", { exact: true }).fill("#%YxqD2Kz%8S#3");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/today/);
  await cleanupRitual(page, cleanup, "morning");
  await cleanupRitual(page, cleanup, "evening");
  await deleteTemplateRitualData(page.request, "morning");
  await deleteTemplateRitualData(page.request, "evening");
  {
    const saved = await page.request.put(`/v1/rituals/${crypto.randomUUID()}`, {
      data: {
        requestId: crypto.randomUUID(),
        deviceId: "browser-acceptance",
        expectedRevision: 0,
        owner: "today",
        template: "morning",
        title: "Browser morning",
        enabled: true,
        time: "00:00",
        timeZone: (await (await page.request.get("/v1/me")).json()).user.planningTimezone,
        steps: [
          { id: "water", label: "Drink browser water", kind: "checkbox" },
          { id: "stretch", label: "Browser optional stretch", kind: "checkbox", optional: true },
        ],
      },
    });
    expect(saved.ok()).toBe(true);
    // Nothing floats on the web: other pages show no ritual at all.
    await page.goto("/settings?page=rituals");
    await expect(page.getByRole("heading", { name: "Rituals", exact: true })).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.getByRole("button", { name: "Start Browser morning" })).toHaveCount(0);
    await page.goto("/today");
    const ritual = page.getByRole("region", { name: "Browser morning", exact: true });
    const card = page.getByRole("button", { name: "Start Browser morning" });
    await expect(card).toBeVisible({ timeout: 15000 });
    await applyProductionStyles(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(ritual.getByRole("heading", { name: "Browser morning" })).toBeVisible();
    await expect(ritual.getByText("Ritual · Today")).toBeVisible();
    await expect(ritual.getByText(/2 steps · about two minutes/)).toBeVisible();
    // The card sits in the page flow, above everything else on Today.
    expect(await ritual.evaluate((element) => getComputedStyle(element).position)).toBe("static");
    const cardTop = (await ritual.boundingBox())!.y;
    const briefingTop = (await page.getByRole("region", { name: "Today briefing" }).boundingBox())!
      .y;
    expect(cardTop).toBeLessThan(briefingTop);
    await page.screenshot({
      path: test.info().outputPath("today-ritual-card.png"),
      animations: "disabled",
    });
    await card.click();
    // Opening shows the steps in place: no dialog, no full-viewport surface.
    await expect(ritual.getByRole("checkbox", { name: "Drink browser water" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const viewport = page.viewportSize()!;
    expect((await ritual.boundingBox())!.width).toBeLessThan(viewport.width);
    await expect(
      ritual.getByRole("button", { name: "0-day Browser morning streak" }),
    ).toBeVisible();
    await expect(ritual.getByRole("region", { name: "Past 7 ritual days" })).toHaveCount(0);
    await expect(ritual.getByRole("button", { name: "Snooze" })).toHaveCount(0);
    await ritual.getByRole("button", { name: "Close" }).click();
    await expect(ritual.getByRole("checkbox", { name: "Drink browser water" })).toHaveCount(0);
    await expect(card).toBeFocused();
    await card.click();
    await page.screenshot({
      path: test.info().outputPath("today-ritual-open.png"),
      animations: "disabled",
    });
    await ritual.getByRole("checkbox", { name: "Drink browser water" }).click();
    await expect(ritual.getByRole("checkbox", { name: "Drink browser water" })).toBeChecked();
    await expect(ritual.getByLabel("Reminder time")).toHaveCount(0);
    await ritual.getByRole("button", { name: "Done" }).click();
    await expect(ritual.getByRole("region", { name: "Ritual progress" })).toHaveCount(0);
    await ritual.getByRole("checkbox", { name: "Remind me about these later" }).check();
    await ritual.getByLabel("Reminder time").fill("23:59");
    await ritual.getByRole("button", { name: "Done" }).click();
    await expect(ritual).toHaveCount(0);
    await expect(page).toHaveURL(/\/today/);
    const current = await (await page.request.get("/v1/rituals/current")).json();
    expect(current.current.status).toBe("completed");
    expect(
      current.current.responses.some(
        (answer: { stepId: string; value: unknown }) =>
          answer.stepId === "water" && answer.value === true,
      ),
    ).toBe(true);
    expect(current.current.optionalFollowUp.reminderIds).toHaveLength(1);
    await page.reload();
    await expect(page.getByRole("region", { name: "Today briefing" })).toBeVisible();
    await expect(ritual).toHaveCount(0);
  }
});

test("a closed Today ritual survives reload, another client can settle it, and skip is one tap", async ({
  page,
  cleanup,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("demo+full@nohmi.test");
  await page.getByLabel("Password", { exact: true }).fill("#%YxqD2Kz%8S#3");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/today/);
  await cleanupRitual(page, cleanup, "morning");
  await cleanupRitual(page, cleanup, "evening");
  await deleteTemplateRitualData(page.request, "morning");
  await deleteTemplateRitualData(page.request, "evening");
  await page.reload();
  await expect(page.getByRole("region", { name: "Today briefing" })).toBeVisible();
  {
    const saved = await page.request.put(`/v1/rituals/${crypto.randomUUID()}`, {
      data: {
        requestId: crypto.randomUUID(),
        deviceId: "browser-acceptance",
        expectedRevision: 0,
        owner: "today",
        template: "evening",
        title: "Browser evening",
        enabled: true,
        time: "00:01",
        timeZone: (await (await page.request.get("/v1/me")).json()).user.planningTimezone,
        steps: [{ id: "reflect", label: "Evening reflection", kind: "checkbox", optional: true }],
      },
    });
    expect(saved.ok()).toBe(true);
    const ritual = page.getByRole("region", { name: "Browser evening", exact: true });
    const card = page.getByRole("button", { name: "Start Browser evening" });
    await expect(card).toBeVisible({ timeout: 15000 });
    await applyProductionStyles(page);
    for (const size of [
      { width: 1440, height: 1000 },
      { width: 320, height: 568 },
    ]) {
      await page.setViewportSize(size);
      await card.scrollIntoViewIfNeeded();
      await expect(card).toBeInViewport({ ratio: 1 });
      await card.click();
      for (const name of ["Close", "Skip"]) {
        const control = ritual.getByRole("button", { name, exact: true });
        await control.scrollIntoViewIfNeeded();
        await control.click({ trial: true });
      }
      await ritual.getByRole("button", { name: "Close", exact: true }).click();
      await expect(ritual.getByRole("checkbox")).toHaveCount(0);
    }
    // Closing is local presentation: the occurrence stays pending.
    await page.reload();
    await expect(page.getByRole("region", { name: "Today briefing" })).toBeVisible();
    await expect(card).toBeVisible({ timeout: 15000 });
    const current = await (await page.request.get("/v1/rituals/current")).json();
    expect(current.current.status).toBe("pending");
    const complete = await page.request.post(
      `/v1/rituals/occurrences/${current.current.id}/actions`,
      {
        data: {
          requestId: crypto.randomUUID(),
          deviceId: "other-client",
          expectedRevision: current.current.revision,
          observedAt: new Date().toISOString(),
          kind: "complete",
        },
      },
    );
    expect(complete.ok()).toBe(true);
    expect((await complete.json()).state.current.status).toBe("completed");
    await page.reload();
    await expect(page.getByRole("region", { name: "Today briefing" })).toBeVisible();
    await expect(ritual).toHaveCount(0);
    // A fresh occurrence is skipped with one tap from the card, with no dialog.
    await deleteTemplateRitualData(page.request, "evening");
    const again = await page.request.put(`/v1/rituals/${crypto.randomUUID()}`, {
      data: {
        requestId: crypto.randomUUID(),
        deviceId: "browser-acceptance",
        expectedRevision: 0,
        owner: "today",
        template: "evening",
        title: "Browser evening",
        enabled: true,
        time: "00:01",
        timeZone: (await (await page.request.get("/v1/me")).json()).user.planningTimezone,
        steps: [{ id: "reflect", label: "Evening reflection", kind: "checkbox", optional: true }],
      },
    });
    expect(again.ok()).toBe(true);
    await page.reload();
    await expect(card).toBeVisible({ timeout: 15000 });
    await ritual.getByRole("button", { name: /^Skip$/ }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Skipped Browser evening")).toBeVisible();
    await expect(ritual).toHaveCount(0);
    expect((await (await page.request.get("/v1/rituals/current")).json()).current.status).toBe(
      "skipped",
    );
    // Sonner's ten-second Undo reopens the skipped ritual in place.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByText("Browser evening is open again")).toBeVisible();
    await expect(card).toBeVisible();
    expect((await (await page.request.get("/v1/rituals/current")).json()).current.status).toBe(
      "pending",
    );
  }
});
