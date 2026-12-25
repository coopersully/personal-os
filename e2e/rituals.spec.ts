import { expect, type Page } from "@playwright/test";
import { cleanupRitual, deleteTemplateRitualData, test } from "./recovery-fixtures.js";
import { signInAs } from "./session.js";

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

/** One morning ritual that is already due, on an account with no ritual history. */
async function dueRitual(page: Page) {
  for (const template of ["morning", "evening"] as const)
    await deleteTemplateRitualData(page.request, template);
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
}

test("a due ritual waits on Today, survives Close and reload, and saves real answers", async ({
  page,
  cleanup,
}) => {
  await signInAs(page, "demo-full");
  await cleanupRitual(page, cleanup, "morning");
  await dueRitual(page);
  const current = async () =>
    (await (await page.request.get("/v1/rituals/current")).json()).current as {
      status: string;
      responses: { stepId: string; value: unknown }[];
    };
  const card = page.getByRole("button", { name: /^Browser morning\. 2 left, any order/ });
  const ritual = page.getByRole("dialog");
  const step = (name: string) => ritual.getByRole("checkbox", { name });
  await page.reload();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(ritual).toHaveCount(0);
  await card.click();
  await expect(step("Drink browser water")).toBeVisible();
  await ritual.getByRole("button", { name: "Close", exact: true }).click();
  await expect(ritual).toHaveCount(0);
  // Closing answers nothing: the ritual is still waiting after a reload.
  await page.reload();
  await expect(card).toBeVisible({ timeout: 30_000 });
  expect((await current()).status).toBe("pending");
  await card.click();
  // Steps go in any order, and the last tick finishes the ritual.
  await step("Browser optional stretch").click();
  await expect(ritual.getByRole("heading", { name: /^One left/ })).toBeVisible();
  expect((await current()).status).toBe("pending");
  await step("Drink browser water").click();
  await expect.poll(async () => (await current()).status).toBe("completed");
  expect((await current()).responses).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ stepId: "water", value: true }),
      expect.objectContaining({ stepId: "stretch", value: true }),
    ]),
  );
  await page.reload();
  await expect(page.getByRole("button", { name: /^Open Mail$/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /^Browser morning\./ })).toHaveCount(0);
});
