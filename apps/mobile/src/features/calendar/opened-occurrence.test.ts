import type { CalendarEvent } from "@personal-os/domain";
import { expect, it } from "vitest";
import { asOpened, rememberOccurrence } from "./opened-occurrence";

const series = {
  id: "work",
  startsAt: "2026-05-18T13:30:00.000Z",
  endsAt: "2026-05-18T21:30:00.000Z",
  updatedAt: "2026-05-01T00:00:00.000Z",
  recurrence: ["RRULE:FREQ=WEEKLY"],
} as CalendarEvent;
const opened = {
  ...series,
  startsAt: "2026-12-25T14:30:00.000Z",
  endsAt: "2026-12-25T22:30:00.000Z",
};

it("shows a repeating event at the time that was opened, until the event changes", () => {
  rememberOccurrence(opened);
  expect(asOpened(series)).toEqual(opened);
  expect(asOpened({ ...series, id: "other" }).startsAt).toBe(series.startsAt);
  const changed = { ...series, updatedAt: "2026-12-26T00:00:00.000Z" };
  expect(asOpened(changed)).toBe(changed);
  expect(asOpened(undefined)).toBeUndefined();
});

it("keeps nothing for an event that happens once", () => {
  rememberOccurrence({ ...opened, recurrence: [] });
  expect(asOpened(series)).toBe(series);
});
