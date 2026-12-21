import type { Calendar, CalendarEvent, Task } from "@personal-os/domain";
import {
  applyCalendarTodayPrivacy,
  buildCalendarToday,
  declinedByCalendarAccount,
  eventOccurrences,
  expandOccurrences,
} from "./calendar-today.js";

const zone = "America/New_York";
const ownId = "10000000-0000-4000-8000-000000000001";

function calendar(id: string, values: Partial<Calendar> = {}): Calendar {
  return {
    id,
    accountId: "20000000-0000-4000-8000-000000000001",
    provider: "google",
    name: "Own",
    color: null,
    timezone: zone,
    isPrimary: true,
    isSelected: true,
    isWritable: true,
    lastSyncedAt: null,
    ...values,
  };
}

let sequence = 0;
function event(values: Partial<CalendarEvent> & Pick<CalendarEvent, "startsAt" | "endsAt">) {
  sequence += 1;
  return {
    id: `30000000-0000-4000-8000-${sequence.toString().padStart(12, "0")}`,
    calendarId: ownId,
    provider: "local",
    title: `Event ${sequence}`,
    notes: null,
    location: null,
    conferenceUrl: null,
    url: null,
    timezone: zone,
    allDay: false,
    blockSourceEventId: null,
    blockMode: null,
    blocks: [],
    remoteEventId: null,
    status: "confirmed",
    recurrence: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...values,
  } as CalendarEvent;
}

function task(values: Partial<Task>): Task {
  return {
    cancelledAt: null,
    completedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    deletedAt: null,
    dueAt: null,
    estimateMinutes: null,
    id: "40000000-0000-4000-8000-000000000001",
    legacyStatus: null,
    lifecycle: "open",
    listId: "50000000-0000-4000-8000-000000000001",
    notes: null,
    priority: "medium",
    projectId: null,
    revision: 1,
    scheduledAt: null,
    source: {
      accountId: null,
      provider: "local",
      remoteId: "40000000-0000-4000-8000-000000000001",
      revision: "1",
      sourceType: "task",
    },
    tags: [],
    timezone: zone,
    title: "Task",
    updatedAt: "2026-12-01T00:00:00.000Z",
    why: null,
    ...values,
  } as Task;
}

// Wednesday, December 9, 2026, 10:00 in New York.
const now = new Date("2026-12-09T15:00:00.000Z");
const base = {
  now,
  timeZone: zone,
  weekStartsOn: "sunday" as const,
  workday: { start: 9 * 60, end: 17 * 60 },
  calendars: [calendar(ownId)],
  tasks: [] as Task[],
};
const week = {
  from: Date.parse("2026-12-09T05:00:00.000Z"),
  to: Date.parse("2026-12-16T05:00:00.000Z"),
};

describe("calendar today repeating local events", () => {
  it("expands a local all-day series at local midnight and skips excluded dates", () => {
    const series = event({
      allDay: true,
      startsAt: "2026-12-09T05:00:00.000Z",
      endsAt: "2026-12-10T05:00:00.000Z",
      recurrence: ["RRULE:FREQ=DAILY;COUNT=4", "EXDATE;VALUE=DATE:20261210,not-a-date"],
    });
    const occurrences = eventOccurrences(series, week, zone);
    expect(occurrences?.map((occurrence) => occurrence.startsAt)).toEqual([
      "2026-12-09T05:00:00.000Z",
      "2026-12-11T05:00:00.000Z",
      "2026-12-12T05:00:00.000Z",
    ]);
    expect(occurrences?.every((occurrence) => occurrence.repeating)).toBe(true);
  });

  it("excludes UTC instants and floating instants read in the event's own zone", () => {
    const standup = event({
      title: "Standup",
      startsAt: "2026-12-09T15:00:00.000Z",
      endsAt: "2026-12-09T15:15:00.000Z",
      recurrence: [
        "RRULE:FREQ=DAILY;COUNT=4",
        "EXDATE:20261210T150000Z",
        // No TZID: the floating time is read in the event's timezone (10:00 New York).
        "EXDATE:20261211T100000",
      ],
    });
    const occurrences = eventOccurrences(standup, week, zone);
    expect(occurrences?.map((occurrence) => occurrence.startsAt)).toEqual([
      "2026-12-09T15:00:00.000Z",
      "2026-12-12T15:00:00.000Z",
    ]);
  });

  it("orders same-time, same-title occurrences by their id", () => {
    const first = event({
      title: "Same",
      startsAt: "2026-12-09T16:00:00.000Z",
      endsAt: "2026-12-09T17:00:00.000Z",
    });
    const second = event({
      title: "Same",
      startsAt: "2026-12-09T16:00:00.000Z",
      endsAt: "2026-12-09T17:00:00.000Z",
    });
    const { occurrences } = expandOccurrences([second, first], week, zone);
    expect(occurrences.map((occurrence) => occurrence.event.id)).toEqual([first.id, second.id]);
  });

  it("shows a local all-day event on the local days it covers", () => {
    const dayOff = event({
      title: "Day off",
      allDay: true,
      startsAt: "2026-12-09T05:00:00.000Z",
      endsAt: "2026-12-10T05:00:00.000Z",
    });
    // An inverted record (ending before it starts) still lands on its start date.
    const inverted = event({
      title: "Inverted",
      allDay: true,
      startsAt: "2026-12-11T05:00:00.000Z",
      endsAt: "2026-12-10T06:00:00.000Z",
    });
    const today = buildCalendarToday({ ...base, events: [dayOff, inverted] });
    expect(today.allDay.map((occurrence) => occurrence.event.title)).toEqual(["Day off"]);
    expect(
      today.ahead.items.map((item) =>
        item.kind === "all_day_event" ? `${item.date} ${item.occurrence.event.title}` : item.kind,
      ),
    ).toEqual(["2026-12-11 Inverted"]);
  });
});

