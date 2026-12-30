import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { signInAs } from "./session.js";

test("retrying after the server saved a goal creates just one record", async ({ page }) => {
  await signInAs(page, "qa-empty");
  await page.goto("/settings?page=goals");
  await page.getByRole("button", { name: "Add goal" }).click();
  const title = `Swim before work ${Date.now()}`;
  await page.getByLabel("Title", { exact: true }).fill(title);
  const ids: string[] = [];
  await page.route("**/v1/goals", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    ids.push((await response.json()).goal.id);
    if (ids.length === 1) return route.abort("connectionreset");
    await route.fulfill({ response });
  });
  const save = page.getByRole("button", { name: "Save changes" });
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn’t save" })).toBeVisible();
  await save.click();
  // The list can render underneath the editor before browser Back commits.
  await expect(page).toHaveURL(/\/settings\?page=goals$/);
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
  const goals = (await (await page.request.get("/v1/goals")).json()).goals;
  expect(goals.filter((goal: { title: string }) => goal.title === title)).toHaveLength(1);
  const saved = goals.find((goal: { id: string }) => goal.id === ids[0]);
  const removed = await page.request.delete(
    `/v1/goals/${saved.id}?expectedUpdatedAt=${encodeURIComponent(saved.updatedAt)}`,
  );
  expect(removed.status()).toBe(204);
});

test("the profile footer reserves its space above the dock at intermediate scroll positions", async ({
  page,
  isMobile,
}) => {
  await signInAs(page, "demo-full");
  await page.goto("/settings?page=profile");
  for (const width of isMobile ? [320, 390] : [768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const toggle = page.getByRole("switch", {
      name: width < 768 ? "Mail" : "Calendar",
      exact: true,
    });
    await expect(toggle).toBeAttached();
    const save = page.getByRole("button", { name: "Save changes", exact: true });
    await expect(save).toBeVisible();
    await expect
      .poll(async () =>
        toggle.evaluate((el) => {
          el.scrollIntoView({ block: "end", behavior: "instant" });
          const rect = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
          );
        }),
      )
      .toBe(true);
    const control = await toggle.boundingBox();
    const footer = await save.boundingBox();
    expect(control && footer && control.y + control.height <= footer.y).toBe(true);
  }
});

test("an empty ritual time stays editable and the error clears on correction", async ({ page }) => {
  await signInAs(page, "demo-full");
  await page.goto("/settings/rituals/edit?kind=morning");
  const time = page.getByLabel("Time", { exact: true });
  await time.fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(time).toBeFocused();
  await expect(time).toHaveAccessibleDescription(/Time is required/);
  await time.fill("08:15");
  await expect(page.getByText(/Time is required/)).toHaveCount(0);
  await page.getByRole("button", { name: "Add step", exact: true }).click();
  await expect(page.getByText("Check what you entered")).toHaveCount(0);
});

test("browser settings offer a real memory download and explain device notifications", async ({
  page,
}) => {
  await signInAs(page, "demo-full");
  await page.goto("/settings?page=memory");
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download memory export" }).click();
  const download = await file;
  expect(download.suggestedFilename()).toBe("nohmi-memory-1.json");
  expect(JSON.parse(await readFile(await download.path(), "utf8"))).toMatchObject({
    items: expect.any(Array),
  });
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Profile", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toHaveCount(0);
  await page.goto("/settings/notifications");
  await expect(page.getByText(/manage notifications on that device/)).toBeVisible();
  await expect(page.getByText(/Download for Mac/)).toHaveCount(0);
});

test("pending settings announce their own resources", async ({ page }) => {
  await signInAs(page, "demo-full");
  for (const [path, resource] of [
    ["/settings?page=mail", "mail settings"],
    ["/settings?page=finances", "finances settings"],
    ["/settings/friends", "friends"],
  ] as const) {
    let release!: () => void;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    await page.route("**/v1/**", async (route) => {
      if (!/me$|auth|setup|personal-os\/context/.test(route.request().url())) await gate;
      await route.fallback();
    });
    try {
      await page.goto(path);
      await expect(
        page.getByRole("progressbar", { name: `Loading ${resource}`, exact: true }),
      ).toHaveCount(1);
      await expect(page.getByRole("progressbar", { name: "Loading tasks" })).toHaveCount(0);
    } finally {
      release();
      await page.unroute("**/v1/**");
    }
  }
});

test("two editors can resolve a goal conflict without overwriting newer progress", async ({
  browser,
  page,
  baseURL,
}) => {
  const other = await browser.newPage(baseURL ? { baseURL } : {});
  await Promise.all([signInAs(page, "qa-empty"), signInAs(other, "qa-empty")]);
  const title = `Hike every month ${Date.now()}`;
  const created = await page.request.post("/v1/goals", {
    data: { title, description: "Choose trails" },
  });
  expect(created.ok()).toBeTruthy();
  const { goal } = await created.json();
  const saved = async () =>
    (await (await page.request.get("/v1/goals")).json()).goals.find(
      (g: { id: string }) => g.id === goal.id,
    );
  try {
    await Promise.all(
      [page, other].map(async (editor) => {
        await editor.goto("/settings?page=goals");
        await editor.getByText(title, { exact: true }).click();
        await expect(editor.getByLabel("Description", { exact: true })).toHaveValue(
          "Choose trails",
        );
      }),
    );
    const description = page.getByLabel("Description", { exact: true });
    await description.fill("Reserve a permit for Sunday");
    await other.getByLabel("Description", { exact: true }).fill("Walk on Saturday with Maya");
    await other.getByLabel("Progress (%)", { exact: true }).fill("45");
    await other.getByRole("button", { name: "Save changes" }).click();
    await expect(other).toHaveURL(/\/settings\?page=goals$/);
    const save = page.getByRole("button", { name: "Save changes" });
    await save.click();
    await expect(page.getByText(/Walk on Saturday with Maya.*45%/)).toBeVisible();
    await expect(description).toHaveValue("Reserve a permit for Sunday");
    await expect(save).toBeDisabled();
    expect(await saved()).toMatchObject({
      description: "Walk on Saturday with Maya",
      progress: 45,
    });
    await page.getByRole("button", { name: "Review my edits" }).click();
    await expect(page.getByLabel("Progress (%)", { exact: true })).toHaveValue("45");
    await save.click();
    await expect(page).toHaveURL(/\/settings\?page=goals$/);
    expect(await saved()).toMatchObject({
      description: "Reserve a permit for Sunday",
      progress: 45,
    });
  } finally {
    await other.close();
    const current = await saved();
    const removed = await page.request.delete(
      `/v1/goals/${goal.id}?expectedUpdatedAt=${encodeURIComponent(current.updatedAt)}`,
    );
    expect(removed.status()).toBe(204);
  }
});
