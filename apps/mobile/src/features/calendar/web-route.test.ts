import { expect, it } from "vitest";
import { expoCalendarDestination, isExpoCalendarRoute } from "./web-route";

const id = "f1000000-0000-4000-8000-0000000000c9";
it.each([
  "view=day",
  "view=agenda&date=2026-11-27",
  `event=${id}`,
  `view=day&event=${id}`,
  `view=agenda&event=${id}`,
  // The workspace search link (inventory A-C7, D-3), as written and in canonical order.
  `follow=0&date=2026-11-17&event=${id}`,
  `date=2026-11-17&event=${id}&follow=0`,
  // The desktop grid writes `follow` on load and `weekends` when toggled; its Day button keeps them.
  "view=day&date=2026-11-17&follow=1",
  "date=2026-11-17&view=day&weekends=0&follow=0",
  "view=agenda&weekends=1",
  // Daylight-saving boundaries are ordinary local dates.
  "view=day&date=2026-03-08",
  "view=day&date=2026-11-01",
  "view=day&date=2028-02-29",
  // The default layout (inventory A-C3): bare, and the shapes the desktop grid writes on load.
  "",
  "follow=0",
  "weekends=1&follow=1",
  "date=2026-11-17",
  "date=2026-11-17&follow=1&weekends=0",
  // Week and month grids (inventory A-C4), with their options and an event open over them.
  "view=week",
  "view=month",
  "view=week&date=2026-11-17&follow=1",
  "weekends=0&view=week&date=2026-11-17",
  "view=month&date=2026-02-01&weekends=1",
  `view=week&event=${id}`,
])("owns %s", (s) => expect(isExpoCalendarRoute("/calendar", s)).toBe(true));

it.each([
  "view=year",
  "view=week&view=month",
  "view=month&date=2026-02-30",
  "view=week&layout=desktop",
  "view=month&review=open",
  "review=calendar-question:abc",
  "view=day&view=agenda",
  "view=day&date=2026-02-30",
  "view=day&date=2027-02-29",
  "view=day&date=2026-13-01",
  "view=day&date=26-11-17",
  "view=day&event=x",
  "view=day&follow=yes",
  "view=day&weekends=true",
  "view=day&series=x",
  "view=day&layout=desktop",
  "view=day&review=open",
  `event=${id}&review=open`,
])("keeps desktop behavior for %s", (s) => expect(isExpoCalendarRoute("/calendar", s)).toBe(false));

it("only claims the Calendar root and returns the parsed destination", () => {
  expect(isExpoCalendarRoute("/calendar/review", "view=day")).toBe(false);
  expect(isExpoCalendarRoute("/calendar-event", `id=${id}`)).toBe(false);
  expect(
    expoCalendarDestination(
      "/calendar",
      new URLSearchParams(`follow=0&date=2026-11-17&event=${id}`),
    ),
  ).toEqual({ family: "calendar", date: "2026-11-17", event: id, follow: false });
});
