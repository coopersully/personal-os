import type { Page } from "@playwright/test";

/** Today opens on a one-line verdict read from the shared glance (docs/product/today.md). */
export const todayVerdict =
  /things? needs? you|quick decisions?|You’re clear|Nothing needs you so far|Nothing left for today|Set up a workspace|can't see your workspaces/;

export const todayHeading = (page: Page) =>
  page.getByRole("heading", { name: todayVerdict }).first();
