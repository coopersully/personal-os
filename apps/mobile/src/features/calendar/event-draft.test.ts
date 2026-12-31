import type { Calendar, CalendarEvent } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import {
  canChangeEvent,
  canRestoreFaithfully,
  createInput,
  draftFromEvent,
  draftProblem,
  draftSpan,
  type EventDraft,
  eventRevision,
  eventTimes,
  foundEventDraft,
  matchesDraft,
  newEventDraft,
  updateInput,
  wallTimeChoices,
  withAllDay,
  withEnd,
  withOccurrence,
  withStart,
} from "./event-draft";
import { allDaySpan } from "./logic";

const zone = "America/New_York";
const tokyo = "Asia/Tokyo";
const draft = (change: Partial<EventDraft> = {}): EventDraft => ({
  title: "Dentist",
  calendarId: "work",
  allDay: false,
  startDate: "2026-11-13",
  startTime: "09:00",
  endDate: "2026-11-13",
  endTime: "10:00",
  location: "",
  notes: "",
  ...change,
});
const event = (change: Partial<CalendarEvent> = {}) =>
  ({
    id: "event-1",
    title: "Dentist",
    calendarId: "work",
    provider: "google",
    allDay: false,
    startsAt: "2026-11-13T14:00:00.000Z",
    endsAt: "2026-11-13T15:00:00.000Z",
    timezone: zone,
    location: null,
    notes: null,
    recurrence: [],
    blocks: [],
    blockSourceEventId: null,
    updatedAt: "2026-11-12T10:00:00.000Z",
    ...change,
  }) as CalendarEvent;

it("starts a new event at the next whole hour today and at 9 AM on another day", () => {
  const now = new Date("2026-11-13T15:20:00.000Z"); // 10:20 AM in New York
  expect(newEventDraft(undefined, now, zone, 45)).toMatchObject({
    title: "",
    calendarId: "",
    allDay: false,
    startDate: "2026-11-13",
    startTime: "11:00",
    endDate: "2026-11-13",
    endTime: "11:45",
  });
  expect(newEventDraft("2026-11-13", now, zone, 60)).toMatchObject({ startTime: "11:00" });
  expect(newEventDraft("2026-11-20", now, zone, 60)).toMatchObject({
    startDate: "2026-11-20",
    startTime: "09:00",
    endTime: "10:00",
  });
  // A day that is not a calendar date falls back to today.
  expect(newEventDraft("tomorrow", now, zone, 60)).toMatchObject({ startDate: "2026-11-13" });
});

it("starts at the slot picked on the browser grid and ignores a malformed time", () => {
  const now = new Date("2026-11-13T15:20:00.000Z");
  expect(newEventDraft("2026-11-20", now, zone, 30, "14:15")).toMatchObject({
    startDate: "2026-11-20",
    startTime: "14:15",
    endTime: "14:45",
  });
  expect(newEventDraft("2026-11-20", now, zone, 60, "23:30")).toMatchObject({
    endDate: "2026-11-21",
    endTime: "00:30",
  });
  expect(newEventDraft("2026-11-20", now, zone, 60, "25:00")).toMatchObject({ startTime: "09:00" });
});

it("rolls a late-evening start into the next day", () => {
  const late = new Date("2026-11-14T04:30:00.000Z"); // 11:30 PM on the 13th in New York
  expect(newEventDraft(undefined, late, zone, 90)).toMatchObject({
    startDate: "2026-11-14",
    startTime: "00:00",
    endDate: "2026-11-14",
    endTime: "01:30",
  });
});

it("reads a timed event in its originating zone independently of the account", () => {
  expect(draftFromEvent(event({ location: "Room 4", notes: "Bring forms" }), tokyo)).toEqual(
    draft({
      startDate: "2026-11-13",
      startTime: "09:00",
      timeZone: zone,
      automaticDurationMinutes: 60,
      endDate: "2026-11-13",
      endTime: "10:00",
      location: "Room 4",
      notes: "Bring forms",
    }),
  );
});

