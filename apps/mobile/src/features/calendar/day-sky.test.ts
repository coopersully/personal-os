import type {
  Calendar,
  CalendarEvent,
  CalendarOccurrence,
  CalendarToday,
} from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import {
  contrast,
  daySky,
  daySkyLabel,
  finishedEvents,
  mayMissRepeating,
  missingRepeating,
  shorten,
  skyColor,
  skyInk,
  skyStops,
  spokenDuration,
  todayHeadline,
} from "./day-sky";
import { carve, nextOnYourDay, todayAt } from "./today";

const zone = "America/New_York";
/** 10 AM in New York on December 9. */
const now = new Date("2026-12-09T15:00:00.000Z");
const at = (clock: string, day = 9) =>
  new Date(`2026-12-${String(day).padStart(2, "0")}T${clock}:00-05:00`).toISOString();
const event = (title: string, start: string, end: string, extra = {}) =>
  ({
    id: title,
    title,
    startsAt: start,
    endsAt: end,
    allDay: false,
    provider: "google",
    calendarId: "work",
    status: "confirmed",
    recurrence: [],
    location: null,
    ...extra,
  }) as unknown as CalendarEvent;
const occurrence = (title: string, start: string, end: string, extra = {}, flags = {}) =>
  ({
    event: event(title, start, end, extra),
    startsAt: start,
    endsAt: end,
    repeating: false,
    ...flags,
  }) as CalendarOccurrence;
const answer = (values: Partial<CalendarToday> = {}) =>
  ({
    date: "2026-12-09",
    timeZone: zone,
    next: null,
    happeningNow: [],
    later: [],
    allDay: [],
    freeTime: { coverage: { complete: true, reasons: [] }, blocks: [], totalMinutes: 0 },
    ...values,
  }) as unknown as CalendarToday;
const calendar = (id: string, extra: Partial<Calendar> = {}) =>
  [id, { id, color: "#005be6", isPrimary: false, isWritable: true, ...extra } as Calendar] as const;
const calendars = new Map([
  calendar("work", { source: { accountLabel: "Me@example.test" } as Calendar["source"] }),
  calendar("sam", { isWritable: false }),
]);
const sky = (today: CalendarToday, when = now, finished: CalendarEvent[] = []) =>
  daySky({ today: todayAt(today, when), finished, calendars, now: when });

