import { expect, test } from "@playwright/test";
import { signInAs } from "./session.js";

test("Mail search preserves a live composer and browser Back asks before discarding it", async ({
  page,
  isMobile,
}) => {
  await signInAs(page, "qa-loaded");
  await page.goto("/mail");
  const summary = page.getByRole("button", { name: "Dismiss summary" });
  await expect(page.getByRole("button", { name: "New message", exact: true })).toBeVisible();
  if (isMobile || (await summary.isVisible())) {
    await summary.click();
    await expect(summary).toBeHidden();
  }
  await page.getByRole("button", { name: "New message", exact: true }).click();
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  await field("To").fill("Maya <maya@example.test>");
  await field("Subject").fill("Plans");
  await field("Message").fill("Save this text");
  const openSearch = page.getByRole("button", { name: "Search Mail", exact: true });
  if (isMobile) await openSearch.tap();
  else await openSearch.click();
  const search = field("Search Mail");
  await expect(search).toBeFocused();
  // The composer can still deliver a scroll event from revealing Message after focus moves.
  // A browser scroll must not dismiss the keyboard belonging to the header.
  await field("Message").evaluate((input) => {
    let pane = input.parentElement;
    while (pane && !["auto", "scroll"].includes(getComputedStyle(pane).overflowY))
      pane = pane.parentElement;
    if (!pane) throw new Error("Composer scroll area is missing");
    pane.dispatchEvent(new Event("scroll"));
  });
  await expect(search).toBeFocused();
  await search.fill("account:unmatchedzz");
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("q")?.startsWith("~mail-search-") === true,
  );
  const unmatched = new URL(page.url()).searchParams.get("q");
  await expect(search).toBeFocused();
  await expect(field("To")).toHaveValue("Maya <maya@example.test>");
  await expect(field("Subject")).toHaveValue("Plans");
  await expect(field("Message")).toHaveValue("Save this text");
  await search.selectText();
  await page.keyboard.type("board", { delay: 100 });
  await expect(search).toHaveValue("board");
  await expect(search).toBeFocused();
  await expect(field("To")).toHaveValue("Maya <maya@example.test>");
  await expect(field("Subject")).toHaveValue("Plans");
  await expect(field("Message")).toHaveValue("Save this text");
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("q") !== unmatched &&
      url.searchParams.get("q")?.startsWith("~mail-search-") === true,
  );
  const before = page.url();
  const back = async (accept: boolean) => {
    const dialog = page.waitForEvent("dialog", { timeout: 7000 });
    await page.evaluate(() => window.history.back());
    const confirmation = await dialog;
    expect(confirmation.message()).toMatch(/Discard changes/);
    if (accept) await confirmation.accept();
    else await confirmation.dismiss();
  };
  await back(false);
  await expect(page).toHaveURL(before);
  await expect(field("Message")).toHaveValue("Save this text");
  await back(true);
  await expect(field("Message")).toHaveCount(0);
  await expect(page).toHaveURL(/\/mail$/);
});

test("Compose never intercepts Star on a scrolled short phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await signInAs(page, "qa-loaded");
  await page.goto("/mail");
  const star = page.getByRole("button", {
    name: "Star Action needed: travel approval",
    exact: true,
  });
  await expect(star).toBeAttached();
  // The fresh seeded inbox opens its summary after the first rows mount.
  const summary = page.getByRole("button", { name: "Dismiss summary" });
  await summary.click();
  await expect(summary).toBeHidden();
  await expect(page.getByRole("button", { name: "New message", exact: true })).toBeVisible();
  const hits = async () =>
    star.evaluate((element) => {
      const r = element.getBoundingClientRect();
      return [r.left + 2, r.left + r.width / 2, r.right - 2].map((x) =>
        element.contains(document.elementFromPoint(x, r.top + r.height / 2)),
      );
    });
  // Reproduce the original scroll offset. The action row must never cover the scrolling pane.
  const separated = () =>
    star.evaluate((element) => {
      const compose = document.querySelector('[aria-label="New message"]');
      let region = element.parentElement;
      while (region && !["auto", "scroll"].includes(getComputedStyle(region).overflowY))
        region = region.parentElement;
      if (!region || !compose) return false;
      region.scrollTop = 147;
      return region.getBoundingClientRect().bottom <= compose.getBoundingClientRect().top;
    });
  await expect.poll(separated).toBe(true);
  await star.scrollIntoViewIfNeeded();
  await expect.poll(hits).toEqual([true, true, true]);
});
