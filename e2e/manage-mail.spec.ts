import { createApiClient } from "@personal-os/api-client";
import { test as base, expect } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import { apiPort } from "./renderer.js";
import { fixtureWeather } from "./weather-fixtures.js";

const test = base.extend<{
  mail: { api: ReturnType<typeof createApiClient>; account: (typeof qaFixtureAccounts)[number] };
}>({
  mail: async ({ isMobile }, use) => {
    const account = qaFixtureAccounts.find((a) => a.key === (isMobile ? "qa-loaded" : "demo-full"));
    if (!account) throw new Error("Missing Mail fixture");
    const baseUrl = `http://127.0.0.1:${apiPort}`;
    const api = createApiClient({ baseUrl });
    await api.login({ email: account.email, password: account.password });
    const token = await api.createAccessToken({
      name: "Browser Mail host",
      scopes: ["mail:read", "mail:write"],
    });
    try {
      const agent = createApiClient({ baseUrl, token: token.token });
      const { schedule } = await agent.registerManagedMailHost({
        hostSurface: "claude_code_routine",
        hostAutomationId: crypto.randomUUID(),
        trigger: { type: "scheduled", timeZone: "UTC", localTimes: ["12:00"] },
      });
      try {
        await use({ api, account });
      } finally {
        await api.cancelManagedMailHost(schedule.id, schedule.version);
      }
    } finally {
      await api.deleteAccessToken(token.id);
    }
  },
});

test.beforeEach(async ({ page }) => {
  await fixtureWeather(page);
});

test("configure Manage Mail, fill a proposed reply, and keep it for tomorrow", async ({
  page,
  mail: { api, account },
}) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("region", { name: "Today briefing" })).toBeVisible();
  await page.goto("/mail?managed=setup");
  const interrupt = page.getByLabel("How often should I interrupt you?");
  await expect(interrupt).toHaveValue("when_it_cant_wait");
  await interrupt.selectOption("as_it_happens");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect
    .poll(async () => (await api.getManagedMailState()).profile.interrupt)
    .toBe("as_it_happens");

  const [thread] = await api.listMailThreads();
  if (!thread) throw new Error("Fixture inbox is empty");
  const source = (await api.listMailMessages(thread.id)).at(-1);
  if (!source) throw new Error("Fixture thread has no message");
  const decision = await api.putManagedMailDecision(thread.id, {
    sourceMessageId: source.id,
    sourceThreadRevision: thread.updatedAt,
    expectedVersion: (await api.getManagedMailDecision(thread.id))?.version ?? 0,
    title: "Offer a time to meet",
    summary: "The sender is waiting for a reply.",
    evidence: "An availability request is pending.",
    category: "reply",
    candidates: [
      {
        id: "offer",
        label: "Offer a day",
        segments: [
          { kind: "text", value: "I can meet on " },
          { kind: "date", value: "", label: "Meeting day" },
        ],
      },
    ],
  });
  await page.goto(
    `/mail?managed=decisions&decision=mail-decision:${thread.id}@${decision.version}`,
  );
  await expect(page.getByRole("button", { name: "Send reply", exact: true })).toBeDisabled();
  await page.getByLabel("Meeting day").fill("2026-12-11");
  await expect(page.getByRole("button", { name: "Send reply", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await expect
    .poll(async () => (await api.getManagedMailDecision(thread.id))?.state)
    .toBe("snoozed");
  const saved = await api.getManagedMailDecision(thread.id);
  expect(saved?.candidates[0]?.segments[1]?.value).toBe("2026-12-11");
});

test("Expo Mail opens the managed list and reviews an exact candidate in Decisions", async ({
  page,
  mail: { api, account },
}) => {
  test.skip(process.env.PERSONAL_OS_E2E_RENDERER !== "expo", "Runs against Expo routes.");
  await api.updateManagedMailProfile({ setupComplete: true });
  const list = await api.createManagedMailList({
    title: "Review travel changes",
    description: "Updates for the upcoming trip",
  });
  const threads = await api.listMailThreads();
  const thread = threads.find(
    (t) => t.subject !== "Board packet for Friday" && t.id !== threads[0]?.id,
  );
  if (!thread) throw new Error("Missing second fixture conversation");
  const source = (await api.listMailMessages(thread.id)).at(-1);
  if (!source) throw new Error("Missing latest source");
  await api.addManagedMailListMessage(list.id, source.id);
  await api.putManagedMailDecision(thread.id, {
    expectedVersion: (await api.getManagedMailDecision(thread.id))?.version ?? 0,
    sourceMessageId: source.id,
    sourceThreadRevision: thread.updatedAt,
    title: "Confirm travel change",
    summary: "A decision is needed",
    evidence: "A reply is due",
    category: "reply",
    candidates: [
      { id: "accept", label: "Confirm", segments: [{ kind: "text", value: "That works for me." }] },
    ],
  });
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((url) => !url.pathname.includes("login"));
  await page.goto(`/mail/managed?list=${list.id}`);
  await expect(page.getByRole("heading", { name: list.title })).toBeVisible();
  await expect
    .poll(async () => (await api.getManagedMailState()).lists.find((l) => l.id === list.id)?.read)
    .toBe(true);
  await page.goto("/mail/decisions");
  await expect(
    page.locator("#main-content").getByRole("heading", { name: "Confirm travel change" }),
  ).toBeVisible();
  await page
    .locator("#main-content")
    .getByRole("button", { name: "Tomorrow", exact: true })
    .first()
    .click();
  await expect
    .poll(async () => (await api.getManagedMailDecision(thread.id))?.state)
    .toBe("snoozed");
});
