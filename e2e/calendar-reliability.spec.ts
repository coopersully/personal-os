import { expect, test } from "@playwright/test";
import { signInAs } from "./session.js";

test("calendar keeps its axes, an hour of usable timeline and the event that opened detail", async ({
  page,
}) => {
  test.setTimeout(100_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, "demo-full");
  await page.goto("/calendar?view=week&follow=0");
  const pane = page.locator("[data-calendar-grid] [data-workspace-scroll]");
  const events = pane.getByTestId("calendar-timeline-event");
  await expect(events.first()).toBeVisible({ timeout: 30_000 });
  const rail = pane.getByTestId("calendar-home-time-rail");
  await pane.evaluate((node) => {
    node.scrollLeft = node.scrollWidth;
  });
  await expect
    .poll(() => rail.evaluate((node) => node.getBoundingClientRect().left))
    .toBeGreaterThanOrEqual(0);
  const opened = events.last();
  await opened.evaluate((element) => element.scrollIntoView({ inline: "end", block: "center" }));
  const scroll = () => pane.evaluate((node) => [node.scrollLeft, node.scrollTop]);
  const position = await scroll();
  await opened.click();
  await page.getByRole("button", { name: "Close event" }).first().click();
  await expect(opened).toBeFocused();
  await expect.poll(scroll).toEqual(position);
  // Width inside a lane matters even when the full page does not overflow.
  await expect
    .poll(() =>
      events.evaluateAll((buttons) =>
        buttons.every((button) => {
          const time = button.querySelector("span > span");
          return (
            button.scrollHeight <= button.clientHeight &&
            (!time || time.scrollWidth <= time.clientWidth)
          );
        }),
      ),
    )
    .toBe(true);
  for (const viewport of [
    { width: 844, height: 390 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(viewport);
    for (const comparison of [false, true]) {
      if (comparison) await page.getByRole("button", { name: "Add comparison zone" }).click();
      const height = await rail.evaluate((el) => el.getBoundingClientRect().height / 24);
      await expect
        .poll(() =>
          rail.evaluate((el) => {
            const scroll = el.closest("[data-workspace-scroll]");
            const header = el.previousElementSibling;
            if (!scroll || !header) return 0;
            return (
              Math.min(scroll.getBoundingClientRect().bottom, window.innerHeight) -
              header.getBoundingClientRect().bottom
            );
          }),
        )
        .toBeGreaterThanOrEqual(height);
      await expect
        .poll(() =>
          page.evaluate(() =>
            Math.max(
              document.documentElement.scrollWidth - innerWidth,
              document.documentElement.scrollHeight - innerHeight,
            ),
          ),
        )
        .toBeLessThanOrEqual(0);
      if (viewport.width === 844) {
        const navigation = page.getByRole("navigation", { name: "Workspace navigation" });
        const account = navigation.getByRole("button", { name: "Account menu" });
        await account.scrollIntoViewIfNeeded();
        await expect(account).toBeInViewport({ ratio: 1 });
        await expect.poll(() => navigation.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
      }
      const arrows = await page
        .getByRole("toolbar", { name: "Calendar week navigation" })
        .getByRole("button", { name: /^(Previous|Next) week$/ })
        .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().top));
      expect(arrows).toHaveLength(2);
      expect(arrows[0]).toBe(arrows[1]);
      if (comparison) await page.getByRole("button", { name: "Remove comparison" }).click();
    }
  }
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(page.getByRole("toolbar", { name: "Calendar month navigation" })).toBeVisible();
  await pane.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect
    .poll(() =>
      pane.evaluate((node) =>
        Math.abs(
          (node.firstElementChild?.getBoundingClientRect().top ?? 0) -
            node.getBoundingClientRect().top,
        ),
      ),
    )
    .toBeLessThan(1);
});

test("every calendar view fills the same frame, and the hours never stop short", async ({
  page,
}) => {
  test.setTimeout(100_000);
  await signInAs(page, "demo-full");
  await page.goto("/calendar?view=day");
  const frame = page.locator("[data-calendar-grid]");
  const views = frame.getByRole("group", { name: "Calendar view" });
  await expect(views).toBeVisible({ timeout: 30_000 });
  const box = async () => {
    const [outer, title, choices] = await Promise.all([
      frame.boundingBox(),
      frame.getByRole("heading").first().boundingBox(),
      views.boundingBox(),
    ]);
    return { outer, title: [title?.x, title?.y], choices: [choices?.x, choices?.y] };
  };
  const first = await box();
  for (const view of ["Agenda", "Next", "Week", "Month", "Day"]) {
    await views.getByRole("button", { name: view, exact: true }).click();
    await expect(views.getByRole("button", { name: view, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await box()).toEqual(first);
    await expect(frame.locator("[data-calendar-today-line]")).toContainText("Today");
  }
  // A page taller than a day's hours still draws them to its bottom edge.
  await page.setViewportSize({ width: 1100, height: 1700 });
  const pane = frame.locator("[data-workspace-scroll]");
  await expect
    .poll(() =>
      pane.evaluate((node) => {
        const last = node.querySelector('[data-grid-slot="1380"]');
        return Math.abs(
          (last?.getBoundingClientRect().bottom ?? 0) - node.getBoundingClientRect().bottom,
        );
      }),
    )
    .toBeLessThan(2);
});

test("dragging over empty hours names a new event in place, and its bottom edge makes it longer", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Drawing needs a mouse.");
  test.setTimeout(100_000);
  await signInAs(page, "demo-full");
  // A week with nothing in it, away from the fixture's own events.
  await page.goto("/calendar?view=week&date=2027-06-16&follow=0");
  const frame = page.locator("[data-calendar-grid]");
  const slot = frame.locator('[data-day="2027-06-16"][data-grid-slot="840"]');
  await expect(slot).toBeVisible({ timeout: 30_000 });
  await slot.scrollIntoViewIfNeeded();
  const drag = async (x: number, from: number, to: number) => {
    await page.mouse.move(x, from);
    await page.mouse.down();
    await page.mouse.move(x, (from + to) / 2);
    await page.mouse.move(x, to);
    await page.mouse.up();
  };
  const hour = await slot.boundingBox();
  if (!hour) throw new Error("The hour has no place on the page.");
  const x = hour.x + hour.width / 2;
  await drag(x, hour.y + 2, hour.y + hour.height * 1.5);
  await page.keyboard.type("Garden party");
  await page.keyboard.press("Enter");
  const event = frame.getByRole("button", { name: /^Garden party, / });
  await expect(event).toHaveAttribute("aria-label", /2:00 PM – 3:30 PM/);
  await expect(page).toHaveURL(/view=week/);

  const drawn = await event.boundingBox();
  if (!drawn) throw new Error("The event has no place on the page.");
  const edge = drawn.y + drawn.height - 3;
  await drag(x, edge, edge + hour.height);
  await expect(event).toHaveAttribute("aria-label", /2:00 PM – 4:30 PM/);
});
