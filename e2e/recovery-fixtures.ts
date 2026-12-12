import { type APIRequestContext, test as base, expect, type Page, request } from "@playwright/test";
import { fixtureWeather } from "./weather-fixtures.js";

type Cleanup = (restore: () => Promise<void>) => void;

/** Fixture teardown has its own budget even when the test body times out. */
export const test = base.extend<{ cleanup: Cleanup }>({
  page: async ({ page }, use) => {
    await fixtureWeather(page);
    await use(page);
  },
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructured fixture dependencies; this fixture has none.
  cleanup: async ({}, use) => {
    const restores: Array<() => Promise<void>> = [];
    await use((restore) => restores.push(restore));
    const failures: unknown[] = [];
    for (const restore of restores.reverse()) {
      try {
        await restore();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length) throw new AggregateError(failures, "Browser fixture restoration failed");
  },
});

/** Find a template ritual's definition ID; definitions are addressed by UUID, not template. */
export async function ritualIdForTemplate(
  context: Pick<APIRequestContext, "get">,
  template: "morning" | "evening",
): Promise<string | null> {
  const response = await context.get("/v1/rituals");
  expect(response.ok()).toBe(true);
  const { rituals } = (await response.json()) as {
    rituals: { id: string; template: string | null }[];
  };
  return rituals.find((ritual) => ritual.template === template)?.id ?? null;
}

/** Delete a template ritual's definition and history, if it exists. */
export async function deleteTemplateRitualData(
  context: Pick<APIRequestContext, "get" | "delete">,
  template: "morning" | "evening",
) {
  const id = await ritualIdForTemplate(context, template);
  if (!id) return;
  const removed = await context.delete(`/v1/rituals/${id}/data`);
  expect([204, 404]).toContain(removed.status());
}

/** Capture authentication before mutation; cleanup must not depend on a live page. */
export async function cleanupRitual(page: Page, cleanup: Cleanup, template: "morning" | "evening") {
  const context = await request.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: await page.context().storageState(),
  });
  cleanup(async () => {
    try {
      // The definition may be created during the test, so resolve its ID at cleanup time.
      const id = await ritualIdForTemplate(context, template);
      if (!id) return;
      try {
        const response = await context.get("/v1/rituals/current");
        expect(response.ok()).toBe(true);
        const current = (await response.json()).current;
        if (current?.ritualId === id) {
          for (const reminderId of current.optionalFollowUp?.reminderIds ?? []) {
            const removed = await context.delete(`/v1/reminders/${reminderId}`);
            expect([204, 404]).toContain(removed.status());
          }
        }
      } finally {
        const removed = await context.delete(`/v1/rituals/${id}/data`);
        expect([204, 404]).toContain(removed.status());
      }
    } finally {
      await context.dispose();
    }
  });
}
