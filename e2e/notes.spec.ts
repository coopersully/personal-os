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

test("words show their look as they are typed, and whole lines are picked, moved, changed and copied", async ({
  page,
  context,
  hasTouch,
}, { project }) => {
  test.setTimeout(90_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signInAs(page, "demo-full");
  await page.goto("/notes");
  await page.getByRole("button", { name: "New page", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await page.keyboard.type(`Winter ${project.name}`);
  await page.keyboard.press("Enter");
  const words = page.getByRole("textbox", { name: "Page" });
  await page.keyboard.type("Keep it **slow** and `dry`");
  await expect(words.locator("strong")).toHaveText("slow");
  await expect(words.locator("code")).toHaveText("dry");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- Drums");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Bass");
  await expect(words).not.toContainText("**");

  // Esc picks the line, Shift and an arrow the one above, and both move past the first line.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(words).toHaveText(/Drums\s*Bass\s*Keep it slow and dry/);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(words).toHaveText(/Keep it slow and dry\s*Drums\s*Bass/);

  // The grip of a picked line changes every picked line. By touch the grip gives way to the bar.
  if (hasTouch) await page.keyboard.press("ControlOrMeta+Alt+4");
  else {
    await words.getByText("Drums").hover();
    await page.getByRole("button", { name: "Move or change this line" }).click();
    await page.getByText("Turn into", { exact: true }).click();
    await page.getByText("To-do", { exact: true }).click();
  }
  await expect(words.getByRole("checkbox")).toHaveCount(2);

  // What is copied comes back with its look.
  await words.getByText("Keep it").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+c");
  await words.getByText("Bass").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const saved = page.waitForResponse(
    (response) =>
      ["POST", "PUT"].includes(response.request().method()) &&
      response.request().postData()?.split('"todo"').length === 5,
  );
  await page.keyboard.press("ControlOrMeta+v");
  await expect(words.locator("strong")).toHaveCount(2);
  await expect(words.getByRole("checkbox")).toHaveCount(4);
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(words.locator("strong")).toHaveCount(2);
  await expect(words.getByRole("checkbox")).toHaveCount(4);
});

test("a page shows what is around it, and two stand side by side", async ({ page, hasTouch }, {
  project,
}) => {
  test.setTimeout(90_000);
  await signInAs(page, "demo-full");
  const title = `Harbor plan ${project.name}`;
  const make = async (body: object) => {
    const made = await page.request.post("/v1/notes/pages", { data: body });
    expect(made.ok()).toBe(true);
    return (await made.json()).page.id as string;
  };
  const id = await make({ title, markdown: "Start at the pier." });
  const from = `Ferry times ${project.name}`;
  await make({ title: from, markdown: `Leave early, see [the plan](nohmi:page/${id}) first.` });
  const names = `Rain list ${project.name}`;
  await make({ title: names, markdown: `Bring boots for the ${title} walk.` });
  await page.goto(`/notes/page?id=${id}`);
  await expect(page.getByText("Leave early, see")).toBeVisible();
  await page.getByRole("button", { name: `Link this page in ${names}` }).click();
  await expect(page.getByText("Mentioned, not linked")).toHaveCount(0);
  await expect(page.getByText("Bring boots for the")).toBeVisible();
  if (hasTouch) return;

  await page
    .getByRole("main")
    .getByRole("button", { name: `Open ${from}` })
    .click({ modifiers: ["ControlOrMeta"] });
  const beside = page.getByRole("region", { name: "Beside" });
  await expect(beside.getByLabel("Title", { exact: true })).toHaveValue(from);
  // Resting on a link shows how its page begins.
  await beside.getByRole("link", { name: "the plan" }).hover();
  await expect(beside.getByText("Start at the pier.")).toBeVisible();
  // Words go into the half they are typed in.
  await beside.getByText("Leave early").click();
  await page.keyboard.press("End");
  const saved = page.waitForResponse((response) => response.request().method() === "PUT");
  await page.keyboard.type(" At ten.");
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(beside.getByText("At ten.")).toBeVisible();
  await beside.getByRole("button", { name: "Close this page" }).click();
  await expect(beside).toHaveCount(0);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
});
