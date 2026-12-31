import type { Calendar, CalendarEvent, CalendarToday } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import {
  applyAnswers,
  copySource,
  flightRoute,
  isFlight,
  maybeSame,
  mergedRows,
  pairKey,
  shortHash,
  withoutEvents,
} from "./same-event";

const day = (clock: string) => `2026-12-24T${clock}:00.000Z`;
const event = (id: string, title: string, from: string, to: string, extra = {}) =>
  ({
    id,
    title,
    startsAt: day(from),
    endsAt: day(to),
    allDay: false,
    calendarId: "personal",
    status: "confirmed",
    recurrence: [],
    location: null,
    conferenceUrl: null,
    notes: null,
    ...extra,
  }) as unknown as CalendarEvent;
const now = new Date(day("12:00"));
const dinner = event("a", "Dinner with Maya", "19:00", "21:00", { location: "Olmsted" });
const table = event("b", "Dinner reservation", "19:15", "20:45", {
  calendarId: "work",
  location: "olmsted",
});

describe("maybeSame", () => {
  it("asks about two events alike in name and place on different calendars", () => {
    expect(maybeSame([table, dinner], {}, now)).toEqual([
      {
        key: pairKey(dinner, table),
        kind: "dinner",
        reason: "They overlap, and both are at Olmsted.",
        events: [dinner, table],
      },
    ]);
  });

  it("says how far apart two alike events start", () => {
    const one = event("a", "Quarterly roadmap review", "13:00", "14:00");
    const near = (from: string) =>
      event("b", "Roadmap review", from, "14:00", { calendarId: "work" });
    expect(maybeSame([one, near("13:01")], {}, now)[0]?.reason).toBe(
      "They overlap, and start 1 minute apart.",
    );
    expect(maybeSame([one, near("13:10")], {}, now)[0]).toMatchObject({
      kind: "event",
      reason: "They overlap, and start 10 minutes apart.",
    });
    expect(maybeSame([one, near("13:00")], {}, now)[0]?.reason).toBe(
      "They start at the same time.",
    );
  });

  it("takes another app's Busy for a copy only at the very same time", () => {
    const busy = (to: string) => event("b", "Busy", "19:00", to, { calendarId: "work" });
    expect(maybeSame([dinner, busy("21:00")], {}, now)).toHaveLength(1);
    expect(maybeSame([dinner, busy("20:00")], {}, now)).toEqual([]);
  });

  it("never asks about what is certain, over, answered or already asked", () => {
    const key = pairKey(dinner, table);
    expect(maybeSame([dinner, table], { [key]: "different" }, now)).toEqual([]);
    expect(maybeSame([dinner, table], {}, new Date(day("23:00")))).toEqual([]);
    expect(maybeSame([dinner, { ...table, calendarId: "personal" }], {}, now)).toEqual([]);
    expect(maybeSame([dinner, { ...table, status: "cancelled" }], {}, now)).toEqual([]);
    expect(maybeSame([dinner, { ...table, title: "Choir" }], {}, now)).toEqual([]);
    expect(maybeSame([dinner, { ...table, location: null }], {}, now)).toEqual([]);
    expect(
      maybeSame([dinner, { ...table, startsAt: day("21:00"), endsAt: day("22:00") }], {}, now),
    ).toEqual([]);
    const third = { ...table, id: "c", calendarId: "other" };
    expect(maybeSame([dinner, table, third], {}, now)).toHaveLength(1);
  });

  it("names a pair the same way in either order, without its titles", () => {
    expect(pairKey(dinner, table)).toBe(pairKey(table, dinner));
    expect(pairKey(dinner, table)).not.toContain("dinner");
    expect(shortHash("a")).not.toBe(shortHash("b"));
  });
});

describe("applyAnswers", () => {
  it("folds what the person joined into the event that says more", () => {
    const plain = { ...table, location: null };
    const answers = { [pairKey(dinner, plain)]: "same" as const };
    const copy = event("c", "Busy", "19:15", "20:45", { calendarId: "other" });
    const result = applyAnswers([plain, dinner], [{ eventId: "b", copies: [copy] }], answers);
    expect(result.events).toEqual([dinner]);
    expect(result.groups).toEqual([{ eventId: "a", copies: [plain, copy] }]);
  });

  it("keeps the record with a call and people over one that only says busy", () => {
    const busy = event("a", "Busy", "19:00", "21:00", { calendarId: "work" });
    const call = event("b", "Planning", "19:00", "21:00", {
      conferenceUrl: "https://meet.example.test/plan",
      attendees: [{ email: "maya@example.test" }],
    });
    for (const events of [
      [busy, call],
      [call, busy],
    ])
      expect(applyAnswers(events, [], { [pairKey(busy, call)]: "same" })).toEqual({
        events: [call],
        groups: [{ eventId: "b", copies: [busy] }],
      });
  });

  it("shows apart what the person split, and leaves other folds alone", () => {
    const copy = event("c", "Busy", "19:00", "21:00", { calendarId: "work" });
    const other = event("d", "Busy", "19:00", "21:00", { calendarId: "other" });
    const result = applyAnswers(
      [dinner],
      [
        { eventId: "a", copies: [copy, other] },
        { eventId: "gone", copies: [copy] },
      ],
      { [pairKey(dinner, copy)]: "different" },
    );
    expect(result.events).toEqual([dinner, copy]);
    expect(result.groups).toEqual([{ eventId: "a", copies: [other] }]);
  });

  it("shows a split copy of a series each time the series happens", () => {
    const weekly = { recurrence: ["RRULE:FREQ=DAILY"] };
    const on = (one: CalendarEvent, date: string) => ({
      ...one,
      startsAt: `2026-12-${date}T19:00:00.000Z`,
      endsAt: `2026-12-${date}T21:00:00.000Z`,
    });
    const original = event("a", "Choir", "19:00", "21:00", weekly);
    const copy = event("c", "Choir", "19:00", "21:00", { ...weekly, calendarId: "work" });
    const result = applyAnswers(
      [on(original, "24"), on(original, "25")],
      [{ eventId: "a", copies: [on(copy, "24"), on(copy, "25")] }],
      { [pairKey(original, copy)]: "different" },
    );
    expect(result.events.slice(2)).toEqual([on(copy, "24"), on(copy, "25")]);
    expect(
      applyAnswers(
        [on(original, "24"), on(original, "25")],
        [{ eventId: "a", copies: [on(copy, "24"), on(copy, "25")] }],
        {},
      ).groups,
    ).toEqual([{ eventId: "a", copies: [on(copy, "25")] }]);
  });

  it("joins only events that still meet", () => {
    const later = { ...table, startsAt: day("22:00"), endsAt: day("23:00") };
    const answers = { [pairKey(dinner, later)]: "same" as const };
    expect(applyAnswers([dinner, later], [], answers).events).toHaveLength(2);
  });
});

