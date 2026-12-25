import { randomUUID } from "node:crypto";
import type { CreateMailDraftInput, MailDraft } from "@personal-os/domain";
import { expect, type Page, test } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import { immutableCacheControl } from "./export-host.js";
import { exportUsesNativeShell } from "./release-shell.mjs";
import { renderer } from "./renderer.js";

// Runs under every renderer: PERSONAL_OS_E2E_RENDERER=vite (default) or expo-export.
const fixture = qaFixtureAccounts.find((candidate) => candidate.key === "demo-full");
if (!fixture) throw new Error("The demo-full QA fixture is required.");
const account = fixture;
const directLink = "/settings?page=security";
// Vite renders the web Security page; both Expo builds render the iPhone Security screen there
// (NOH-158), whose sign-out asks with the browser's own confirmation.
const expoSettings = renderer !== "vite";
const signOutLabel = expoSettings ? "Sign out" : "Log out";
// A downloaded release was built in another job. Its shell need not match this runner's env.
async function usesNativeShell(page: Page): Promise<boolean> {
  if (renderer === "vite") return false;
  const localNative = process.env.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL !== "0";
  if (renderer === "expo") return localNative;
  const response = await page.request.get("/release.json");
  return exportUsesNativeShell(response.status(), await response.text(), {
    ciCandidate: process.env.PERSONAL_OS_E2E_CI_CANDIDATE === "1",
    localNative,
  });
}

async function signedIn(page: Page): Promise<boolean> {
  return (await page.request.get("/v1/me")).ok();
}

async function expectToday(page: Page) {
  await expect(page).toHaveURL(/\/today$/);
  // Vite renders the web Today; both Expo builds render the shared Expo Today route, which
  // opens on the briefing's one-line verdict read from the shared glance (today.md).
  await expect(
    renderer === "vite"
      ? page.getByRole("heading", { name: "up next" })
      : page
          .getByRole("heading", {
            name: /things? needs? you|quick decisions?|You’re clear|Nothing needs you so far|That’s everything for today|Set up a workspace|can't see your workspaces/,
          })
          .first(),
  ).toBeVisible({ timeout: 30_000 });
}

async function signIn(page: Page) {
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Email", { exact: true }).fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  // The web sign-in says "Log in"; the Expo-native shell uses the iPhone's "Sign in".
  await page.getByRole("button", { name: /^(Log in|Sign in)$/ }).click();
}

test("opens signup on the candidate without submitting an invitation", async ({ page }) => {
  await page.goto("/signup");
  await expect(page.getByRole("button", { name: "Create account", exact: true })).toBeVisible({
    timeout: 60_000,
  });
});

test("signs in, opens Today, reloads a direct link and signs out", async ({ page }) => {
  test.setTimeout(120_000);
  const nativeShell = await usesNativeShell(page);
  await page.goto("/login");
  await expect(
    page.getByRole("button", { name: nativeShell ? "Sign in" : "Log in", exact: true }),
  ).toBeVisible({ timeout: 60_000 });
  await signIn(page);
  await expectToday(page);
  expect(await signedIn(page)).toBe(true);

  await page.goto(directLink);
  await expect(page).toHaveURL(/\/settings\?page=security$/);
  const logOut = page.getByRole("button", { name: signOutLabel, exact: true });
  await expect(logOut).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/settings\?page=security$/);
  await expect(logOut).toBeVisible();

  // With the Expo-native shell, Settings hands back to another Expo route in the same document,
  // and history moves between the two. The rail it clicks exists from 768 px wide.
  if (nativeShell && (page.viewportSize()?.width ?? 0) >= 768) {
    await page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: /^today/i })
      .click();
    await expectToday(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/settings\?page=security$/);
    await expect(logOut).toBeVisible({ timeout: 30_000 });
    await page.goForward();
    await expectToday(page);
    await page.goBack();
    await expect(logOut).toBeVisible({ timeout: 30_000 });
  }

  if (expoSettings) {
    page.once("dialog", (dialog) => void dialog.accept());
    await logOut.click();
  } else {
    await logOut.click();
    await page
      .getByRole("dialog", { name: "Log out?" })
      .getByRole("button", { name: "Log out", exact: true })
      .click();
  }
  await expect(page).not.toHaveURL(/\/settings/);
  await expect.poll(() => signedIn(page)).toBe(false);
  await page.goto(directLink);
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("returns to the requested page after signing in", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/tasks?view=all");
  await expect(page).toHaveURL(/\/login\?next=%2Ftasks%3Fview%3Dall$/, { timeout: 60_000 });
  await signIn(page);
  await expect(page).toHaveURL(/\/tasks\?view=all$/, { timeout: 30_000 });
  expect(await signedIn(page)).toBe(true);
  // A signed-in visit to a web-only page (Desktop App stays on the web host) opens it
  // directly, and a reload keeps it.
  await page.goto("/settings?page=desktop");
  await expect(page).toHaveURL(/\/settings\?page=desktop$/);
  await page.reload();
  await expect(page).toHaveURL(/\/settings\?page=desktop$/);
});

