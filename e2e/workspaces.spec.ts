import { expect, type Locator, type Page, request } from "@playwright/test";
import { test } from "./recovery-fixtures.js";
import { signInAs } from "./session.js";

// The everyday journeys in the interface production serves, at desktop and phone widths.
const pages = [
  ["/today", "Today"],
  ["/calendar", "Calendar"],
  ["/tasks", "To-do"],
  ["/mail/overview", "Overview"],
  ["/mail", "Inbox"],
  ["/notes", "Recent"],
  ["/finances", "Overview"],
  ["/finances/transactions", "Transactions"],
  ["/messages", "Messages"],
  ["/settings?page=profile", "Settings"],
] as const;

const title = (page: Page, name: string) =>
  page.getByRole("banner").getByRole("heading", { name, exact: true });

/** The confirmed write behind a click, so a passing toast alone can't pass the test. */
async function written(page: Page, path: RegExp, method: string, act: () => Promise<unknown>) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        path.test(new URL(candidate.url()).pathname) && candidate.request().method() === method,
    ),
    act(),
  ]);
  expect(response.ok(), `${method} ${response.url()} → ${response.status()}`).toBe(true);
  return response;
}

/** A failed save shows once, in the form, with no toast as well (docs/design/feedback.md). */
async function saysInForm(page: Page, message: RegExp) {
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(message);
  await expect(page.getByText(message)).toHaveCount(1);
}

/** A saved editor closes itself; loading another page before that would interrupt it. */
const closed = (field: Locator) => expect(field).toHaveCount(0);

test("every workspace opens from navigation, and Back and reload keep the place", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(90_000);
  await signInAs(page, "demo-full");
  for (const [name, heading, path] of [
    ["Tasks", "To-do", /\/tasks$/],
    ["Mail", "Overview", /\/mail\/overview$/],
    ["Notes", "Recent", /\/notes$/],
    ["Finances", "Overview", /\/finances$/],
    ["Calendar", "Calendar", /\/calendar$/],
  ] as const) {
    if (isMobile) {
      await page.getByRole("button", { name: /^Switch workspace, / }).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: new RegExp(`^${name}(,|$)`) })
        .click();
    } else {
      await page
        .getByRole("navigation", { name: "Workspace navigation" })
        .getByRole("link", { name, exact: true })
        .click();
    }
    await expect(page).toHaveURL(path);
    await expect(title(page, heading)).toBeVisible();
  }
  await page.goBack();
  await expect(title(page, "Overview")).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/finances$/);
  await expect(title(page, "Overview")).toBeVisible({ timeout: 30_000 });
});

test("no page scrolls sideways, down to a 320 px phone", async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await signInAs(page, "demo-full");
  for (const width of isMobile ? [320, 390] : [1100, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [path, heading] of pages) {
      await page.goto(path);
      await expect(title(page, heading)).toBeVisible({ timeout: 30_000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        `${path} at ${width}px`,
      ).toBeLessThanOrEqual(0);
    }
  }
});

test("a task is added, found by search, completed and gone from a fresh page", async ({ page }) => {
  await signInAs(page, "demo-full");
  const name = `Browser task ${Date.now()}`;
  await page.goto("/tasks");
  await page.getByRole("main").getByRole("button", { name: "Add task", exact: true }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(name);
  const added = await written(page, /^\/v1\/tasks$/, "POST", () =>
    page.getByRole("main").getByRole("button", { name: "Add task", exact: true }).click(),
  );
  const { id } = (await added.json()).task;
  await closed(page.getByRole("textbox", { name: "Title", exact: true }));
  await page.goto("/tasks");
  await page.getByRole("button", { name: "Search Tasks", exact: true }).click();
  await page.getByRole("banner").getByRole("textbox", { name: "Search Tasks" }).fill(name);
  await expect(page.getByRole("button", { name: `Open task: ${name}` })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Open task: / })).toHaveCount(1);
  await written(page, /^\/v1\/tasks\//, "POST", () =>
    page.getByRole("checkbox", { name: `Complete ${name}` }).click(),
  );
  expect((await (await page.request.get(`/v1/tasks/${id}`)).json()).task.lifecycle).toBe(
    "completed",
  );
  // The address keeps the search, so load the page without it.
  await page.goto("/tasks");
  // Other tasks are listed before this one's absence means anything.
  await expect(page.getByRole("button", { name: /^Open task: / }).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("button", { name: `Open task: ${name}` })).toHaveCount(0);
});

test("a failed task write says so once in the form and keeps the draft", async ({ page }) => {
  await signInAs(page, "demo-full");
  await page.goto("/tasks");
  await page.getByRole("main").getByRole("button", { name: "Add task", exact: true }).click();
  const field = page.getByRole("textbox", { name: "Title", exact: true });
  await field.fill("Kept after a failure");
  await page.route("**/v1/tasks", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 503,
          json: { error: { code: "unavailable", message: "Unavailable" } },
        })
      : route.continue(),
  );
  await page.getByRole("main").getByRole("button", { name: "Add task", exact: true }).click();
  await saysInForm(page, /^Couldn’t confirm the result\./);
  await expect(field).toHaveValue("Kept after a failure");
});

