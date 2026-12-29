import { expect, test } from "@playwright/test";
import { signInAs } from "./session.js";

test("transaction amounts fit inside the actual ledger pane while the window changes", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The desktop layout crosses the chat and navigation breakpoints.");
  await signInAs(page, "demo-full");
  await page.goto("/finances/transactions");
  const row = page.getByRole("button", { name: /unknown popup/i }).first();
  const amount = row.getByText(/[+−]\$[\d,]+\.\d{2}/).first();
  await expect(amount).toBeVisible();
  for (const width of [768, 820, 900, 1024, 1100, 1160, 1200, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(
        () =>
          amount.evaluate((node) => {
            const row = node.closest('[role="button"],button');
            const main = node.closest("main");
            if (!row || !main) return false;
            const cell = node.getBoundingClientRect();
            const edge = Math.min(
              row.getBoundingClientRect().right,
              main.getBoundingClientRect().right,
              innerWidth,
            );
            return (
              cell.width > 0 &&
              cell.right <= edge + 1 &&
              cell.left >= row.getBoundingClientRect().left - 1 &&
              node.scrollWidth <= node.clientWidth + 1
            );
          }),
        { message: `amount is readable at ${width}px` },
      )
      .toBe(true);
  }
});

test("paused typing keeps search, filters and money units in the transaction address", async ({
  page,
}) => {
  await signInAs(page, "demo-full");
  await page.goto("/finances/transactions");
  await page.getByRole("button", { name: "Search transactions", exact: true }).click();
  const search = page.getByRole("textbox", { name: "Search transactions" });
  await search.fill("unk");
  await expect(page).toHaveURL(/search=unk/);
  await expect(search).toBeFocused();
  await page.keyboard.type("nown");
  await expect(search).toHaveValue("unknown");
  await expect(page).toHaveURL(/search=unknown/);
  await page.getByRole("button", { name: /^Filters and sort/ }).click();
  const field = page.getByLabel("At least", { exact: true });
  await field.fill("5");
  await expect(page).toHaveURL(/minAmount=5/);
  await expect(field).toBeFocused();
  await page.keyboard.type("0");
  await expect(field).toHaveValue("50");
  await expect(page).toHaveURL(/minAmount=50/);
  await expect(page).toHaveURL(/amountCurrency=USD/);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.reload();
  await expect(search).toHaveValue("unknown");
  await page.getByRole("button", { name: /^Filters and sort/ }).click();
  await expect(field).toHaveValue("50");
  await field.fill("");
  await expect(page).not.toHaveURL(/minAmount|amountCurrency/);
});

test("bill amounts and actions have separate space on short rows", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Exercise the narrow recurring-cost layout.");
  await signInAs(page, "demo-full");
  await page.goto("/finances/subscriptions");
  const bill = page.getByRole("listitem", { name: "Apartment rent" });
  const action = bill.getByRole("button", { name: /statement for Apartment rent/ });
  await expect(action).toBeVisible();
  await bill.getByText("Calculation and source details").click();
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() =>
        bill.evaluate((node) => {
          const body = node.querySelector('[data-slot="item-content"]');
          const actions = node.querySelector('[data-slot="item-actions"]');
          if (!body || !actions) return false;
          const a = body.getBoundingClientRect(),
            b = actions.getBoundingClientRect();
          return (
            a.width >= 150 &&
            (a.bottom <= b.top || a.right <= b.left) &&
            node.scrollWidth <= node.clientWidth + 1 &&
            [...body.querySelectorAll("dd,summary")].every(
              (value) => value.scrollWidth <= value.clientWidth + 1,
            )
          );
        }),
      )
      .toBe(true);
  }
});
