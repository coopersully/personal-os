import { calendarDestinationHref } from "@personal-os/client-features/navigation";
import { localDateAt } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { dispatch } from "../../navigation/dispatch";
import {
  browserCalendarDay,
  browserCalendarDestination,
  browserCalendarEventHref,
  browserCalendarHref,
  browserCalendarView,
} from "./browser-route";
import { calendarRange } from "./logic";

const id = "f1000000-0000-4000-8000-0000000000c9";
const owner = (href: string) => dispatch(href).owner;
const search = (href: string) => new URL(href, "https://nohmi.invalid").search;
const dayOf = (written: string) => {
  const day = browserCalendarDay(browserCalendarDestination(written));
  if (!day) throw new Error(`no date in ${written}`);
  return day;
};

describe("browser Calendar round trip", () => {
  it("moves between the native agenda and the desktop grid on the same date and options", () => {
    // The desktop grid's Day button keeps the keys it wrote (`follow`, `weekends`).
    const fromGrid = "/calendar?view=day&date=2026-11-17&weekends=0&follow=0";
    expect(owner(fromGrid)).toBe("expo");
    const day = browserCalendarDestination(search(fromGrid));
    expect(browserCalendarView(day)).toBe("Day");
    expect(browserCalendarDay(day)).toEqual({ year: 2026, month: 11, day: 17 });

    const agenda = browserCalendarHref(day, { view: "agenda" });
    expect(agenda).toBe("/calendar?view=agenda&date=2026-11-17&follow=0&weekends=0");
    expect(owner(agenda)).toBe("expo");

    const next = browserCalendarHref(day, { view: "next" });
    expect(next).toBe("/calendar?view=next&date=2026-11-17&follow=0&weekends=0");
    expect(owner(next)).toBe("expo");
    expect(browserCalendarView(browserCalendarDestination(search(next)))).toBe("Next");

    const week = browserCalendarHref(browserCalendarDestination(search(agenda)), { view: "week" });
    expect(week).toBe("/calendar?view=week&date=2026-11-17&follow=0&weekends=0");
    // The grids moved to Expo (inventory I-4): every view stays in one renderer.
    expect(dispatch(week)).toEqual({ owner: "expo", href: week, replace: false });
    expect(browserCalendarView(browserCalendarDestination(search(week)))).toBe("Week");

    const month = browserCalendarHref(day, { view: "month" });
    expect(owner(month)).toBe("expo");
    expect(browserCalendarView(browserCalendarDestination(search(month)))).toBe("Month");
  });

  it("keeps the date and view around a linked event and returns to them on close", () => {
    const agenda = browserCalendarDestination("?view=agenda&date=2026-11-17");
    const opened = browserCalendarEventHref(agenda, { id });
    expect(opened).toBe(`/calendar?view=agenda&date=2026-11-17&event=${id}`);
    expect(owner(opened)).toBe("expo");
    const closed = browserCalendarHref(browserCalendarDestination(search(opened)), {
      event: null,
    });
    expect(closed).toBe("/calendar?view=agenda&date=2026-11-17");
  });

  it("keeps a repeating event's occurrence in Expo at the same date, view and options", () => {
    // NOH-150 retired the week-grid handoff: a repeating event is one record in both renderers.
    const day = browserCalendarDestination("?view=day&date=2026-11-17&follow=1");
    const href = browserCalendarEventHref(day, { id });
    expect(href).toBe(`/calendar?view=day&date=2026-11-17&event=${id}&follow=1`);
    expect(owner(href)).toBe("expo");
  });

  it("opens the workspace search link in Expo and closes it into the grid at that date", () => {
    const link = `/calendar?follow=0&date=2026-11-17&event=${id}`;
    const routed = dispatch(link);
    expect(routed).toEqual({
      owner: "expo",
      href: `/calendar?date=2026-11-17&event=${id}&follow=0`,
      replace: true,
    });
    const destination = browserCalendarDestination(search(routed.href));
    const closed = browserCalendarHref(destination, { event: null });
    // No view: the grid opens at the searched date without jumping back to now.
    expect(closed).toBe("/calendar?date=2026-11-17&follow=0");
    expect(owner(closed)).toBe("expo");
  });

  it("opens bare Calendar on the account's default layout and keeps it while paging", () => {
    const bare = browserCalendarDestination("");
    expect(browserCalendarView(bare)).toBe("Day");
    expect(browserCalendarView(bare, "week")).toBe("Week");
    expect(browserCalendarView(bare, "month")).toBe("Month");
    // A written view wins over the default.
    expect(browserCalendarView(browserCalendarDestination("?view=agenda"), "month")).toBe("Agenda");
    const paged = browserCalendarHref(bare, { day: { year: 2026, month: 11, day: 24 } });
    expect(paged).toBe("/calendar?date=2026-11-24");
    expect(owner(paged)).toBe("expo");
    expect(browserCalendarHref(bare, { weekends: false })).toBe("/calendar?weekends=0");
  });

  it("returns to today by dropping the date and the follow override", () => {
    const day = browserCalendarDestination("?view=day&date=2026-11-17&follow=0&weekends=1");
    expect(browserCalendarHref(day, { day: null })).toBe("/calendar?view=day&weekends=1");
    expect(browserCalendarHref(day, { day: { year: 2026, month: 11, day: 18 } })).toBe(
      "/calendar?view=day&date=2026-11-18&follow=0&weekends=1",
    );
  });

  it("recovers invalid dates and events before any screen reads them", () => {
    for (const bad of [
      "/calendar?view=day&date=2026-02-30",
      "/calendar?view=agenda&date=2026-13-01",
      "/calendar?view=day&event=nope",
      "/calendar?view=day&follow=maybe",
    ]) {
      // Recovery lands on the default layout, which Expo renders.
      expect(dispatch(bad)).toMatchObject({ owner: "expo", href: "/calendar", replace: true });
      expect(dispatch(bad).notice).toBeTruthy();
    }
    // A location no screen renders reads as bare Calendar rather than a half-parsed date.
    expect(browserCalendarDestination("?view=day&date=2026-02-30")).toEqual({ family: "calendar" });
    expect(browserCalendarDay({ family: "calendar" })).toBeNull();
  });

  it("serializes every href in the shared canonical order", () => {
    const day = browserCalendarDestination("?weekends=1&follow=0&date=2026-11-17&view=day");
    expect(browserCalendarHref(day, {})).toBe(calendarDestinationHref(day));
    expect(browserCalendarHref(day, {})).toBe(
      "/calendar?view=day&date=2026-11-17&follow=0&weekends=1",
    );
  });
});

