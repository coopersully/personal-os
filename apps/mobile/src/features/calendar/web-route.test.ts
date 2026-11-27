import { expect, it } from "vitest";
import { isExpoCalendarRoute } from "./web-route";

const id = "f1000000-0000-4000-8000-0000000000c9";
it.each([
  "view=day",
  "view=agenda&date=2026-11-27",
  `event=${id}`,
  `view=day&event=${id}`,
])("owns %s", (s) => expect(isExpoCalendarRoute("/calendar", s)).toBe(true));
it.each([
  "",
  "view=week",
  "view=month",
  "view=day&weekends=0",
  "view=day&date=2026-02-30",
  "view=day&event=x",
  "view=day&series=x",
])("keeps desktop behavior for %s", (s) => expect(isExpoCalendarRoute("/calendar", s)).toBe(false));
