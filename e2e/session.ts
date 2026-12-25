import { expect, type Page } from "@playwright/test";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import { todayHeading } from "./today.js";

/** Signs a seeded persona in through the real form and waits for Today's own content. */
export async function signInAs(page: Page, key: string) {
  const account = qaFixtureAccounts.find((candidate) => candidate.key === key);
  if (!account) throw new Error(`The ${key} QA fixture is required.`);
  await page.goto("/login");
  // The page paints before its script takes over the form, which can drop what was typed.
  await expect(async () => {
    await page.getByLabel("Email", { exact: true }).fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(account.email);
  }).toPass();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(todayHeading(page)).toBeVisible({ timeout: 30_000 });
}