it("reads all-day events by their calendar dates, ending on the last day", () => {
  const provider = event({
    allDay: true,
    startsAt: "2026-11-13T00:00:00.000Z",
    endsAt: "2026-11-15T00:00:00.000Z",
  });
  expect(draftFromEvent(provider, zone)).toMatchObject({
    allDay: true,
    startDate: "2026-11-13",
    endDate: "2026-11-14",
  });
  const local = event({
    provider: "local",
    allDay: true,
    startsAt: "2026-11-13T05:00:00.000Z",
    endsAt: "2026-11-14T05:00:00.000Z",
  });
  expect(draftFromEvent(local, zone)).toMatchObject({
    startDate: "2026-11-13",
    endDate: "2026-11-13",
  });
});

it("keeps an event's length when its start moves", () => {
  expect(withStart(draft(), { startTime: "23:30" }, zone)).toMatchObject({
    startTime: "23:30",
    endDate: "2026-11-14",
    endTime: "00:30",
  });
  expect(withStart(draft(), { startDate: "2026-12-01" }, zone)).toMatchObject({
    endDate: "2026-12-01",
    endTime: "10:00",
  });
  const days = draft({ allDay: true, endDate: "2026-11-15" });
  expect(withStart(days, { startDate: "2026-11-20" }, zone)).toMatchObject({
    startDate: "2026-11-20",
    endDate: "2026-11-22",
  });
  // An end already before the start is left for the person to correct.
  expect(withStart(draft({ endTime: "08:00" }), { startTime: "12:00" }, zone)).toMatchObject({
    startTime: "12:00",
    endTime: "08:00",
  });
  expect(
    withStart(draft({ allDay: true, endDate: "2026-11-01" }), { startDate: "2026-11-20" }, zone),
  ).toMatchObject({ endDate: "2026-11-01" });
});

it("keeps an all-day event's length while its start date is typed a character at a time", () => {
  const typed = (dates: readonly string[], from: EventDraft) =>
    dates.reduce((current, startDate) => withStart(current, { startDate }, zone), from);
  const days = draft({ allDay: true, endDate: "2026-11-15" });
  const partial = typed(["2", "20", "2026-", "2026-12-", "2026-12-0"], days);
  expect(partial).toMatchObject({ startDate: "2026-12-0", endDate: "2026-11-15" });
  expect(draftProblem(partial, zone)).toBe("Choose a start date before saving.");
  expect(typed(["2026-12-01"], partial)).toMatchObject({
    startDate: "2026-12-01",
    endDate: "2026-12-03",
  });
  // An end typed by hand is kept, and the next start measures from it.
  const ended = withEnd(typed(["2026-12-01"], partial), { endDate: "2026-12-01" });
  expect(typed(["2026-12-1", "2026-12-10"], ended)).toMatchObject({ endDate: "2026-12-10" });
  expect(draftProblem(withEnd(days, { endDate: "2026-11-31" }), zone)).toBe(
    "Choose an end date before saving.",
  );
});

it("names what stops a draft from being saved", () => {
  expect(draftProblem(draft(), zone)).toBeNull();
  expect(draftProblem(draft({ title: "  " }), zone)).toBe("Add a title before saving.");
  expect(draftProblem(draft({ calendarId: "" }), zone)).toBe("Choose a calendar before saving.");
  expect(draftProblem(draft({ endTime: "09:00" }), zone)).toBe(
    "The event must end after it starts.",
  );
  expect(draftProblem(draft({ allDay: true, endTime: "08:00" }), zone)).toBeNull();
  expect(draftProblem(draft({ allDay: true, endDate: "2026-11-12" }), zone)).toBe(
    "The event must end after it starts.",
  );
});

it("sends timed events as instants of the account's wall clock, across a clock change", () => {
  expect(eventTimes(draft(), "google", zone)).toEqual({
    allDay: false,
    startsAt: "2026-11-13T14:00:00.000Z",
    endsAt: "2026-11-13T15:00:00.000Z",
    timezone: zone,
  });
  // Clocks go back on November 1: 12:30 AM is still daylight time, 3 AM is standard time.
  expect(
    eventTimes(
      draft({
        startDate: "2026-11-01",
        startTime: "00:30",
        endDate: "2026-11-01",
        endTime: "03:00",
      }),
      "local",
      zone,
    ),
  ).toMatchObject({ startsAt: "2026-11-01T04:30:00.000Z", endsAt: "2026-11-01T08:00:00.000Z" });
});