describe("browser Calendar dates across time zones and daylight saving", () => {
  it("keeps the URL date when the account timezone changes", () => {
    const destination = browserCalendarDestination("?view=day&date=2026-11-17");
    const day = dayOf("?view=day&date=2026-11-17");
    // The same written day loads that day's own instants in each zone.
    expect(calendarRange(day, 1, "America/New_York")).toEqual({
      from: "2026-11-17T05:00:00.000Z",
      to: "2026-11-18T05:00:00.000Z",
    });
    expect(calendarRange(day, 1, "Asia/Tokyo")).toEqual({
      from: "2026-11-16T15:00:00.000Z",
      to: "2026-11-17T15:00:00.000Z",
    });
    expect(browserCalendarHref(destination, {})).toBe("/calendar?view=day&date=2026-11-17");
  });

  it("resolves today from the account timezone when the URL has no date", () => {
    const instant = new Date("2026-11-17T03:30:00.000Z");
    expect(localDateAt(instant, "America/Los_Angeles")).toEqual({ year: 2026, month: 11, day: 16 });
    expect(localDateAt(instant, "Europe/London")).toEqual({ year: 2026, month: 11, day: 17 });
  });

  it("loads the whole 23- and 25-hour days at the daylight-saving boundaries", () => {
    const spring = dayOf("?view=day&date=2026-03-08");
    const fall = dayOf("?view=day&date=2026-11-01");
    const hours = ({ from, to }: { from: string; to: string }) =>
      (Date.parse(to) - Date.parse(from)) / 3_600_000;
    expect(hours(calendarRange(spring, 1, "America/New_York"))).toBe(23);
    expect(hours(calendarRange(fall, 1, "America/New_York"))).toBe(25);
    // A week that crosses the boundary still ends at local midnight.
    expect(calendarRange(spring, 7, "America/New_York")).toEqual({
      from: "2026-03-08T05:00:00.000Z",
      to: "2026-03-15T04:00:00.000Z",
    });
    // Navigating across the boundary keeps whole local dates in the URL.
    const destination = browserCalendarDestination("?view=day&date=2026-03-08");
    expect(browserCalendarHref(destination, { day: { year: 2026, month: 3, day: 9 } })).toBe(
      "/calendar?view=day&date=2026-03-09",
    );
  });
});
