import { expect, type Page, test } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import {
  assertJourneyStart,
  assertSingleCompletion,
  type JourneyRead,
  journeyAccountKey,
  journeyTaskTitle,
  readJourneyTask,
} from "./installed-task-journey.js";
import { renderer } from "./renderer.js";

// NOH-147: the browser half of the installed task journey. The iPhone half is the Maestro flow in
// apps/mobile/e2e/maestro; both end on the same assertSingleCompletion record. The two browser
// projects share one disposable database, so each completes the seeded task on its own persona.
function persona(isMobile: boolean) {
  const key = isMobile ? journeyAccountKey : "qa-recovery";
  const account = qaFixtureAccounts.find((candidate) => candidate.key === key);
  if (!account) throw new Error(`The ${key} QA fixture is required.`);
  return account;
}

async function login(page: Page, account: { email: string; password: string }) {
  // qa-recovery's expired Google connection prompts on arrival; snoozing it is not the journey.
  const reminder = page.getByRole("dialog", { name: "Check your connections" });
  await page.addLocatorHandler(reminder, () =>
    reminder.getByRole("button", { name: "Snooze for 15 minutes" }).click(),
  );
  await page.goto("/login", { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(page.getByLabel("Email")).toBeVisible({ timeout: 75_000 });
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/today$/);
}

function reader(page: Page): JourneyRead {
  return async (path) => {
    const response = await page.request.get(path);
    if (!response.ok()) throw new Error(`${path} returned ${response.status()}.`);
    return response.json();
  };
}

/**
 * The Expo briefing's "Needs you" section. A record shows in one section only (Needs you wins
 * over the daily checklist), so scoping here keeps strict mode to a single match.
 */
function needsYou(page: Page) {
  return page
    .locator(".expo-workspace-content")
    .getByRole("heading", { name: "Needs you", exact: true })
    .locator("..");
}

/** Today's open row for the journey task, in whichever renderer is under test. */
function todayRow(page: Page, title: string) {
  return renderer === "vite"
    ? page.getByRole("list", { name: "Needs you" }).getByRole("link", { name: title, exact: true })
    : needsYou(page).getByRole("button", { name: new RegExp(`^${escapeRegExp(title)}(, |$)`) });
}
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The Expo briefing's one-line verdict, whichever state the account is in. */
const verdict =
  /things? needs? you|You're clear|Last checked|Not checked yet|Couldn't check|Set up a workspace|can't see your workspaces/;

// The Vite briefing completes the row in place from Today; the Expo renderer opens the record.
const journeyName =
  renderer === "vite"
    ? "Today completes a task in place and records one completion seen by a second session"
    : "Today → task → complete → return records one completion seen by a second session";

test(journeyName, async ({ page, browser, viewport, isMobile }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(20_000);
  const account = persona(isMobile);
  await login(page, account);
  const title = journeyTaskTitle(account.key);
  const before = await readJourneyTask(reader(page), account);
  assertJourneyStart(before);

  const row = todayRow(page, title);
  await expect(row).toBeVisible({ timeout: 30_000 });
  if (renderer === "vite") {
    // The web briefing completes a needs-you task in place through Tasks.
    await page
      .getByRole("list", { name: "Needs you" })
      .getByRole("checkbox", { name: `Complete ${title}`, exact: true })
      .click();
  } else {
    await row.click();
    await expect(page).toHaveURL(/\/task-editor\?/);
    const workspace = page.locator(".expo-workspace-content");
    await expect(workspace.getByLabel("Title", { exact: true })).toHaveValue(title, {
      timeout: 30_000,
    });
    // The iPhone editor completes from its header "Record actions" menu. The Expo web workspace
    // shell renders no editor header, so when that control is absent the browser journey
    // returns to Today and completes from the same row (recorded as an annotation).
    const actions = page.getByRole("button", { name: "Record actions", exact: true });
    if (await actions.count()) {
      await actions.click();
      await page.getByRole("menuitem", { name: "Complete", exact: true }).click();
      await expect(page).toHaveURL(/\/today$/);
    } else {
      test.info().annotations.push({
        type: "expo-web-editor-gap",
        description: "Task editor exposes no Complete control on Expo web; completed from Today.",
      });
      await page.goBack();
      await expect(page).toHaveURL(/\/today$/);
      await needsYou(page)
        .getByRole("checkbox", { name: `Complete ${title}`, exact: true })
        .click();
    }
  }
  // One Sonner toast reports the confirmed outcome.
  await expect(
    page.getByText(renderer === "vite" ? "Task completed." : "Task completed", { exact: true }),
  ).toBeVisible();
  await expect(todayRow(page, title)).toHaveCount(0);

  const final = await assertSingleCompletion(reader(page), before);
  await test.info().attach("final-api-record.json", {
    body: JSON.stringify(final, null, 2),
    contentType: "application/json",
  });

  // A second, independent session rereads the same completed record and Today without it.
  const second = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    viewport,
    isMobile,
  });
  try {
    const peer = await second.newPage();
    await login(peer, account);
    const reread = await assertSingleCompletion(reader(peer), before);
    expect(reread.task).toEqual(final.task);
    await expect(
      renderer === "vite"
        ? peer.getByRole("region", { name: "Today briefing" })
        : peer.getByRole("heading", { name: verdict }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(todayRow(peer, title)).toHaveCount(0);
  } finally {
    await second.close();
  }
});
