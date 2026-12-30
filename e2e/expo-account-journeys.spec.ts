import { createHash } from "node:crypto";
import { createApiClient } from "@personal-os/api-client";
import { expect, type Page, test } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa/fixtures.js";
import { apiPort } from "./renderer.js";
import { submitSignIn } from "./session.js";

// Registration, account setup and sign-in in the interface production serves: the Expo web
// export with its native shell. The Vite versions of these journeys live in product.spec.ts.

const password = "LocalTestOnly123!";

function fixture(key: string) {
  const account = qaFixtureAccounts.find((candidate) => candidate.key === key);
  if (!account) throw new Error(`Missing the ${key} fixture.`);
  return account;
}

/** A fresh code per run, issued by the owner outside the browser's session. */
async function invitation(email: string) {
  const owner = fixture("qa-onboarding-ready");
  const client = createApiClient({ baseUrl: `http://127.0.0.1:${apiPort}` });
  await client.login({ email: owner.email, password: owner.password });
  try {
    return (await client.createInvitation({ email, expiresInDays: 1 })).code;
  } finally {
    await client.logout();
  }
}

/** Uncaught exceptions leave a blank or half-drawn page, so every journey ends by checking. */
function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function register(page: Page, email: string) {
  await page.getByLabel("Invitation code", { exact: true }).fill(await invitation(email));
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("First name", { exact: true }).fill("Shell");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  // The same page goes on as setup, and asks for the code it just sent.
  await expect(page.getByRole("heading", { name: "Type the code we sent" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).toHaveURL(/\/setup$/);
}

/** Puts off whatever waits for the person, up to the page with this heading. */
async function skipTo(page: Page, name: string) {
  const heading = page.getByRole("heading", { name });
  // Putting it off comes before Continue, on the pages that offer it.
  const later = page.getByRole("button", { name: /^(Later|Skip|Not now|Continue)$/ });
  await expect(async () => {
    if (await heading.isVisible()) return;
    await later.first().click({ timeout: 1_000 });
    await expect(heading).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

async function signIn(page: Page, account: { email: string; password: string }) {
  await submitSignIn(page, account);
}

const savedSetup = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.url().endsWith("/v1/setup") &&
      response.request().method() === "PATCH" &&
      response.ok(),
  );

test("sign-in and registration link to each other and keep browser history", async ({ page }) => {
  const errors = pageErrors(page);
  await page.goto("/login?next=%2Ftasks");
  await page.getByRole("link", { name: "Have an invite? Create an account" }).click();
  await expect(page).toHaveURL(/\/signup\?next=%2Ftasks$/);
  await expect(page.getByLabel("Invitation code", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Already have an account? Sign in" }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Ftasks$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/signup\?next=%2Ftasks$/);
  await page.reload();
  await expect(page.getByLabel("Invitation code", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a new account registers, resumes setup after a reload and finishes in Today", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors = pageErrors(page);
  await page.goto("/signup");
  await register(page, `setup+${info.project.name}-${Date.now()}@example.com`);

  await skipTo(page, "What should nohmi look after?");
  for (const name of ["Mail", "Finances"])
    await page.getByRole("checkbox", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("checkbox", { name: /^Calendar/ })).toBeChecked();
  const saved = savedSetup(page);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await saved;
  await expect(page.getByRole("heading", { name: "Bring your things in" })).toBeFocused();
  // Only what the chosen workspaces use.
  await expect(page.getByText("Google", { exact: true })).toBeVisible();
  await expect(page.getByText("Your bank", { exact: true })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Bring your things in" })).toBeVisible({
    timeout: 30_000,
  });
  await skipTo(page, "You’re set up, Shell");
  const progress = page.getByRole("progressbar", { name: "Setup progress" });
  const last = await progress.getAttribute("aria-valuemax");
  await expect(progress).toHaveAttribute("aria-valuenow", last ?? "");
  await page.getByRole("button", { name: "Open Today", exact: true }).click();
  await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });
  // Setup is over: the address no longer leads back into it.
  await page.reload();
  await expect(page).toHaveURL(/\/today$/);
  expect(errors).toEqual([]);
});

test("a Google return lands in setup, which can still be finished", async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors = pageErrors(page);
  await page.goto("/signup");
  await register(page, `google+${info.project.name}-${Date.now()}@example.com`);
  await page.goto("/setup?connection_result=restart_required");
  await expect(page.getByText("Restart the connection", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).toHaveURL(/\/setup$/);
  await skipTo(page, "What should nohmi look after?");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await skipTo(page, "You’re set up, Shell");
  await page.getByRole("button", { name: "Open Today", exact: true }).click();
  await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });
  expect(errors).toEqual([]);
});

/** An app that registered itself and opens nohmi to sign in. */
test("a provider's return waits for the person who started it", async ({ page }, info) => {
  const errors = pageErrors(page);
  await page.goto("/settings/connections/finish?provider=google&state=never-started&code=a");
  await expect(page.getByText("Finish connecting Google", { exact: true })).toBeVisible();
  // The iPhone's browser offers the app, where the sign-in may have started.
  if (info.project.name === "mobile-chromium")
    await expect(page.getByRole("button", { name: "Open nohmi", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Sign in/ }).click();
  await signIn(page, fixture("demo-full"));
  await expect(page.getByText("This isn’t your connection", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^(Close|Stay here)$/ }).click();
  await expect(page).toHaveURL(/\/today$/);
  expect(errors).toEqual([]);
});

async function appSignIn(page: Page) {
  const api = `http://127.0.0.1:${apiPort}`;
  const redirectUri = "https://client.example.com/callback";
  const registered = await page.request.post(`${api}/oauth/register`, {
    data: { client_name: "Fixture app", redirect_uris: [redirectUri] },
  });
  const { client_id } = (await registered.json()) as { client_id: string };
  const verifier = "v".repeat(64);
  const resource = `${api}/mcp`;
  const request = new URLSearchParams({
    response_type: "code",
    client_id,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    redirect_uri: redirectUri,
    resource,
    scope: "mail:read mail:write tasks:read tasks:write finances:read finances:write",
    state: "a+b c",
  });
  return {
    api,
    client_id,
    redirectUri,
    resource,
    verifier,
    address: `${api}/oauth/authorize?${request}`,
  };
}

test("an app that connects while signed out gets only the access the person picks", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = pageErrors(page);
  await page.route("https://client.example.com/**", (route) =>
    route.fulfill({ body: "Back in the app", contentType: "text/html" }),
  );
  const { api, client_id, redirectUri, resource, verifier, address } = await appSignIn(page);
  await page.goto(address);
  await expect(page).toHaveURL(/\/login\?next=/, { timeout: 30_000 });
  await signIn(page, fixture("demo-full"));
  await expect(
    page.getByRole("heading", { name: "What can Fixture app do in nohmi?" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("client.example.com")).toBeVisible();
  await page.getByRole("radio", { name: "Mail: Off" }).click();
  await page.getByRole("radio", { name: "Finances: Read" }).click();
  await expect(page.getByRole("radio", { name: "Finances: Read" })).toBeChecked();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Back in the app")).toBeVisible();
  const back = new URL(page.url()).searchParams;
  expect(back.get("state")).toBe("a+b c");
  const token = await page.request.post(`${api}/oauth/token`, {
    form: {
      grant_type: "authorization_code",
      client_id,
      code: back.get("code") ?? "",
      code_verifier: verifier,
      redirect_uri: redirectUri,
      resource,
    },
  });
  const first = await token.json();
  expect(first.scope).toBe("tasks:read tasks:write finances:read");

  // Connecting again starts from the same choices and carries on the same agent.
  await page.goto(address);
  await expect(page.getByRole("switch", { name: "Same agent as before" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Mail: Off" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Finances: Read" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeInViewport();
  expect(errors).toEqual([]);
});

test("a new account confirms its email before an app connects", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = pageErrors(page);
  const email = `connect-${Date.now()}@example.test`;
  await page.goto("/signup");
  await register(page, email);
  await page.goto((await appSignIn(page)).address);
  await expect(
    page.getByRole("heading", { name: "Confirm your email to connect this app" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(`Open the link we sent to ${email}.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send another" })).toBeInViewport();
  await page.getByRole("button", { name: "I confirmed it" }).click();
  await expect(page.getByText("Not confirmed yet. Open the link we sent.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("every workspace opens for a signed-in person without an error", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = pageErrors(page);
  await page.goto("/login");
  await signIn(page, fixture("demo-full"));
  await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });
  for (const path of [
    "/today",
    "/calendar",
    "/tasks",
    "/mail",
    "/finances",
    "/finances/spending",
    "/finances/plan",
    "/finances/accounts",
    "/finances/setup",
    "/messages",
    "/settings?page=profile",
    "/settings?page=security",
    "/settings?page=desktop",
  ]) {
    await test.step(path, async () => {
      await page.goto(path);
      // A route that silently falls back to Today, or to sign-in, must not count as opened.
      await expect(page).toHaveURL((url) => url.pathname === path.split("?")[0]);
      await expect(page.getByRole("heading").first()).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("Something went wrong")).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      ).toBe(true);
    });
  }
  expect(errors).toEqual([]);
});
