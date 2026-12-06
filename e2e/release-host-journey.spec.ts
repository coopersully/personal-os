import { expect, type Page, test } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import { immutableCacheControl } from "./export-host.js";
import { renderer } from "./renderer.js";

// Runs under every renderer: PERSONAL_OS_E2E_RENDERER=vite (default) or expo-export.
const account = qaFixtureAccounts.find((candidate) => candidate.key === "demo-full");
if (!account) throw new Error("The demo-full QA fixture is required.");
const directLink = "/settings?page=security";

async function signedIn(page: Page): Promise<boolean> {
  return (await page.request.get("/v1/me")).ok();
}

async function expectToday(page: Page) {
  await expect(page).toHaveURL(/\/today$/);
  // Vite renders the web Today; both Expo builds render the shared Expo Today route.
  await expect(
    renderer === "vite"
      ? page.getByRole("heading", { name: "up next" })
      : page.locator(".expo-workspace-content").getByRole("button", { name: "Cards", exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

test("signs in, opens Today, reloads a direct link and signs out", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/login");
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Email", { exact: true }).fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expectToday(page);
  expect(await signedIn(page)).toBe(true);

  await page.goto(directLink);
  await expect(page).toHaveURL(/\/settings\?page=security$/);
  const logOut = page.getByRole("button", { name: "Log out", exact: true });
  await expect(logOut).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/settings\?page=security$/);
  await expect(logOut).toBeVisible();

  await logOut.click();
  await page
    .getByRole("dialog", { name: "Log out?" })
    .getByRole("button", { name: "Log out", exact: true })
    .click();
  await expect(page).not.toHaveURL(/\/settings/);
  await expect.poll(() => signedIn(page)).toBe(false);
  await page.goto(directLink);
  await expect(page).toHaveURL(/\/login\?next=/);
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
