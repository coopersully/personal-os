// Run after build.mjs to check the offline kits from their normal entry points.

import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const kit = new URL("../design-kit.html", import.meta.url);
const brand = new URL("../brand-kit.html", import.meta.url);
// The offline kits also link to source files outside the generated catalog.
for (const documentUrl of [brand, kit, new URL("preview.html", import.meta.url)]) {
  const html = await readFile(documentUrl, "utf8");
  for (const [, path] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const target = new URL(path, documentUrl);
    if (target.protocol === "file:") await access(target);
  }
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  async function assertCenteredIndicator(select) {
    const offset = await select.evaluate((node) => {
      const glyph = node.parentElement
        .querySelector('[data-slot="native-select-icon"]')
        .getBoundingClientRect();
      const field = node.getBoundingClientRect();
      return Math.abs(glyph.y + glyph.height / 2 - field.y - field.height / 2);
    });
    assert.ok(offset <= 1, "Select chevron is off center by " + offset + "px");
  }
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
    await assertCenteredIndicator(selected);
    assert.equal(await selected.inputValue(), workspace);
    assert.equal(await page.locator(".family:visible").count(), 1);
    await page
      .frameLocator(kit.hash + " iframe")
      .first()
      .locator(workspace === "tasks" ? '[role="dialog"]' : "#root > *")
      .first()
      .waitFor();
  }
  await page.goto(brand.href + "#applications");
  const tasks = page.frameLocator('iframe[title="Tasks workspace preview"]');
  await tasks.locator('.workspace-icon[data-workspace="tasks"]').waitFor();
  const firstRow = tasks.locator(".task-workspace-row").first();
  const secondRow = tasks.locator(".task-workspace-row").nth(1);
  const bounds = await firstRow.boundingBox();
  assert.equal(Math.round((await secondRow.boundingBox()).y - bounds.y - bounds.height), 0);
  assert.equal(await secondRow.evaluate((row) => getComputedStyle(row).borderTopWidth), "1px");
  await firstRow.getByRole("button", { name: "Return library books options" }).click();
  await tasks.getByRole("menuitem", { name: "Open task" }).waitFor();
  await page.keyboard.press("Escape");
  await firstRow.click({ position: { x: 2, y: bounds.height - 3 } });
  await tasks.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await tasks.getByRole("button", { name: "Add task" }).click();
  await tasks.getByLabel("Task", { exact: true }).fill("Pack sketchbook");
  await tasks.getByRole("button", { name: "Create task" }).click();
  await tasks.getByRole("checkbox", { name: "Complete Pack sketchbook" }).check();
  const preview = new URL("preview.html", import.meta.url);
  await page.goto(preview.href + "#workspace-tasks-item");
  await page.locator('[data-slot="task-item"]').waitFor();
  await page.goto(preview.href + "#workspace-tasks-reminder");
  await page.locator('[data-slot="reminder-item"]').waitFor();
  assert.equal(await page.locator('[data-slot="task-item"]').count(), 0);
  await page.goto(brand.href + "#themes");
  await expect(page.locator(".palette h3")).toHaveText(["Paper", "Graphite"]);
  await expect(page.locator("#agents iframe")).toHaveCount(0);
  for (const width of [390, 958]) {
    await page.setViewportSize({ width, height: 881 });
    for (const card of await page.locator(".palette").all()) {
      const name = await card.locator("h3").textContent();
      const trigger = card.getByRole("button", { name: "View " + name + " color values" });
      await expect(card.locator(".theme-library")).toHaveCount(0);
      const controlOffset = () =>
        card.evaluate((node) => {
          const button = node.querySelector("[data-color-values] button").getBoundingClientRect();
          const swatches = node.querySelector(".swatches").getBoundingClientRect();
          return Math.round(button.top + button.height / 2 - swatches.top - swatches.height / 2);
        });
      const initialOffset = await controlOffset();
      assert.ok(Math.abs(initialOffset) <= 2, "Color inspector must align with the swatches");
      await trigger.click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      assert.equal(
        await dialog.getAttribute("data-presentation"),
        width < 768 ? "drawer" : "dialog",
      );
      assert.equal(await dialog.locator("dt i").count(), 18);
      assert.equal(await dialog.locator(".kit-token-group h3").count(), 4);
      assert.equal(await controlOffset(), initialOffset);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      await expect(trigger).toBeFocused();
    }
  }
  await page.setViewportSize({ width: 360, height: 800 });
  const workspacePicker = page.locator("#themes [data-workspace-picker]");
  await assertCenteredIndicator(workspacePicker);
  for (const workspace of ["mail", "calendar", "finances"]) {
    await workspacePicker.selectOption(workspace + "-preview");
    for (const theme of ["light", "dark"]) {
      const frame = page.frameLocator('.palette[data-nohmi-theme="' + theme + '"] iframe');
      await frame.locator('.workspace-icon[data-workspace="' + workspace + '"]').waitFor();
      if (workspace === "mail") {
        await frame.getByRole("button", { name: /Maya Chen: Saturday/ }).click();
        await frame.getByRole("button", { name: "Back to conversations" }).click();
      } else if (workspace === "calendar") {
        await frame.getByRole("button", { name: "Create event", exact: true }).click();
        await frame.getByRole("dialog").waitFor();
        await frame.getByPlaceholder("Event title").fill("Afternoon walk");
        await frame
          .getByRole("dialog")
          .getByRole("button", { name: "Create event", exact: true })
          .click();
        await frame.getByText("Afternoon walk", { exact: true }).waitFor();
      } else {
        await frame.getByRole("button", { name: "Spending breakdown", exact: true }).click();
        await frame.getByText("Recorded spending", { exact: true }).waitFor();
      }
    }
  }
  await page.goto(kit.href.split("#")[0] + "?theme=mid#workspace-mail-drafts");
  await expect(page.locator("#workspace-mail-drafts iframe")).toHaveCount(2);
  await page
    .frameLocator("#workspace-mail-drafts iframe")
    .nth(1)
    .getByText("No drafts", { exact: true })
    .waitFor();
  // Exercise both top-level guidance and a source inspector inside a catalog entry.
  for (const width of [390, 1100]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ["light", "mid", "dark"]) {
      for (const [documentUrl, hash, triggerSelector] of [
        [brand, "agents", "#agents [data-kit-inspector] button"],
        [kit, "workspace-mail-reader", "#workspace-mail-reader [data-kit-inspector] button"],
      ]) {
        const url = new URL(documentUrl);
        url.hash = hash;
        if (documentUrl === brand && theme === "mid") continue;
        url.search = new URLSearchParams({ theme });
        await page.goto(url.href);
        const trigger = page.locator(triggerSelector).first();
        await trigger.click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        assert.equal(
          await dialog.getAttribute("data-presentation"),
          width < 768 ? "drawer" : "dialog",
        );
        assert.equal(await page.locator("html").getAttribute("data-nohmi-theme"), theme);
        const source = dialog.locator("a[href]").first();
        assert.equal(
          await source.evaluate((node) => getComputedStyle(node).textDecorationLine),
          "none",
        );
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
        await expect(trigger).toBeFocused();
      }
    }
  }
  const catalog = JSON.parse(await readFile(new URL("catalog.json", import.meta.url), "utf8"));
  const jobs = catalog
    .filter((e) => e.id.startsWith("workspace-"))
    .flatMap((e) =>
      (e.variants ?? ["default"]).flatMap((variant) =>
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
        await sample
          .locator("#root > *")
          .first()
          .waitFor({ state: "attached" })
          .catch((cause) => {
            throw new Error(
              `Failed to render ${job.id} (${job.variant}, ${job.theme}, ${width}px): ${errors.join("; ")}`,
              { cause },
            );
          });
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
