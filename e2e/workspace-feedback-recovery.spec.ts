import { expect, type Page, test } from "@playwright/test";
import { todayHeading } from "./today.js";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("demo+full@nohmi.test");
  await page.getByLabel("Password", { exact: true }).fill("#%YxqD2Kz%8S#3");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(todayHeading(page)).toBeVisible({ timeout: 30_000 });
}

test("finance action errors use Sonner and read recovery retains the workspace", async ({
  page,
}, info) => {
  await login(page);
  await page.goto("/finances/cashflow?view=subscriptions");
  const pause = page.getByRole("button", { name: /^Pause / }).first();
  await expect(pause).toBeVisible();
  const name = await pause.getAttribute("aria-label");
  let writes = 0;
  await page.route("**/v1/finances/recurring-items", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    writes++;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "internal_error", message: "Unavailable", requestId: "qa-recurring" },
      }),
    });
  });
  await pause.scrollIntoViewIfNeeded();
  const main = page.locator("#main-content");
  const before = await main.boundingBox();
  await pause.click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: /Couldn’t confirm whether we could save this recurring payment/ }),
  ).toBeVisible();
  await expect(main.locator('[data-slot="alert"]')).toHaveCount(0);
  const after = await main.boundingBox();
  expect(after?.y).toBe(before?.y);
  expect(after?.height).toBe(before?.height);
  await expect(page.getByRole("button", { name: name ?? /^Pause / }).first()).toBeEnabled();
  expect(writes).toBe(1);
  await page.screenshot({
    path: info.outputPath("finance-action-error.png"),
    fullPage: false,
    animations: "disabled",
    scale: "css",
  });
  await page.unroute("**/v1/finances/recurring-items");
  await page.route("**/v1/finances/recurring-items", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "internal_error", message: "Unavailable", requestId: "qa-read" },
      }),
    }),
  );
  await page.reload();
  const recovery = page.getByRole("dialog", { name: "Let’s reconnect" });
  await expect(recovery).toBeVisible();
  await page.screenshot({
    path: info.outputPath("finance-read-error.png"),
    fullPage: false,
    animations: "disabled",
    scale: "css",
  });
  await recovery.getByRole("button", { name: "Try again" }).click();
  await expect(recovery).toBeVisible();
  await expect(recovery.getByRole("button", { name: "Try again" })).toBeEnabled();
  await page.unroute("**/v1/finances/recurring-items");
  await recovery.getByRole("button", { name: "Try again" }).click();
  await expect(recovery).not.toBeVisible();
  await expect(page.getByRole("button", { name: name ?? /^Pause / }).first()).toBeEnabled();
  expect(writes).toBe(1);
});