describe("the sky", () => {
  it("shows 7 AM to 11 PM, and widens for early, late and overnight events and for the time", () => {
    expect(sky(answer())).toMatchObject({ from: 420, to: 1380, now: 600, blocks: [], free: [] });
    const early = occurrence("Run", at("05:30"), at("06:30"));
    expect(sky(answer({ later: [early] }), new Date(at("05:00")))).toMatchObject({ from: 240 });
    const late = occurrence("Party", at("22:00"), at("02:00", 10));
    const overnight = sky(answer({ later: [late] }));
    expect(overnight.to).toBe(1440);
    expect(overnight.blocks[0]).toMatchObject({ start: 1320, end: 1440, color: "#005be6" });
    expect(sky(answer(), new Date(at("23:50")))).toMatchObject({ to: 1440, now: 1430 });
    expect(sky(answer(), new Date(at("00:05")))).toMatchObject({ from: 0, now: 5 });
  });

  it("leaves the next event off when it starts past midnight", () => {
    const train = occurrence("Late train", at("00:15", 10), at("01:00", 10));
    const today = answer({ next: { occurrence: train, startsInMinutes: 35, joinUrl: null } });
    const when = new Date(at("23:40"));
    expect(sky(today, when).blocks).toEqual([]);
    expect(todayHeadline(todayAt(today, when), when)).toMatchObject({
      title: "Late train in 35 minutes",
      detail: "12:15.",
    });
  });

  it("uses the planning time zone, not the phone's", () => {
    const today = answer({ timeZone: "America/Los_Angeles" });
    expect(sky(today).now).toBe(420);
  });

  it("splits overlapping events into lanes and leaves out events that hold no time", () => {
    const blocks = sky(
      answer({
        later: [
          occurrence("A", at("13:00"), at("14:00")),
          occurrence("B", at("13:30"), at("14:30"), { calendarId: "unknown" }),
          occurrence(
            "Free",
            at("16:00"),
            at("17:00"),
            { transparency: "free" },
            { countsAsNext: false },
          ),
          occurrence("Theirs", at("18:00"), at("19:00"), {}, { countsAsNext: false }),
        ],
      }),
    ).blocks;
    expect(blocks.map(({ lane, lanes, theirs }) => [lane, lanes, theirs])).toEqual([
      [0, 2, false],
      [1, 2, false],
      [0, 1, true],
    ]);
    expect(blocks[1]?.color).toBe("#777ce3");
  });

  it("draws free time from now on, only when availability is complete", () => {
    const blocks = [
      { startsAt: at("08:00"), endsAt: at("09:00"), minutes: 60 },
      { startsAt: at("09:30"), endsAt: at("12:00"), minutes: 150 },
      { startsAt: at("20:00"), endsAt: at("00:00", 10), minutes: 240 },
    ];
    const freeTime = { ...answer().freeTime, blocks };
    expect(sky(answer({ freeTime })).free).toEqual([
      { start: 600, end: 720 },
      { start: 1200, end: 1440 },
    ]);
    const unknown = { ...freeTime, coverage: { complete: false, reasons: [] } };
    expect(sky(answer({ freeTime: unknown })).free).toEqual([]);
  });

  it("never calls time free under an event it draws", () => {
    const blocks = [{ startsAt: at("16:00"), endsAt: at("20:00"), minutes: 240 }];
    const theirs = occurrence("Dinner", at("17:00"), at("18:00"), {}, { countsAsNext: false });
    const today = answer({ later: [theirs], freeTime: { ...answer().freeTime, blocks } });
    expect(sky(today).free).toEqual([
      { start: 960, end: 1020 },
      { start: 1080, end: 1200 },
    ]);
    expect(carve([{ start: 0, end: 10 }], [{ start: 10, end: 20 }])).toEqual([
      { start: 0, end: 10 },
    ]);
    expect(carve([{ start: 5, end: 10 }], [{ start: 0, end: 20 }])).toEqual([]);
  });

  it("keeps today's finished events that held time, and nothing it can't place", () => {
    const span = [at("08:00"), at("09:00")] as const;
    const kept = finishedEvents(
      [
        event("Done", ...span),
        event("Shared", ...span, { calendarId: "sam", sourceCalendarIds: ["work"] }),
        event("Copy", ...span, { blockSourceEventId: "Done" }),
        event("Theirs", ...span, { calendarId: "sam" }),
        event("Unknown", ...span, { calendarId: "gone" }),
        event("Open", ...span, { transparency: "free" }),
        event("Cancelled", ...span, { status: "cancelled" }),
        event("Series", ...span, { recurrence: ["RRULE:FREQ=DAILY"] }),
        event("Holiday", ...span, { allDay: true, provider: "local" }),
        event("Declined", ...span, {
          attendees: [{ email: "me@example.test", response: "declined" }],
        }),
        event("Yesterday", at("08:00", 8), at("09:00", 8)),
        event("Coming", at("12:00"), at("13:00")),
      ],
      calendars,
      now,
      zone,
    );
    expect(kept.map(({ title }) => title)).toEqual(["Done", "Shared", "Theirs"]);
    const overnight = event("Overnight", at("22:00", 8), at("01:00"));
    const drawn = sky(answer(), now, [...kept, overnight]);
    expect(drawn.from).toBe(420);
    expect(drawn.blocks.map(({ finished, theirs }) => [finished, theirs])).toEqual([
      [true, false],
      [true, false],
      [true, true],
    ]);
  });

  it("notices a repeating event that may have finished, and none that can't have", () => {
    // Wednesday, December 9 at 10 AM; the series began on Wednesday, December 2.
    const missed = (rule: string, extra = {}, today = answer(), clock = ["08:00", "09:00"]) =>
      mayMissRepeating(
        [
          event("Series", at(clock[0] as string, 2), at(clock[1] as string, 2), {
            provider: "icloud",
            timezone: zone,
            recurrence: [`RRULE:${rule}`],
            ...extra,
          }),
        ],
        today,
        calendars,
        now,
      );
    expect(missed("FREQ=DAILY")).toBe(true);
    expect(missed("FREQ=WEEKLY")).toBe(true);
    expect(missed("FREQ=WEEKLY;BYDAY=MO,WE")).toBe(true);
    expect(missed("FREQ=WEEKLY;BYDAY=TU")).toBe(false);
    expect(missed("FREQ=WEEKLY;BYDAY=TU", { timezone: "Europe/London" })).toBe(true);
    expect(missed("FREQ=DAILY;UNTIL=20261205T000000Z")).toBe(false);
    expect(missed("FREQ=DAILY", { recurrence: ["RDATE:20261209T130000Z"] })).toBe(true);
    expect(missed("FREQ=DAILY", {}, answer(), ["12:00", "13:00"])).toBe(false);
    for (const extra of [
      { provider: "google" },
      { recurrence: [] },
      { allDay: true },
      { status: "cancelled" },
      { transparency: "free" },
      { calendarId: "gone" },
      { endsAt: at("12:00") },
    ])
      expect(missed("FREQ=DAILY", extra)).toBe(false);
    const listed = occurrence("Series", at("09:30"), at("10:30"));
    expect(missed("FREQ=DAILY", {}, answer({ happeningNow: [listed] }))).toBe(false);
    expect(
      missed("FREQ=DAILY", {}, answer({ next: { occurrence: listed } as CalendarToday["next"] })),
    ).toBe(false);
  });

  it("says in words what it draws", () => {
    expect(daySkyLabel(sky(answer()), "complete")).toBe(
      "Your day as a sky. No events that hold your time.",
    );
    expect(daySkyLabel(sky(answer()), "unread")).toBe(
      "Your day as a sky. Events from earlier today aren’t shown.",
    );
    expect(daySkyLabel(sky(answer()), "repeating")).toBe(`Your day as a sky. ${missingRepeating}`);
    const today = answer({
      happeningNow: [occurrence("Now", at("09:30"), at("10:30"))],
      later: [occurrence("Later", at("12:00"), at("13:00"))],
    });
    expect(
      daySkyLabel(sky(today, now, [event("Done", at("08:00"), at("09:00"))]), "complete"),
    ).toBe("Your day as a sky. Events: 1 finished, 1 happening now, 1 still to come.");
  });

  it("keeps every hour label readable on the sky behind it", () => {
    for (let hour = 3; hour <= 21; hour += 3)
      expect(contrast(skyInk(hour * 60), skyColor(hour * 60))).toBeGreaterThanOrEqual(4.5);
    expect(skyInk(0)).toBe("#ffffff");
    expect(skyStops(420, 1380).map(({ offset }) => offset)).toEqual(
      [...skyStops(420, 1380).map(({ offset }) => offset)].sort((a, b) => a - b),
    );
  });
});

