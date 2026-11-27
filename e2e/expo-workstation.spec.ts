import type { TodayDashboard } from "@personal-os/domain";
import { expect, type Page, test } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";

async function login(page: Page, key: "demo-full" | "qa-loaded") {
  const demo = qaFixtureAccounts.find((account) => account.key === key);
  if (!demo) throw new Error(`The ${key} QA fixture is required.`);
  await page.goto("/login", { waitUntil: "domcontentloaded", timeout: 90_000 });
  // A clean Metro cache compiles its initial bundle on this first browser request.
  await expect(page.getByLabel("Email")).toBeVisible({ timeout: 75_000 });
  await page.getByLabel("Email").fill(demo.email);
  await page.getByLabel("Password", { exact: true }).fill(demo.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole("button", { name: "Cards", exact: true })).toBeVisible();
}

async function board(page: Page): Promise<TodayDashboard> {
  const response = await page.request.get("/v1/today/dashboard");
  expect(response.ok()).toBe(true);
  return response.json();
}

test("Expo workstation persists a pinned card and decision across independent sessions", async ({
  page,
  browser,
  viewport,
  isMobile,
}) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const persona = isMobile ? "qa-loaded" : "demo-full";
  await login(page, persona);
  const workspace = page.locator(".expo-workspace-content");
  const second = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    viewport,
    isMobile,
  });
  try {
    const peer = await second.newPage();
    await login(peer, persona);
    if (!isMobile) {
      const draft = "Review my schedule after lunch";
      await page.locator("#agent-chat-pane").getByLabel("Reply to your agent").fill(draft);
      await page.getByRole("link", { name: "Calendar", exact: true }).first().click();
      await page.getByRole("link", { name: "Messages", exact: true }).first().click();
      await expect(workspace.getByLabel("Reply to your agent")).toHaveValue(draft);
      await page.getByRole("link", { name: "Today at a Glance", exact: true }).first().click();
    }
    await workspace.getByRole("button", { name: "Cards", exact: true }).click();
    const menu = workspace.getByLabel("Dashboard cards");
    const weather = menu.getByRole("button", { name: /^Weather / });
    await weather.click();
    // A retry can inherit the saved pin from an interrupted run.
    if ((await board(page)).preferences.weather?.pin !== undefined) {
      await menu.getByRole("button", { name: "Unpin", exact: true }).click();
      await expect(weather).not.toContainText("Pinned");
    }
    await menu.getByRole("button", { name: "Show today" }).click();
    await expect(weather).toContainText("Shown today");
    await menu.getByRole("button", { name: "Pin here" }).click();
    await expect(weather).toContainText("Pinned");
    const slot = (await board(page)).slots.indexOf("weather");
    expect(slot).toBeGreaterThanOrEqual(0);
    await peer.reload();
    await expect(
      peer.locator(".expo-workspace-content").getByRole("heading", { name: "Weather" }),
    ).toBeVisible();
    expect((await board(peer)).preferences.weather?.pin).toBe(slot);
    await workspace.getByRole("button", { name: "Close cards" }).click();
    const taskSection = workspace
      .getByRole("heading", { name: "Tasks & reminders" })
      .locator("../..");
    await taskSection.getByRole("button").first().click();
    await expect(page).toHaveURL(/\/task-editor\?/);
    await expect(workspace.getByLabel("Title", { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.goBack();
    await expect(workspace.getByRole("heading", { name: "Weather" })).toBeVisible();

    if (!isMobile) {
      const money = workspace.getByRole("heading", { name: "Money", exact: true }).locator("../..");
      await money.getByRole("button", { name: /transactions need your input/i }).click();
      await expect(page).toHaveURL(/\/finances\/assistant\?view=For/);
      await expect(workspace.getByText("Needs your input", { exact: true })).toBeVisible();
      await page.goBack();
      await expect(workspace.getByRole("heading", { name: "Weather" })).toBeVisible();
      await page.goto("/finances/accounts");
      await workspace.getByRole("link", { name: "Detailed view" }).click();
      await expect(page).toHaveURL(/\/finances\/accounts\?layout=expanded$/);
      await expect(workspace).toHaveCount(0);
      await expect(page.getByRole("columnheader", { name: /balance/i }).first()).toBeVisible();
      await page.goBack();
      await expect(workspace.getByRole("link", { name: "Detailed view" })).toBeVisible();
    }
    // Both personas own an independent proposed Mail rule. Finance review eligibility varies
    // with the demo clock, so use the seeded rule for this persistence check.
    await page.goto("/mail/decisions");
    const defer = workspace.getByRole("button", { name: "Remind me tomorrow" });
    await expect(defer.first()).toBeVisible();
    const [saved] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/v1/decisions/deferred") &&
          response.request().method() === "PUT",
      ),
      defer.first().click(),
    ]);
    expect(saved.ok()).toBe(true);
    const { workspace: source, id, revision } = saved.request().postDataJSON();
    const receipts = await peer.request.get("/v1/decisions/deferred");
    expect(receipts.ok()).toBe(true);
    expect((await receipts.json()).deferred).toContainEqual(
      expect.objectContaining({ workspace: source, id, revision }),
    );
  } finally {
    await second.close();
  }
});

test("Expo Mail reads a deep-linked conversation and saves a reply for review", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await login(page, "demo-full");
  const summaries = await page.request.get("/v1/mail/thread-summaries?mailboxRole=inbox&limit=1");
  expect(summaries.ok()).toBe(true);
  const thread = (await summaries.json()).threads[0];
  expect(thread).toBeDefined();
  const workspace = page.locator(".expo-workspace-content");
  // Open actions before message details arrive, as when a conversation is opened on a slow connection.
  let releaseMessages = () => {};
  const ready = new Promise<void>((resolve) => {
    releaseMessages = resolve;
  });
  await page.route(`**/v1/mail/threads/${thread.id}/messages`, async (route) => {
    await ready;
    await route.continue();
  });
  try {
    await page.goto(`/mail?thread=${thread.id}`, { waitUntil: "domcontentloaded" });
    await workspace.getByRole("button", { name: "Conversation actions" }).click();
    await expect(page.getByRole("button", { name: "Reply", exact: true })).toHaveCount(0);
  } finally {
    releaseMessages();
  }
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  const subject = `Workstation reply · ${test.info().project.name}`;
  await page.getByRole("textbox", { name: "Subject", exact: true }).fill(subject);
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Saved for review in the local Mail workspace.");
  const [confirmed] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith("/v1/mail/drafts") && r.request().method() === "POST",
    ),
    page.getByRole("button", { name: "Save draft", exact: true }).click(),
  ]);
  expect(confirmed.status()).toBe(201);
  const { draft } = await confirmed.json();
  try {
    expect(draft).toMatchObject({ subject, threadId: thread.id, sendStatus: "draft" });
    await page.goto("/mail?view=drafts");
    await expect(workspace.getByRole("button", { name: new RegExp(subject, "i") })).toBeVisible();
  } finally {
    expect((await page.request.delete(`/v1/mail/drafts/${draft.id}`)).ok()).toBe(true);
  }
});
