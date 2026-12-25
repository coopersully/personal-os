import type { Calendar, CalendarEvent, Task } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import { readCalendarAvailability } from "./calendar-availability.js";
import { createCalendarTodayService } from "./calendar-today-service.js";

vi.mock("./calendar-availability.js", () => ({
  readCalendarAvailability: vi.fn(async () => ({
    conflicts: [{ from: new Date("2026-12-09T17:00:00Z"), to: new Date("2026-12-09T18:00:00Z") }],
    timedConflicts: [
      { from: new Date("2026-12-09T17:00:00Z"), to: new Date("2026-12-09T18:00:00Z") },
    ],
    allDayConflicts: [],
    dayTimes: {
      busy: [{ from: Date.parse("2026-12-09T17:00:00Z"), to: Date.parse("2026-12-09T18:00:00Z") }],
      commitments: [
        { from: Date.parse("2026-12-09T17:00:00Z"), to: Date.parse("2026-12-09T18:00:00Z") },
      ],
      meals: [],
    },
    coverage: { complete: true, reasons: [] },
  })),
}));

vi.mock("./workspace-settings/service.js", () => ({
  createWorkspaceSettingsService: () => ({
    get: async () => ({ preferences: { weekStartsOn: "sunday" } }),
  }),
}));

const zone = "America/New_York";
const userId = "00000000-0000-4000-8000-000000000001";
const shownId = "10000000-0000-4000-8000-000000000001";
const hiddenId = "10000000-0000-4000-8000-000000000002";
// Wednesday, December 9, 2026, 10:00 in New York.
const now = new Date("2026-12-09T15:00:00.000Z");

function calendar(id: string, isSelected: boolean): Calendar {
  return {
    id,
    accountId: "20000000-0000-4000-8000-000000000001",
    provider: "google",
    name: id,
    color: null,
    timezone: zone,
    isPrimary: isSelected,
    isSelected,
    isWritable: true,
    lastSyncedAt: null,
  };
}

function event(calendarId: string, title: string, attendees: CalendarEvent["attendees"] = []) {
  return {
    id: `30000000-0000-4000-8000-${title.length.toString().padStart(12, "0")}`,
    calendarId,
    provider: "google",
    title,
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
    attendees,
    startsAt: "2026-12-09T16:00:00.000Z",
    endsAt: "2026-12-09T16:30:00.000Z",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  } as CalendarEvent;
}

/** A query builder that answers the account row and the calendar account addresses. */
function fakeDb(options: {
  user?: boolean;
  emails?: { calendarId: string; email: string | null }[];
}) {
  const user = options.user === false ? [] : [{ end: 17 * 60, start: 9 * 60, timeZone: zone }];
  const emails = options.emails ?? [];
  return {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => user }),
        innerJoin: () => ({ where: async () => emails }),
      }),
    }),
  } as never;
}

function service(input: {
  db?: ReturnType<typeof fakeDb>;
  events?: CalendarEvent[];
  listTasks?: (
    query: Record<string, unknown>,
  ) => Promise<Task[] | { items: Task[]; nextCursor: string | null }>;
  listEvents?: (query: { from: string; to: string }) => CalendarEvent[];
  now?: Date;
}) {
  return createCalendarTodayService({
    db: input.db ?? fakeDb({}),
    listCalendars: async () => [calendar(shownId, true), calendar(hiddenId, false)],
    listEvents: async (_user, query) => input.listEvents?.(query) ?? input.events ?? [],
    listTasks: async (_user, query) =>
      input.listTasks ? input.listTasks(query as Record<string, unknown>) : [],
    now: () => input.now ?? now,
  });
}

