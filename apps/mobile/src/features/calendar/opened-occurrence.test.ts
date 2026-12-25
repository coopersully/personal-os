import type { CalendarEvent } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  asOpened,
  forgetOccurrence,
  openedOccurrence,
  rememberOccurrence,
} from "./opened-occurrence";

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
  const time = openedOccurrence();
  expect(asOpened(series, time)).toEqual(opened);
  expect(asOpened({ ...series, id: "other" }, time).startsAt).toBe(series.startsAt);
  const changed = { ...series, updatedAt: "2026-12-26T00:00:00.000Z" };
  expect(asOpened(changed, time)).toBe(changed);
  expect(asOpened(undefined, time)).toBeUndefined();
});

it("keeps nothing for an event that happens once", () => {
  rememberOccurrence({ ...opened, recurrence: [] });
  expect(asOpened(series, openedOccurrence())).toBe(series);
});

it("hands a time to one page only, so the event's address alone opens its own record", () => {
  rememberOccurrence(opened);
  forgetOccurrence();
  expect(asOpened(series, openedOccurrence())).toBe(series);
});
