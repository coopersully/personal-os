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
