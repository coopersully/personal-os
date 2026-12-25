import { createICloudConnector } from "./icloud.js";

const credentials = { appSpecificPassword: "xxxx-xxxx-xxxx-xxxx", email: "test@icloud.com" };
const calendarId = "https://caldav.icloud.com/calendars/test/home/";
const eventId = `${calendarId}event-1.ics`;

const ics = (...lines: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR", ""].join("\r\n");
const vevent = (...lines: string[]) => ["BEGIN:VEVENT", "UID:event-1", ...lines, "END:VEVENT"];
const timed = ics(...vevent("DTSTART:20260715T130000Z", "DTEND:20260715T140000Z", "SUMMARY:Focus"));
const reply = (status: number, etag?: string) =>
  new Response(null, { ...(etag ? { headers: { etag } } : {}), status });

/** One iCloud calendar in New York that holds `data`; `overrides` replaces single DAV calls. */
function icloud(data = timed, overrides: Record<string, unknown> = {}) {
  const client = {
    createCalendarObject: vi.fn(async () => reply(201, "etag-new")),
    deleteCalendarObject: vi.fn(async () => reply(204)),
    fetchCalendarObjects: vi.fn(async () => [{ data, etag: "etag-1", url: eventId }]),
    fetchCalendars: vi.fn(async () => [
      { ctag: "ctag-1", displayName: "Home", timezone: "America/New_York", url: calendarId },
    ]),
    supportedReportSet: vi.fn(async () => [] as string[]),
    syncCollection: vi.fn(async () => [] as unknown[]),
    updateCalendarObject: vi.fn(async (_input: { calendarObject: { data: string } }) =>
      reply(200, "etag-2"),
    ),
    ...overrides,
  };
  return {
    client,
    connector: createICloudConnector({ createDavClient: vi.fn(async () => client as never) }),
    saved: () => String(client.updateCalendarObject.mock.calls[0]?.[0].calendarObject.data),
  };
}

const newEvent = {
  allDay: false,
  calendarId: "11111111-1111-4111-8111-111111111111",
  endsAt: "2026-07-15T14:00:00.000Z",
  startsAt: "2026-07-15T13:00:00.000Z",
  timezone: "America/New_York",
  title: "Focus",
};

describe("iCloud calendar sync position", () => {
  it("starts over when iCloud refuses a saved position as forbidden", async () => {
    const syncCollection = vi
      .fn()
      .mockResolvedValueOnce([
        {
          href: calendarId,
          ok: false,
          raw: '<?xml version="1.0"?><error xmlns="DAV:"><valid-sync-token/></error>',
          status: 403,
          statusText: "Forbidden",
        },
      ])
      .mockResolvedValueOnce([
        {
          href: eventId,
          ok: true,
          raw: { multistatus: { syncToken: "fresh" } },
          status: 200,
          statusText: "OK",
        },
      ]);
    const { connector } = icloud(timed, {
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection,
    });

    await expect(connector.syncCalendar(credentials, calendarId, "expired")).resolves.toMatchObject(
      { changes: [{ kind: "upsert" }], nextSyncToken: "fresh", reset: true },
    );
  });
});

describe("iCloud calendar writes", () => {
  it.each([
    [403, "create"],
    [412, "update"],
    [423, "delete"],
  ] as const)("reports a %i refusal of a %s as iCloud's answer", async (status, action) => {
    const { connector } = icloud(timed, {
      createCalendarObject: vi.fn(async () => reply(status)),
      deleteCalendarObject: vi.fn(async () => reply(status)),
      updateCalendarObject: vi.fn(async () => reply(status)),
    });
    const write = {
      create: () => connector.createEvent(credentials, calendarId, newEvent),
      delete: () => connector.deleteEvent(credentials, eventId, "etag-1"),
      update: () =>
        connector.updateEvent(credentials, calendarId, eventId, "etag-1", { title: "Changed" }),
    }[action];

    await expect(write()).rejects.toMatchObject({
      code: `icloud_calendar_${action}_rejected`,
      status,
    });
  });
});

describe("iCloud calendar list", () => {
  it("leaves out reminder lists, which cannot hold events", async () => {
    const { connector } = icloud(timed, {
      fetchCalendars: vi.fn(async () => [
        { components: ["VEVENT"], displayName: "Home", url: calendarId },
        { components: ["VEVENT", "VTODO"], displayName: "Family", url: `${calendarId}family/` },
        { components: ["VTODO"], displayName: "Reminders", url: `${calendarId}tasks/` },
        { components: [], displayName: "Unspecified", url: `${calendarId}other/` },
      ]),
    });

    const calendars = await connector.listCalendars(credentials);

    expect(calendars.map(({ name }) => name)).toEqual(["Home", "Family", "Unspecified"]);
  });
});

describe("iCloud repeating events", () => {
  const newYork = [
    "BEGIN:VTIMEZONE",
    "TZID:America/New_York",
    "BEGIN:DAYLIGHT",
    "DTSTART:20070311T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
    "TZOFFSETFROM:-0500",
    "TZOFFSETTO:-0400",
    "TZNAME:EDT",
    "END:DAYLIGHT",
    "BEGIN:STANDARD",
    "DTSTART:20071104T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
    "TZOFFSETFROM:-0400",
    "TZOFFSETTO:-0500",
    "TZNAME:EST",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];
  const weekly = ics(
    ...newYork,
    ...vevent(
      "DTSTART;TZID=America/New_York:20260107T090000",
      "DTEND;TZID=America/New_York:20260107T093000",
      "RRULE:FREQ=WEEKLY",
      "EXDATE;TZID=America/New_York:20260715T090000,20260812T090000",
      "EXDATE:20260114T140000Z",
      "SUMMARY:Standup",
    ),
    ...vevent(
      "RECURRENCE-ID;TZID=America/New_York:20260722T090000",
      "DTSTART;TZID=America/New_York:20260722T110000",
      "DTEND;TZID=America/New_York:20260722T113000",
      "SUMMARY:Standup, later",
    ),
  );

  it("keeps its local hour, its removed days and its changed days when its time moves", async () => {
    const { connector, saved } = icloud(weekly);

    const updated = await connector.updateEvent(credentials, calendarId, eventId, "etag-1", {
      allDay: false,
      endsAt: "2026-01-07T15:30:00.000Z",
      startsAt: "2026-01-07T15:00:00.000Z",
      timezone: "America/New_York",
    });

    expect(updated).toMatchObject({
      endsAt: new Date("2026-01-07T15:30:00.000Z"),
      startsAt: new Date("2026-01-07T15:00:00.000Z"),
      timezone: "America/New_York",
    });
    const lines = saved().split("\r\n");
    expect(lines).toEqual(
      expect.arrayContaining([
        "DTSTART;TZID=America/New_York:20260107T100000",
        "DTEND;TZID=America/New_York:20260107T103000",
        "EXDATE;TZID=America/New_York:20260715T100000,20260812T100000",
        "EXDATE;TZID=America/New_York:20260114T100000",
        "RECURRENCE-ID;TZID=America/New_York:20260722T100000",
        "DTSTART;TZID=America/New_York:20260722T110000",
      ]),
    );
  });

  it("keeps its removed days when it becomes all-day", async () => {
    const { connector, saved } = icloud(weekly);

    await connector.updateEvent(credentials, calendarId, eventId, "etag-1", {
      allDay: true,
      endsAt: "2026-01-09T00:00:00.000Z",
      startsAt: "2026-01-08T00:00:00.000Z",
      timezone: "America/New_York",
    });

    const lines = saved().split("\r\n");
    expect(lines).toEqual(
      expect.arrayContaining([
        "DTSTART;VALUE=DATE:20260108",
        "DTEND;VALUE=DATE:20260109",
        "EXDATE;VALUE=DATE:20260716,20260813",
        "EXDATE;VALUE=DATE:20260115",
        "RECURRENCE-ID;VALUE=DATE:20260723",
      ]),
    );
  });

  it("is read and changed as a series when a changed occurrence is listed first", async () => {
    const { connector, saved } = icloud(
      ics(
        ...vevent(
          "RECURRENCE-ID:20260722T130000Z",
          "DTSTART:20260722T150000Z",
          "DTEND:20260722T153000Z",
          "SUMMARY:Standup, later",
        ),
        ...vevent(
          "DTSTART:20260107T130000Z",
          "DTEND:20260107T133000Z",
          "RRULE:FREQ=WEEKLY",
          "SUMMARY:Standup",
        ),
      ),
    );

    const { changes } = await connector.syncCalendar(credentials, calendarId, null);
    expect(changes).toMatchObject([
      {
        event: {
          recurrence: ["RRULE:FREQ=WEEKLY"],
          startsAt: new Date("2026-01-07T13:00:00.000Z"),
          title: "Standup",
        },
      },
    ]);

    await connector.updateEvent(credentials, calendarId, eventId, "etag-1", { title: "Weekly" });
    expect(saved()).toContain("SUMMARY:Standup\\, later");
    expect(saved()).toContain("SUMMARY:Weekly");
  });

  it("keeps its last occurrence when its time moves later or it becomes all-day", async () => {
    // Outlook ends a series at the exact start of its last occurrence.
    const ending = weekly.replace("RRULE:FREQ=WEEKLY", "RRULE:FREQ=WEEKLY;UNTIL=20260805T130000Z");
    const later = icloud(ending);
    await later.connector.updateEvent(credentials, calendarId, eventId, "etag-1", {
      allDay: false,
      endsAt: "2026-01-07T15:30:00.000Z",
      startsAt: "2026-01-07T15:00:00.000Z",
      timezone: "America/New_York",
    });
    expect(later.saved()).toContain("RRULE:FREQ=WEEKLY;UNTIL=20260805T140000Z");

    const allDay = icloud(ending);
    await allDay.connector.updateEvent(credentials, calendarId, eventId, "etag-1", {
      allDay: true,
      endsAt: "2026-01-08T00:00:00.000Z",
      startsAt: "2026-01-07T00:00:00.000Z",
      timezone: "America/New_York",
    });
    expect(allDay.saved()).toMatch(/RRULE:FREQ=WEEKLY;UNTIL=20260805\r\n/);

    const titled = icloud(ending);
    await titled.connector.updateEvent(credentials, calendarId, eventId, "etag-1", {
      title: "Daily",
    });
    expect(titled.saved()).toContain("RRULE:FREQ=WEEKLY;UNTIL=20260805T130000Z");
  });

  it("leaves its removed days alone when only its title changes", async () => {
    const { connector, saved } = icloud(weekly);
    await connector.updateEvent(credentials, calendarId, eventId, "etag-1", { title: "Daily" });
    expect(saved()).toContain("EXDATE;TZID=America/New_York:20260715T090000,20260812T090000");
    expect(saved()).toContain("DTSTART;TZID=America/New_York:20260107T090000");
  });
});

describe("iCloud all-day events", () => {
  it("reads an event that ends on the day it starts as that one day", async () => {
    const { connector } = icloud(
      ics(
        ...vevent("DTSTART;VALUE=DATE:20260716", "DTEND;VALUE=DATE:20260716", "SUMMARY:Birthday"),
      ),
    );

    const { changes } = await connector.syncCalendar(credentials, calendarId, null);

    expect(changes).toMatchObject([
      {
        event: {
          allDay: true,
          endsAt: new Date("2026-07-17T00:00:00.000Z"),
          startsAt: new Date("2026-07-16T00:00:00.000Z"),
        },
      },
    ]);
  });
});

describe("iCloud event time zones", () => {
  it("reads an event whose zone only Outlook knows in its calendar's zone", async () => {
    const zone = "Eastern Standard Time";
    const { connector } = icloud(
      ics(
        "BEGIN:VTIMEZONE",
        `TZID:${zone}`,
        "BEGIN:STANDARD",
        "DTSTART:16010101T020000",
        "TZOFFSETFROM:-0400",
        "TZOFFSETTO:-0500",
        "RRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11",
        "END:STANDARD",
        "BEGIN:DAYLIGHT",
        "DTSTART:16010101T020000",
        "TZOFFSETFROM:-0500",
        "TZOFFSETTO:-0400",
        "RRULE:FREQ=YEARLY;BYDAY=2SU;BYMONTH=3",
        "END:DAYLIGHT",
        "END:VTIMEZONE",
        ...vevent(
          `DTSTART;TZID=${zone}:20260715T090000`,
          `DTEND;TZID=${zone}:20260715T100000`,
          "SUMMARY:Review",
        ),
      ),
    );

    const { changes } = await connector.syncCalendar(credentials, calendarId, null);

    expect(changes).toMatchObject([
      { event: { startsAt: new Date("2026-07-15T13:00:00.000Z"), timezone: "America/New_York" } },
    ]);
  });

  it("keeps an event made in nohmi in its calendar's zone instead of UTC", async () => {
    const { connector } = icloud();
    const created = await connector.createEvent(credentials, calendarId, newEvent as never);
    const { changes } = await connector.syncCalendar(credentials, calendarId, null);
    const edited = await connector.updateEvent(credentials, calendarId, eventId, "etag-1", {
      title: "Deep work",
    });

    const read = { startsAt: new Date("2026-07-15T13:00:00.000Z"), timezone: "America/New_York" };
    expect(created).toMatchObject(read);
    expect(changes).toMatchObject([{ event: read }]);
    expect(edited).toMatchObject(read);
  });
});
