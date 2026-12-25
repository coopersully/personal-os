import type { Page } from "@playwright/test";

/**
 * Today opens on a sentence about the day (docs/product/today.md). The greeting shown while it
 * loads has no full stop.
 */
export const todayHeading = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("heading", { name: /[.!?]$|Set up a workspace|can't see your workspaces/ })
    .first();