it("sends all-day events as the dates each calendar will read back", () => {
  const days = draft({ allDay: true, endDate: "2026-11-14" });
  // nohmi and Google read the date in the event's timezone, east or west of UTC.
  expect(eventTimes(days, "local", zone)).toEqual({
    allDay: true,
    startsAt: "2026-11-13T05:00:00.000Z",
    endsAt: "2026-11-15T05:00:00.000Z",
    timezone: zone,
  });
  expect(eventTimes(days, "google", tokyo)).toMatchObject({
    startsAt: "2026-11-12T15:00:00.000Z",
    endsAt: "2026-11-14T15:00:00.000Z",
    timezone: tokyo,
  });
  // iCloud reads the UTC date, so local midnight in Tokyo would land a day early.
  expect(eventTimes(days, "icloud", tokyo)).toMatchObject({
    startsAt: "2026-11-13T00:00:00.000Z",
    endsAt: "2026-11-15T00:00:00.000Z",
    timezone: tokyo,
  });
});

it("builds a create request with trimmed text and empty optional fields as null", () => {
  expect(
    createInput(
      draft({ title: "  Dentist ", location: " ", notes: " Bring forms " }),
      { id: "work", provider: "google" },
      zone,
    ),
  ).toEqual({
    calendarId: "work",
    title: "Dentist",
    location: null,
    notes: "Bring forms",
    allDay: false,
    startsAt: "2026-11-13T14:00:00.000Z",
    endsAt: "2026-11-13T15:00:00.000Z",
    timezone: zone,
  });
});

it("sends only what changed on an update, with the revisions it was read at", () => {
  const blocked = event({
    blocks: [
      {
        calendarId: "personal",
        eventId: "block-1",
        mode: "busy",
        provider: "local",
        updatedAt: "2026-11-12T11:00:00.000Z",
      },
    ],
  });
  const revision = {
    expectedUpdatedAt: "2026-11-12T10:00:00.000Z",
    expectedBlockUpdatedAtById: { "block-1": "2026-11-12T11:00:00.000Z" },
  };
  expect(eventRevision(blocked)).toEqual(revision);
  const opened = draftFromEvent(blocked, zone);
  expect(updateInput({ ...opened, title: "Dentist (moved)" }, blocked, zone)).toEqual({
    title: "Dentist (moved)",
    ...revision,
  });
  expect(updateInput({ ...opened, location: "Suite 2", notes: " " }, blocked, zone)).toEqual({
    title: "Dentist",
    location: "Suite 2",
    ...revision,
  });
  expect(updateInput({ ...opened, endTime: "10:30" }, blocked, zone)).toEqual({
    title: "Dentist",
    allDay: false,
    startsAt: "2026-11-13T14:00:00.000Z",
    endsAt: "2026-11-13T15:30:00.000Z",
    timezone: zone,
    ...revision,
  });
  expect(updateInput({ ...opened, allDay: true }, blocked, zone)).toMatchObject({
    allDay: true,
    startsAt: "2026-11-13T05:00:00.000Z",
    endsAt: "2026-11-14T05:00:00.000Z",
  });
  // Clearing a field that had a value sends null.
  const located = event({ location: "Room 4" });
  expect(
    updateInput({ ...draftFromEvent(located, zone), location: "" }, located, zone),
  ).toMatchObject({ location: null });
  // The untouched clock of an all-day event is not a change.
  const days = event({
    allDay: true,
    startsAt: "2026-11-13T00:00:00.000Z",
    endsAt: "2026-11-14T00:00:00.000Z",
  });
  expect(updateInput({ ...draftFromEvent(days, zone), startTime: "07:00" }, days, zone)).toEqual({
    title: "Dentist",
    expectedUpdatedAt: "2026-11-12T10:00:00.000Z",
    expectedBlockUpdatedAtById: {},
  });
});

it("allows changes only on a writable calendar and never on a mirrored busy block", () => {
  const writable = { isWritable: true } as Calendar;
  expect(canChangeEvent(event(), writable)).toBe(true);
  expect(canChangeEvent(event(), { isWritable: false } as Calendar)).toBe(false);
  expect(canChangeEvent(event(), undefined)).toBe(false);
  expect(canChangeEvent(event({ blockSourceEventId: "source-1" }), writable)).toBe(false);
});