test("Mail's Overview starts folded, keeps what was opened, and hands a search to the inbox", async ({
  page,
}) => {
  await signInAs(page, "demo-full");
  await page.goto("/mail/overview");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Decisions", exact: true })).toBeVisible();
  const waiting = main.getByRole("button", { name: /^Waiting on, \d+$/ });
  await expect(waiting).toHaveAttribute("aria-expanded", "false");
  await waiting.click();
  await expect(main.getByRole("button", { name: /^Maya Chen/ })).toBeVisible();
  await page.reload();
  await expect(waiting).toHaveAttribute("aria-expanded", "true", { timeout: 30_000 });
  await page.getByRole("banner").getByRole("button", { name: "Search Mail" }).click();
  const field = page.getByRole("banner").getByRole("textbox", { name: "Search Mail" });
  await field.pressSequentially("board");
  await expect(page).toHaveURL(/\/mail\?q=/);
  await expect(field).toHaveValue("board");
  await expect(main.getByText("Results for “board”")).toBeVisible();
  await page.goBack();
  await expect(title(page, "Overview")).toBeVisible();
});

test("a conversation opens and closes back to the inbox, and a refused star goes back", async ({
  page,
}) => {
  await signInAs(page, "demo-full");
  await page.goto("/mail");
  // Once a day the summary covers the inbox, until its X puts it away.
  await page.getByRole("button", { name: "Dismiss summary" }).click();
  await expect(page.getByTestId("page-summary")).toHaveCount(0);
  await page.getByRole("button", { name: /Your July statement is ready\. Your/ }).click();
  await expect(page).toHaveURL(/\/mail\?thread=/);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Your July statement is ready" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Reply", exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page).toHaveURL(/\/mail$/);
  // The fixture has no live Google account, so nohmi must refuse and put the star back.
  const star = page.getByRole("button", { name: "Star Your July statement is ready" });
  await star.click();
  await expect(page.getByText("This conversation is no longer available.")).toBeVisible();
  await expect(star).toBeVisible();
});

test("transactions filter by search and open their own record", async ({ page }) => {
  await signInAs(page, "demo-full");
  await page.goto("/finances/transactions");
  await expect(page.getByRole("button", { name: /^Neighborhood Market\b/ }).first()).toBeVisible();
  await page.getByRole("button", { name: "Search transactions" }).click();
  await page.keyboard.type("Corner Cafe");
  await expect(page.getByRole("button", { name: /^Neighborhood Market\b/ })).toHaveCount(0);
  await page
    .getByRole("button", { name: /^Corner Cafe\b/ })
    .first()
    .click();
  await expect(page).toHaveURL(/[?&]transactionId=/);
  await expect(page.getByText("Discuss this transaction")).toBeVisible();
});

test("another account sees none of the first account's records", async ({ page }) => {
  await signInAs(page, "demo-full");
  const mine = await page.request.get("/v1/finances/transactions?limit=1");
  expect(mine.ok()).toBe(true);
  const id = (await mine.json()).items[0].id;
  await page.context().clearCookies();
  await signInAs(page, "qa-loaded");
  expect((await page.request.get(`/v1/finances/transactions/${id}`)).status()).toBe(404);
});

test("a profile change saves, survives a reload and can be put back", async ({ page, cleanup }) => {
  await signInAs(page, "demo-full");
  const context = await request.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: await page.context().storageState(),
  });
  const { displayName } = (await (await context.get("/v1/me")).json()).user;
  cleanup(async () => {
    const restored = await context.patch("/v1/me", { data: { displayName } });
    expect(restored.ok()).toBe(true);
    await context.dispose();
  });
  await page.goto("/settings?page=profile");
  const name = page.getByLabel("Name", { exact: true });
  const original = await name.inputValue();
  const save = page.getByRole("button", { name: "Save changes", exact: true });
  await expect(save).toBeDisabled();
  await name.fill("Robin");
  await save.click();
  await expect(page.getByText("Profile updated", { exact: true })).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue("Robin", { timeout: 30_000 });
  await name.fill(original);
  await save.click();
  await expect(save).toBeDisabled();
});

