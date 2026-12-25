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