it("keeps all-day dates where clocks skip midnight", () => {
  // Cairo's clocks jump from midnight to 1 AM on April 24, 2026.
  const cairo = "Africa/Cairo";
  for (const [startDate, endDate] of [
    ["2026-04-24", "2026-04-24"],
    ["2026-04-23", "2026-04-23"],
    ["2026-04-22", "2026-04-25"],
  ] as const) {
    const times = eventTimes(draft({ allDay: true, startDate, endDate }), "local", cairo);
    expect(new Date(times.endsAt).getTime()).toBeGreaterThan(new Date(times.startsAt).getTime());
    // nohmi reads its own all-day events back as these instants in the account timezone.
    const span = allDaySpan(event({ provider: "local", ...times }), cairo);
    expect([span.first.day, span.last.day]).toEqual([
      Number(startDate.slice(8)),
      Number(endDate.slice(8)),
    ]);
    // Google reads the calendar date of each instant in the event's timezone.
    const googleDate = (instant: string) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: cairo }).format(new Date(instant));
    const google = eventTimes(draft({ allDay: true, startDate, endDate }), "google", cairo);
    expect(googleDate(google.startsAt)).toBe(startDate);
    expect(googleDate(google.endsAt) > endDate).toBe(true);
  }
});

it("offers to restore only events that would come back as they were", () => {
  expect(canRestoreFaithfully(event())).toBe(true);
  expect(canRestoreFaithfully(event({ recurrence: ["RRULE:FREQ=WEEKLY"] }))).toBe(false);
  expect(canRestoreFaithfully(event({ conferenceUrl: "https://meet.example.test/a" }))).toBe(false);
  expect(
    canRestoreFaithfully(
      event({
        attendees: [
          { email: "a@example.test", name: null, response: "accepted", isOrganizer: false },
        ],
      }),
    ),
  ).toBe(false);
  // A synced provider all-day event keeps UTC; one nohmi changed since keeps the account zone.
  expect(canRestoreFaithfully(event({ allDay: true, timezone: "UTC" }))).toBe(true);
  expect(canRestoreFaithfully(event({ allDay: true }))).toBe(false);
  // nohmi's own events are restored from the stored record.
  expect(
    canRestoreFaithfully(
      event({ provider: "local", allDay: true, recurrence: ["RRULE:FREQ=WEEKLY"] }),
    ),
  ).toBe(true);
});

it("rejects skipped minutes without changing the entered grid slot", () => {
  const skipped = draft({
    startDate: "2026-03-08",
    endDate: "2026-03-08",
    startTime: "02:30",
    endTime: "04:00",
  });
  expect(wallTimeChoices(skipped.startDate, skipped.startTime, zone)).toEqual([]);
  expect(draftProblem(skipped, zone)).toContain("The clocks skip the start time");
  expect(draftSpan(skipped, "local", zone)).toBeNull();
  expect(() => eventTimes(skipped, "local", zone)).toThrow("The clocks skip");
  expect(
    newEventDraft("2026-03-08", new Date("2026-03-01T12:00Z"), zone, 30, "02:30"),
  ).toMatchObject({ startTime: "02:30" });
  expect(withStart(draft(), { startDate: "2026-03-08", startTime: "02:30" }, zone)).toMatchObject({
    startTime: "02:30",
  });
});

it("offers both repeated instants and requires a valid choice", () => {
  const repeated = draft({
    startDate: "2026-11-01",
    endDate: "2026-11-01",
    startTime: "01:30",
    endTime: "02:30",
  });
  const choices = wallTimeChoices(repeated.startDate, repeated.startTime, zone);
  expect(choices).toEqual(["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"]);
  expect(draftProblem(repeated, zone)).toContain("Choose which start time");
  expect(eventTimes({ ...repeated, startInstant: choices[1] }, "local", zone).startsAt).toBe(
    choices[1],
  );
  expect(draftProblem({ ...repeated, startInstant: "2025-11-02T06:30:00.000Z" }, zone)).toContain(
    "Choose which start time",
  );
});

