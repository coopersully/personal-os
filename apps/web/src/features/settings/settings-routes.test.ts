import { expect, it } from "vitest";
import { settingsPath } from "./settings-routes";

it("builds a Settings page's address, with its parent page when it has one", () => {
  expect(settingsPath("calendar")).toBe("/settings?page=calendar");
  expect(settingsPath("ritual-morning")).toBe("/settings?page=rituals&subpage=ritual-morning");
});

it("sends the old names to the pages that replaced them", () => {
  expect(settingsPath("motives")).toBe("/settings?page=goals");
  expect(settingsPath("ritual-data")).toBe("/settings?page=rituals");
});
