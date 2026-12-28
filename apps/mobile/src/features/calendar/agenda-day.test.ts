import type { CalendarEvent } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { agendaDay, allDayItems } from "./agenda-day";
import type { dayNotes } from "./today";

const zone = "America/New_York";
const day = { year: 2026, month: 11, day: 17 };
/** A clock time on November 17 in New York. */
const at = (clock: string, date = 17) =>
  new Date(`2026-11-${String(date).padStart(2, "0")}T${clock}:00-05:00`).toISOString();
const event = (title: string, startsAt: string, endsAt: string, extra = {}) =>
  ({
    id: title,
    title,
    startsAt,
    endsAt,
    allDay: false,
    provider: "icloud",
    calendarId: "home",
    timezone: zone,
    status: "confirmed",
    recurrence: [],
    location: null,
    conferenceUrl: null,
    ...extra,
  }) as unknown as CalendarEvent;
const said = (rows: ReturnType<typeof agendaDay>["rows"]) =>
  rows.map((row) => [
    row.time,
    row.kind === "event"
      ? `${row.event.title}: ${row.detail}`
      : row.kind === "free"
        ? row.words
        : row.kind === "note"
          ? row.note.title
          : "now",
  ]);

describe("one day of the agenda", () => {
  const work = event("Work", at("09:30"), at("17:30"));
  const lunch = event("Lunch", at("13:00"), at("14:00"), { location: "Kitchen" });
  const standup = event("Standup", at("09:30"), at("09:45"));
  const review = event("Review", at("15:00"), at("16:30"));

  it("folds what is over, marks now, and says what is left of what is on", () => {
    const { earlier, rows } = agendaDay({
      events: [review, lunch, standup, work],
      day,
      timeZone: zone,
      now: new Date(at("13:39")),
      today: true,
      free: [{ startsAt: at("14:00"), endsAt: at("15:00"), minutes: 60 }],
    });
    expect(said(earlier)).toEqual([["9:30 AM", "Standup: 15 min"]]);
    expect(said(rows)).toEqual([
      ["9:30 AM", "Work: Until 5:30 PM"],
      ["1:00 PM", "Lunch: Now, 21 min left · Kitchen"],
      ["1:39 PM", "now"],
      ["2:00 PM", "1 hr free"],
      ["3:00 PM", "Review: 1 hr 30 min"],
    ]);
  });

  it("says a shared start time once, and marks no moment on another day", () => {
    const { earlier, rows } = agendaDay({
      events: [work, standup, lunch],
      day,
      timeZone: zone,
      now: new Date(at("10:00", 16)),
    });
    expect(earlier).toEqual([]);
    expect(said(rows)).toEqual([
      ["9:30 AM", "Standup: 15 min"],
      [null, "Work: Until 5:30 PM"],
      ["1:00 PM", "Lunch: 1 hr · Kitchen"],
    ]);
  });

  it("puts free time and notes that already began at now", () => {
    const note = {
      key: "meal-lunch",
      kind: "meal",
      title: "No room for lunch",
      when: "",
      startsAt: at("11:30"),
    } satisfies ReturnType<typeof dayNotes>[number];
    const { rows } = agendaDay({
      events: [review],
      day,
      timeZone: zone,
      now: new Date(at("13:00")),
      today: true,
      free: [
        { startsAt: at("12:00"), endsAt: at("15:00"), minutes: 180 },
        { startsAt: at("12:00"), endsAt: at("13:00"), minutes: 60 },
      ],
      notes: [note],
    });
    expect(said(rows)).toEqual([
      ["1:00 PM", "now"],
      [null, "2 hr free"],
      [null, "No room for lunch"],
      ["3:00 PM", "Review: 1 hr 30 min"],
    ]);
  });

  it("keeps the clock of a marker whose time is already said", () => {
    const { rows } = agendaDay({
      events: [lunch],
      day,
      timeZone: zone,
      now: new Date(at("13:00")),
      today: true,
    });
    expect(rows[1]).toMatchObject({ kind: "now", time: null, clock: "1:00 PM" });
  });

  it("keeps free time from another zone's day inside this one", () => {
    const { rows } = agendaDay({
      events: [standup],
      day,
      timeZone: zone,
      now: new Date(at("08:00")),
      free: [
        { startsAt: at("22:00"), endsAt: at("02:00", 18), minutes: 240 },
        { startsAt: at("02:00", 18), endsAt: at("10:00", 18), minutes: 480 },
      ],
    });
    expect(said(rows)).toEqual([
      ["9:30 AM", "Standup: 15 min"],
      ["10:00 PM", "2 hr free"],
    ]);
  });

  it("leaves out the marker once the day is over", () => {
    const { earlier, rows } = agendaDay({
      events: [standup],
      day,
      timeZone: zone,
      now: new Date(at("21:00")),
      today: true,
    });
    expect(earlier).toHaveLength(1);
    expect(rows).toEqual([]);
  });

  it("reads events that cross midnight, last for days, or have no length", () => {
    const trip = event("Trip", at("15:00", 16), at("12:00", 19));
    const details = (date: number, ...events: CalendarEvent[]) => {
      const { allDay, rows } = agendaDay({
        events,
        day: { ...day, day: date },
        timeZone: zone,
        now: new Date(at("08:00", 10)),
      });
      return [...allDay.map(({ count }) => count), ...said(rows)];
    };
    expect(details(16, trip)).toEqual([["3:00 PM", "Trip: Until Thu, Nov 19"]]);
    expect(details(17, trip)).toEqual(["day 2 of 4"]);
    expect(details(19, trip)).toEqual([[null, "Trip: Until 12:00 PM"]]);
    expect(details(17, event("Train", at("23:00"), at("01:00", 18)))).toEqual([
      ["11:00 PM", "Train: Until 1:00 AM the next day"],
    ]);
    expect(details(17, event("Party", at("23:00"), at("00:00", 19)))).toEqual([
      ["11:00 PM", "Party: Until Wed, Nov 18"],
    ]);
    expect(
      details(17, event("Pick up", at("16:00"), at("16:00"), { status: "tentative" })),
    ).toEqual([["4:00 PM", "Pick up: Tentative"]]);
  });

  it("counts the days of what lasts more than one", () => {
    const allDay = (title: string, from: string, to: string) =>
      event(title, `${from}T00:00:00.000Z`, `${to}T00:00:00.000Z`, { allDay: true });
    expect(
      allDayItems(
        [allDay("Holiday", "2026-11-17", "2026-11-18"), allDay("Home", "2026-11-12", "2026-11-20")],
        day,
        zone,
      ).map(({ event: { title }, count }) => [title, count]),
    ).toEqual([
      ["Home", "day 6 of 8"],
      ["Holiday", null],
    ]);
  });
});