test("an unconfirmed settings save says so above Save, keeps the edit and recovers", async ({
  page,
}) => {
  await signInAs(page, "demo-full");
  await page.goto("/settings?page=tasks");
  const tags = page.getByRole("switch", { name: "Show tags", exact: true });
  await expect(tags).toBeVisible();
  const before = await tags.isChecked();
  const save = page.getByRole("button", { name: "Save changes", exact: true });
  const settings = /^\/v1\/workspaces\/tasks\/settings$/;
  let refuse = true;
  await page.route(
    (url) => settings.test(url.pathname),
    (route) =>
      refuse && route.request().method() !== "GET"
        ? route.fulfill({
            status: 503,
            json: { error: { code: "unavailable", message: "private diagnostic" } },
          })
        : route.fallback(),
  );
  await tags.click();
  await save.click();
  const main = page.getByRole("main");
  await saysInForm(page, /^Couldn’t confirm the result\./);
  await expect(page.getByText("private diagnostic")).toHaveCount(0);
  await expect(tags).toBeChecked({ checked: !before });
  // The write may have landed, so the page reads the saved settings before it saves again.
  await expect(save).toBeDisabled();
  refuse = false;
  // Reading them asks first, then keeps the person's edit on top.
  page.once("dialog", (dialog) => void dialog.accept());
  await main.getByRole("button", { name: "Load latest preferences", exact: true }).click();
  await expect(tags).toBeChecked({ checked: !before });
  await written(page, settings, "PATCH", () => save.click());
  await closed(tags);
  await page.reload();
  await page.goto("/settings?page=tasks");
  await expect(tags).toBeChecked({ checked: !before, timeout: 30_000 });
  await tags.click();
  await written(page, settings, "PATCH", () => save.click());
  await closed(tags);
});

test("an event is created from its form and shows on its day", async ({ page }) => {
  await signInAs(page, "demo-full");
  const name = `Browser event ${Date.now()}`;
  await page.goto("/calendar?view=day&date=2027-03-10");
  await page
    .getByRole("main")
    .getByRole("button", { name: /^(Add|New) event$/ })
    .click();
  await page.getByRole("textbox", { name: "Event title" }).fill(name);
  const created = await written(page, /^\/v1\/events$/, "POST", () =>
    page.getByRole("button", { name: "Create event", exact: true }).click(),
  );
  const { event } = await created.json();
  try {
    await closed(page.getByRole("textbox", { name: "Event title" }));
    await page.goto("/calendar?view=day&date=2027-03-10");
    await expect(page.getByRole("button", { name: new RegExp(name) })).toBeVisible();
  } finally {
    expect((await page.request.delete(`/v1/events/${event.id}`)).ok()).toBe(true);
  }
});

/** With one hand-kept account the form fills it in; with more it asks. */
async function chooseAccount(page: Page, account: string) {
  const chosen = page.getByRole("button", { name: `Account, ${account}`, exact: true });
  await expect(async () => {
    if (await chosen.isVisible()) return;
    await page.getByRole("button", { name: /^Account, / }).click({ timeout: 2_000 });
    await page.getByRole("radio", { name: account, exact: true }).click({ timeout: 2_000 });
    await expect(chosen).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

test("a hand-kept account is added and takes a transaction", async ({ page }) => {
  await signInAs(page, "demo-full");
  const account = `Browser cash ${Date.now()}`;
  await page.goto("/finances/accounts");
  await page.getByRole("main").getByRole("button", { name: "Add account", exact: true }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(account);
  await page.getByRole("textbox", { name: "Institution", exact: true }).fill("Wallet");
  const added = await written(page, /^\/v1\/finances\/accounts$/, "POST", () =>
    page.getByRole("button", { name: "Add account", exact: true }).click(),
  );
  const { id } = (await added.json()).account;
  try {
    await closed(page.getByRole("textbox", { name: "Institution", exact: true }));
    await page.goto("/finances/transactions");
    await page
      .getByRole("main")
      .getByRole("button", { name: "Add transaction", exact: true })
      .click();
    await chooseAccount(page, account);
    await page.getByRole("textbox", { name: "Merchant", exact: true }).fill("Browser Lunch");
    await page.getByRole("textbox", { name: "Amount", exact: true }).fill("12.50");
    await written(page, /^\/v1\/finances\/transactions$/, "POST", () =>
      page.getByRole("button", { name: "Add transaction", exact: true }).click(),
    );
    await closed(page.getByRole("textbox", { name: "Merchant", exact: true }));
    await page.goto("/finances/transactions");
    await expect(page.getByRole("button", { name: /^Browser Lunch\b/ })).toBeVisible();
  } finally {
    const removed = await page.request.delete(`/v1/finances/accounts/${id}`);
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});

test("a memory is added and can be found again", async ({ page }) => {
  await signInAs(page, "demo-full");
  const text = `I like window seats ${Date.now()}`;
  await page.goto("/settings?page=memory");
  await page.getByRole("button", { name: "Add memory", exact: true }).click();
  await page.getByRole("textbox", { name: "What should nohmi remember?" }).fill(text);
  await written(page, /^\/v1\/knowledge/, "POST", () =>
    page.getByRole("button", { name: "Add memory", exact: true }).click(),
  );
  await closed(page.getByRole("textbox", { name: "What should nohmi remember?" }));
  await page.goto("/settings?page=memory");
  await page.getByRole("textbox", { name: "Search memory" }).fill(text);
  await expect(page.getByRole("main").getByText(text).first()).toBeVisible();
});