test.describe("exported Mail recovery", () => {
  // Browser routing must see and block every send, even after a navigation.
  test.use({ serviceWorkers: "block" });

  test("Check again retires only the unsettled draft revision without resending", async ({
    page,
  }) => {
    test.skip(renderer !== "expo-export", "The Expo composer owns this recovery record.");
    test.setTimeout(120_000);
    let sends = 0;
    await page.context().route(
      (url) => url.pathname === "/v1/mail/send",
      async (route) => {
        sends++;
        await route.abort();
      },
    );
    await page.goto("/login");
    await signIn(page);
    await expectToday(page);
    const listDrafts = async (): Promise<MailDraft[]> => {
      const response = await page.request.get("/v1/mail/drafts");
      expect(response.ok()).toBe(true);
      return (await response.json()).drafts;
    };
    const other = (await listDrafts()).find(
      (entry) => entry.subject === "Archived dinner invitation",
    );
    if (!other) throw new Error("The demo-full unsent draft is required.");
    // Use a private draft in this test's loopback API. Never edit the shared seed.
    const created = await page.request.post("/v1/mail/drafts", {
      data: {
        accountId: other.accountId,
        subject: `Recovery ${randomUUID()}`,
        body: "Keep this draft for review.",
        to: [{ address: "review@example.test", name: null }],
        cc: [],
      } satisfies CreateMailDraftInput,
    });
    expect(created.status()).toBe(201);
    const { draft }: { draft: MailDraft } = await created.json();
    const path = `/v1/mail/drafts/${draft.id}`;
    try {
      const key = `personal-os.mail.unconfirmed-sends.v1.${account.id}`;
      await page.evaluate(({ key, ids }) => localStorage.setItem(key, JSON.stringify(ids)), {
        key,
        ids: [draft.id, other.id],
      });
      await page.goto("/mail?view=drafts");
      await page.getByText(draft.subject, { exact: true }).click();
      // The desktop chat has its own Send message button alongside the composer.
      const composer = page.getByRole("dialog", { name: "Draft", exact: true });
      await expect(composer.getByText(draft.body, { exact: true })).toBeVisible();
      const check = composer.getByRole("button", { name: "Check again", exact: true });
      const review = composer.getByRole("button", { name: "Review and send", exact: true });
      await expect(check).toBeVisible();
      await expect(review).toHaveCount(0);
      await expect(composer.getByRole("button", { name: "Send message", exact: true })).toHaveCount(
        0,
      );
      const [saved] = await Promise.all([
        page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === path && response.request().method() === "PATCH",
        ),
        check.click(),
      ]);
      expect(saved.request().postDataJSON().expectedUpdatedAt).toBe(draft.updatedAt);
      expect(saved.ok()).toBe(true);
      const { draft: retired }: { draft: MailDraft } = await saved.json();
      expect(Date.parse(retired.updatedAt)).toBeGreaterThan(Date.parse(draft.updatedAt));
      expect(retired).toEqual({ ...draft, updatedAt: retired.updatedAt });
      await expect(review).toBeVisible();
      await expect(composer.getByRole("textbox", { name: "Message", exact: true })).toHaveValue(
        draft.body,
      );
      await expect
        .poll(() => page.evaluate((key) => localStorage.getItem(key), key))
        .toBe(JSON.stringify([other.id]));
      expect(await listDrafts()).toEqual(expect.arrayContaining([retired, other]));
      expect(sends).toBe(0);
    } finally {
      expect((await page.request.delete(path)).ok()).toBe(true);
    }
  });
});

test("export host applies production caching, MIME and missing-asset rules", async ({
  request,
}) => {
  test.skip(renderer !== "expo-export", "Only the static export host follows nginx rules.");
  const shell = await request.get("/today");
  expect(shell.status()).toBe(200);
  expect(shell.headers()["content-type"]).toBe("text/html");
  expect(shell.headers()["cache-control"]).toBe("no-cache");
  expect(shell.headers()["x-content-type-options"]).toBe("nosniff");
  expect(shell.headers()["referrer-policy"]).toBe("no-referrer");
  const html = await shell.text();
  const script = html.match(/src="(\/_expo\/static\/js\/web\/[^"]+\.js)"/)?.[1];
  const style = html.match(/href="(\/_expo\/static\/css\/[^"]+\.css)"/)?.[1];
  if (!script || !style) throw new Error("The export shell must reference hashed Expo assets.");
  for (const [path, type] of [
    [script, "application/javascript"],
    [style, "text/css"],
  ] as const) {
    const asset = await request.get(path);
    expect(asset.status()).toBe(200);
    expect(asset.headers()["content-type"]).toBe(type);
    expect(asset.headers()["cache-control"]).toBe(immutableCacheControl);
  }
  for (const missing of [
    "/_expo/static/js/web/missing-0000.js",
    "/assets/missing.0000.png",
    "/skills/missing.md",
  ]) {
    const response = await request.get(missing);
    expect(response.status(), missing).toBe(404);
    expect(await response.text()).not.toContain('<div id="root">');
  }
  expect(shell.headers()["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=()");
  const missingImage = await request.get("/brand/missing.0000.webp");
  expect(missingImage.status()).toBe(404);
  const privacy = await request.get("/privacy", { maxRedirects: 0 });
  expect(privacy.status()).toBe(301);
  expect(privacy.headers().location).toBe("/privacy/");
  const skill = await request.get("/skills/nohmi-setup/v0.3.0/SKILL.md");
  expect(skill.status()).toBe(200);
  expect(skill.headers()["cache-control"]).toBe(immutableCacheControl);
  const worker = await request.get("/expo-sw.js");
  expect(worker.headers()["cache-control"]).toBe("no-cache");
  const association = await request.get("/.well-known/apple-app-site-association");
  expect(association.headers()["content-type"]).toBe("application/json");
  expect((await request.get("/health/live")).status()).toBe(200);
  expect((await request.get("/health/ready")).status()).toBe(200);
  expect((await request.get("/v1/me")).status()).toBe(401);
});