describe("calendar today details", () => {
  it("keeps the join link of a next commitment that is not private when redacted", () => {
    const call = event({
      title: "Call",
      startsAt: "2026-12-09T16:00:00.000Z",
      endsAt: "2026-12-09T16:30:00.000Z",
      conferenceUrl: "https://meet.example.com/call",
    });
    const today = buildCalendarToday({ ...base, events: [call] });
    const redacted = applyCalendarTodayPrivacy(today, "redacted");
    expect(redacted.next?.occurrence.event.title).toBe("Call");
    expect(redacted.next?.joinUrl).toBe("https://meet.example.com/call");
  });

  it("treats an invitation without attendees as not declined", () => {
    const meeting = event({
      startsAt: "2026-12-09T16:00:00.000Z",
      endsAt: "2026-12-09T16:30:00.000Z",
    });
    expect(declinedByCalendarAccount(meeting, new Map([[ownId, " Me@Example.com "]]))).toBe(false);
  });

  it("lists open tasks and all-day events ahead in date then title order", () => {
    const trip = event({
      title: "Trip",
      provider: "google",
      allDay: true,
      startsAt: "2026-12-10T00:00:00.000Z",
      endsAt: "2026-12-11T00:00:00.000Z",
    });
    const tasks = [
      task({
        id: "40000000-0000-4000-8000-000000000002",
        title: "Book hotel",
        dueAt: "2026-12-10T20:00:00.000Z",
        estimateMinutes: undefined as unknown as null,
      }),
      task({
        id: "40000000-0000-4000-8000-000000000003",
        title: "Already done",
        lifecycle: "completed",
        dueAt: "2026-12-10T20:00:00.000Z",
      }),
      task({
        id: "40000000-0000-4000-8000-000000000004",
        title: "Zebra",
        dueAt: "2026-12-10T21:00:00.000Z",
        estimateMinutes: 15,
      }),
    ];
    const today = buildCalendarToday({ ...base, events: [trip], tasks });
    expect(
      today.ahead.items.map((item) =>
        item.kind === "task_due"
          ? `${item.date} task ${item.task.title} ${item.task.estimateMinutes}`
          : `${item.date} event ${item.occurrence.event.title}`,
      ),
    ).toEqual([
      "2026-12-10 task Book hotel null",
      "2026-12-10 event Trip",
      "2026-12-10 task Zebra 15",
    ]);
  });

  it("keeps due tasks ahead unchanged when the answer is redacted", () => {
    const today = buildCalendarToday({
      ...base,
      events: [],
      tasks: [task({ title: "Renew passport", dueAt: "2026-12-10T20:00:00.000Z" })],
    });
    const redacted = applyCalendarTodayPrivacy(today, "redacted");
    expect(redacted.ahead.items).toEqual(today.ahead.items);
  });

  it("shows only busy time for a linked block whose source is not loaded, and leaves cancelled all-day events out of ahead", () => {
    const block = event({
      title: "Focus block",
      startsAt: "2026-12-09T18:00:00.000Z",
      endsAt: "2026-12-09T19:00:00.000Z",
      blockSourceEventId: "30000000-0000-4000-8000-999999999999",
    });
    const cancelled = event({
      title: "Cancelled trip",
      provider: "google",
      allDay: true,
      status: "cancelled",
      startsAt: "2026-12-11T00:00:00.000Z",
      endsAt: "2026-12-12T00:00:00.000Z",
    });
    const today = buildCalendarToday({ ...base, events: [block, cancelled] });
    expect(today.next?.occurrence.event.title).toBe("Busy");
    expect(today.ahead.items).toEqual([]);
  });
});
