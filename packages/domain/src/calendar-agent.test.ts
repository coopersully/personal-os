import { describe, expect, it } from "vitest";
import { addCalendarEventFromMailSchema, surfaceCalendarConflictSchema } from "./index.js";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const host = { scheduleId: id(1), expectedVersion: 1 };
const event = {
  calendarId: id(2),
  title: "Dinner",
  startsAt: "2026-10-13T19:00:00Z",
  endsAt: "2026-10-13T21:00:00Z",
  timezone: "UTC",
};

describe("Calendar agent contracts", () => {
  it("accepts only evidence that carries an agreed or given time", () => {
    const input = {
      host,
      mailMessageId: id(3),
      evidence: { kind: "booking", summary: "Table booked for 7pm." },
      event,
    };
    expect(addCalendarEventFromMailSchema.parse(input).event).toMatchObject({
      allDay: false,
      location: null,
      notes: null,
    });
    for (const kind of ["ticket", "registration", "explicit_acceptance"])
      expect(
        addCalendarEventFromMailSchema.safeParse({ ...input, evidence: { kind, summary: "x" } })
          .success,
      ).toBe(true);
    expect(
      addCalendarEventFromMailSchema.safeParse({
        ...input,
        evidence: { kind: "other", summary: "x" },
      }).success,
    ).toBe(false);
  });

  it("never carries attendees, conferencing or recurrence, and needs an end after the start", () => {
    const input = { host, mailMessageId: id(3), evidence: { kind: "ticket", summary: "x" } };
    for (const extra of [
      { attendees: [{ email: "guest@example.com" }] },
      { conferenceUrl: "https://meet.example.com/x" },
      { recurrence: ["RRULE:FREQ=DAILY"] },
    ])
      expect(
        addCalendarEventFromMailSchema.safeParse({ ...input, event: { ...event, ...extra } })
          .success,
      ).toBe(false);
    expect(
      addCalendarEventFromMailSchema.safeParse({
        ...input,
        event: { ...event, endsAt: event.startsAt },
      }).success,
    ).toBe(false);
  });

  it("asks about a clash of at least two distinct items and moves only one of them", () => {
    const clash = [
      { kind: "calendar_event", id: id(4) },
      { kind: "task", id: id(5) },
    ];
    const base = { host, id: id(6), reason: "Dentist overlaps your call.", clash };
    expect(surfaceCalendarConflictSchema.safeParse(base).success).toBe(true);
    expect(surfaceCalendarConflictSchema.safeParse({ ...base, clash: [clash[0]] }).success).toBe(
      false,
    );
    expect(
      surfaceCalendarConflictSchema.safeParse({ ...base, clash: [clash[0], clash[0]] }).success,
    ).toBe(false);
    const move = { expectedUpdatedAt: "2026-10-11T15:00:00Z", scheduledAt: "2026-10-14T15:00:00Z" };
    expect(
      surfaceCalendarConflictSchema.safeParse({ ...base, move: { ...move, eventId: id(4) } })
        .success,
    ).toBe(true);
    expect(
      surfaceCalendarConflictSchema.safeParse({ ...base, move: { ...move, eventId: id(7) } })
        .success,
    ).toBe(false);
  });
});
