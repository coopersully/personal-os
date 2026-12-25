import { expect, type Page } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import { todayHeading } from "./today.js";

/** Types an account into the sign-in form and submits it. */
export async function submitSignIn(page: Page, account: { email: string; password: string }) {
  const email = page.getByLabel("Email", { exact: true });
  const password = page.getByLabel("Password", { exact: true });
  await expect(email).toBeVisible({ timeout: 60_000 });
  // The page paints before its script takes over the form, which can drop what was typed.
  // Once a sign-in is on its way, only wait for it.
  let sent = false;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/v1/auth/login") sent = true;
  });
  await expect(async () => {
    if (!sent) {
      await email.fill(account.email);
      await password.fill(account.password);
      await expect(email).toHaveValue(account.email, { timeout: 500 });
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
    }
    await expect(email).toBeHidden({ timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
}

/** Signs a seeded persona in and waits for Today's own content. */
export async function signInAs(page: Page, key: string) {
  const account = qaFixtureAccounts.find((candidate) => candidate.key === key);
  if (!account) throw new Error(`The ${key} QA fixture is required.`);
  await page.goto("/login");
  await submitSignIn(page, account);
  await expect(page).toHaveURL(/\/today$/);
  await expect(todayHeading(page)).toBeVisible({ timeout: 30_000 });
}