it("preserves a second occurrence when editing its end or moving its start", () => {
  const existing = event({
    startsAt: "2026-11-01T06:15:00.000Z",
    endsAt: "2026-11-01T06:45:00.000Z",
  });
  const opened = draftFromEvent(existing, zone);
  expect(opened.startInstant).toBe(existing.startsAt);
  expect(opened.endInstant).toBe(existing.endsAt);
  expect(updateInput({ ...opened, endTime: "02:00" }, existing, zone)).toMatchObject({
    startsAt: existing.startsAt,
    endsAt: "2026-11-01T07:00:00.000Z",
  });
  expect(
    eventTimes(withStart(opened, { startDate: "2026-11-02" }, zone), "google", zone),
  ).toMatchObject({ startsAt: "2026-11-02T06:15:00.000Z", endsAt: "2026-11-02T06:45:00.000Z" });
  const first = "2026-11-01T05:15:00.000Z";
  expect(updateInput({ ...opened, startInstant: first }, existing, zone)).toMatchObject({
    startsAt: first,
  });
});

it("uses each region's transition week and supports half-hour transitions", () => {
  expect(wallTimeChoices("2026-03-08", "02:30", "Europe/London")).toHaveLength(1);
  expect(wallTimeChoices("2026-03-29", "01:30", "Europe/London")).toEqual([]);
  expect(wallTimeChoices("2026-03-29", "01:30", zone)).toHaveLength(1);
  expect(wallTimeChoices("2026-10-25", "01:30", "Europe/London")).toHaveLength(2);
  expect(wallTimeChoices("2026-10-25", "01:30", zone)).toHaveLength(1);
  expect(wallTimeChoices("2026-04-05", "01:45", "Australia/Lord_Howe")).toEqual([
    "2026-04-04T14:45:00.000Z",
    "2026-04-04T15:15:00.000Z",
  ]);
  expect(
    draftProblem(
      draft({ allDay: true, startDate: "2026-03-08", endDate: "2026-03-08", startTime: "02:30" }),
      zone,
    ),
  ).toBeNull();
});

it("keeps the grid duration when choosing the second repeated start", () => {
  const picked = newEventDraft("2026-11-01", new Date("2026-10-20T12:00Z"), zone, 30, "01:30");
  const selected = withOccurrence(
    { ...picked, title: "Dentist", calendarId: "work" },
    "start",
    "2026-11-01T06:30:00.000Z",
    zone,
  );
  expect(draftProblem(selected, zone)).toBeNull();
  expect(eventTimes(selected, "local", zone)).toMatchObject({
    startsAt: "2026-11-01T06:30:00.000Z",
    endsAt: "2026-11-01T07:00:00.000Z",
  });
});

it("does not mistake a different repeated occurrence for a retried create", () => {
  const first = event({ startsAt: "2026-11-01T05:15:00.000Z", endsAt: "2026-11-01T05:45:00.000Z" });
  const second = event({
    startsAt: "2026-11-01T06:15:00.000Z",
    endsAt: "2026-11-01T06:45:00.000Z",
  });
  const opened = draftFromEvent(second, zone);
  expect(matchesDraft(second, opened, zone)).toBe(true);
  expect(matchesDraft(first, opened, zone)).toBe(false);
  expect(draftProblem({ ...opened, endInstant: undefined }, zone)).toContain(
    "Choose which end time",
  );
});

it("preserves the original hour through partial and ambiguous start edits", () => {
  let moved = withStart(draft(), { startDate: "2026-11-01" }, zone);
  for (const startTime of ["0", "01:", "01:30"]) moved = withStart(moved, { startTime }, zone);
  const second = withOccurrence(moved, "start", "2026-11-01T06:30:00.000Z", zone);
  expect(eventTimes(second, "local", zone)).toMatchObject({
    startsAt: "2026-11-01T06:30:00.000Z",
    endsAt: "2026-11-01T07:30:00.000Z",
  });
  const first = withOccurrence(second, "start", "2026-11-01T05:30:00.000Z", zone);
  expect(eventTimes(first, "local", zone).endsAt).toBe("2026-11-01T06:30:00.000Z");
});

