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

test("a page is linked, found and searched without leaving the keyboard", async ({ page }, {
  project,
}) => {
  test.setTimeout(90_000);
  // Both sizes write in the same account.
  const walk = `Alfama walk ${project.name}`;
  const plan = `Lisbon plan ${project.name}`;
  await signInAs(page, "demo-full");
  await page.goto("/notes");
  // The keys answer once the workspace is there.
  await expect(page.getByRole("button", { name: "New page", exact: true })).toBeVisible();
  const day = page.waitForResponse((response) => response.url().includes("/v1/notes/days/"));
  await page.keyboard.press("ControlOrMeta+d");
  expect((await day).ok()).toBe(true);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(/day, /);

  const box = page.getByLabel("Go to a page or do something");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(box).toBeFocused();
  await page.keyboard.type(plan);
  await page.getByRole("option", { name: `New page “${plan}”` }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(plan);
  await page.getByRole("button", { name: "Write at the end of the page" }).click();
  await page.keyboard.type(`Ask about [[${walk}`);
  await expect(page.getByRole("button", { name: `Link New page “${walk}”` })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: `Link New page “${walk}”` })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("main").getByRole("link", { name: walk })).toBeVisible();

  // Chosen from the box, the find field gets the keyboard the box had.
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("find on");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Find on this page")).toBeFocused();
  await page.keyboard.type(walk.toLowerCase());
  await expect(page.getByText("1 of 1", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type(walk.toLowerCase());
  await expect(page.getByRole("option", { name: walk, exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(walk);
});