describe("calendar today service", () => {
  it("uses separate occupancy while showing only selected events", async () => {
    const today = await service({ events: [] }).today(userId);
    expect(today.next).toBeNull();
    expect(today.freeTime.totalMinutes).toEqual(360);
    expect(JSON.stringify(today)).not.toContain(hiddenId);
  });

  it("reads only shown calendars and leaves out invitations their account declined", async () => {
    const today = await service({
      db: fakeDb({
        emails: [
          { calendarId: shownId, email: "me@example.com" },
          { calendarId: hiddenId, email: null },
        ],
      }),
      events: [
        event(hiddenId, "Hidden"),
        event(shownId, "Declined", [
          { email: "me@example.com", name: null, response: "declined", isOrganizer: false },
        ]),
        event(shownId, "Kept"),
      ],
    }).today(userId);
    expect(today.next?.occurrence.event.title).toBe("Kept");
    expect(today.later).toEqual([]);
  });

  it("reads past the week's end when its last midnight is near", async () => {
    const listEvents = vi.fn((_query: { from: string; to: string }) => []);
    await service({ listEvents }).today(userId);
    // Saturday, December 12, 11:40 PM in New York; the week ends at midnight.
    await service({ listEvents, now: new Date("2026-12-13T04:40:00.000Z") }).today(userId);
    expect(listEvents.mock.calls.map(([query]) => query.to)).toEqual([
      "2026-12-13T05:00:00.000Z",
      "2026-12-13T07:40:00.000Z",
    ]);
  });

  it("pages through open tasks from the start of today to the end of the week", async () => {
    const queries: Record<string, unknown>[] = [];
    const listTasks = vi.fn(async (query: Record<string, unknown>) => {
      queries.push(query);
      return query.cursor ? { items: [], nextCursor: null } : { items: [], nextCursor: "page-2" };
    });
    const today = await service({ listTasks }).today(userId);
    expect(listTasks).toHaveBeenCalledTimes(2);
    expect(queries[0]).toMatchObject({
      lifecycle: "open",
      dueAfter: "2026-12-09T05:00:00.000Z",
      dueBefore: "2026-12-13T05:00:00.000Z",
    });
    expect(queries[1]).toMatchObject({ cursor: "page-2" });
    expect(today.ahead.tasksIncluded).toBe(true);
  });

  it("skips Tasks without the tasks:read scope", async () => {
    const listTasks = vi.fn(async () => []);
    const today = await service({ listTasks }).today(userId, new Set(["calendar:read"]));
    expect(listTasks).not.toHaveBeenCalled();
    expect(today.ahead.tasksIncluded).toBe(false);
  });

  it("stops a task listing that never ends instead of looping", async () => {
    let page = 0;
    const listTasks = async () => {
      page += 1;
      return { items: [], nextCursor: `page-${page}` };
    };
    await expect(service({ listTasks }).today(userId)).rejects.toMatchObject({
      code: "internal_error",
    });
  });

  it("shows a private event only as busy in the redacted answer", async () => {
    const secret = {
      ...event(shownId, "Therapy"),
      visibility: "private",
      location: "https://meet.example.com/private",
      notes: "Room 2",
    } as CalendarEvent;
    const today = await service({ events: [secret] }).today(userId, undefined, "redacted");
    expect(today.next?.occurrence.event).toMatchObject({
      title: "Busy",
      notes: null,
      location: null,
      conferenceUrl: null,
    });
    expect(today.next?.joinUrl).toBeNull();
    expect(JSON.stringify(today)).not.toMatch(/Therapy|Room 2|meet\.example/);
    const full = await service({ events: [secret] }).today(userId, undefined, "full");
    expect(full.next?.occurrence.event.title).toBe("Therapy");
  });

  it("reports a missing account", async () => {
    await expect(service({ db: fakeDb({ user: false }) }).today(userId)).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

it("returns only coarse owner occupancy and refuses unbounded editor requests", async () => {
  const service = createCalendarTodayService({
    db: fakeDb({}),
    listCalendars: vi.fn(),
    listEvents: vi.fn(),
    listTasks: vi.fn(),
    now: () => now,
  });
  const input = { startsAt: "2026-12-09T17:00:00Z", endsAt: "2026-12-09T18:00:00Z" };
  expect(await service.timeCheck(userId, input)).toEqual({ state: "busy" });
  expect(readCalendarAvailability).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ userId, from: new Date(input.startsAt), to: new Date(input.endsAt) }),
  );
  vi.mocked(readCalendarAvailability).mockResolvedValueOnce({
    conflicts: [],
    coverage: { complete: false, reasons: ["stale"] },
  } as never);
  expect(await service.timeCheck(userId, input)).toEqual({ state: "unknown" });
  vi.mocked(readCalendarAvailability).mockResolvedValueOnce({
    conflicts: [],
    coverage: { complete: true, reasons: [] },
  } as never);
  expect(await service.timeCheck(userId, input)).toEqual({ state: "free" });
  await expect(
    service.timeCheck(userId, { ...input, endsAt: "2027-12-09T18:00:00Z" }),
  ).rejects.toMatchObject({ code: "invalid_request" });
});