it("keeps an explicitly edited end when choosing a repeated start", () => {
  const moved = withStart(
    draft({ startDate: "2026-11-01", endDate: "2026-11-01" }),
    { startTime: "01:30" },
    zone,
  );
  const explicit = withEnd(moved, { endTime: "02:30" });
  expect(
    eventTimes(withOccurrence(explicit, "start", "2026-11-01T06:30:00.000Z", zone), "local", zone),
  ).toMatchObject({ startsAt: "2026-11-01T06:30:00.000Z", endsAt: "2026-11-01T07:30:00.000Z" });
});

it("retains automatic duration through a skipped hour and its correction", () => {
  const initial = draft({ startDate: "2026-03-08", endDate: "2026-03-08" });
  const skipped = withStart(initial, { startTime: "02:30" }, zone);
  expect(draftSpan(skipped, "local", zone)).toBeNull();
  expect(eventTimes(withStart(skipped, { startTime: "03:30" }, zone), "local", zone)).toMatchObject(
    { startsAt: "2026-03-08T07:30:00.000Z", endsAt: "2026-03-08T08:30:00.000Z" },
  );
  const explicit = withEnd(skipped, { endTime: "05:00" });
  expect(eventTimes(withStart(explicit, { startTime: "03:30" }, zone), "local", zone).endsAt).toBe(
    "2026-03-08T09:00:00.000Z",
  );
});

it.each([
  [
    "2026-11-01T06:15:00.000Z",
    "2026-11-01T06:45:00.000Z",
    "2026-11-01T05:15:00.000Z",
    "2026-11-01T05:45:00.000Z",
  ],
  [
    "2026-11-01T05:15:00.000Z",
    "2026-11-01T05:45:00.000Z",
    "2026-11-01T06:15:00.000Z",
    "2026-11-01T06:45:00.000Z",
  ],
])(
  "preserves saved duration when switching existing occurrence %s",
  (startsAt, endsAt, selectedStart, selectedEnd) => {
    const opened = draftFromEvent(event({ startsAt, endsAt }), zone);
    expect(opened.automaticDurationMinutes).toBe(30);
    const moved = withOccurrence(opened, "start", selectedStart, zone);
    expect(eventTimes(moved, "local", zone)).toMatchObject({
      startsAt: selectedStart,
      endsAt: selectedEnd,
    });
    expect(eventTimes(withOccurrence(moved, "start", startsAt, zone), "local", zone)).toMatchObject(
      { startsAt, endsAt },
    );
    const explicit = withEnd(opened, { endTime: "02:30" });
    expect(
      eventTimes(withOccurrence(explicit, "start", selectedStart, zone), "local", zone).endsAt,
    ).toBe("2026-11-01T07:30:00.000Z");
  },
);

it.each([
  ["2026-11-01T06:15:45.000Z", "2026-11-01T06:45:00.000Z"],
  ["2026-11-01T06:15:00.000Z", "2026-11-01T06:45:45.123Z"],
])(
  "keeps minute precision and omits timing after reversing an occurrence switch from %s",
  (startsAt, endsAt) => {
    const saved = event({ startsAt, endsAt });
    const opened = draftFromEvent(saved, zone);
    expect(opened.automaticDurationMinutes).toBe(30);
    const first = withOccurrence(opened, "start", "2026-11-01T05:15:00.000Z", zone);
    expect(eventTimes(first, "local", zone)).toMatchObject({
      startsAt: "2026-11-01T05:15:00.000Z",
      endsAt: "2026-11-01T05:45:00.000Z",
    });
    const reversed = withOccurrence(first, "start", "2026-11-01T06:15:00.000Z", zone);
    expect(reversed.endTime).toBe("01:45");
    const input = updateInput(reversed, saved, zone);
    expect(input).not.toHaveProperty("startsAt");
    expect(input).not.toHaveProperty("endsAt");
    expect(input).not.toHaveProperty("timezone");
  },
);