it("takes hidden events out of today, and moves the next one up", () => {
  const item = (one: CalendarEvent, extra = {}) => ({
    event: one,
    startsAt: one.startsAt,
    endsAt: one.endsAt,
    repeating: false,
    ...extra,
  });
  const free = item(event("f", "Reminder", "18:00", "18:30"), { countsAsNext: false });
  const today = {
    happeningNow: [],
    next: { occurrence: item(dinner), startsInMinutes: 5, joinUrl: null },
    later: [free, item(table)],
    allDay: [],
  } as unknown as CalendarToday;
  expect(withoutEvents(today, new Set())).toBe(today);
  const left = withoutEvents(today, new Set(["a"]));
  expect(left.next?.occurrence.event.id).toBe("b");
  expect(left.later).toEqual([free]);
  expect(withoutEvents(today, new Set(["a", "b"])).next).toBeNull();
  expect(withoutEvents(today, new Set(["b"])).next).toBe(today.next);
  const repeating = item({ ...dinner, recurrence: ["RRULE:FREQ=DAILY"] });
  const series = { ...today, later: [repeating] } as unknown as CalendarToday;
  expect(withoutEvents(series, new Set([`a-${dinner.startsAt}`])).later).toEqual([]);
  expect(withoutEvents(series, new Set(["a-another day"])).later).toEqual([repeating]);
});

it("says where each copy came from", () => {
  const work = { name: "Work" } as Calendar;
  expect(copySource(dinner, dinner, { name: "Personal" })).toBe("Personal · your original");
  expect(copySource(table, dinner, work)).toBe("Work · 15 minutes apart");
  expect(copySource({ ...table, startsAt: day("19:01") }, dinner, work)).toBe(
    "Work · 1 minute apart",
  );
  expect(copySource({ ...table, startsAt: dinner.startsAt }, dinner, undefined)).toBe(
    "Another calendar · same time",
  );
  const blocked = { ...table, notes: "Event blocked with Notion Calendar" };
  expect(copySource(blocked, dinner, work)).toBe("Work · copied by Notion Calendar");
});

it("counts what was folded by where it came from", () => {
  const busy = (id: string) =>
    event(id, "Busy", "19:00", "21:00", {
      calendarId: "work",
      notes: "Event blocked with Notion Calendar",
    });
  const calendars = new Map([["work", { name: "Work" }]]);
  expect(
    mergedRows(
      [
        { eventId: "a", copies: [busy("1"), busy("2"), table] },
        { eventId: "z", copies: [{ ...busy("3"), notes: null, calendarId: "gone" }] },
      ],
      calendars,
    ),
  ).toEqual([
    {
      key: "true-Notion Calendar",
      title: "2 “Busy” copies",
      detail: "From Notion Calendar",
      eventIds: ["a"],
    },
    {
      key: "false-Work",
      title: "1 event on two calendars",
      detail: "From Work",
      eventIds: ["a"],
    },
    {
      key: "true-another calendar",
      title: "1 “Busy” copy",
      detail: "From another calendar",
      eventIds: ["z"],
    },
  ]);
});

it("reads a flight from its title", () => {
  expect(flightRoute("Flight 512 LGA to ORD")).toEqual({ from: "LGA", to: "ORD" });
  expect(flightRoute("Lunch")).toBeNull();
  expect(isFlight("Flight home")).toBe(true);
  expect(isFlight("Lunch")).toBe(false);
});

it("counts one event and several, busy or not", () => {
  const copy = (id: string, title: string) => event(id, title, "19:00", "21:00");
  const titles = (...copies: CalendarEvent[]) =>
    mergedRows([{ eventId: "a", copies }], new Map()).map(({ title }) => title);
  expect(titles(copy("x", "Dinner"))).toEqual(["1 event on two calendars"]);
  expect(titles(copy("x", "Dinner"), copy("y", "Dinner"))).toEqual(["2 events on two calendars"]);
});
