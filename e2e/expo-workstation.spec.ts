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
  // Today opens on the briefing's one-line verdict, read from the shared glance.
  await expect(
    page.locator(".expo-workspace-content").getByRole("heading", {
      name: /things? needs? you|quick decisions?|You’re clear|Nothing needs you so far|Nothing left for today|Set up a workspace|can't see your workspaces/,
    }),
  ).toBeVisible({ timeout: 30_000 });
}

test("Expo Finances keeps a single page title and usable controls at phone and desktop widths", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(30_000);
  await login(page, "demo-full");
  const workspace = page.locator(".expo-workspace-content");
  // Opened directly, the overview gets past the Finance setup check to its own content.
  await page.goto("/finances");
  await expect(workspace.getByText("Spent this month", { exact: true })).toBeVisible();
  await page.goto("/finances/accounts");
  const bar = page.getByRole("navigation", { name: "Top navigation" });
  const detailed = bar.getByRole("link", { name: "Detailed view" });
  await expect(detailed).toBeVisible({ timeout: 30_000 });
  await expect(bar.locator(".workspace-app-bar__title")).toHaveText("Accounts");
  await expect(workspace.getByRole("heading", { name: "Accounts" })).toHaveCount(0);
  await expect(workspace.getByText("Cash", { exact: true }).first()).toBeVisible();
  const header = await bar.boundingBox();
  const firstTab = await workspace.getByText("Cash", { exact: true }).first().boundingBox();
  if (!firstTab || !header) throw new Error("Missing Finance header or tabs");
  // The toolbar places search below the desktop title and above the phone title.
  // The first row should clear the toolbar, without a second heading or action row.
  const gap = firstTab.y - (header.y + header.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(44);
  if (isMobile) {
    await page.setViewportSize({ width: 320, height: 740 });
    await expect(workspace.getByText("Emergency savings", { exact: true })).toBeVisible();
  }
  await detailed.click();
  await expect(page).toHaveURL(/\/finances\/accounts\?layout=expanded$/);
  await expect(workspace).toHaveCount(0);
  if (isMobile) {
    await expect(page.getByRole("textbox", { name: "Search accounts" })).toBeVisible();
  } else {
    await expect(page.getByRole("columnheader", { name: /balance/i }).first()).toBeVisible();
  }
  await page.goBack();
  await expect(detailed).toBeVisible({ timeout: 30_000 });
  await page.goto("/finances/cashflow");
  await expect(bar.getByRole("button", { name: "Cash flow view" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(bar.locator(".workspace-app-bar__title")).toHaveText("Cash flow");
  await expect
    .poll(() =>
      bar
        .locator(".workspace-app-bar__page-title")
        .evaluate((node) => node.scrollWidth - node.clientWidth),
    )
    .toBeLessThanOrEqual(1);
  // A sidebar left open on a different tab must not mount a second chat or launcher.
  await page.evaluate(() => localStorage.setItem("finance-chat-hidden", "false"));
  for (const path of ["/finances/chat", "/finances/assistant?view=Conversation"]) {
    await page.goto(path);
    await expect(workspace.getByPlaceholder(/How much did I spend/)).toBeInViewport({
      ratio: 1,
      timeout: 30_000,
    });
    await expect(page.getByRole("complementary", { name: "Agent chat" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^(Open|Hide) agent chat$/ })).toHaveCount(0);
  }
});

test("Expo workstation keeps a chat draft and a deferred decision across independent sessions", async ({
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
    }
    // Both personas own an independent proposed Mail rule. Finance review eligibility varies
    // with the demo clock, so use the seeded rule for this persistence check.
    await page.goto("/mail/decisions");
    await workspace.getByRole("button", { name: "More decision actions" }).first().click();
    const defer = page.getByRole("menuitem", { name: "Remind me tomorrow" });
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

test("Expo Calendar week grid pages by keyboard, opens an event and moves it with Undo", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "The week grid is the desktop layout.");
  test.setTimeout(180_000);
  await login(page, "demo-full");
  await page.goto("/calendar?view=week&follow=0", { waitUntil: "domcontentloaded" });
  const grid = page.locator("[data-calendar-grid]");
  const toolbar = grid.getByRole("toolbar", { name: "Calendar week navigation" });
  await expect(toolbar).toBeVisible({ timeout: 30_000 });
  const title = await toolbar.getByRole("heading").textContent();
  // Tonight's Personal (nohmi) event: no linked blocks, so the move touches no other calendar,
  // and no overlap, so it is never behind a "+N" chip.
  const focus = grid.getByRole("button", { name: /^Read and plan tomorrow, / });
  await expect(focus).toBeVisible();

  // Page keys: next week, then back to today, through the address.
  await grid.getByRole("button", { name: "Week", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/calendar\?view=week&date=\d{4}-\d{2}-\d{2}&follow=0$/);
  await expect(toolbar.getByRole("heading")).not.toHaveText(title ?? "");
  await page.keyboard.press("t");
  await expect(page).toHaveURL(/\/calendar\?view=week$/);
  await expect(toolbar.getByRole("heading")).toHaveText(title ?? "");
  await page.reload();
  await expect(focus).toBeVisible({ timeout: 30_000 });

  // An event opens in place and closes back to the same week.
  await focus.click();
  await expect(page).toHaveURL(/[?&]event=/);
  await page.getByRole("button", { name: "Close event" }).click();
  await expect(page).toHaveURL(/\/calendar\?view=week$/);

  // Alt+ArrowDown moves it fifteen minutes through one toast with Undo. Toasts
  // and results that need no toast are announced in polite live regions outside the workspace;
  // the grid itself never shows an action result.
  const toasts = page.locator('[aria-live="polite"]:not(:has([data-calendar-grid]))');
  const actionCopy = /Moving event|Event moved|moved back|Couldn’t confirm|changed elsewhere/;
  const before = await focus.getAttribute("aria-label");
  const moved = page.waitForResponse(
    (r) => /\/v1\/events\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH",
  );
  await focus.focus();
  await page.keyboard.press("Alt+ArrowDown");
  expect((await moved).ok()).toBe(true);
  await expect(toasts.getByText("Event moved", { exact: true })).toHaveCount(1);
  await expect(grid.getByText(actionCopy)).toHaveCount(0);
  await expect(focus).not.toHaveAttribute("aria-label", before ?? "");
  const undone = page.waitForResponse(
    (r) => /\/v1\/events\/[^/]+$/.test(r.url()) && r.request().method() === "PATCH",
  );
  // sonner-native draws its action as a focusable view without a button role.
  await toasts.getByText("Undo", { exact: true }).click();
  expect((await undone).ok()).toBe(true);
  // The event is back where it was, so this is only announced.
  await expect(toasts.getByText("Event moved back", { exact: true })).toHaveCount(1);
  await expect(grid.getByText(actionCopy)).toHaveCount(0);
  await expect(focus).toHaveAttribute("aria-label", before ?? "");
});