it.each(["2026-03-15", "2026-03-30"])(
  "keeps London series wall time across clients on %s",
  (date) => {
    const summer = date === "2026-03-30";
    const original = event({
      timezone: "Europe/London",
      startsAt: `${date}T${summer ? "08" : "09"}:00:00.000Z`,
      endsAt: `${date}T${summer ? "09" : "10"}:00:00.000Z`,
      recurrence: ["RRULE:FREQ=WEEKLY"],
    });
    for (const accountZone of [zone, tokyo]) {
      const opened = draftFromEvent(original, accountZone);
      expect(opened).toMatchObject({
        startTime: "09:00",
        endTime: "10:00",
        timeZone: "Europe/London",
      });
      expect(
        updateInput({ ...opened, title: "Metadata only" }, original, accountZone),
      ).not.toHaveProperty("startsAt");
      const moved = withStart(opened, { startTime: "11:00" }, accountZone);
      expect(updateInput(moved, original, accountZone)).toMatchObject({
        timezone: "Europe/London",
        startsAt: `${date}T${summer ? "10" : "11"}:00:00.000Z`,
        endsAt: `${date}T${summer ? "11" : "12"}:00:00.000Z`,
      });
    }
  },
);

it("uses the originating overlap and gap rules despite a different account zone", () => {
  const original = event({
    startsAt: "2026-11-01T06:15:00.000Z",
    endsAt: "2026-11-01T06:45:00.000Z",
  });
  const opened = draftFromEvent(original, "Europe/London");
  expect(opened.startInstant).toBe(original.startsAt);
  const first = withOccurrence(opened, "start", "2026-11-01T05:15:00.000Z", "Europe/London");
  expect(eventTimes(first, "google", "Europe/London").timezone).toBe(zone);
  const gap = withStart(opened, { startDate: "2026-03-08", startTime: "02:30" }, "Europe/London");
  expect(draftProblem(gap, "Europe/London")).toContain("The clocks skip");
});

it("matches a timed create by its instants when the provider reads back another zone and date", () => {
  const created = draft({
    startDate: "2026-03-15",
    endDate: "2026-03-16",
    startTime: "23:30",
    endTime: "00:30",
  });
  const times = eventTimes(created, "google", zone);
  const read = event({ ...times, timezone: "UTC" });
  expect(matchesDraft(read, created, zone)).toBe(true);
});

it("converts London timed events to one local all-day account date and back without losing source zone", () => {
  const original = event({
    provider: "local",
    timezone: "Europe/London",
    startsAt: "2026-03-15T09:00:00.000Z",
    endsAt: "2026-03-15T10:00:00.000Z",
  });
  const opened = draftFromEvent(original, zone);
  const allDay = withAllDay(opened, true, zone);
  const times = eventTimes(allDay, "local", zone);
  expect(times).toMatchObject({
    startsAt: "2026-03-15T04:00:00.000Z",
    endsAt: "2026-03-16T04:00:00.000Z",
    timezone: zone,
  });
  expect(draftSpan(allDay, "local", zone)).toEqual({
    startsAt: times.startsAt,
    endsAt: times.endsAt,
  });
  expect(draftFromEvent(event({ ...original, ...times }), zone)).toMatchObject({
    startDate: "2026-03-15",
    endDate: "2026-03-15",
  });
  expect(eventTimes(withAllDay(allDay, false, zone), "local", zone)).toMatchObject({
    startsAt: original.startsAt,
    endsAt: original.endsAt,
    timezone: "Europe/London",
  });
});

it("gives back an event that ends after midnight when All day is turned on and off", () => {
  const evening = draft({ startTime: "23:00", endDate: "2026-11-14", endTime: "00:00" });
  const allDay = withAllDay(evening, true, zone);
  expect(allDay).toMatchObject({ startDate: "2026-11-13", endDate: "2026-11-13" });
  const timed = withAllDay(allDay, false, zone);
  expect(timed).toMatchObject({ startTime: "23:00", endDate: "2026-11-14", endTime: "00:00" });
  expect(draftProblem(timed, zone)).toBeNull();
  // A date still being typed has no next day to move to.
  expect(withAllDay({ ...allDay, startDate: "2026", endDate: "2026" }, false, zone).endDate).toBe(
    "2026",
  );
});

