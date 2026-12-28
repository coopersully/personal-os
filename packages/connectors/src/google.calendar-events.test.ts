import { createGoogleConnector } from "./google.js";
import type { GoogleCredentials } from "./types.js";

const credentials: GoogleCredentials = {
  accessToken: "access",
  expiresAt: "2026-07-13T14:00:00.000Z",
  refreshToken: "refresh",
  scope: "calendar",
  tokenType: "Bearer",
};
const timed = {
  id: "event-1",
  start: { dateTime: "2026-07-13T13:00:00.000Z" },
  end: { dateTime: "2026-07-13T14:00:00.000Z" },
  status: "confirmed",
};

function google(...replies: unknown[]) {
  const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    Response.json(replies.shift()),
  );
  const connector = createGoogleConnector({
    clientId: "client",
    clientSecret: "secret",
    fetch,
    now: () => new Date("2026-07-13T12:00:00.000Z"),
    redirectUri: "https://api.example.com/callback",
  });
  const body = (call = 0) => JSON.parse(String(fetch.mock.calls[call]?.[1]?.body));
  return { body, connector, fetch };
}

describe("Google Calendar guests", () => {
  it("syncs the calendar when a guest's address is missing or unusual", async () => {
    const { connector } = google({
      items: [
        {
          ...timed,
          attendees: [
            { displayName: "No address" },
            { email: "invalid:nomail" },
            { email: "taro..yamada@example.jp", responseStatus: "accepted" },
            { email: "guest@example.com", responseStatus: "accepted" },
          ],
        },
        { ...timed, id: "event-2" },
      ],
      nextSyncToken: "next",
    });

    const { value } = await connector.syncCalendar(credentials, "primary", null);

    expect(value.changes).toHaveLength(2);
    expect(value.changes[0]).toMatchObject({
      event: {
        attendees: [
          { email: "guest@example.com", isOrganizer: false, name: null, response: "accepted" },
        ],
      },
      kind: "upsert",
    });
  });
});

describe("Google Calendar all-day changes", () => {
  it("clears the date when an all-day event gets a time, and the time when it loses one", async () => {
    const { body, connector } = google(timed, timed);

    await connector.updateEvent(credentials, "primary", "event-1", null, {
      allDay: false,
      endsAt: "2026-07-13T14:00:00.000Z",
      startsAt: "2026-07-13T13:00:00.000Z",
      timezone: "America/New_York",
    });
    expect(body(0)).toEqual({
      end: { date: null, dateTime: "2026-07-13T14:00:00.000Z", timeZone: "America/New_York" },
      start: { date: null, dateTime: "2026-07-13T13:00:00.000Z", timeZone: "America/New_York" },
    });

    await connector.updateEvent(credentials, "primary", "event-1", null, {
      allDay: true,
      endsAt: "2026-07-14T04:00:00.000Z",
      startsAt: "2026-07-13T04:00:00.000Z",
      timezone: "America/New_York",
    });
    expect(body(1)).toEqual({
      end: { date: "2026-07-14", dateTime: null },
      start: { date: "2026-07-13", dateTime: null },
    });
  });

  it("creates an event without clearing fields it never had", async () => {
    const { body, connector } = google(timed);
    await connector.createEvent(credentials, "primary", {
      allDay: false,
      calendarId: "11111111-1111-4111-8111-111111111111",
      endsAt: "2026-07-13T14:00:00.000Z",
      startsAt: "2026-07-13T13:00:00.000Z",
      timezone: "UTC",
      title: "Sync",
    });
    expect(body()).toEqual({
      end: { dateTime: "2026-07-13T14:00:00.000Z", timeZone: "UTC" },
      start: { dateTime: "2026-07-13T13:00:00.000Z", timeZone: "UTC" },
      summary: "Sync",
    });
  });
});

describe("Google Calendar names", () => {
  it("lists a calendar under the name the person gave it", async () => {
    const { connector } = google({
      items: [
        { accessRole: "owner", id: "primary", summary: "person@example.com" },
        { accessRole: "reader", id: "shared", summary: "team-7f3", summaryOverride: "Team" },
      ],
    });

    const { value } = await connector.listCalendars(credentials);

    expect(value.map(({ name }) => name)).toEqual(["person@example.com", "Team"]);
  });
});

describe("Google Calendar deletion", () => {
  const deleting = (status: number) =>
    createGoogleConnector({
      clientId: "client",
      clientSecret: "secret",
      fetch: vi.fn(async () => Response.json({ error: { code: status } }, { status })),
      now: () => new Date("2026-07-13T12:00:00.000Z"),
      redirectUri: "https://api.example.com/callback",
    }).deleteEvent(credentials, "primary", "event-1", "etag-1");

  it.each([404, 410])("is done when Google no longer has the event (%i)", async (status) => {
    await expect(deleting(status)).resolves.toEqual(credentials);
  });

  it("still reports a deletion Google refused", async () => {
    await expect(deleting(412)).rejects.toMatchObject({ status: 412 });
  });
});
