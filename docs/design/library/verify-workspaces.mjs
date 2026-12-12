// Run after build.mjs to check the offline kits from their normal entry points.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const kit = new URL("../design-kit.html", import.meta.url);
const brand = new URL("../brand-kit.html", import.meta.url);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const workspace of ["mail", "tasks", "calendar", "finances"]) {
    const entry = { mail: "reader", tasks: "editor", calendar: "timeline", finances: "account" }[
      workspace
    ];
    kit.hash = "workspace-" + workspace + "-" + entry;
    await page.goto(kit.href);
    const selected = page.locator("#collection");
    await page.waitForFunction(
      (value) =>
        document.querySelector("#library-tools").shadowRoot?.querySelector("select")?.value ===
        value,
      workspace,
    );
    assert.equal(await selected.inputValue(), workspace);
    assert.equal(await page.locator(".family:visible").count(), 1);
    await page
      .frameLocator(kit.hash + " iframe")
      .locator("#root > *")
      .first()
      .waitFor();
  }
  await page.goto(brand.href + "#applications");
  const tasks = page.frameLocator('iframe[title="Tasks workspace preview"]');
  await tasks.locator('.workspace-icon[data-workspace="tasks"]').waitFor();
  await tasks.getByRole("button", { name: "add task" }).click();
  await tasks.getByLabel("task name").fill("Pack sketchbook");
  await tasks.getByRole("button", { name: "save task" }).click();
  await tasks.getByRole("checkbox", { name: "Complete Pack sketchbook" }).check();
  const preview = new URL("preview.html", import.meta.url);
  await page.goto(preview.href + "#workspace-tasks-item");
  await page.locator('[data-slot="task-item"]').waitFor();
  await page.goto(preview.href + "#workspace-tasks-reminder");
  await page.locator('[data-slot="reminder-item"]').waitFor();
  assert.equal(await page.locator('[data-slot="task-item"]').count(), 0);
  await page.goto(brand.href + "#themes");
  const workspacePicker = page.locator("#themes [data-workspace-picker]");
  for (const workspace of ["mail", "calendar", "finances"]) {
    await workspacePicker.selectOption(workspace + "-preview");
    for (const theme of ["light", "mid", "dark"]) {
      const frame = page.frameLocator('.palette[data-nohmi-theme="' + theme + '"] iframe');
      await frame.locator('.workspace-icon[data-workspace="' + workspace + '"]').waitFor();
      if (workspace === "mail") {
        await frame.getByRole("button", { name: /Maya Chen: Saturday/ }).click();
        await frame.getByRole("button", { name: "Back to inbox" }).click();
      } else if (workspace === "calendar") {
        await frame.getByRole("button", { name: "New event" }).click();
        await frame.getByRole("dialog").waitFor();
        await frame.getByPlaceholder("Event title").fill("Afternoon walk");
        await frame.getByRole("button", { name: "Create event", exact: true }).click();
        await frame.getByText("Afternoon walk", { exact: true }).waitFor();
      } else {
        await frame.getByRole("button", { name: "Spending breakdown", exact: true }).click();
        await frame.getByText("Recorded spending", { exact: true }).waitFor();
      }
    }
  }
  await page.goto(kit.href.split("#")[0] + "?theme=mid#workspace-mail-drafts");
  await page.locator("#workspace-mail-drafts .variant-picker select").selectOption("EmptyDrafts");
  await page
    .frameLocator("#workspace-mail-drafts iframe")
    .getByText("No drafts", { exact: true })
    .waitFor();
  const catalog = JSON.parse(await readFile(new URL("catalog.json", import.meta.url), "utf8"));
  const jobs = catalog
    .filter((e) => e.variants)
    .flatMap((e) =>
      e.variants.flatMap((variant) =>
        ["light", "mid", "dark"].map((theme) => ({ id: e.id, variant, theme })),
      ),
    );
  await Promise.all(
    [360, 390, 768, 1024].map(async (width) => {
      const sample = await browser.newPage({
        viewport: { width, height: 580 },
        reducedMotion: "reduce",
      });
      sample.on("pageerror", (err) => errors.push(sample.url() + " " + err.message));
      while (jobs.length) {
        const job = jobs.shift();
        preview.hash = job.id;
        preview.search = new URLSearchParams({ theme: job.theme, variant: job.variant }).toString();
        await sample.goto(preview.href);
        await sample.locator("#root > *").first().waitFor({ state: "attached" });
        const visible = sample
          .locator("body")
          .getByRole("button")
          .or(sample.locator("body :is(input,select,textarea)"));
        assert.ok(
          (await sample.locator("body").innerText()).trim() || (await visible.count()),
          job.id + " is blank",
        );
        assert.equal(await sample.locator("html").getAttribute("data-nohmi-theme"), job.theme);
        assert.ok(
          await sample.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          job.id + " overflows at " + width,
        );
      }
      await sample.close();
    }),
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
