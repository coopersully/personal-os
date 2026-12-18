import { expect, type Page, test } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import { immutableCacheControl } from "./export-host.js";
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
  if (renderer === "expo" || !process.env.PERSONAL_OS_E2E_EXPORT_DIR)
    return process.env.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL === "1";
  const response = await page.request.get("/release.json");
  expect(response.ok()).toBe(true);
  const stamp = await response.json();
  expect(stamp).toMatchObject({
    channel: "web",
    renderer,
    target: "e2e",
    shell: expect.stringMatching(/^(web-compat|expo-native)$/),
    artifactDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  return stamp.shell === "expo-native";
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
            name: /things? needs? you|You're clear|Last checked|Not checked yet|Couldn't check|Set up a workspace|can't see your workspaces/,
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

test("the export reopens an unsettled Mail draft without offering a second send", async ({
  page,
}) => {
  test.skip(renderer !== "expo-export", "The Expo composer owns this recovery record.");
  test.setTimeout(120_000);
  await page.goto("/login");
  await signIn(page);
  await expectToday(page);
  const response = await page.request.get("/v1/mail/drafts");
  expect(response.ok()).toBe(true);
  const { drafts }: { drafts: { id: string; subject: string; body: string }[] } =
    await response.json();
  const draft = drafts.find((entry) => entry.subject === "Archived dinner invitation");
  if (!draft) throw new Error("The demo-full unsent draft is required.");
  // The device had persisted the send guard before losing the reply. A new document
  // must restore it from storage before the saved draft becomes actionable.
  await page.evaluate(
    ({ owner, id }) => {
      localStorage.setItem(`personal-os.mail.unconfirmed-sends.v1.${owner}`, JSON.stringify([id]));
    },
    { owner: account.id, id: draft.id },
  );
  await page.goto("/mail?view=drafts");
  await page.getByText(draft.subject, { exact: true }).click();
  await expect(page.getByText(draft.body, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check again", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message", exact: true })).toHaveCount(0);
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