describe("the sentence", () => {
  const lunch = occurrence("Lunch", at("12:00"), at("13:00"), { location: "Cafe\nBack room" });

  it("leads with what comes first on the day, whoever's calendar it is on", () => {
    const dinner = occurrence("Dinner", at("17:00"), at("18:00"), {}, { countsAsNext: false });
    const plan = occurrence("Plan tomorrow", at("20:00"), at("20:30"));
    const words = (later: CalendarOccurrence[]) =>
      todayHeadline(nextOnYourDay(todayAt(answer({ later }), now), now), now);
    expect(words([dinner, plan])).toMatchObject({ lead: dinner, detail: "5:00." });
    expect(words([dinner]).lead).toBe(dinner);
    const free = { ...dinner, event: { ...dinner.event, transparency: "free" as const } };
    expect(words([free, plan]).lead).toBe(plan);
    expect(nextOnYourDay(todayAt(answer({ later: [plan, dinner] }), now), now)).toMatchObject({
      next: { startsInMinutes: 420, joinUrl: null },
      later: [plan],
    });
  });

  it("names the next event, its place and a clash", () => {
    const review = occurrence("Review", at("12:30"), at("13:30"));
    expect(todayHeadline(todayAt(answer({ later: [lunch, review] }), now), now)).toEqual({
      lead: lunch,
      title: "Lunch in 2 hours",
      detail: "12:00 at Cafe Back room. Overlaps Review.",
    });
    const later = new Date(at("12:01"));
    expect(todayHeadline(todayAt(answer({ later: [lunch, review] }), later), later)).toMatchObject({
      title: "Lunch until 1:00 PM",
      detail: "Next, Review at 12:30 PM. Overlaps Lunch.",
    });
  });

  it("leads with what is happening now and puts the next event in the detail", () => {
    const standup = occurrence("Standup", at("09:45"), at("10:30"));
    const dinner = occurrence("Dinner", at("19:00"), at("20:00"));
    const next = { occurrence: dinner, startsInMinutes: 540, joinUrl: null };
    expect(todayHeadline(answer({ happeningNow: [standup], next }), now)).toEqual({
      lead: standup,
      title: "Standup until 10:30 AM",
      detail: "Next, Dinner at 7:00 PM.",
    });
    expect(todayHeadline(answer({ happeningNow: [standup, standup], next }), now).detail).toBe(
      "2 events are on now. Next, Dinner at 7:00 PM.",
    );
    // Neither a trip of several days nor an event that holds no time hides the next one.
    const trip = occurrence("Trip", at("09:00", 8), at("12:00", 11));
    const theirs = occurrence(
      "Sam",
      at("09:00"),
      at("11:00"),
      { transparency: "free" },
      { countsAsNext: false },
    );
    for (const item of [trip, theirs])
      expect(todayHeadline(answer({ happeningNow: [item], next }), now)).toMatchObject({
        lead: dinner,
        title: "Dinner in about 9 hours",
      });
    expect(todayHeadline(answer({ happeningNow: [trip, standup], next }), now).lead).toBe(standup);
  });

  it("names the event in progress when nothing follows", () => {
    const today = answer({ happeningNow: [occurrence("Call", at("09:30"), at("10:20"))] });
    expect(todayHeadline(today, now)).toMatchObject({
      title: "Call until 10:20 AM",
      detail: "Nothing else today.",
    });
    const theirs = occurrence(
      "Sam",
      at("15:00"),
      at("16:00"),
      { transparency: "free" },
      { countsAsNext: false },
    );
    expect(todayHeadline({ ...today, later: [theirs] }, now).detail).toBe(
      "Nothing else holds your time today.",
    );
    const trip = occurrence("Trip", at("09:00"), at("12:00", 11));
    expect(todayHeadline(answer({ happeningNow: [trip, trip] }), now)).toMatchObject({
      title: "Trip is on now",
      detail: "2 events are on now.",
    });
  });

  it("says what is true when nothing is left", () => {
    expect(todayHeadline(answer(), now)).toEqual({ lead: null, title: "Nothing else today" });
    const theirs = occurrence(
      "Sam",
      at("15:00"),
      at("16:00"),
      { transparency: "free" },
      { countsAsNext: false },
    );
    expect(todayHeadline(answer({ later: [theirs] }), now).title).toBe(
      "Nothing else holds your time today",
    );
  });

  it("doesn't say the day is empty beside an all-day event", () => {
    const allDay = [occurrence("Holiday", at("00:00"), at("00:00", 10), { allDay: true })];
    expect(todayHeadline(answer({ allDay }), now).title).toBe("Nothing else holds your time today");
  });

  it("keeps durations and long names short", () => {
    expect([1, 60, 61, 125, 347].map(spokenDuration)).toEqual([
      "1 minute",
      "1 hour",
      "1 hour 1 minute",
      "2 hours 5 minutes",
      "about 6 hours",
    ]);
    expect(shorten("Quarterly planning, with everyone", 22)).toBe("Quarterly planning…");
    expect(shorten("Supercalifragilistic", 8)).toBe("Supercal…");
  });
});

it("moves the answer on between reads", () => {
  const first = occurrence("First", at("10:30"), at("11:00"));
  const second = occurrence("Second", at("12:00"), at("13:00"));
  const today = answer({
    next: { occurrence: first, startsInMinutes: 30, joinUrl: "https://meet.example.test/a" },
    later: [second],
  });
  expect(todayAt(today, now).next).toEqual(today.next);
  const during = todayAt(today, new Date(at("10:40")));
  expect(during.happeningNow).toEqual([first]);
  expect(during.next).toEqual({ occurrence: second, startsInMinutes: 80, joinUrl: null });
  expect(todayAt(today, new Date(at("14:00"))).nothingLeft).toBe(true);
});