it("saves only changed supported local options without touching time or private metadata", () => {
  const original = event({
    provider: "local",
    transparency: "busy",
    visibility: "private",
    eventType: "focus",
    reminders: [{ minutes: 10 }],
    attendees: [
      { email: "guest@example.test", name: null, response: "accepted", isOrganizer: false },
    ],
    conferenceUrl: "https://meeting.example.test/private",
    recurrence: ["RRULE:FREQ=WEEKLY"],
  });
  const opened = draftFromEvent(original, tokyo);
  expect(updateInput({ ...opened, notes: "Updated" }, original, tokyo)).toEqual({
    title: original.title,
    notes: "Updated",
    expectedUpdatedAt: original.updatedAt,
    expectedBlockUpdatedAtById: {},
  });
  expect(
    updateInput(
      {
        ...opened,
        transparency: "free",
        visibility: "public",
        eventType: "out_of_office",
        reminderMinutes: [],
      },
      original,
      tokyo,
    ),
  ).toEqual({
    title: original.title,
    transparency: "free",
    visibility: "public",
    eventType: "out_of_office",
    reminders: [],
    expectedUpdatedAt: original.updatedAt,
    expectedBlockUpdatedAtById: {},
  });
});
it("omits unsupported connected options even if a stale draft contains edits", () => {
  const original = event({
    transparency: "busy",
    visibility: "private",
    eventType: "focus",
    reminders: [{ minutes: 10 }],
  });
  const opened = draftFromEvent(original, zone);
  const next = updateInput(
    {
      ...opened,
      transparency: "free",
      visibility: "public",
      eventType: "out_of_office",
      reminderMinutes: [],
    },
    original,
    zone,
  );
  expect(next).toEqual({
    title: original.title,
    expectedUpdatedAt: original.updatedAt,
    expectedBlockUpdatedAtById: {},
  });
});
it("sends supported options only to local destinations on create", () => {
  const input = draft({ transparency: "free", visibility: "private", eventType: "focus" });
  expect(createInput(input, { id: "local", provider: "local" }, zone)).toMatchObject({
    transparency: "free",
    visibility: "private",
    eventType: "focus",
  });
  const connected = createInput(input, { id: "connected", provider: "google" }, zone);
  expect(connected).not.toHaveProperty("transparency");
  expect(connected).not.toHaveProperty("visibility");
  expect(connected).not.toHaveProperty("eventType");
});

describe("an event found in an email", () => {
  const zone = "America/Chicago";
  const found = {
    title: "Glow pickleball",
    startsAt: "2026-12-27T01:00:00.000Z",
    endsAt: "2026-12-27T07:00:00.000Z",
    allDay: false,
    location: "12 Oak St",
  };
  it("fills the draft in the person's own timezone, past midnight too", () => {
    expect(foundEventDraft(found, zone, 45)).toMatchObject({
      allDay: false,
      endDate: "2026-12-27",
      endTime: "01:00",
      location: "12 Oak St",
      startDate: "2026-12-26",
      startTime: "19:00",
      title: "Glow pickleball",
    });
  });
  it("gives an event with no end the usual length", () => {
    expect(foundEventDraft({ ...found, endsAt: null, location: null }, zone, 45)).toMatchObject({
      endTime: "19:45",
      location: "",
    });
  });
  it("keeps the days of an all-day event", () => {
    const trip = {
      ...found,
      allDay: true,
      startsAt: "2026-12-27T00:00:00.000Z",
      endsAt: "2026-12-30T00:00:00.000Z",
    };
    expect(foundEventDraft(trip, zone, 45)).toMatchObject({
      allDay: true,
      endDate: "2026-12-29",
      startDate: "2026-12-27",
    });
    expect(foundEventDraft({ ...trip, endsAt: null }, zone, 45).endDate).toBe("2026-12-27");
    // Late tonight, when a new draft for today would start tomorrow.
    vi.useFakeTimers({ now: new Date("2026-12-28T04:30:00.000Z") });
    expect(foundEventDraft(trip, zone, 45)).toMatchObject({ startDate: "2026-12-27" });
    vi.useRealTimers();
  });
});

it("leaves a draft alone for an instant its clock time can’t mean", () => {
  const draft = newEventDraft("2026-06-10", new Date(), "America/New_York", 30, "09:00");
  expect(withOccurrence(draft, "start", "2026-06-10T09:00:00.000Z", "America/New_York")).toBe(
    draft,
  );
  // The end of the hour that repeats is picked by itself.
  const repeated = { ...draft, endDate: "2026-11-01", endTime: "01:30" };
  expect(
    withOccurrence(repeated, "end", "2026-11-01T06:30:00.000Z", "America/New_York").endInstant,
  ).toBe("2026-11-01T06:30:00.000Z");
});
