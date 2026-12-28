import { expect, test } from "@playwright/test";
import { signInAs } from "./session.js";

test("a page is written with Markdown marks, kept across a reload, and runs its code apart", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signInAs(page, "demo-full");
  await page.goto("/notes");
  const main = page.getByRole("main");
  await page.getByRole("button", { name: "New page", exact: true }).click();
  await expect(page).toHaveURL(/\/notes\/page/);
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  const saved = page.waitForResponse(
    (response) =>
      /\/v1\/notes\/pages(\/[^/]+\/content)?$/.test(new URL(response.url()).pathname) &&
      ["POST", "PUT"].includes(response.request().method()) &&
      !!response.request().postData()?.includes("textContent"),
  );
  await page.keyboard.type("Trip to Lisbon");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## Packing");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Passport");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```html");
  await page.keyboard.press("Enter");
  await page.keyboard.type(
    '<h1 id="x"></h1><script>try { x.textContent = parent.document.title } catch { x.textContent = "Apart" }</script>',
  );
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Trip to Lisbon");
  await main.getByRole("checkbox", { name: "Passport" }).click();
  await expect(main.getByRole("checkbox", { name: "Passport" })).toBeChecked();
  // Opening a page never runs what is on it.
  await expect(page.getByTitle("Result")).toHaveCount(0);
  await main.getByRole("button", { name: "Run", exact: true }).click();
  await expect(
    page.frameLocator('iframe[title="Result"]').getByRole("heading", { name: "Apart" }),
  ).toBeVisible();
});
