import type { Calendar, CalendarEvent, Task } from "@personal-os/domain";
import {
  applyCalendarTodayPrivacy,
  buildCalendarToday,
  commitmentsStarting,
  dayTimes,
  eventOccurrences,
  expandOccurrences,
  freeBlocks,
  isOwnCalendar,
  joinUrl,
  longestStretch,
  nextWeekStart,
} from "./today.js";

const zone = "America/New_York";
const ownId = "10000000-0000-4000-8000-000000000001";
const workId = "10000000-0000-4000-8000-000000000002";
const othersId = "10000000-0000-4000-8000-000000000003";

function calendar(id: string, values: Partial<Calendar> = {}): Calendar {
  return {
    id,
    accountId: "20000000-0000-4000-8000-000000000001",
    provider: "google",
    name: `Calendar ${id.slice(-1)}`,
    color: null,
    timezone: zone,
    isPrimary: false,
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
    provider: "google",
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

// Wednesday, December 9, 2026, 10:00 in New York (15:00 UTC).
const now = new Date("2026-12-09T15:00:00.000Z");
const base = {
  now,
  timeZone: zone,
  weekStartsOn: "sunday" as const,
  workday: { start: 9 * 60, end: 17 * 60 },
  calendars: [calendar(ownId, { isPrimary: true }), calendar(workId)],
  tasks: [] as Task[],
};

describe("calendar today", () => {
  it.each(["full", "redacted"] as const)(
    "keeps hidden mirror and duplicate IDs out of the %s answer",
    (privacy) => {
      const hiddenMirror = "10000000-0000-4000-8000-000000000005";
      const hiddenDuplicate = "10000000-0000-4000-8000-000000000006";
      const mirror = {
        calendarId: workId,
        eventId: "30000000-0000-4000-8000-000000000055",
        mode: "busy" as const,
        provider: "google" as const,
        updatedAt: now.toISOString(),
      };
      const source = event({
        startsAt: "2026-12-09T16:00:00.000Z",
        endsAt: "2026-12-09T17:00:00.000Z",
        visibility: "private",
        sourceCalendarIds: [ownId, hiddenDuplicate],
        blocks: [
          { ...mirror, sourceEventId: "30000000-0000-4000-8000-000000000099" },
          { ...mirror, calendarId: hiddenMirror, eventId: "30000000-0000-4000-8000-000000000066" },
        ],
      });
      const today = applyCalendarTodayPrivacy(
        buildCalendarToday({ ...base, events: [source] }),
        privacy,
      );
      expect(today.next?.occurrence.event).toMatchObject({
        blocks: [mirror],
        sourceCalendarIds: [ownId],
      });
      expect(JSON.stringify(today)).not.toContain(hiddenMirror);
      expect(JSON.stringify(today)).not.toContain(hiddenDuplicate);
      expect(source.blocks).toHaveLength(2);
      expect(source.sourceCalendarIds).toEqual([ownId, hiddenDuplicate]);
    },
  );

  it.each(["full", "redacted"] as const)(
    "shows only busy time for a Details mirror of a hidden private Mail booking in %s",
    (privacy) => {
      const booking = event({
        calendarId: othersId,
        provider: "local",
        visibility: "private",
        startsAt: "2026-12-09T16:00:00.000Z",
        endsAt: "2026-12-09T17:00:00.000Z",
        title: "Private flight",
        notes: "Mail confirmation",
        location: "Gate 47",
        conferenceUrl: "https://secret.example/join",
        url: "https://secret.example/ticket",
      });
      const mirror = event({
        ...booking,
        id: "30000000-0000-4000-8000-000000000077",
        calendarId: workId,
        blockSourceEventId: booking.id,
        blockMode: "details",
        visibility: "default",
        sourceCalendarIds: [othersId],
        remoteEventId: "secret-remote",
        source: {
          accountId: null,
          provider: "local",
          remoteId: booking.id,
          revision: "secret-revision",
          sourceType: "calendar_event",
        },
        attendees: [
          { email: "secret@example.com", name: null, response: "accepted", isOrganizer: false },
        ],
        blocks: [
          {
            calendarId: ownId,
            eventId: booking.id,
            sourceEventId: booking.id,
            mode: "details",
            provider: "local",
            updatedAt: now.toISOString(),
          },
        ],
      });
      // listEvents retains the mirror and omits the original when its calendar is hidden.
      const today = applyCalendarTodayPrivacy(
        buildCalendarToday({ ...base, events: [mirror] }),
        privacy,
      );
      expect(today.next).toMatchObject({
        joinUrl: null,
        occurrence: {
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
          event: { id: mirror.id, title: "Busy", blockSourceEventId: null, blocks: [] },
        },
      });
      expect(today.freeTime.totalMinutes).toBe(360);
      const answer = JSON.stringify(today);
      expect(answer).not.toMatch(/Private flight|Mail confirmation|Gate 47|secret/);
      expect(answer).not.toContain(booking.id);
      expect(answer).not.toContain(othersId);
      expect(mirror.title).toBe(booking.title);
    },
  );

  it("puts the next commitment first with how long until it starts, then the rest in order", () => {
    const standup = event({
      title: "Standup",
      startsAt: "2026-12-09T15:30:00.000Z",
      endsAt: "2026-12-09T15:45:00.000Z",
    });
    const lunch = event({
      title: "Lunch",
      calendarId: workId,
      startsAt: "2026-12-09T17:00:00.000Z",
      endsAt: "2026-12-09T18:00:00.000Z",
    });
    const earlier = event({
      title: "Done already",
      startsAt: "2026-12-09T13:00:00.000Z",
      endsAt: "2026-12-09T14:00:00.000Z",
    });
    const current = event({
      title: "In progress",
      startsAt: "2026-12-09T14:30:00.000Z",
      endsAt: "2026-12-09T15:15:00.000Z",
    });
    const today = buildCalendarToday({ ...base, events: [lunch, standup, earlier, current] });
    expect(today.date).toBe("2026-12-09");
    expect(today.next?.occurrence.event.title).toBe("Standup");
    expect(today.next?.startsInMinutes).toBe(30);
    expect(today.happeningNow.map((item) => item.event.title)).toEqual(["In progress"]);
    expect(today.later.map((item) => item.event.title)).toEqual(["Lunch"]);
    expect(today.next?.occurrence.countsAsNext).toBe(true);
    expect(today.nothingLeft).toBe(false);
  });

  it("says plainly when nothing is left today", () => {
    const done = event({
      startsAt: "2026-12-09T13:00:00.000Z",
      endsAt: "2026-12-09T14:00:00.000Z",
    });
    const today = buildCalendarToday({ ...base, events: [done] });
    expect(today.next).toBeNull();
    expect(today.later).toEqual([]);
    expect(today.nothingLeft).toBe(true);
  });

  describe("around midnight", () => {
    const after = event({
      title: "Late train",
      startsAt: "2026-12-10T05:15:00.000Z",
      endsAt: "2026-12-10T06:00:00.000Z",
    });
    const at = (instant: string, values = {}) =>
      buildCalendarToday({ ...base, now: new Date(instant), events: [after], ...values });

    it("offers a commitment soon after midnight before and after the day turns", () => {
      const before = at("2026-12-10T04:40:00.000Z");
      expect(before.date).toBe("2026-12-09");
      expect(before.next).toMatchObject({
        startsInMinutes: 35,
        occurrence: { event: { title: "Late train" }, countsAsNext: true },
      });
      expect(before).toMatchObject({ later: [], nothingLeft: true });
      const turned = at("2026-12-10T05:05:00.000Z");
      expect(turned).toMatchObject({ date: "2026-12-10", nothingLeft: false });
      expect(turned.next?.startsInMinutes).toBe(10);
    });

    it("follows the planning time zone's midnight, not the phone's", () => {
      // 11:40 PM in New York is 10:40 PM in Chicago, where the event is still today's.
      const chicago = at("2026-12-10T04:40:00.000Z", { timeZone: "America/Chicago" });
      expect(chicago.next?.occurrence.event.title).toBe("Late train");
      expect(chicago.nothingLeft).toBe(false);
      // In London it is already the event's own day.
      const london = at("2026-12-10T04:40:00.000Z", { timeZone: "Europe/London" });
      expect(london.next?.startsInMinutes).toBe(35);
    });

    it("works on the last day of the week, and keeps today's commitments first", () => {
      const sunday = event({
        startsAt: "2026-12-13T05:15:00.000Z",
        endsAt: "2026-12-13T06:00:00.000Z",
      });
      expect(at("2026-12-13T04:40:00.000Z", { events: [sunday] }).next?.startsInMinutes).toBe(35);
      const tonight = event({
        title: "Call",
        startsAt: "2026-12-10T04:50:00.000Z",
        endsAt: "2026-12-10T04:55:00.000Z",
      });
      const today = at("2026-12-10T04:40:00.000Z", { events: [after, tonight] });
      expect(today.next?.occurrence.event.title).toBe("Call");
      expect(today.later).toEqual([]);
    });

    it("leaves out what is hours away, all day, free or someone else's", () => {
      expect(at("2026-12-10T02:00:00.000Z").next).toBeNull();
      for (const values of [{ allDay: true }, { transparency: "free" }, { calendarId: othersId }])
        expect(
          at("2026-12-10T04:40:00.000Z", {
            calendars: [...base.calendars, calendar(othersId, { isWritable: false })],
            events: [{ ...after, ...values }],
          }).next,
        ).toBeNull();
    });
  });

  it("never offers an event on someone else's calendar as the next commitment", () => {
    const theirs = event({
      calendarId: othersId,
      startsAt: "2026-12-09T15:30:00.000Z",
      endsAt: "2026-12-09T16:00:00.000Z",
    });
    const today = buildCalendarToday({
      ...base,
      calendars: [...base.calendars, calendar(othersId, { isWritable: false, name: "Sam" })],
      events: [theirs],
    });
    expect(today.next).toBeNull();
    expect(today.later).toHaveLength(1);
    // Widgets that move on to a later row without new data skip it too.
    expect(today.later[0]?.countsAsNext).toBe(false);
  });

  it("lists this week's deadlines and own all-day events, not later ones", () => {
    const today = buildCalendarToday({
      ...base,
      events: [
        event({
          title: "Offsite",
          allDay: true,
          startsAt: "2026-12-11T00:00:00.000Z",
          endsAt: "2026-12-12T00:00:00.000Z",
        }),
        event({
          title: "Next week",
          allDay: true,
          startsAt: "2026-12-14T00:00:00.000Z",
          endsAt: "2026-12-15T00:00:00.000Z",
        }),
      ],
      tasks: [
        task({ title: "Report due", dueAt: "2026-12-10T22:00:00.000Z", estimateMinutes: 90 }),
        task({ title: "Due today", dueAt: "2026-12-09T22:00:00.000Z" }),
        task({ title: "Done", dueAt: "2026-12-10T22:00:00.000Z", lifecycle: "completed" }),
        task({ title: "Due next week", dueAt: "2026-12-14T15:00:00.000Z" }),
      ],
    });
    expect(today.ahead.from).toBe("2026-12-10");
    expect(today.ahead.through).toBe("2026-12-12");
    expect(
      today.ahead.items.map((item) =>
        item.kind === "task_due" ? item.task.title : item.occurrence.event.title,
      ),
    ).toEqual(["Report due", "Offsite"]);
    expect(today.ahead.tasksIncluded).toBe(true);
  });

  it("reports that deadlines from Tasks are missing when Tasks cannot be read", () => {
    const today = buildCalendarToday({ ...base, events: [], tasks: null });
    expect(today.ahead.tasksIncluded).toBe(false);
  });

  it("has nothing ahead on the last day of the week", () => {
    const saturday = new Date("2026-12-12T15:00:00.000Z");
    const today = buildCalendarToday({ ...base, now: saturday, events: [] });
    expect(today.ahead.from).toBe("2026-12-13");
    expect(today.ahead.through).toBe("2026-12-12");
    expect(today.ahead.items).toEqual([]);
  });
});

describe("free time", () => {
  it("shows each free block between commitments with its length, from now to the workday end", () => {
    const today = buildCalendarToday({
      ...base,
      events: [
        event({ startsAt: "2026-12-09T15:30:00.000Z", endsAt: "2026-12-09T16:00:00.000Z" }),
        // Another shown calendar of the person's own counts too.
        event({
          calendarId: workId,
          startsAt: "2026-12-09T18:00:00.000Z",
          endsAt: "2026-12-09T19:00:00.000Z",
        }),
        // A ten-minute gap is too short to offer.
        event({ startsAt: "2026-12-09T19:10:00.000Z", endsAt: "2026-12-09T21:00:00.000Z" }),
      ],
    });
    expect(today.freeTime.blocks).toEqual([
      { startsAt: "2026-12-09T15:00:00.000Z", endsAt: "2026-12-09T15:30:00.000Z", minutes: 30 },
      { startsAt: "2026-12-09T16:00:00.000Z", endsAt: "2026-12-09T18:00:00.000Z", minutes: 120 },
      { startsAt: "2026-12-09T21:00:00.000Z", endsAt: "2026-12-09T22:00:00.000Z", minutes: 60 },
    ]);
    expect(today.freeTime.totalMinutes).toBe(210);
    expect(today.freeTime.countedCalendarIds).toEqual([ownId, workId]);
  });

  it("does not let other people's calendars, free, cancelled or all-day events reduce it", () => {
    const today = buildCalendarToday({
      ...base,
      calendars: [...base.calendars, calendar(othersId, { isWritable: false, name: "Sam" })],
      events: [
        event({
          calendarId: othersId,
          startsAt: "2026-12-09T16:00:00.000Z",
          endsAt: "2026-12-09T18:00:00.000Z",
        }),
        event({
          transparency: "free",
          startsAt: "2026-12-09T16:00:00.000Z",
          endsAt: "2026-12-09T18:00:00.000Z",
        }),
        event({
          status: "cancelled",
          startsAt: "2026-12-09T16:00:00.000Z",
          endsAt: "2026-12-09T18:00:00.000Z",
        }),
        event({
          allDay: true,
          startsAt: "2026-12-09T00:00:00.000Z",
          endsAt: "2026-12-10T00:00:00.000Z",
        }),
      ],
    });
    expect(today.freeTime.blocks).toHaveLength(1);
    expect(today.freeTime.totalMinutes).toBe(7 * 60);
    expect(today.freeTime.othersCalendars).toEqual([{ id: othersId, name: "Sam" }]);
  });

  it("finds only the person's own commitments that start within the window", () => {
    const at = (time: string, values: Partial<CalendarEvent> = {}) =>
      event({
        startsAt: `2026-12-09T${time}:00.000Z`,
        endsAt: "2026-12-09T19:00:00.000Z",
        ...values,
      });
    const soon = at("15:05");
    const last = at("15:10");
    const weekly = at("15:08", {
      provider: "local",
      startsAt: "2026-12-02T15:08:00.000Z",
      endsAt: "2026-12-02T16:00:00.000Z",
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=WE"],
    });
    const starting = commitmentsStarting(
      {
        ...base,
        calendars: [...base.calendars, calendar(othersId, { isWritable: false })],
        events: [
          soon,
          last,
          weekly,
          at("15:00"),
          at("15:11"),
          at("15:06", { calendarId: othersId }),
          at("15:06", { status: "cancelled" }),
          at("15:06", { calendarId: workId, blockSourceEventId: soon.id, blockMode: "busy" }),
        ],
      },
      now,
      new Date("2026-12-09T15:10:00.000Z"),
    );
    expect(starting).toHaveLength(3);
    expect(starting).toEqual(
      expect.arrayContaining([
        { id: soon.id, startsAt: "2026-12-09T15:05:00.000Z" },
        { id: weekly.id, startsAt: "2026-12-09T15:08:00.000Z" },
        { id: last.id, startsAt: "2026-12-09T15:10:00.000Z" },
      ]),
    );
  });

  it("counts a repeating event whose series began weeks ago", () => {
    const weekly = event({
      provider: "local",
      title: "Weekly 1:1",
      // Wednesdays 13:00–14:00 New York, first on October 28, before daylight saving ended.
      startsAt: "2026-10-28T17:00:00.000Z",
      endsAt: "2026-10-28T18:00:00.000Z",
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=WE"],
    });
    const today = buildCalendarToday({ ...base, events: [weekly] });
    expect(today.next?.occurrence).toMatchObject({
      startsAt: "2026-12-09T18:00:00.000Z",
      endsAt: "2026-12-09T19:00:00.000Z",
      repeating: true,
    });
    expect(today.freeTime.blocks.map((block) => block.minutes)).toEqual([180, 180]);
  });

  it("leaves out an invitation the calendar's own account declined", () => {
    const attendee = (email: string, response: "declined" | "accepted") => ({
      email,
      name: null,
      response,
      isOrganizer: false,
    });
    const declined = event({
      title: "Declined sync",
      startsAt: "2026-12-09T15:30:00.000Z",
      endsAt: "2026-12-09T16:00:00.000Z",
      attendees: [attendee("Me@Example.com ", "declined"), attendee("sam@example.com", "accepted")],
    });
    const someoneElseDeclined = event({
      title: "Review",
      startsAt: "2026-12-09T17:00:00.000Z",
      endsAt: "2026-12-09T18:00:00.000Z",
      attendees: [attendee("me@example.com", "accepted"), attendee("sam@example.com", "declined")],
    });
    const today = buildCalendarToday({
      ...base,
      events: [declined, someoneElseDeclined],
      calendarEmails: new Map([[ownId, "me@example.com"]]),
    });
    expect(today.next?.occurrence.event.title).toBe("Review");
    expect(today.later).toEqual([]);
    expect(today.freeTime.blocks.map((block) => block.minutes)).toEqual([120, 240]);
    // Without the account's address nothing is known to be declined.
    const unknown = buildCalendarToday({ ...base, events: [declined] });
    expect(unknown.next?.occurrence.event.title).toBe("Declined sync");
  });

  it("counts time off as busy for the whole day", () => {
    const today = buildCalendarToday({
      ...base,
      events: [
        event({
          allDay: true,
          eventType: "out_of_office",
          startsAt: "2026-12-09T00:00:00.000Z",
          endsAt: "2026-12-10T00:00:00.000Z",
        }),
      ],
    });
    expect(today.freeTime.blocks).toEqual([]);
  });

  it("reports a repeating event whose rule cannot be expanded instead of guessing", () => {
    const today = buildCalendarToday({
      ...base,
      events: [
        event({
          provider: "local",
          startsAt: "2026-12-01T15:00:00.000Z",
          endsAt: "2026-12-01T16:00:00.000Z",
          recurrence: ["RRULE:FREQ=DAILY", "RDATE:20261225T150000Z"],
        }),
      ],
    });
    expect(today.freeTime.unexpandedRepeatingEvents).toBe(1);
  });
});

describe("day checks", () => {
  it("points out a meal window with no room, on the person's own timed commitments only", () => {
    const today = buildCalendarToday({
      ...base,
      calendars: [...base.calendars, calendar(othersId, { isWritable: false, name: "Sam" })],
      events: [
        // 11:30–12:45 and 1:00–2:00 in New York leave only 15 minutes for lunch.
        event({ startsAt: "2026-12-09T16:30:00.000Z", endsAt: "2026-12-09T17:45:00.000Z" }),
        event({ startsAt: "2026-12-09T18:00:00.000Z", endsAt: "2026-12-09T19:00:00.000Z" }),
        // Someone else's evening and a day off do not take away dinner or breakfast.
        event({
          calendarId: othersId,
          startsAt: "2026-12-09T22:30:00.000Z",
          endsAt: "2026-12-10T01:30:00.000Z",
        }),
        event({
          allDay: true,
          eventType: "out_of_office",
          startsAt: "2026-12-09T00:00:00.000Z",
          endsAt: "2026-12-10T00:00:00.000Z",
        }),
      ],
    });
    expect(today.checks.meals).toEqual([
      {
        meal: "breakfast",
        window: { startsAt: "2026-12-09T12:00:00.000Z", endsAt: "2026-12-09T15:00:00.000Z" },
        hasRoom: true,
      },
      {
        meal: "lunch",
        window: { startsAt: "2026-12-09T16:30:00.000Z", endsAt: "2026-12-09T19:00:00.000Z" },
        hasRoom: false,
      },
      {
        meal: "dinner",
        window: { startsAt: "2026-12-09T22:30:00.000Z", endsAt: "2026-12-10T01:30:00.000Z" },
        hasRoom: true,
      },
    ]);
  });

  it("points out the longest stretch with no break when it overloads the day", () => {
    const today = buildCalendarToday({
      ...base,
      events: [
        event({ startsAt: "2026-12-09T13:00:00.000Z", endsAt: "2026-12-09T15:00:00.000Z" }),
        // A ten-minute gap is not a break.
        event({ startsAt: "2026-12-09T15:10:00.000Z", endsAt: "2026-12-09T16:30:00.000Z" }),
        // Fifteen minutes is.
        event({ startsAt: "2026-12-09T16:45:00.000Z", endsAt: "2026-12-09T18:00:00.000Z" }),
        event({
          startsAt: "2026-12-09T19:00:00.000Z",
          endsAt: "2026-12-09T20:00:00.000Z",
          transparency: "free",
        }),
      ],
    });
    expect(today.checks.overload).toEqual({
      startsAt: "2026-12-09T13:00:00.000Z",
      endsAt: "2026-12-09T16:30:00.000Z",
      minutes: 210,
    });
    const light = buildCalendarToday({
      ...base,
      events: [
        event({ startsAt: "2026-12-09T13:00:00.000Z", endsAt: "2026-12-09T15:00:00.000Z" }),
        event({ startsAt: "2026-12-09T15:15:00.000Z", endsAt: "2026-12-09T17:00:00.000Z" }),
      ],
    });
    expect(light.checks.overload).toBeNull();
  });

  it("sets today's must-dos against the rest of today's free time", () => {
    const today = buildCalendarToday({
      ...base,
      events: [event({ startsAt: "2026-12-09T17:00:00.000Z", endsAt: "2026-12-09T18:00:00.000Z" })],
      tasks: [
        task({ id: "a", title: "File the report", dueAt: "2026-12-09T22:00:00.000Z" }),
        task({
          id: "b",
          title: "Call the bank",
          dueAt: "2026-12-09T20:00:00.000Z",
          estimateMinutes: 45,
        }),
        task({ id: "c", title: "Tomorrow", dueAt: "2026-12-10T20:00:00.000Z" }),
        task({ id: "d", title: "Yesterday", dueAt: "2026-12-08T20:00:00.000Z" }),
        task({
          id: "e",
          title: "Done",
          dueAt: "2026-12-09T20:00:00.000Z",
          lifecycle: "completed",
        }),
      ],
    });
    expect(today.checks.mustDos).toEqual({
      included: true,
      tasks: [
        { id: "b", title: "Call the bank", dueAt: "2026-12-09T20:00:00.000Z", estimateMinutes: 45 },
        {
          id: "a",
          title: "File the report",
          dueAt: "2026-12-09T22:00:00.000Z",
          estimateMinutes: null,
        },
      ],
      estimatedMinutes: 45,
      unestimated: 1,
      freeMinutes: 360,
    });
    expect(today.checks.mustDos.freeMinutes).toBe(today.freeTime.totalMinutes);
    expect(buildCalendarToday({ ...base, events: [], tasks: null }).checks.mustDos).toMatchObject({
      included: false,
      tasks: [],
    });
  });

  it("joins commitments separated by less than a break", () => {
    const hour = 3_600_000;
    expect(longestStretch([])).toBeNull();
    expect(
      longestStretch([
        { from: 0, to: hour },
        { from: hour + 5 * 60_000, to: 2 * hour },
        // One long event is a choice, and does not hide the stretch before it.
        { from: 3 * hour, to: 6 * hour },
      ]),
    ).toEqual({ from: 0, to: 2 * hour });
    expect(longestStretch([{ from: 0, to: 3 * hour }])).toBeNull();
  });

  it("takes a planned meal for a break, however short", () => {
    const minute = 60_000;
    const meetings = [
      { from: 0, to: 90 * minute },
      { from: 100 * minute, to: 190 * minute },
    ];
    expect(longestStretch(meetings)).toEqual({ from: 0, to: 190 * minute });
    expect(longestStretch(meetings, [{ from: 90 * minute, to: 100 * minute }])).toBeNull();
  });
});

describe("occurrence expansion", () => {
  const range = {
    from: Date.parse("2026-12-07T05:00:00.000Z"),
    to: Date.parse("2026-12-14T05:00:00.000Z"),
  };

  it("honors excluded dates, counts and ends", () => {
    const daily = event({
      provider: "local",
      startsAt: "2026-12-07T14:00:00.000Z",
      endsAt: "2026-12-07T14:30:00.000Z",
      recurrence: ["RRULE:FREQ=DAILY;COUNT=5", "EXDATE;TZID=America/New_York:20261208T090000"],
    });
    expect(eventOccurrences(daily, range, zone)?.map((item) => item.startsAt.slice(0, 10))).toEqual(
      ["2026-12-07", "2026-12-09", "2026-12-10", "2026-12-11"],
    );
  });

  it("expands repeating all-day events by date", () => {
    const birthday = event({
      provider: "icloud",
      allDay: true,
      startsAt: "2020-12-10T00:00:00.000Z",
      endsAt: "2020-12-11T00:00:00.000Z",
      recurrence: ["RRULE:FREQ=YEARLY"],
    });
    expect(eventOccurrences(birthday, range, zone)).toEqual([
      expect.objectContaining({ startsAt: "2026-12-10T00:00:00.000Z", repeating: true }),
    ]);
  });

  it("keeps a repeating all-day event to its own day when the clocks go forward", () => {
    const sundays = event({
      provider: "local",
      allDay: true,
      startsAt: "2026-01-04T05:00:00.000Z",
      endsAt: "2026-01-05T05:00:00.000Z",
      recurrence: ["RRULE:FREQ=WEEKLY"],
    });
    const springForward = {
      from: Date.parse("2026-03-08T05:00:00.000Z"),
      to: Date.parse("2026-03-09T04:00:00.000Z"),
    };
    expect(eventOccurrences(sundays, springForward, zone)).toEqual([
      expect.objectContaining({
        endsAt: "2026-03-09T04:00:00.000Z",
        startsAt: "2026-03-08T05:00:00.000Z",
      }),
    ]);
  });

  it("reports an iCloud series in range as not counted when its document was not read", () => {
    const weekly = event({
      provider: "icloud",
      startsAt: "2026-12-07T14:00:00.000Z",
      endsAt: "2026-12-07T15:00:00.000Z",
      recurrence: ["RRULE:FREQ=WEEKLY"],
    });
    const ended = event({
      provider: "icloud",
      startsAt: "2025-01-06T14:00:00.000Z",
      endsAt: "2025-01-06T15:00:00.000Z",
      recurrence: ["RRULE:FREQ=WEEKLY;COUNT=2"],
    });
    expect(expandOccurrences([weekly, ended], range, zone)).toEqual({
      occurrences: [],
      unexpanded: 1,
    });
    const series = new Map([[weekly.id, null]]);
    expect(expandOccurrences([weekly], range, zone, series).unexpanded).toBe(1);
  });

  it("shows an iCloud occurrence at its moved time with its own details", () => {
    const weekly = event({
      provider: "icloud",
      title: "Weekly sync",
      startsAt: "2026-12-07T14:00:00.000Z",
      endsAt: "2026-12-07T15:00:00.000Z",
      recurrence: ["RRULE:FREQ=WEEKLY"],
    });
    const moved = {
      allDay: false,
      startsAt: "2026-12-09T18:00:00.000Z",
      endsAt: "2026-12-09T19:00:00.000Z",
      title: "Weekly sync, moved",
      location: "Studio 3",
      notes: null,
      status: "confirmed" as const,
      transparency: "busy" as const,
      declinedBy: [],
    };
    const found = expandOccurrences([weekly], range, zone, new Map([[weekly.id, [moved]]]));
    expect(found.unexpanded).toBe(0);
    expect(found.occurrences).toEqual([
      expect.objectContaining({
        startsAt: moved.startsAt,
        repeating: true,
        event: expect.objectContaining({ id: weekly.id, title: moved.title, location: "Studio 3" }),
      }),
    ]);
  });

  it("leaves a synced Google series to its synced occurrences", () => {
    const series = event({
      provider: "google",
      startsAt: "2026-12-07T14:00:00.000Z",
      endsAt: "2026-12-07T15:00:00.000Z",
      recurrence: ["RRULE:FREQ=DAILY"],
    });
    expect(expandOccurrences([series], range, zone)).toEqual({ occurrences: [], unexpanded: 0 });
  });

  it("reports a malformed rule", () => {
    const broken = event({
      provider: "local",
      startsAt: "2026-12-07T14:00:00.000Z",
      endsAt: "2026-12-07T15:00:00.000Z",
      recurrence: ["RRULE:FREQ=SOMETIMES;INTERVAL=x"],
    });
    expect(eventOccurrences(broken, range, zone)).toBeNull();
  });
});

describe("helpers", () => {
  it("treats read-only calendars as someone else's", () => {
    expect(isOwnCalendar({ isPrimary: false, isWritable: false })).toBe(false);
    expect(isOwnCalendar({ isPrimary: true, isWritable: false })).toBe(true);
    expect(isOwnCalendar({ isPrimary: false, isWritable: true })).toBe(true);
  });

  it("finds the start of the next week for either week start", () => {
    const wednesday = { year: 2026, month: 12, day: 9 };
    expect(nextWeekStart(wednesday, "sunday")).toEqual({ year: 2026, month: 12, day: 13 });
    expect(nextWeekStart(wednesday, "monday")).toEqual({ year: 2026, month: 12, day: 14 });
    expect(nextWeekStart({ year: 2026, month: 12, day: 13 }, "sunday")).toEqual({
      year: 2026,
      month: 12,
      day: 20,
    });
  });

  it("merges overlapping busy time", () => {
    expect(
      freeBlocks({ from: 0, to: 4 * 3_600_000 }, [
        { from: 3_600_000, to: 7_200_000 },
        { from: 5_400_000, to: 9_000_000 },
      ]).map((block) => block.minutes),
    ).toEqual([60, 90]);
  });
});

describe("join link", () => {
  it("offers the next commitment's conference link", () => {
    const call = event({
      startsAt: "2026-12-09T15:30:00.000Z",
      endsAt: "2026-12-09T16:00:00.000Z",
      conferenceUrl: "https://meet.google.com/abc-defg-hij",
      location: "https://zoom.us/j/1",
    });
    expect(buildCalendarToday({ ...base, events: [call] }).next?.joinUrl).toBe(
      "https://meet.google.com/abc-defg-hij",
    );
  });

  it("falls back to a location that is a web address and ignores one that is a place", () => {
    expect(joinUrl({ conferenceUrl: null, location: " https://zoom.us/j/123 " })).toBe(
      "https://zoom.us/j/123",
    );
    expect(joinUrl({ conferenceUrl: null, location: "Room 4, https://zoom.us/j/1" })).toBeNull();
    expect(joinUrl({ conferenceUrl: null, location: "Conference room B" })).toBeNull();
    expect(joinUrl({ conferenceUrl: null, location: "javascript:alert(1)" })).toBeNull();
    expect(joinUrl({ conferenceUrl: null, location: "ftp://files.example.com" })).toBeNull();
    // Every client opens only https links, so the answer offers no other.
    expect(joinUrl({ conferenceUrl: null, location: "http://zoom.us/j/1" })).toBeNull();
    expect(joinUrl({ conferenceUrl: "http://meet.example.com/x", location: null })).toBeNull();
    expect(
      joinUrl({ conferenceUrl: "https://user:pass@meet.example.com/x", location: null }),
    ).toBeNull();
    expect(
      joinUrl({ conferenceUrl: "http://meet.example.com/x", location: "https://zoom.us/j/9" }),
    ).toBe("https://zoom.us/j/9");
    expect(joinUrl({ conferenceUrl: null, location: null })).toBeNull();
  });

  it("is null when the next commitment has nowhere to join", () => {
    const meeting = event({
      startsAt: "2026-12-09T15:30:00.000Z",
      endsAt: "2026-12-09T16:00:00.000Z",
      location: "Cafe on Main",
    });
    expect(buildCalendarToday({ ...base, events: [meeting] }).next?.joinUrl).toBeNull();
  });
});

describe("privacy", () => {
  const secret = {
    title: "Therapy",
    notes: "Bring the journal",
    location: "https://doxy.me/room",
    conferenceUrl: "https://meet.google.com/xyz",
    url: "https://example.com/booking",
    visibility: "private" as const,
    attendees: [
      {
        email: "doctor@example.com",
        name: "Dr. A",
        response: "accepted" as const,
        isOrganizer: true,
      },
    ],
  };
  const answer = () =>
    buildCalendarToday({
      ...base,
      events: [
        event({
          ...secret,
          startsAt: "2026-12-09T15:30:00.000Z",
          endsAt: "2026-12-09T16:30:00.000Z",
        }),
        event({
          ...secret,
          startsAt: "2026-12-09T14:30:00.000Z",
          endsAt: "2026-12-09T15:15:00.000Z",
        }),
        event({
          ...secret,
          startsAt: "2026-12-09T18:00:00.000Z",
          endsAt: "2026-12-09T19:00:00.000Z",
        }),
        event({
          title: "Design review",
          startsAt: "2026-12-09T20:00:00.000Z",
          endsAt: "2026-12-09T21:00:00.000Z",
          conferenceUrl: "https://meet.google.com/open",
        }),
        event({
          ...secret,
          allDay: true,
          startsAt: "2026-12-09T05:00:00.000Z",
          endsAt: "2026-12-10T05:00:00.000Z",
        }),
        event({
          ...secret,
          allDay: true,
          startsAt: "2026-12-10T05:00:00.000Z",
          endsAt: "2026-12-11T05:00:00.000Z",
        }),
      ],
    });

  it("shows everything by default", () => {
    const today = answer();
    expect(applyCalendarTodayPrivacy(today, "full")).toBe(today);
    expect(today.next?.occurrence.event.title).toBe("Therapy");
    expect(today.next?.joinUrl).toBe("https://meet.google.com/xyz");
  });

  it("reduces private events to busy time in a redacted view without changing time", () => {
    const today = answer();
    const redacted = applyCalendarTodayPrivacy(today, "redacted");
    const occurrences = [
      redacted.next?.occurrence,
      ...redacted.happeningNow,
      ...redacted.later,
      ...redacted.allDay,
      ...redacted.ahead.items.flatMap((item) =>
        item.kind === "all_day_event" ? [item.occurrence] : [],
      ),
    ];
    const hidden = occurrences.filter((item) => item?.event.visibility === "private");
    expect(hidden).toHaveLength(5);
    for (const item of hidden) {
      expect(item?.event).toMatchObject({
        title: "Busy",
        notes: null,
        location: null,
        conferenceUrl: null,
        url: null,
        attendees: [],
      });
    }
    expect(JSON.stringify(redacted)).not.toMatch(/Therapy|journal|doxy|xyz|booking|doctor/);
    expect(redacted.next?.joinUrl).toBeNull();
    expect(redacted.next?.startsInMinutes).toBe(today.next?.startsInMinutes);
    expect(redacted.next?.occurrence.startsAt).toBe(today.next?.occurrence.startsAt);
    expect(
      redacted.later.find((item) => item.event.title === "Design review")?.event.conferenceUrl,
    ).toBe("https://meet.google.com/open");
    expect(redacted.freeTime).toEqual(today.freeTime);
    expect(redacted.checks).toEqual(today.checks);
    // The full answer is not changed by redacting a copy.
    expect(today.next?.occurrence.event.title).toBe("Therapy");
  });

  it("keeps a non-private next commitment's join link in a redacted view", () => {
    const today = buildCalendarToday({
      ...base,
      events: [
        event({
          startsAt: "2026-12-09T15:30:00.000Z",
          endsAt: "2026-12-09T16:00:00.000Z",
          conferenceUrl: "https://meet.google.com/open",
        }),
      ],
    });
    expect(applyCalendarTodayPrivacy(today, "redacted").next?.joinUrl).toBe(
      "https://meet.google.com/open",
    );
    expect(applyCalendarTodayPrivacy({ ...today, next: null }, "redacted").next).toBeNull();
  });

  it("leaves a private event without attendees without adding them", () => {
    const today = buildCalendarToday({
      ...base,
      events: [
        event({
          title: "Private",
          visibility: "private",
          startsAt: "2026-12-09T15:30:00.000Z",
          endsAt: "2026-12-09T16:00:00.000Z",
        }),
      ],
    });
    const redacted = applyCalendarTodayPrivacy(today, "redacted");
    expect(redacted.next?.occurrence.event.title).toBe("Busy");
    expect(redacted.next?.occurrence.event).not.toHaveProperty("attendees");
  });
});

/** Occupancy as the server reads it, from named events and days off, whatever is shown. */
function occupancy(events: { title?: string; from: string; to: string }[]) {
  return {
    allDayConflicts: [],
    dayTimes: dayTimes(
      events.map(({ title = "Meeting", from, to }) => ({
        title,
        from: Date.parse(`2026-12-09T${from}:00Z`),
        to: Date.parse(`2026-12-09T${to}:00Z`),
      })),
    ),
    coverage: { complete: true, reasons: [] },
  };
}

describe("Calendar planning occupancy", () => {
  it("protects a hidden busy hour without showing a hidden event or its mirror", () => {
    const answer = buildCalendarToday({
      ...base,
      events: [],
      occupancy: occupancy([{ from: "16:00", to: "17:00" }]),
    });
    expect(answer.next).toBeNull();
    expect(answer.later).toEqual([]);
    expect(answer.freeTime.totalMinutes).toBe(360);
    expect(answer.checks.mustDos.freeMinutes).toBe(360);
  });
  it("protects hidden time in free blocks, meal checks and overload without showing details", () => {
    const input = {
      ...base,
      events: [],
      occupancy: occupancy([
        { from: "16:00", to: "17:30" },
        { from: "17:30", to: "19:00" },
      ]),
    };
    const answer = buildCalendarToday(input);
    expect(answer.next).toBeNull();
    expect(answer.later).toEqual([]);
    expect(answer.freeTime.totalMinutes).toBe(240);
    expect(answer.checks.mustDos.freeMinutes).toBe(240);
    expect(answer.checks.meals.find((row) => row.meal === "lunch")?.hasRoom).toBe(false);
    expect(answer.checks.overload?.minutes).toBe(180);
    const partial = buildCalendarToday({
      ...input,
      occupancy: { ...input.occupancy, coverage: { complete: false, reasons: ["stale"] } },
    });
    expect(partial.freeTime.coverage).toEqual({ complete: false, reasons: ["stale"] });
    expect(partial.freeTime.blocks).toEqual([]);
  });

  it("knows a lunch on the calendar, even one on a hidden calendar, inside a work day", () => {
    // Work 9:30 to 5:30 with a check-in at 12:30, lunch at 1:00 and calls either side of it.
    const day = [
      { title: "Work", from: "14:30", to: "22:30" },
      { title: "Call", from: "16:30", to: "17:30" },
      { title: "Check-in", from: "17:30", to: "18:00" },
      { title: "Lunch", from: "18:00", to: "19:00" },
      { title: "Review", from: "19:00", to: "20:30" },
    ];
    const answer = buildCalendarToday({ ...base, events: [], occupancy: occupancy(day) });
    expect(answer.checks.meals.map(({ meal, hasRoom }) => [meal, hasRoom])).toEqual([
      ["breakfast", true],
      ["lunch", true],
      ["dinner", true],
    ]);
    // Lunch is a break, so four hours in a row are two shorter runs.
    expect(answer.checks.overload).toBeNull();
    // Free time is what the day's events leave of the work hours: 10 to 11:30 and 3:30 to 5.
    expect(answer.freeTime.totalMinutes).toBe(180);
    const skipped = buildCalendarToday({
      ...base,
      events: [],
      occupancy: occupancy(
        day.map((one) => (one.title === "Lunch" ? { ...one, title: "Interview" } : one)),
      ),
    });
    expect(skipped.checks.meals.find(({ meal }) => meal === "lunch")?.hasRoom).toBe(false);
    expect(skipped.checks.overload?.minutes).toBe(240);
  });

  it("draws no conclusion from one long event", () => {
    const answer = buildCalendarToday({
      ...base,
      events: [],
      occupancy: occupancy([
        { title: "Offsite", from: "14:00", to: "19:30" },
        { title: "Hang out", from: "21:00", to: "23:59" },
      ]),
    });
    expect(answer.checks.meals.every(({ hasRoom }) => hasRoom)).toBe(true);
    expect(answer.checks.overload).toBeNull();
  });
});
