import { ConnectorError } from "./failures.js";
import {
  createGoogleConnector,
  gmailTraversal,
  googleGrantedServices,
  googleMailSendGranted,
  projectGmailAttachments,
} from "./google.js";
import {
  calendarAttachmentProjectionOverflow,
  MAX_MAIL_ATTACHMENT_METADATA_LENGTH,
  MAX_MAIL_CALENDAR_PARTS_PER_MESSAGE,
  MAX_MAIL_MIME_DEPTH,
} from "./mail-attachments.js";
import type { GoogleCredentials } from "./types.js";

const now = new Date("2026-07-13T12:00:00.000Z");
const fresh: GoogleCredentials = {
  accessToken: "access",
  expiresAt: "2026-07-13T14:00:00.000Z",
  refreshToken: "refresh",
  scope: "calendar",
  tokenType: "Bearer",
};
const expired: GoogleCredentials = { ...fresh, expiresAt: "2026-07-13T11:00:00.000Z" };
const credentialsWith = (scope: string): GoogleCredentials => ({ ...fresh, scope });
const timedEvent = {
  conferenceData: {
    createRequest: { status: { statusCode: "success" } },
    entryPoints: [
      { entryPointType: "phone", uri: "tel:+15551234567" },
      { entryPointType: "video", uri: "https://meet.google.com/abc-defg-hij" },
    ],
  },
  id: "event/1",
  etag: "etag-1",
  summary: "Focus",
  description: "Notes",
  location: "Desk",
  start: { dateTime: "2026-07-13T13:00:00.000Z", timeZone: "America/New_York" },
  end: { dateTime: "2026-07-13T14:00:00.000Z" },
  status: "confirmed",
  recurrence: ["RRULE:FREQ=DAILY"],
};

function response(value: unknown, status = 200): Response {
  return status === 204 ? new Response(null, { status }) : Response.json(value, { status });
}

function connector(
  fetch: typeof globalThis.fetch,
  configured = true,
  clock: () => Date = () => now,
) {
  return createGoogleConnector({
    clientId: configured ? "client" : "",
    clientSecret: configured ? "secret" : "",
    redirectUri: "https://api.example.com/callback",
    fetch,
    now: clock,
  });
}

function gmailCursor(token: string | null) {
  if (!token?.startsWith("nohmi:gmail-sync:v1:"))
    throw new Error("Expected a Gmail continuation cursor");
  return JSON.parse(
    Buffer.from(token.slice("nohmi:gmail-sync:v1:".length), "base64url").toString("utf8"),
  ) as { historyId: string; remainingThreadIds: string[]; notBefore: string; reset: boolean };
}

function queued(...responses: Response[]) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error("No queued response");
    return next;
  });
}

describe("Google Calendar connector", () => {
  it("persists refreshed credentials before a later provider failure", async () => {
    const request = queued(
      response({
        access_token: "new-access",
        refresh_token: "rotated",
        expires_in: 3600,
        token_type: "Bearer",
      }),
      response({}, 503),
    );
    const persistGoogleCredentials = vi.fn(async (value: GoogleCredentials) => {
      expect(request).toHaveBeenCalledTimes(1);
      return value;
    });
    await expect(
      connector(request).listCalendars(expired, { persistGoogleCredentials }),
    ).rejects.toThrow();
    expect(persistGoogleCredentials).toHaveBeenCalledWith(
      expect.objectContaining({ refreshToken: "rotated" }),
    );
  });

  it("does not use a refreshed token when durable persistence fails", async () => {
    const request = queued(
      response({ access_token: "new-access", expires_in: 3600, token_type: "Bearer" }),
    );
    await expect(
      connector(request).listCalendars(expired, {
        persistGoogleCredentials: async () => {
          throw new Error("persistence unavailable");
        },
      }),
    ).rejects.toThrow("persistence unavailable");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("bounds nested Gmail MIME trees and calendar attachment metadata", () => {
    let nested: Record<string, unknown> = {
      body: {},
      filename: "",
      mimeType: "text/plain",
      partId: "leaf",
      parts: [],
    };
    for (let depth = 0; depth <= MAX_MAIL_MIME_DEPTH; depth += 1) {
      nested = {
        body: {},
        filename: "",
        mimeType: "multipart/mixed",
        partId: `nested-${String(depth)}`,
        parts: [nested],
      };
    }
    expect(projectGmailAttachments(nested as never)).toEqual([
      calendarAttachmentProjectionOverflow("part:projection-overflow"),
    ]);

    expect(
      projectGmailAttachments({
        body: { attachmentId: "inline-logo", size: 20 },
        filename: "",
        headers: [{ name: "Content-ID", value: "<logo@example.test>" }],
        mimeType: "image/png",
        partId: "1",
        parts: [],
      }),
    ).toMatchObject([{ id: "inline-logo", contentId: "logo@example.test" }]);

    const excessiveCalendarParts = {
      body: {},
      filename: "",
      headers: [],
      mimeType: "multipart/mixed",
      partId: "root",
      parts: Array.from({ length: MAX_MAIL_CALENDAR_PARTS_PER_MESSAGE + 1 }, (_, index) => ({
        body: { attachmentId: `body-${String(index)}`, size: 1 },
        filename: "",
        headers: [],
        mimeType: "text/calendar",
        partId: String(index),
        parts: [],
      })),
    };
    expect(projectGmailAttachments(excessiveCalendarParts)).toEqual([
      calendarAttachmentProjectionOverflow("part:projection-overflow"),
    ]);

    const oversizedIdentifier = {
      body: {},
      filename: "",
      headers: [],
      mimeType: "text/calendar",
      partId: "x".repeat(MAX_MAIL_ATTACHMENT_METADATA_LENGTH + 1),
      parts: [],
    };
    const overflow = projectGmailAttachments(oversizedIdentifier);
    expect(overflow).toEqual([calendarAttachmentProjectionOverflow("part:projection-overflow")]);
    expect(JSON.stringify(overflow)).not.toContain(oversizedIdentifier.partId);
  });

  it("preserves attendee responses separately from the event confirmation status", async () => {
    const google = connector(
      queued(
        response({
          items: [
            {
              ...timedEvent,
              attendees: [
                { email: "cooper@example.com", displayName: "Cooper", responseStatus: "declined" },
                { email: "host@example.com", responseStatus: "accepted", organizer: true },
                { email: "maybe@example.com", responseStatus: "tentative" },
                { email: "new@example.com" },
              ],
            },
          ],
          nextSyncToken: "next",
        }),
      ),
    );
    const result = await google.syncCalendar(fresh, "primary", null);
    expect(result.value.changes[0]).toMatchObject({
      kind: "upsert",
      event: {
        status: "confirmed",
        attendees: [
          { email: "cooper@example.com", name: "Cooper", response: "declined", isOrganizer: false },
          { email: "host@example.com", name: null, response: "accepted", isOrganizer: true },
          { email: "maybe@example.com", name: null, response: "tentative", isOrganizer: false },
          { email: "new@example.com", name: null, response: "needs_action", isOrganizer: false },
        ],
      },
    });
  });

  it("builds authorization and exchanges an offline code", async () => {
    const fetch = queued(
      response({ access_token: "new", expires_in: 3600, refresh_token: "offline" }),
    );
    const google = connector(fetch);
    const url = new URL(
      google.authorizationUrl("state-value", "pkce-challenge", "test@example.com"),
    );
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("state")).toBe("state-value");
    expect(url.searchParams.get("scope")).toContain("calendar.events");
    expect(url.searchParams.get("scope")).toContain("gmail.modify");
    expect(url.searchParams.get("scope")).toContain("gmail.send");
    expect(url.searchParams.get("login_hint")).toBe("test@example.com");
    expect(url.searchParams.get("code_challenge")).toBe("pkce-challenge");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.toString()).not.toContain("pkce-verifier");
    await expect(
      google.exchangeCode("code", "pkce-verifier", "https://original.example.com/callback"),
    ).resolves.toEqual({
      accessToken: "new",
      expiresAt: "2026-07-13T13:00:00.000Z",
      refreshToken: "offline",
      scope: "",
      tokenType: "Bearer",
    });
    expect(String(fetch.mock.calls[0]?.[0])).toBe("https://oauth2.googleapis.com/token");
    expect(String(fetch.mock.calls[0]?.[1]?.body)).toContain("grant_type=authorization_code");
    expect(String(fetch.mock.calls[0]?.[1]?.body)).toContain("code_verifier=pkce-verifier");
    expect(String(fetch.mock.calls[0]?.[1]?.body)).toContain(
      "redirect_uri=https%3A%2F%2Foriginal.example.com%2Fcallback",
    );

    expect(() => connector(fetch, false).authorizationUrl("state", "challenge")).toThrow(
      "not configured",
    );
    await expect(
      connector(queued(response({ access_token: "new", expires_in: 3600 }))).exchangeCode(
        "code",
        "verifier",
      ),
    ).rejects.toMatchObject({ name: "ConnectorError", status: 400 });
  });

  it("requests only the Google services selected during setup", () => {
    const google = connector(queued());
    const calendarScopes = new URL(
      google.authorizationUrl("calendar-state", "calendar-challenge", undefined, ["calendar"]),
    ).searchParams.get("scope");
    const mailScopes = new URL(
      google.authorizationUrl("mail-state", "mail-challenge", undefined, ["mail"]),
    ).searchParams.get("scope");

    expect(calendarScopes).toContain("calendar.events");
    expect(calendarScopes).not.toContain("gmail.modify");
    expect(mailScopes).toContain("gmail.modify");
    expect(mailScopes).toContain("gmail.send");
    expect(mailScopes).not.toContain("calendar.events");
  });

  it("derives enabled services only from the complete granted scope set", () => {
    expect(
      googleGrantedServices(
        credentialsWith(
          [
            "openid",
            "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
            "https://www.googleapis.com/auth/calendar.events",
            "https://www.googleapis.com/auth/gmail.modify",
          ].join(" "),
        ),
      ),
    ).toEqual(["calendar", "mail"]);
    expect(
      googleGrantedServices(
        credentialsWith(
          "https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/gmail.modify",
        ),
      ),
    ).toEqual(["mail"]);
    expect(
      googleGrantedServices(
        credentialsWith(
          "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly",
        ),
      ),
    ).toEqual(["calendar"]);
    expect(
      googleGrantedServices(credentialsWith("https://www.googleapis.com/auth/gmail.modify")),
    ).toEqual(["mail"]);
    expect(
      googleGrantedServices(credentialsWith("https://www.googleapis.com/auth/gmail.send")),
    ).toEqual([]);
    expect(
      googleMailSendGranted(credentialsWith("https://www.googleapis.com/auth/gmail.send")),
    ).toBe(true);
    expect(
      googleMailSendGranted(credentialsWith("https://www.googleapis.com/auth/gmail.modify")),
    ).toBe(false);
    expect(googleMailSendGranted(credentialsWith("https://mail.google.com/"))).toBe(true);
    expect(
      googleGrantedServices(credentialsWith("https://www.googleapis.com/auth/calendar")),
    ).toEqual(["calendar"]);
    expect(
      googleGrantedServices(
        credentialsWith(
          "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events",
        ),
      ),
    ).toEqual(["calendar"]);
    expect(googleGrantedServices(credentialsWith("https://mail.google.com/"))).toEqual(["mail"]);
    expect(googleGrantedServices(credentialsWith(""))).toEqual([]);
  });

  it("submits a plain-text message once with the confirmed provider thread", async () => {
    const fetch = queued(response({ id: "message-1", threadId: "thread-1" }));
    const google = connector(fetch);
    if (!google.sendMail) throw new Error("Google Mail delivery capability is missing.");

    await expect(
      google.sendMail(
        {
          ...fresh,
          scope:
            "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send",
        },
        {
          body: "Prepared response",
          cc: [{ address: "copy@example.com", name: null }],
          from: "sender@example.com",
          inReplyTo: "<prior@example.com>",
          references: ["<root@example.com>", "<prior@example.com>"],
          subject: "Follow up",
          threadId: "thread-1",
          to: [{ address: "person@example.com", name: "Person" }],
        },
      ),
    ).resolves.toMatchObject({ accessToken: "access" });

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    );
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)) as {
      raw: string;
      threadId: string;
    };
    expect(body.threadId).toBe("thread-1");
    const raw = Buffer.from(body.raw, "base64url").toString();
    expect(raw).toContain("person@example.com");
    expect(raw).toContain("In-Reply-To: <prior@example.com>");
    expect(raw).toContain("References: <root@example.com> <prior@example.com>");
  });

  it("rejects Mail delivery before provider submission when send authority is absent", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const google = connector(fetch);
    if (!google.sendMail) throw new Error("Google Mail delivery capability is missing.");

    await expect(
      google.sendMail(credentialsWith("https://www.googleapis.com/auth/gmail.modify"), {
        body: "Prepared response",
        cc: [],
        from: "sender@example.com",
        subject: "Follow up",
        to: [{ address: "person@example.com", name: null }],
      }),
    ).rejects.toMatchObject({ name: "MailSendPreAcceptanceError" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("classifies credential failure before provider submission as known non-acceptance", async () => {
    const fetch = queued(response({ error: "invalid_grant" }, 400));
    const google = connector(fetch);
    if (!google.sendMail) throw new Error("Google Mail delivery capability is missing.");

    await expect(
      google.sendMail(
        {
          ...expired,
          scope: "https://www.googleapis.com/auth/gmail.send",
        },
        {
          body: "Prepared response",
          cc: [],
          from: "sender@example.com",
          subject: "Follow up",
          to: [{ address: "person@example.com", name: null }],
        },
      ),
    ).rejects.toMatchObject({ name: "MailSendPreAcceptanceError" });
    expect(String(fetch.mock.calls[0]?.[0])).toBe("https://oauth2.googleapis.com/token");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([
    [400, "MailSendPreAcceptanceError"],
    [429, "MailSendPreAcceptanceError"],
    // Gmail may have taken the message before these.
    [408, "ConnectorError"],
    [503, "ConnectorError"],
  ])("reports a %i answer to a send as %s", async (status, name) => {
    const google = connector(queued(response({ error: { code: status } }, status)));
    if (!google.sendMail) throw new Error("Google Mail delivery capability is missing.");
    await expect(
      google.sendMail(
        { ...fresh, scope: "https://www.googleapis.com/auth/gmail.send" },
        {
          body: "Prepared response",
          cc: [],
          from: "sender@example.com",
          subject: "Follow up",
          to: [{ address: "person@example.com", name: null }],
        },
      ),
    ).rejects.toMatchObject({ name });
  });

  it("refreshes credentials and reads a paginated profile and calendar list", async () => {
    const fetch = queued(
      response({
        access_token: "refreshed",
        expires_in: 7200,
        refresh_token: "refresh-2",
        scope: "scope-2",
        token_type: "Custom",
      }),
      response({
        email: "test@example.com",
        id: "profile",
        name: "Test User",
        picture: "https://example.com/profile.png",
      }),
      response({
        items: [
          {
            id: "one",
            summary: "Primary",
            accessRole: "owner",
            backgroundColor: "#123456",
            primary: true,
            selected: false,
            timeZone: "America/New_York",
          },
        ],
        nextPageToken: "page-2",
      }),
      response({ items: [{ id: "two", summary: "Holidays", accessRole: "reader" }] }),
    );
    const google = connector(fetch);
    const profile = await google.getProfile(expired);
    expect(profile.value).toEqual({
      email: "test@example.com",
      id: "profile",
      name: "Test User",
      pictureUrl: "https://example.com/profile.png",
    });
    expect(profile.credentials).toMatchObject({
      accessToken: "refreshed",
      refreshToken: "refresh-2",
      scope: "scope-2",
      tokenType: "Custom",
    });
    const calendars = await google.listCalendars(profile.credentials);
    expect(calendars.value).toEqual([
      {
        accessRole: "owner",
        color: "#123456",
        id: "one",
        name: "Primary",
        primary: true,
        selected: false,
        timezone: "America/New_York",
        writable: true,
      },
      {
        accessRole: "reader",
        color: null,
        id: "two",
        name: "Holidays",
        primary: false,
        selected: true,
        timezone: "UTC",
        writable: false,
      },
    ]);
    expect(String(fetch.mock.calls[3]?.[0])).toContain("pageToken=page-2");
    expect(new Headers(fetch.mock.calls[1]?.[1]?.headers).get("authorization")).toBe(
      "Bearer refreshed",
    );
  });

  it("aborts an in-flight multi-page calendar sync before fetching more pages", async () => {
    const controller = new AbortController();
    const interrupted = new Error("runtime quiescing");
    let markSecondPageStarted: () => void = () => {};
    const secondPageStarted = new Promise<void>((resolve) => {
      markSecondPageStarted = resolve;
    });
    const fetch = vi.fn(
      async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        if (fetch.mock.calls.length === 1) {
          return response({ items: [], nextPageToken: "page-2" });
        }
        markSecondPageStarted();
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
            once: true,
          });
        });
      },
    );

    const sync = connector(fetch).syncCalendar(fresh, "calendar", null, {
      deadlineMs: Date.now() + 105_000,
      signal: controller.signal,
    });
    await secondPageStarted;
    controller.abort(interrupted);

    await expect(sync).rejects.toBe(interrupted);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("rejects an expired provider deadline before starting network work", async () => {
    const fetch = queued(response({ items: [] }));

    await expect(
      connector(fetch).syncCalendar(fresh, "calendar", null, {
        deadlineMs: Date.now() - 1,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ name: "TimeoutError" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps provider DATE prefixes independent of the source timezone", async () => {
    const fetch = queued(
      response({
        nextSyncToken: "next",
        timeZone: "America/New_York",
        items: [
          {
            id: "holiday",
            start: { date: "2026-10-12" },
            end: { date: "2026-10-13" },
            status: "confirmed",
          },
        ],
      }),
    );
    const result = await connector(fetch).syncCalendar(fresh, "calendar", null);
    expect(result.value.changes[0]).toMatchObject({
      kind: "upsert",
      event: {
        startsAt: new Date("2026-10-12T00:00:00Z"),
        endsAt: new Date("2026-10-13T00:00:00Z"),
        timezone: "America/New_York",
      },
    });
  });

  it("restores the exclusive source dates after a western-zone all-day sync", async () => {
    const holiday = {
      id: "holiday",
      start: { date: "2026-11-01" },
      end: { date: "2026-11-02" },
      status: "confirmed",
    };
    const fetch = queued(
      response({ nextSyncToken: "next", timeZone: "America/New_York", items: [holiday] }),
      response(holiday),
    );
    const google = connector(fetch);
    const synced = await google.syncCalendar(fresh, "calendar", null);
    const change = synced.value.changes[0];
    if (change?.kind !== "upsert") throw new Error("Expected a synced holiday");
    const { startsAt, endsAt, timezone, allDay, title } = change.event;
    await google.createEvent(fresh, "calendar", {
      calendarId: "11111111-1111-4111-8111-111111111111",
      title,
      notes: null,
      location: null,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      timezone,
      allDay,
    });
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toMatchObject({
      start: holiday.start,
      end: holiday.end,
    });
  });

  it("creates, updates, and deletes timed and all-day events", async () => {
    const fetch = queued(
      response(timedEvent),
      response({
        id: "event-2",
        start: { date: "2026-07-14" },
        end: { date: "2026-07-15" },
        status: "tentative",
      }),
      response({
        ...timedEvent,
        summary: undefined,
        start: { dateTime: "2026-07-13T13:00:00.000Z" },
        end: { dateTime: "2026-07-13T14:00:00.000Z", timeZone: "Europe/London" },
      }),
      response(null, 204),
      response(null, 204),
    );
    const google = connector(fetch);
    const created = await google.createEvent(fresh, "primary/id", {
      calendarId: "11111111-1111-4111-8111-111111111111",
      title: "Focus",
      notes: "Notes",
      location: "Desk",
      startsAt: "2026-07-13T13:00:00.000Z",
      endsAt: "2026-07-13T14:00:00.000Z",
      timezone: "America/New_York",
      allDay: false,
      conferenceProvider: "google_meet",
    });
    expect(created.value).toMatchObject({
      title: "Focus",
      allDay: false,
      timezone: "America/New_York",
      etag: "etag-1",
      conferenceUrl: "https://meet.google.com/abc-defg-hij",
      conferenceStatus: "success",
      notes: "Notes",
      location: "Desk",
      recurrence: ["RRULE:FREQ=DAILY"],
    });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      conferenceData: {
        createRequest: {
          conferenceSolutionKey: { type: "hangoutsMeet" },
          requestId: expect.any(String),
        },
      },
      summary: "Focus",
      start: { dateTime: "2026-07-13T13:00:00.000Z", timeZone: "America/New_York" },
    });
    expect(
      new URL(String(fetch.mock.calls[0]?.[0])).searchParams.get("conferenceDataVersion"),
    ).toBe("1");

    const allDay = await google.createEvent(fresh, "primary", {
      calendarId: "11111111-1111-4111-8111-111111111111",
      title: "Holiday",
      notes: null,
      location: null,
      startsAt: "2026-07-14T04:00:00.000Z",
      endsAt: "2026-07-15T04:00:00.000Z",
      timezone: "America/New_York",
      allDay: true,
    });
    expect(allDay.value).toMatchObject({
      allDay: true,
      title: "Untitled event",
      etag: null,
      notes: null,
      location: null,
      recurrence: [],
      timezone: "America/New_York",
    });
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toMatchObject({
      start: { date: "2026-07-14" },
      end: { date: "2026-07-15" },
    });

    const updated = await google.updateEvent(fresh, "primary", "event/1", "etag-1", {
      notes: null,
    });
    expect(updated.value).toMatchObject({ title: "Untitled event", timezone: "Europe/London" });
    expect(new Headers(fetch.mock.calls[2]?.[1]?.headers).get("if-match")).toBe("etag-1");
    expect(JSON.parse(String(fetch.mock.calls[2]?.[1]?.body))).toEqual({ description: null });
    await expect(google.deleteEvent(fresh, "primary", "event/1", "etag-1")).resolves.toEqual(fresh);
    await expect(google.deleteEvent(fresh, "primary", "event/1", null)).resolves.toEqual(fresh);
    expect(new Headers(fetch.mock.calls[3]?.[1]?.headers).get("if-match")).toBe("etag-1");
    expect(new Headers(fetch.mock.calls[4]?.[1]?.headers).has("if-match")).toBe(false);
  });

  it("syncs pages, normalizes deletions, and resets an expired sync token", async () => {
    const fetch = queued(
      response({
        items: [
          timedEvent,
          { id: "gone", status: "cancelled" },
          { id: "incomplete", status: "confirmed" },
        ],
        nextPageToken: "p2",
      }),
      response({ items: [], nextSyncToken: "sync-2" }),
      new Response("expired", { status: 410 }),
      response({ items: [timedEvent], nextSyncToken: "sync-reset" }),
    );
    const google = connector(fetch);
    const result = await google.syncCalendar(fresh, "primary", null);
    expect(result.value).toMatchObject({ nextSyncToken: "sync-2", reset: false });
    expect(result.value.changes.map((change) => change.kind)).toEqual([
      "upsert",
      "delete",
      "delete",
    ]);
    expect(String(fetch.mock.calls[1]?.[0])).toContain("pageToken=p2");
    const reset = await google.syncCalendar(fresh, "primary", "old-sync");
    expect(reset.value).toMatchObject({ nextSyncToken: "sync-reset", reset: true });
    expect(String(fetch.mock.calls[3]?.[0])).not.toContain("syncToken=");
  });

  it("reads the address of a Gmail sender whose name contains quotes", async () => {
    const fetch = queued(
      response({ labels: [{ id: "INBOX", name: "Inbox" }] }),
      response({ emailAddress: "user@example.com", historyId: "history-names" }),
      response({ threads: [{ id: "names" }] }),
      response({
        id: "names",
        messages: [
          {
            id: "message",
            internalDate: "1783958400000",
            labelIds: ["INBOX"],
            payload: {
              headers: [
                { name: "From", value: 'John "Johnny" Doe <john@example.com>' },
                {
                  name: "To",
                  value:
                    '"Doe, \\"JD\\" Jane" <jane@example.com>, "" <plain@example.com>, bare@example.com',
                },
                { name: "Cc", value: "undisclosed-recipients:;" },
              ],
              mimeType: "text/plain",
            },
          },
        ],
      }),
    );
    const [thread] = (await connector(fetch).syncMail?.(fresh, null))?.value.threads ?? [];
    expect(thread).toMatchObject({
      from: { address: "john@example.com", name: 'John "Johnny" Doe' },
      messages: [{ cc: [] }],
      to: [
        { address: "jane@example.com", name: 'Doe, "JD" Jane' },
        { address: "plain@example.com", name: null },
        { address: "bare@example.com", name: null },
      ],
    });
  });

  it("leaves an unsent Gmail reply out of its conversation", async () => {
    const message = (id: string, internalDate: string, labelIds: string[], from: string) => ({
      id,
      internalDate,
      labelIds,
      payload: {
        headers: [
          { name: "From", value: from },
          { name: "Subject", value: `Subject ${id}` },
        ],
        mimeType: "text/plain",
      },
      snippet: `Snippet ${id}`,
    });
    const received = message("received", "1783958400000", ["INBOX"], "ada@example.com");
    const reply = message("reply", "1783958460000", ["DRAFT"], "user@example.com");
    const fetch = queued(
      response({ labels: [{ id: "INBOX", name: "Inbox" }] }),
      response({ emailAddress: "user@example.com", historyId: "history-draft" }),
      response({ threads: [{ id: "answering" }, { id: "draft-only" }] }),
      response({ id: "answering", messages: [received, reply] }),
      response({ id: "draft-only", messages: [reply] }),
    );
    const syncMail = connector(fetch).syncMail;
    if (!syncMail) throw new Error("Google Mail connector is missing.");
    const [answering, draftOnly] = (await syncMail(fresh, null)).value.threads;
    expect(answering).toMatchObject({
      from: { address: "ada@example.com" },
      mailboxIds: ["INBOX", "DRAFT"],
      messageCount: 1,
      receivedAt: new Date(1783958400000),
      snippet: "Snippet received",
      subject: "Subject received",
    });
    expect(answering?.messages?.map((item) => item.remoteMessageId)).toEqual(["received"]);
    // A new message that was never sent is still there to find in Drafts.
    expect(draftOnly).toMatchObject({ mailboxIds: ["DRAFT"], snippet: "Snippet reply" });
    expect(draftOnly?.messages?.map((item) => item.remoteMessageId)).toEqual(["reply"]);
  });

  it("syncs Gmail labels and normalized read-only conversations", async () => {
    const encoded = (value: string) => Buffer.from(value).toString("base64url");
    const fetch = queued(
      response({
        labels: [
          { id: "INBOX", name: "Inbox", messagesTotal: 4, messagesUnread: 2 },
          { id: "SENT", name: "Sent" },
          { id: "DRAFT", name: "Drafts" },
          { id: "SPAM", name: "Spam" },
          { id: "TRASH", name: "Trash" },
          { id: "ALL", name: "All Mail" },
          { id: "CATEGORY_PERSONAL", name: "Personal" },
          { id: "Label_1", name: "Projects", type: "USER" },
        ],
      }),
      response({
        emailAddress: "user@example.com",
        historyId: "history-full",
        messagesTotal: 4,
        threadsTotal: 4,
      }),
      response({ threads: [{ id: "thread/1" }, { id: "thread-2" }], nextPageToken: "next" }),
      response({ threads: [{ id: "thread-3" }, { id: "thread-4" }] }),
      response({
        id: "thread/1",
        messages: [
          {
            id: "m1",
            internalDate: "1783958400000",
            labelIds: ["INBOX", "UNREAD", "STARRED"],
            payload: { headers: [], mimeType: "multipart/alternative", parts: [] },
          },
          {
            historyId: "history-2",
            id: "m2",
            internalDate: "1783958460000",
            labelIds: ["SENT"],
            payload: {
              headers: [
                { name: "Delivered-To", value: "user@example.com" },
                { name: "Authentication-Results", value: "mx.google.com; dkim=pass" },
                { name: "Authentication-Results", value: "mx.google.com; spf=pass" },
                { name: "Subject", value: "Project update" },
                { name: "From", value: '"Ada Lovelace" <ada@example.com>' },
                { name: "To", value: '"Example User" <user@example.com>, other@example.com' },
              ],
              mimeType: "multipart/alternative",
              parts: [
                { body: "invalid" },
                {
                  body: { data: encoded("Attachment html") },
                  headers: [{ name: "Content-Disposition", value: "attachment" }],
                  mimeType: "text/html",
                },
                {
                  body: {
                    data: Buffer.from("<h1>Caf\xe9 \x93update\x94</h1>", "latin1").toString(
                      "base64url",
                    ),
                  },
                  headers: [{ name: "Content-Type", value: 'text/html; charset="iso-8859-1"' }],
                  mimeType: "text/html",
                },
                { body: { data: encoded("Plain body") }, headers: [], mimeType: "text/plain" },
                {
                  body: { attachmentId: "attachment-1", size: 42 },
                  filename: "brief.pdf",
                  headers: [],
                  mimeType: "application/pdf",
                  partId: "2",
                },
                {
                  body: { data: encoded("BEGIN:VCALENDAR"), size: 15 },
                  filename: "",
                  headers: [],
                  mimeType: "text/calendar; method=REQUEST",
                  partId: "3",
                },
                {
                  body: { attachmentId: "calendar-attachment-1", size: 84 },
                  filename: "invite.ics",
                  headers: [],
                  mimeType: "text/calendar",
                  partId: "4",
                },
              ],
            },
            snippet: "Project update preview",
          },
        ],
      }),
      response({
        id: "thread-2",
        messages: [
          {
            id: "m3",
            internalDate: "invalid",
            payload: {
              body: { data: encoded("Fallback body") },
              headers: [],
              mimeType: "text/html",
            },
          },
        ],
      }),
      response({
        id: "thread-3",
        messages: [
          {
            id: "m4",
            internalDate: "1783958520000",
            payload: {
              body: { data: encoded("Direct body") },
              headers: [
                { name: "From", value: "direct@example.com" },
                { name: "Content-Type", value: "text/plain; charset=unknown-charset" },
              ],
              mimeType: "text/plain",
            },
          },
        ],
      }),
      response({
        id: "thread-4",
        messages: [
          {
            id: "m5",
            payload: {
              headers: [{ name: "From", value: "<anonymous@example.com>" }],
              mimeType: "text/plain",
            },
          },
        ],
      }),
    );
    const syncMail = connector(fetch).syncMail;
    if (!syncMail) throw new Error("Google Mail connector is missing.");
    const result = await syncMail(fresh, null);
    expect(result.value).toMatchObject({
      deletedThreadIds: [],
      nextSyncToken: expect.stringMatching(/^nohmi:gmail-sync:v1:/u),
      reset: true,
    });
    expect(gmailCursor(result.value.nextSyncToken)).toMatchObject({
      historyId: "history-full",
      remainingThreadIds: [],
    });
    expect(result.value.mailboxes.map((mailbox) => mailbox.role)).toEqual([
      "inbox",
      "sent",
      "drafts",
      "spam",
      "trash",
      "archive",
      "archive",
      "custom",
    ]);
    expect(result.value.threads[0]).toMatchObject({
      bodyText: "Plain body",
      from: { address: "ada@example.com", name: "Ada Lovelace" },
      mailboxIds: ["INBOX", "UNREAD", "STARRED", "SENT"],
      messagesComplete: true,
      messageCount: 2,
      remoteThreadId: "thread/1",
      starred: true,
      subject: "Project update",
      to: [
        { address: "user@example.com", name: "Example User" },
        { address: "other@example.com", name: null },
      ],
      unread: true,
    });
    expect(result.value.threads[0]?.messages?.[1]?.attachments).toEqual([
      {
        contentType: "application/pdf",
        filename: "brief.pdf",
        id: "attachment-1",
        providerAttachmentId: "attachment-1",
        providerPartId: "2",
        size: 42,
      },
      {
        contentType: "text/calendar; method=REQUEST",
        filename: "",
        id: "part:3",
        providerAttachmentId: null,
        providerPartId: "3",
        size: 15,
      },
      {
        contentType: "text/calendar",
        filename: "invite.ics",
        id: "calendar-attachment-1",
        providerAttachmentId: "calendar-attachment-1",
        providerPartId: "4",
        size: 84,
      },
    ]);
    expect(result.value.threads[0]?.messages?.[0]).toMatchObject({
      authenticationResults: [],
      deliveredTo: null,
    });
    expect(result.value.threads[0]?.messages?.[1]).toMatchObject({
      authenticationResults: ["mx.google.com; dkim=pass", "mx.google.com; spf=pass"],
      deliveredTo: "user@example.com",
      providerRevision: "history-2",
      bodyText: "Plain body",
      bodyHtml: "<h1>Café “update”</h1>",
    });
    expect(result.value.threads[0]?.messages?.[0]?.mailboxIds).toEqual([
      "INBOX",
      "UNREAD",
      "STARRED",
    ]);
    expect(result.value.threads[0]?.messages?.[1]?.mailboxIds).toEqual(["SENT"]);
    expect(result.value.threads[1]).toMatchObject({
      bodyText: "Fallback body",
      receivedAt: new Date(0),
      subject: "(No subject)",
    });
    expect(result.value.threads[2]?.bodyText).toBe("Direct body");
    expect(result.value.threads[3]).toMatchObject({
      from: { address: "anonymous@example.com", name: null },
      receivedAt: new Date(0),
    });
    expect(String(fetch.mock.calls[3]?.[0])).toContain("pageToken=next");
  });

  it("uses Gmail history incrementally and records only definitively missing threads", async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      if (url.pathname.endsWith("/history")) {
        if (url.searchParams.get("pageToken") === "next") {
          return response({
            history: [
              {
                id: "105",
                messagesDeleted: [{ message: { id: "message-gone", threadId: "thread-gone" } }],
                labelsRemoved: [{ message: { id: "message-2", threadId: "thread-2" } }],
              },
            ],
            historyId: "105",
          });
        }
        return response({
          history: [
            {
              id: "102",
              messagesAdded: [{ message: { id: "message-1", threadId: "thread-1" } }],
              labelsAdded: [{ message: { id: "message-2", threadId: "thread-2" } }],
            },
          ],
          historyId: "102",
          nextPageToken: "next",
        });
      }
      if (url.pathname.endsWith("/thread-gone")) return response({ error: "gone" }, 404);
      const id = url.pathname.split("/").at(-1);
      return response({
        id,
        messages: [{ id: `message-${id}`, payload: { headers: [], mimeType: "text/plain" } }],
      });
    });
    const syncMail = connector(fetch).syncMail;
    if (!syncMail) throw new Error("Google Mail connector is missing.");

    const result = await syncMail(fresh, "100");

    expect(result.value).toMatchObject({
      deletedThreadIds: ["thread-gone"],
      nextSyncToken: expect.stringMatching(/^nohmi:gmail-sync:v1:/u),
      reset: false,
    });
    expect(result.value.threads.map((thread) => thread.remoteThreadId)).toEqual([
      "thread-1",
      "thread-2",
    ]);
    expect(gmailCursor(result.value.nextSyncToken)).toMatchObject({
      historyId: "105",
      remainingThreadIds: [],
    });
    const historyCalls = fetch.mock.calls.filter(([input]) => String(input).includes("/history"));
    expect(String(historyCalls[0]?.[0])).toContain("startHistoryId=100");
    expect(String(historyCalls[1]?.[0])).toContain("pageToken=next");
  });

  it("drains 101 Gmail arrivals across restarts and pages without losing the live fence", async () => {
    let clock = now;
    let fail = true;
    const added = Array.from({ length: 101 }, (_, i) => ({
      message: { id: `m-${i}`, threadId: `t-${i}` },
    }));
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      if (url.pathname.endsWith("/history")) {
        expect(url.searchParams.get("startHistoryId")).toBe("before");
        if (url.searchParams.get("pageToken") === "tail")
          return response({
            history: [{ id: "102", labelsAdded: [added[100]] }],
            historyId: "after",
          });
        return response({
          history: [{ id: "101", messagesAdded: added }],
          nextPageToken: "tail",
          historyId: "after",
        });
      }
      expect(url.pathname).toContain("/threads/t-");
      const id = url.pathname.split("/").at(-1) ?? "";
      if (fail && id === "t-100") return response({}, 503);
      return response({
        id,
        messages: [
          { id: id.replace("t-", "m-"), labelIds: ["INBOX"], payload: { mimeType: "text/plain" } },
        ],
      });
    });
    const sync = (token: string) => {
      const run = connector(fetch, true, () => clock).syncMail;
      if (!run) throw new Error("Missing Gmail connector");
      return run(fresh, token);
    };
    let token = "before";
    const delivered: string[] = [];
    for (let pass = 0; pass < 5; pass++) {
      if (pass === 4) {
        await expect(sync(token)).rejects.toMatchObject({ disposition: "retry" });
        fail = false;
      }
      const { value } = await sync(token);
      expect(value.threads.length).toBeLessThanOrEqual(25);
      delivered.push(...value.threads.flatMap((thread) => thread.arrivals ?? []));
      token = value.nextSyncToken ?? "";
      if (pass < 4) {
        expect(gmailCursor(token).historyId).toBe("before");
        expect(gmailTraversal(token)).toBe("partial");
        expect(value.continuation).toBeDefined();
      }
      clock = new Date(clock.getTime() + 65_000);
    }
    expect(delivered).toEqual(added.map(({ message }) => message.id));
    expect(gmailCursor(token).historyId).toBe("after");
  });

  it("checkpoints oversized Gmail change arrays without replacing the live fence", async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      if (url.pathname.endsWith("/history"))
        return response({
          historyId: "after",
          history: [
            {
              id: "101",
              messagesAdded: Array.from({ length: 1001 }, (_, i) => ({
                message: { id: `m-${i}`, threadId: `t-${i}` },
              })),
            },
          ],
        });
      const id = url.pathname.split("/").at(-1);
      return response({ id, messages: [{ id: "m", payload: { mimeType: "text/plain" } }] });
    });
    const run = connector(fetch).syncMail;
    if (!run) throw new Error("Missing Gmail connector");
    const { value } = await run(fresh, "before");
    expect(value.threads).toHaveLength(25);
    expect(value.reset).toBe(false);
    expect(gmailCursor(value.nextSyncToken)).toMatchObject({
      historyId: "before",
      delta: { offset: 100 },
    });
  });

  it("resumes bounded history pages and recovers an expired page from the same fence", async () => {
    let clock = now;
    let expired = false;
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      expect(url.pathname).toMatch(/\/history$/u);
      expect(url.searchParams.get("startHistoryId")).toBe("before");
      const page = Number(url.searchParams.get("pageToken") ?? 0);
      if (page === 10) {
        expired = true;
        return response({}, 404);
      }
      if (expired) return response({ historyId: "after" });
      return response({ historyId: "intermediate", nextPageToken: String(page + 1) });
    });
    const run = connector(fetch, true, () => clock).syncMail;
    if (!run) throw new Error("Missing Gmail connector");
    let token = "before";
    for (const expected of ["before", "before", "after"]) {
      const { value } = await run(fresh, token);
      token = value.nextSyncToken ?? "";
      expect(gmailCursor(token).historyId).toBe(expected);
      clock = new Date(clock.getTime() + 65_000);
    }
    expect(expired).toBe(true);
  });

  it("distinguishes Gmail label-only history from a first listing and an added reply", async () => {
    const thread = {
      id: "thread",
      messages: ["old", "reply"].map((id) => ({
        id,
        labelIds: ["INBOX"],
        payload: { mimeType: "text/plain" },
      })),
    };
    const labels = response({ labels: [] });
    const fetch = queued(
      labels,
      response({ historyId: "start" }),
      response({ threads: [{ id: "thread" }] }),
      response(thread),
      response({ labels: [] }),
      response({
        historyId: "labeled",
        history: [{ id: "label", labelsAdded: [{ message: { id: "old", threadId: "thread" } }] }],
      }),
      response(thread),
      response({ labels: [] }),
      response({
        historyId: "after",
        history: [{ id: "new", messagesAdded: [{ message: { id: "reply", threadId: "thread" } }] }],
      }),
      response(thread),
    );
    const run = connector(fetch).syncMail;
    if (!run) throw new Error("Missing Gmail connector");
    expect((await run(fresh, null)).value.threads[0]?.arrivals).toBeUndefined();
    const labeled = (await run(fresh, "start")).value.threads[0];
    expect(labeled).toMatchObject({ arrivals: [], messageCount: 2, messagesComplete: true });
    expect(labeled?.historical).toBeUndefined();
    expect((await run(fresh, "labeled")).value.threads[0]).toMatchObject({
      arrivals: ["reply"],
      messageCount: 2,
    });
  });

  it("keeps a Gmail inbox reply live when older messages are in spam or trash", async () => {
    const fetch = queued(
      response({ labels: [] }),
      response({
        historyId: "after",
        history: [
          {
            id: "1",
            messagesAdded: ["SPAM", "TRASH", "INBOX"].map((id) => ({
              message: { id, threadId: "thread" },
            })),
          },
        ],
      }),
      response({
        id: "thread",
        messages: ["SPAM", "TRASH", "INBOX"].map((id) => ({
          id,
          labelIds: [id],
          payload: { mimeType: "text/plain" },
        })),
      }),
    );
    const result = await connector(fetch).syncMail?.(fresh, "before");
    expect(result?.value.threads[0]).toMatchObject({ arrivals: ["INBOX"], messageCount: 3 });
    expect(result?.value.threads[0]?.historical).toBeUndefined();
  });

  it("rejects repeated full-sync page tokens instead of polling Gmail indefinitely", async () => {
    const fetch = queued(
      response({ labels: [] }),
      response({ historyId: "history-reset" }),
      response({ nextPageToken: "repeated", threads: [] }),
      response({ nextPageToken: "repeated", threads: [] }),
    );
    const syncMail = connector(fetch).syncMail;
    if (!syncMail) throw new Error("Google Mail connector is missing.");

    await expect(syncMail(fresh, null)).rejects.toMatchObject({
      code: "google_mail_page_limit_exceeded",
      disposition: "retry",
    });
  });

  it("falls back to a bounded full Gmail sync when the history cursor expires", async () => {
    const fetch = queued(
      response({ labels: [] }),
      response({ error: "history expired" }, 404),
      response({
        emailAddress: "user@example.com",
        historyId: "history-reset",
        messagesTotal: 0,
        threadsTotal: 0,
      }),
      response({ threads: [] }),
    );
    const syncMail = connector(fetch).syncMail;
    if (!syncMail) throw new Error("Google Mail connector is missing.");

    await expect(syncMail(fresh, "expired-history")).resolves.toMatchObject({
      value: {
        deletedThreadIds: [],
        nextSyncToken: expect.stringMatching(/^nohmi:gmail-sync:v1:/u),
        reset: true,
        threads: [],
      },
    });
    expect(String(fetch.mock.calls[1]?.[0])).toContain("startHistoryId=expired-history");
    expect(String(fetch.mock.calls[3]?.[0])).not.toContain("startHistoryId=");
  });

  it("registers Gmail and Calendar watches and stops Calendar channels", async () => {
    const fetch = queued(
      response({ expiration: "1783972800000", historyId: "gmail-history" }),
      response({
        expiration: "1783976400000",
        id: "calendar-list-channel",
        resourceId: "calendar-list-resource",
      }),
      response({
        expiration: "1783980000000",
        id: "events-channel",
        resourceId: "events-resource",
      }),
      response({}, 204),
    );
    const google = connector(fetch);
    if (
      !google.watchGmail ||
      !google.watchCalendarList ||
      !google.watchCalendarEvents ||
      !google.stopCalendarWatch
    ) {
      throw new Error("Google watch capabilities are missing.");
    }

    await expect(
      google.watchGmail(fresh, "projects/personal-os/topics/gmail-notifications"),
    ).resolves.toMatchObject({
      credentials: fresh,
      value: { expiresAt: "2026-07-13T20:00:00.000Z", historyId: "gmail-history" },
    });
    const channel = {
      address: "https://api.example.com/v1/connectors/google/calendar/notifications",
      id: "calendar-list-channel",
      token: "opaque-verification-token",
    };
    await expect(google.watchCalendarList(fresh, channel)).resolves.toMatchObject({
      value: { expiresAt: "2026-07-13T21:00:00.000Z", resourceId: "calendar-list-resource" },
    });
    await expect(
      google.watchCalendarEvents(fresh, "calendar/primary", {
        ...channel,
        id: "events-channel",
      }),
    ).resolves.toMatchObject({
      value: { expiresAt: "2026-07-13T22:00:00.000Z", resourceId: "events-resource" },
    });
    await expect(
      google.stopCalendarWatch(fresh, "events-channel", "events-resource"),
    ).resolves.toEqual(fresh);

    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      topicName: "projects/personal-os/topics/gmail-notifications",
    });
    expect(String(fetch.mock.calls[1]?.[0]).endsWith("/users/me/calendarList/watch")).toBe(true);
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({
      address: channel.address,
      id: channel.id,
      token: channel.token,
      type: "web_hook",
    });
    expect(String(fetch.mock.calls[2]?.[0])).toContain(
      "/calendars/calendar%2Fprimary/events/watch",
    );
    expect(JSON.parse(String(fetch.mock.calls[3]?.[1]?.body))).toEqual({
      id: "events-channel",
      resourceId: "events-resource",
    });
  });

  it("persists refreshed credentials from watch registration and rejects malformed expiry", async () => {
    const refresh = response({
      access_token: "watch-access",
      expires_in: 3600,
      scope: fresh.scope,
    });
    const google = connector(
      queued(
        refresh,
        response({ expiration: "1783972800000", historyId: "gmail-history" }),
        response({ expiration: "not-a-timestamp", historyId: "gmail-history" }),
      ),
    );
    if (!google.watchGmail) throw new Error("Gmail watch capability is missing.");
    await expect(
      google.watchGmail(expired, "projects/personal-os/topics/gmail-notifications"),
    ).resolves.toMatchObject({
      credentials: { accessToken: "watch-access", refreshToken: fresh.refreshToken },
    });
    await expect(
      google.watchGmail(fresh, "projects/personal-os/topics/gmail-notifications"),
    ).rejects.toBeDefined();
  });

  it("resumes the 101st Gmail invoice after interruption without advancing the history fence", async () => {
    let clock = now;
    let fail = true;
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      if (url.pathname.endsWith("/profile")) return response({ historyId: "before" });
      if (url.pathname.endsWith("/threads")) {
        if (!url.searchParams.has("pageToken"))
          return response({
            nextPageToken: "older",
            threads: Array.from({ length: 100 }, (_, index) => ({ id: `thread-${index}` })),
          });
        expect(url.searchParams.get("pageToken")).toBe("older");
        expect(url.searchParams.get("includeSpamTrash")).toBe("true");
        return response({ threads: [{ id: "invoice" }] });
      }
      if (url.pathname.endsWith("/history")) {
        if (url.searchParams.get("startHistoryId") === "before")
          return response({
            historyId: "during",
            history: [
              { id: "arrival", messagesAdded: [{ message: { id: "m-fresh", threadId: "fresh" } }] },
            ],
          });
        expect(url.searchParams.get("startHistoryId")).toBe("during");
        return response({ historyId: "after" });
      }
      const id = url.pathname.split("/").at(-1);
      if (fail && id === "invoice") return response({}, 503);
      return response({ id, messages: [{ id: `m-${id}`, payload: { mimeType: "text/plain" } }] });
    });
    const sync = (token: string | null) => {
      const syncMail = connector(fetch, true, () => clock).syncMail;
      if (!syncMail) throw new Error("Missing Gmail connector");
      return syncMail(fresh, token);
    };
    let token: string | null = null;
    for (let pass = 0; pass < 4; pass++) {
      const result = await sync(token);
      expect(result.value.threads).toHaveLength(25);
      expect(result.value.continuation).toBeDefined();
      token = result.value.nextSyncToken;
      clock = new Date(clock.getTime() + 65_000);
    }
    const incoming = await sync(token);
    expect(incoming.value.threads).toMatchObject([
      { remoteThreadId: "fresh", arrivals: ["m-fresh"] },
    ]);
    expect(incoming.value.continuation).toBeDefined();
    expect(gmailTraversal(incoming.value.nextSyncToken)).toBe("partial");
    token = incoming.value.nextSyncToken;
    clock = new Date(clock.getTime() + 65_000);
    await expect(sync(token)).rejects.toMatchObject({ disposition: "retry" });
    fail = false;
    const resumed = await sync(token);
    expect(resumed.value.threads.map((t) => t.remoteThreadId)).toEqual(["invoice"]);
    expect(resumed.value.threads[0]?.historical).toBe(true);
    expect(gmailTraversal(resumed.value.nextSyncToken)).toBe("traversed");
    expect(resumed.value.reset).toBe(false);
    expect(resumed.value.continuation).toBeUndefined();
    clock = new Date(clock.getTime() + 65_000);
    await sync(resumed.value.nextSyncToken);
    expect(fetch.mock.calls.filter(([input]) => String(input).endsWith("/profile"))).toHaveLength(
      1,
    );
  });

  it("checks for new Gmail on every pass while older history imports", async () => {
    let clock = now;
    let arrival: string | null = null;
    let page = 0;
    const older = Array.from({ length: 75 }, (_, index) => `old-${index}`);
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      if (url.pathname.endsWith("/history")) {
        const id = arrival;
        arrival = null;
        return response({
          historyId: "live",
          history: id
            ? [{ id: "h", messagesAdded: [{ message: { id: `m-${id}`, threadId: id } }] }]
            : [],
        });
      }
      if (url.pathname.endsWith("/threads")) {
        const size = Number(url.searchParams.get("maxResults"));
        const ids = older.slice(page, page + size);
        page += size;
        return response({
          threads: ids.map((id) => ({ id })),
          ...(page < older.length ? { nextPageToken: `page-${page}` } : {}),
        });
      }
      const id = url.pathname.split("/").at(-1);
      return response({ id, messages: [{ id: `m-${id}`, payload: { mimeType: "text/plain" } }] });
    });
    const sync = connector(fetch, true, () => clock).syncMail;
    if (!sync) throw new Error("Missing Gmail connector");
    let token: string | null = `nohmi:gmail-sync:v1:${Buffer.from(
      JSON.stringify({
        version: 1,
        historyId: "live",
        remainingThreadIds: [],
        reset: false,
        notBefore: clock.toISOString(),
        traversal: "started",
        nextPageToken: "page-0",
      }),
    ).toString("base64url")}`;
    const next = async () => {
      const { value } = await sync(fresh, token);
      token = value.nextSyncToken;
      clock = new Date(clock.getTime() + 65_000);
      return value;
    };
    // Nothing new: the same pass confirms that and imports one batch of history.
    const quiet = await next();
    expect(quiet.threads).toHaveLength(25);
    expect(quiet.continuation?.caughtUp).toBe(true);
    // The next pass delivers new mail instead of waiting for a hundred older conversations.
    arrival = "fresh";
    const delivered = await next();
    expect(delivered.threads).toMatchObject([{ remoteThreadId: "fresh", arrivals: ["m-fresh"] }]);
    expect(delivered.continuation?.caughtUp).toBe(true);
    // A history turn that did not check for new mail makes no freshness claim.
    const history = await next();
    expect(history.threads).toHaveLength(25);
    expect(history.continuation).toBeDefined();
    expect(history.continuation?.caughtUp).toBeUndefined();
    const last = await next();
    expect(last.threads).toHaveLength(25);
    expect(last.continuation).toBeUndefined();
    expect(gmailTraversal(token)).toBe("traversed");
  });

  it("does not call Gmail caught up while a burst of new mail is still queued", async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      if (url.pathname.endsWith("/history"))
        return response({
          historyId: "live",
          history: [
            {
              id: "h",
              messagesAdded: Array.from({ length: 26 }, (_, index) => ({
                message: { id: `m-${index}`, threadId: `t-${index}` },
              })),
            },
          ],
        });
      return response({
        id: url.pathname.split("/").at(-1),
        messages: [{ id: "m", payload: { mimeType: "text/plain" } }],
      });
    });
    const sync = connector(fetch, true, () => now).syncMail;
    if (!sync) throw new Error("Missing Gmail connector");
    const { value } = await sync(fresh, "legacy");
    expect(value.threads).toHaveLength(25);
    expect(value.continuation).toBeDefined();
    expect(value.continuation?.caughtUp).toBeUndefined();
  });

  it.each([400, 404])(
    "retains the live Gmail fence across an expired listing page (%i)",
    async (status) => {
      let clock = now;
      const pending = `nohmi:gmail-sync:v1:${Buffer.from(
        JSON.stringify({
          version: 1,
          historyId: "before",
          remainingThreadIds: [],
          reset: false,
          notBefore: clock.toISOString(),
          traversal: "started",
          nextPageToken: "expired",
          deltaChecked: true,
        }),
      ).toString("base64url")}`;
      const message = { id: "fresh", labelIds: ["INBOX"], payload: { mimeType: "text/plain" } };
      const fetch = vi.fn(async (input: string | URL | Request) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/labels")) return response({ labels: [] });
        if (url.pathname.endsWith("/profile")) return response({ historyId: "after" });
        if (url.pathname.endsWith("/history")) {
          if (url.searchParams.get("startHistoryId") === "before")
            return response({
              historyId: "after",
              history: [
                {
                  id: "delivery",
                  messagesAdded: [{ message: { id: "fresh", threadId: "thread" } }],
                },
              ],
            });
          return response({ historyId: "after" });
        }
        if (url.pathname.endsWith("/threads"))
          return url.searchParams.has("pageToken")
            ? response({}, status)
            : response({ threads: [{ id: "thread" }] });
        return response({ id: "thread", messages: [message] });
      });
      const sync = async (token: string | null) => {
        const run = connector(fetch, true, () => clock).syncMail;
        if (!run) throw new Error("Missing Gmail connector");
        const { value } = await run(fresh, token);
        clock = new Date(clock.getTime() + 65_000);
        return value;
      };
      const cached = await sync(pending);
      expect(cached.threads[0]?.historical).toBe(true);
      expect(gmailCursor(cached.nextSyncToken).historyId).toBe("before");
      expect(gmailTraversal(cached.nextSyncToken)).toBe("partial");
      expect(cached.continuation).toBeDefined();
      const live = await sync(cached.nextSyncToken);
      expect(live.threads[0]?.arrivals).toEqual(["fresh"]);
      expect(gmailTraversal(live.nextSyncToken)).toBe("traversed");
      expect((await sync(live.nextSyncToken)).threads).toHaveLength(0);
      expect(fetch.mock.calls.filter(([input]) => String(input).endsWith("/profile"))).toHaveLength(
        0,
      );
    },
  );

  it("upgrades a legacy Gmail fence without replaying provider actions on the original window", async () => {
    let clock = now;
    const fetch = queued(
      response({ labels: [] }),
      response({ historyId: "new" }),
      response({ labels: [] }),
      response({ threads: [{ id: "old" }] }),
      response({
        id: "old",
        messages: [{ id: "old-message", payload: { mimeType: "text/plain" } }],
      }),
    );
    const sync = connector(fetch, true, () => clock).syncMail;
    if (!sync) throw new Error("Missing Gmail connector");
    expect(gmailTraversal("legacy")).toBe("unknown");
    expect(gmailTraversal("nohmi:gmail-sync:v1:!")).toBe("unknown");
    const first = await sync(fresh, "legacy");
    expect(first.value.continuation).toBeDefined();
    clock = new Date(clock.getTime() + 65_000);
    const upgraded = await sync(fresh, first.value.nextSyncToken);
    expect(upgraded.value.threads).toMatchObject([{ historical: true, remoteThreadId: "old" }]);
    expect(gmailTraversal(upgraded.value.nextSyncToken)).toBe("traversed");
  });

  it("resumes all one hundred Gmail conversations in four quota-bounded batches without losing the history fence", async () => {
    const threadIds = Array.from({ length: 100 }, (_, index) => ({ id: `thread-${index}` }));
    let activeThreadRequests = 0;
    let maximumThreadRequests = 0;
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      if (url.pathname.endsWith("/profile")) {
        return response({
          emailAddress: "user@example.com",
          historyId: "history-100",
          messagesTotal: 100,
          threadsTotal: 100,
        });
      }
      if (url.pathname.endsWith("/threads")) {
        return response({ threads: threadIds });
      }
      if (url.pathname.endsWith("/history")) {
        expect(url.searchParams.get("startHistoryId")).toBe("history-100");
        return response({
          history: [
            {
              id: "new-history",
              messagesAdded: [{ message: { id: "new-message", threadId: "thread-arrived" } }],
            },
          ],
          historyId: "history-arrived-during-batches",
        });
      }
      activeThreadRequests += 1;
      maximumThreadRequests = Math.max(maximumThreadRequests, activeThreadRequests);
      await Promise.resolve();
      activeThreadRequests -= 1;
      return response({
        id: url.pathname.split("/").at(-1),
        messages: [{ id: "message", payload: { mimeType: "text/plain" } }],
      });
    });
    let clock = now;
    const syncMail = connector(fetch, true, () => clock).syncMail;
    if (!syncMail) throw new Error("Google Mail connector is missing.");
    let result = await syncMail(fresh, null);
    const observed = result.value.threads.map((thread) => thread.remoteThreadId);
    expect(result.value.threads).toHaveLength(25);
    expect(result.value.reset).toBe(false);
    expect(gmailCursor(result.value.nextSyncToken)).toMatchObject({
      historyId: "history-100",
      remainingThreadIds: threadIds.slice(25).map(({ id }) => id),
    });
    const beforeCooldown = fetch.mock.calls.length;
    const waiting = await syncMail(fresh, result.value.nextSyncToken);
    expect(waiting.value).toMatchObject({
      threads: [],
      continuation: { deferred: true },
      nextSyncToken: result.value.nextSyncToken,
    });
    expect(fetch).toHaveBeenCalledTimes(beforeCooldown);
    for (let pass = 1; pass < 4; pass += 1) {
      clock = new Date(clock.getTime() + 65_000);
      result = await syncMail(fresh, result.value.nextSyncToken);
      expect(result.value.threads).toHaveLength(25);
      expect(result.value.reset).toBe(false);
      observed.push(...result.value.threads.map((thread) => thread.remoteThreadId));
      expect(Boolean(result.value.continuation)).toBe(pass < 3);
    }
    expect(new Set(observed).size).toBe(100);
    expect(
      fetch.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith("/profile")),
    ).toHaveLength(1);
    expect(
      fetch.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith("/threads")),
    ).toHaveLength(1);
    expect(gmailCursor(result.value.nextSyncToken)).toMatchObject({
      historyId: "history-100",
      remainingThreadIds: [],
    });
    const terminalWait = await syncMail(fresh, result.value.nextSyncToken);
    expect(terminalWait.value.continuation?.deferred).toBe(true);
    clock = new Date(clock.getTime() + 65_000);
    const arrived = await syncMail(fresh, result.value.nextSyncToken);
    expect(arrived.value.threads.map(({ remoteThreadId }) => remoteThreadId)).toEqual([
      "thread-arrived",
    ]);
    expect(gmailCursor(arrived.value.nextSyncToken)).toMatchObject({
      historyId: "history-arrived-during-batches",
    });
    expect(maximumThreadRequests).toBe(1);
  });

  it("writes Gmail labels", async () => {
    const fetch = queued(response({}));
    const google = connector(fetch);
    if (!google.updateMailThread) throw new Error("Google Mail writes are missing.");
    await google.updateMailThread(fresh, "thread/1", {
      addMailboxIds: ["STARRED"],
      removeMailboxIds: ["UNREAD"],
    });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      addLabelIds: ["STARRED"],
      removeLabelIds: ["UNREAD"],
    });
  });

  it("reads exact minimal Gmail state and uses recoverable Trash", async () => {
    const fetch = queued(
      response({
        id: "thread/1",
        messages: [
          { id: "message-1", labelIds: ["INBOX", "UNREAD"] },
          { id: "message-2", labelIds: ["STARRED"] },
        ],
      }),
      response({ id: "thread/1", messages: [] }),
    );
    const google = connector(fetch);
    if (!google.getMailThreadState || !google.trashMailThread)
      throw new Error("Google Mail durable-work operations are missing.");
    await expect(google.getMailThreadState(fresh, "thread/1")).resolves.toEqual({
      credentials: fresh,
      value: {
        mailboxIds: ["INBOX", "UNREAD", "STARRED"],
        remoteThreadId: "thread/1",
        starred: true,
        unread: true,
      },
    });
    await expect(google.trashMailThread(fresh, "thread/1")).resolves.toEqual(fresh);
    expect(String(fetch.mock.calls[0]?.[0])).toContain("thread%2F1?format=minimal");
    expect(String(fetch.mock.calls[1]?.[0])).toContain("thread%2F1/trash");
    expect(fetch.mock.calls[1]?.[1]).toMatchObject({ method: "POST" });
  });

  it("surfaces provider, synchronization, and malformed-event failures", async () => {
    const google = connector(queued(new Response("unavailable", { status: 503 })));
    await expect(google.getProfile(fresh)).rejects.toMatchObject({
      category: "temporary",
      code: "google_temporary_failure",
      disposition: "retry",
      name: "ConnectorError",
      status: 503,
      message: "Google is temporarily unavailable.",
    });
    await expect(
      connector(queued(response({ items: [] }))).syncCalendar(fresh, "primary", null),
    ).rejects.toThrow("synchronization token");
    await expect(
      connector(queued(new Response("bad", { status: 500 }))).syncCalendar(
        fresh,
        "primary",
        "sync",
      ),
    ).rejects.toMatchObject({ status: 500 });
    await expect(
      connector(queued(response({ id: "missing-range", status: "confirmed" }))).createEvent(
        fresh,
        "primary",
        {
          calendarId: "11111111-1111-4111-8111-111111111111",
          title: "Missing range",
          notes: null,
          location: null,
          startsAt: "2026-07-13T13:00:00.000Z",
          endsAt: "2026-07-13T14:00:00.000Z",
          timezone: "UTC",
          allDay: false,
        },
      ),
    ).rejects.toThrow("without start or end");
    await expect(
      connector(
        queued(response({ id: "broken", start: {}, end: {}, status: "confirmed" })),
      ).createEvent(fresh, "primary", {
        calendarId: "11111111-1111-4111-8111-111111111111",
        title: "Broken",
        notes: null,
        location: null,
        startsAt: "2026-07-13T13:00:00.000Z",
        endsAt: "2026-07-13T14:00:00.000Z",
        timezone: "UTC",
        allDay: false,
      }),
    ).rejects.toBeInstanceOf(ConnectorError);
    await expect(
      connector(
        queued(
          response({
            id: "broken",
            start: { dateTime: "bad" },
            end: { dateTime: "also-bad" },
            status: "confirmed",
          }),
        ),
      ).createEvent(fresh, "primary", {
        calendarId: "11111111-1111-4111-8111-111111111111",
        title: "Broken",
        notes: null,
        location: null,
        startsAt: "2026-07-13T13:00:00.000Z",
        endsAt: "2026-07-13T14:00:00.000Z",
        timezone: "UTC",
        allDay: false,
      }),
    ).rejects.toThrow("invalid dates");
    const error = new ConnectorError({
      category: "rejected",
      code: "test_rejected",
      disposition: "operator",
      message: "Rejected.",
      status: 418,
    });
    expect(error.name).toBe("ConnectorError");
    expect(error.status).toBe(418);
  });

  it("uses credential, profile, clock, etag, and timezone fallbacks", async () => {
    const fetch = queued(
      response({ access_token: "fallback", expires_in: 3600, scope: "", token_type: "Bearer" }),
      response({ email: "fallback@example.com", id: "fallback" }),
      response(timedEvent),
      response(timedEvent),
    );
    const google = connector(fetch);
    const profile = await google.getProfile(expired);
    expect(profile.credentials).toMatchObject({ refreshToken: "refresh", scope: "calendar" });
    expect(profile.value.name).toBeNull();
    await google.updateEvent(fresh, "primary", "event", null, { title: "No etag" });
    expect(new Headers(fetch.mock.calls[2]?.[1]?.headers).has("if-match")).toBe(false);

    await google.updateEvent(fresh, "primary", "event", null, {
      allDay: true,
      endsAt: "2026-07-15T00:00:00.000Z",
      startsAt: "2026-07-14T00:00:00.000Z",
    });
    expect(JSON.parse(String(fetch.mock.calls[3]?.[1]?.body))).toMatchObject({
      end: { date: "2026-07-15" },
      start: { date: "2026-07-14" },
    });

    const realClock = createGoogleConnector({
      clientId: "client",
      clientSecret: "secret",
      fetch: queued(response(timedEvent)),
      redirectUri: "https://api.example.com/callback",
    });
    await expect(
      realClock.createEvent({ ...fresh, expiresAt: "2099-01-01T00:00:00.000Z" }, "primary", {
        calendarId: "11111111-1111-4111-8111-111111111111",
        title: "Real clock",
        notes: null,
        location: null,
        startsAt: "2026-07-13T13:00:00.000Z",
        endsAt: "2026-07-13T14:00:00.000Z",
        timezone: "UTC",
        allDay: false,
      }),
    ).resolves.toBeDefined();
  });

  it("writes Gmail thread labels", async () => {
    const fetch = queued(response({}));
    const google = connector(fetch);
    if (!google.updateMailThread) throw new Error("Mail writes are unavailable.");
    await expect(
      google.updateMailThread(fresh, "thread/1", {
        addMailboxIds: ["STARRED"],
        removeMailboxIds: ["UNREAD"],
      }),
    ).resolves.toEqual(fresh);
    expect(String(fetch.mock.calls[0]?.[0])).toContain("thread%2F1/modify");
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      addLabelIds: ["STARRED"],
      removeLabelIds: ["UNREAD"],
    });
  });
});

describe("Mail attachment retrieval", () => {
  const attachment = {
    id: "a/1",
    providerAttachmentId: "a/1",
    providerPartId: "1",
    filename: "notes.txt",
    contentType: "text/plain",
    size: 5,
  };
  it("downloads Gmail bytes with encoded provider IDs", async () => {
    const fetch = queued(response({ data: Buffer.from("hello").toString("base64url"), size: 5 }));
    const result = await connector(fetch).downloadMailAttachment?.(fresh, "message/1", attachment);
    expect(Buffer.from(result!.value).toString()).toBe("hello");
    expect(String(fetch.mock.calls[0]?.[0])).toContain("message%2F1/attachments/a%2F1");
  });
  it("downloads older metadata that stores the provider ID only as id", async () => {
    const fetch = queued(response({ data: "aGVsbG8" }));
    const result = await connector(fetch).downloadMailAttachment?.(fresh, "message", {
      id: "old-id",
      filename: "notes.txt",
      contentType: "text/plain",
      size: 5,
    });
    expect(Buffer.from(result?.value ?? []).toString()).toBe("hello");
    expect(String(fetch.mock.calls[0]?.[0])).toContain("/attachments/old-id");
  });
  it("reads inline MIME attachments without a separate attachment ID", async () => {
    const fetch = queued(
      response({ payload: { partId: "0", parts: [{ partId: "1", body: { data: "aGVsbG8" } }] } }),
    );
    const result = await connector(fetch).downloadMailAttachment?.(fresh, "message", {
      ...attachment,
      providerAttachmentId: null,
    });
    expect(Buffer.from(result!.value).toString()).toBe("hello");
  });
  it.each(["", undefined])(
    "retrieves root inline attachment %s using its projected locator",
    async (partId) => {
      const result = await connector(
        queued(response({ payload: { partId, body: { data: "aGVsbG8" } } })),
      ).downloadMailAttachment?.(fresh, "message", {
        ...attachment,
        id: "part:root",
        providerAttachmentId: null,
        providerPartId: "root",
      });
      expect(Buffer.from(result?.value ?? []).toString()).toBe("hello");
    },
  );
  it("classifies missing inline locators and missing MIME parts", async () => {
    for (const providerPartId of [null, "absent"]) {
      await expect(
        connector(queued(response({ payload: {} }))).downloadMailAttachment?.(fresh, "message", {
          ...attachment,
          providerAttachmentId: null,
          providerPartId,
        }),
      ).rejects.toMatchObject({ category: "not_found", status: 404 });
    }
    await expect(
      connector(queued(new Response("bad json"))).downloadMailAttachment?.(
        fresh,
        "message",
        attachment,
      ),
    ).rejects.toMatchObject({ category: "invalid_response", status: 502 });
  });
  it("uses legacy inline part locators and skips malformed MIME children", async () => {
    const result = await connector(
      queued(
        response({ payload: { parts: [null, 2, { partId: "1", body: { data: "aGVsbG8" } }] } }),
      ),
    ).downloadMailAttachment?.(fresh, "message", {
      ...attachment,
      id: "part:1",
      providerAttachmentId: null,
      providerPartId: null,
    });
    expect(Buffer.from(result?.value ?? []).toString()).toBe("hello");
  });
  it("rejects empty transport and decoded payloads beyond the byte limit", async () => {
    for (const payload of [
      new Response(null),
      response({ data: Buffer.alloc(10 * 1024 * 1024 + 1).toString("base64url") }),
    ]) {
      await expect(
        connector(queued(payload)).downloadMailAttachment?.(fresh, "message", attachment),
      ).rejects.toMatchObject({ category: "invalid_response" });
    }
  });
  it("rejects missing, malformed, and oversized bodies", async () => {
    for (const body of [
      null,
      {},
      { data: "a" },
      { data: "not base64!" },
      { data: "a".repeat(15 * 1024 * 1024) },
    ]) {
      await expect(
        connector(queued(response(body))).downloadMailAttachment?.(fresh, "message", attachment),
      ).rejects.toMatchObject({ category: "invalid_response", status: 502 });
    }
    await expect(
      connector(queued(response({}, 404))).downloadMailAttachment?.(fresh, "message", attachment),
    ).rejects.toThrow();
  });
});

describe("Gmail resumable quota batches", () => {
  it.each(
    [
      "nohmi:gmail-sync:v2:abc",
      "nohmi:gmail-sync:v1:!",
      `nohmi:gmail-sync:v1:${"a".repeat(96_001)}`,
      `nohmi:gmail-sync:v1:${Buffer.from("not-json").toString("base64url")}`,
      ...[
        { version: 2 },
        { remainingThreadIds: Array.from({ length: 101 }, (_, index) => `thread-${index}`) },
        { remainingThreadIds: ["duplicate", "duplicate"] },
        { remainingThreadIds: ["x".repeat(257)] },
        { notBefore: "invalid-date" },
        { extra: "unrecognized" },
      ].map(
        (override) =>
          `nohmi:gmail-sync:v1:${Buffer.from(JSON.stringify({ version: 1, historyId: "fence", remainingThreadIds: [], reset: false, notBefore: now.toISOString(), ...override })).toString("base64url")}`,
      ),
    ].map((token, index) => [`case-${index + 1}`, token] as const),
  )("rejects invalid bounded continuation %s before contacting Google", async (_case, token) => {
    const fetch = vi.fn();
    await expect(connector(fetch).syncMail?.(fresh, token)).rejects.toMatchObject({
      code: "google_mail_cursor_invalid",
      category: "invalid_response",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("resumes an incremental burst and removes only definitively missing threads", async () => {
    let clock = now;
    const fetched: string[] = [];
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      if (url.pathname.endsWith("/history"))
        return response({
          historyId: "burst-fence",
          history: [
            {
              id: "h1",
              messagesAdded: Array.from({ length: 100 }, (_, index) => ({
                message: { id: `m-${index}`, threadId: `thread-${index}` },
              })),
            },
          ],
        });
      const id = url.pathname.split("/").at(-1) ?? "";
      fetched.push(id);
      return id === "thread-37"
        ? response({}, 404)
        : response({
            id,
            messages: [{ id: `message-${id}`, payload: { mimeType: "text/plain" } }],
          });
    });
    const syncMail = connector(fetch, true, () => clock).syncMail;
    if (!syncMail) throw new Error("Missing Gmail connector");
    let token: string | null = "legacy-history";
    const deleted: string[] = [];
    for (let pass = 0; pass < 4; pass += 1) {
      const result = await syncMail(fresh, token);
      expect(result.value.threads.length + result.value.deletedThreadIds.length).toBe(25);
      expect(result.value.reset).toBe(false);
      token = result.value.nextSyncToken;
      deleted.push(...result.value.deletedThreadIds);
      clock = new Date(clock.getTime() + 65_000);
    }
    expect(fetched).toHaveLength(100);
    expect(new Set(fetched).size).toBe(100);
    expect(deleted).toEqual(["thread-37"]);
    expect(gmailCursor(token)).toMatchObject({ historyId: "burst-fence", remainingThreadIds: [] });
    expect(fetch.mock.calls.filter(([input]) => String(input).includes("/history?"))).toHaveLength(
      1,
    );
  });

  it("replays the same uncommitted batch after a transient failure without skipping any IDs", async () => {
    const ids = Array.from({ length: 30 }, (_, index) => `thread-${index}`);
    const token = `nohmi:gmail-sync:v1:${Buffer.from(JSON.stringify({ version: 1, historyId: "original-fence", remainingThreadIds: ids, reset: true, notBefore: now.toISOString() })).toString("base64url")}`;
    let failure = true;
    const fetched: string[] = [];
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return response({ labels: [] });
      const id = url.pathname.split("/").at(-1) ?? "";
      fetched.push(id);
      if (id === "thread-10" && failure) return response({}, 503);
      return response({
        id,
        messages: [{ id: `message-${id}`, payload: { mimeType: "text/plain" } }],
      });
    });
    const syncMail = connector(fetch).syncMail;
    if (!syncMail) throw new Error("Missing Gmail connector");
    await expect(syncMail(fresh, token)).rejects.toMatchObject({ disposition: "retry" });
    failure = false;
    const result = await syncMail(fresh, token);
    expect(result.value.threads.map(({ remoteThreadId }) => remoteThreadId)).toEqual(
      ids.slice(0, 25),
    );
    expect(gmailCursor(result.value.nextSyncToken)).toMatchObject({
      historyId: "original-fence",
      remainingThreadIds: ids.slice(25),
    });
    expect(fetched.filter((id) => id === "thread-0")).toHaveLength(2);
  });
});

describe("Gmail look through Mail", () => {
  const body = (text: string) => Buffer.from(text).toString("base64url");
  const metadata = (id: string, from: string, subject: string) => ({
    id,
    threadId: `t-${id}`,
    internalDate: String(Date.parse("2026-07-01T12:00:00.000Z")),
    payload: {
      headers: [
        { name: "From", value: from },
        { name: "Subject", value: subject },
      ],
    },
  });
  const full = (id: string, text: string) => ({
    id,
    threadId: `t-${id}`,
    internalDate: String(Date.parse("2026-07-01T12:00:00.000Z")),
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: "Chase <alerts@chase.com>" },
        {
          name: "Authentication-Results",
          value: "mx.google.com; dmarc=pass header.from=chase.com",
        },
      ],
      body: { data: body(text) },
      parts: [],
    },
  });
  /** Answers by URL, since a page reads several messages at once. */
  function routed(routes: Record<string, () => Response>) {
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const key =
        url.pathname === "/token"
          ? "token"
          : url.pathname.endsWith("/messages")
            ? `list:${url.searchParams.get("pageToken") ?? ""}`
            : `${url.pathname.split("/").at(-1)}:${url.searchParams.get("format")}`;
      const route = routes[key];
      if (!route) throw new Error(`Unexpected request ${key}`);
      return route();
    });
  }

  it("reads senders and subjects first and opens a body only for a sender it accepts", async () => {
    const fetch = routed({
      "list:page-2": () =>
        response({
          messages: [
            { id: "m1", threadId: "t-m1" },
            { id: "m2", threadId: "t-m2" },
            { id: "m3", threadId: "t-m3" },
          ],
          nextPageToken: "page-3",
          resultSizeEstimate: 1_200,
        }),
      "m1:metadata": () =>
        response(metadata("m1", "Chase <alerts@chase.com>", "Your statement is ready")),
      "m2:metadata": () => response(metadata("m2", "friend@example.com", "Statement of intent")),
      "m3:metadata": () => response({ error: { code: 404 } }, 404),
      "m1:full": () => response(full("m1", "Card ending in 4821")),
    });
    const open = vi.fn((header: { from: string }) => header.from.includes("@chase.com"));
    const result = await connector(fetch).scanMailPage?.(fresh, {
      gmailQuery: "newer_than:1y statement",
      pageToken: "page-2",
      pageSize: 3,
      maxBodies: 10,
      open,
    });
    const listed = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(listed.searchParams.get("q")).toBe("newer_than:1y statement");
    expect(listed.searchParams.get("maxResults")).toBe("3");
    const metadataUrl = new URL(
      String(fetch.mock.calls.find(([url]) => String(url).includes("m1?format=metadata"))?.[0]),
    );
    expect(metadataUrl.searchParams.getAll("metadataHeaders")).toEqual([
      "From",
      "Subject",
      "Date",
      "Authentication-Results",
    ]);
    // The stranger's body is never requested; only metadata was read for it.
    const requested = fetch.mock.calls.map(([url]) => String(url));
    expect(requested.filter((url) => url.includes("format=full"))).toEqual([
      expect.stringContaining("/messages/m1?format=full"),
    ]);
    expect(open).toHaveBeenCalledTimes(2);
    expect(result?.value).toEqual({
      examined: 3,
      total: 1_200,
      cursor: "page-3",
      opened: [
        {
          remoteMessageId: "m1",
          remoteThreadId: "t-m1",
          from: "Chase <alerts@chase.com>",
          subject: "Your statement is ready",
          receivedAt: "2026-07-01T12:00:00.000Z",
          text: "Card ending in 4821",
          authenticationResults: ["mx.google.com; dmarc=pass header.from=chase.com"],
        },
      ],
    });
  });

  it("stops at the body budget, ends without a page token and refreshes once per batch", async () => {
    const fetch = routed({
      token: () => response({ access_token: "renewed", expires_in: 3_600 }),
      "list:": () =>
        response({
          messages: [
            { id: "a", threadId: "t-a" },
            { id: "b", threadId: "t-b" },
          ],
        }),
      "a:metadata": () => response(metadata("a", "alerts@chase.com", "Statement")),
      "b:metadata": () => response(metadata("b", "alerts@chase.com", "Statement")),
      "a:full": () => response({ error: { code: 404 } }, 404),
    });
    const persisted: GoogleCredentials[] = [];
    const result = await connector(fetch).scanMailPage?.(
      expired,
      { gmailQuery: "q", pageToken: null, pageSize: 500, maxBodies: 1, open: () => true },
      {
        persistGoogleCredentials: async (value) => {
          persisted.push(value);
          return value;
        },
      },
    );
    const listed = fetch.mock.calls.find(([url]) =>
      String(url).endsWith("/messages?q=q&maxResults=100"),
    );
    expect(listed).toBeDefined();
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("/token"))).toHaveLength(1);
    expect(persisted).toEqual([expect.objectContaining({ accessToken: "renewed" })]);
    expect(result?.credentials.accessToken).toBe("renewed");
    expect(result?.value).toEqual({ examined: 2, total: null, cursor: null, opened: [] });
  });

  it("reports a provider failure instead of a partial page", async () => {
    const fetch = routed({ "list:": () => response({ error: { code: 429 } }, 429) });
    await expect(
      connector(fetch).scanMailPage?.(fresh, {
        gmailQuery: "q",
        pageToken: null,
        pageSize: 10,
        maxBodies: 10,
        open: () => true,
      }),
    ).rejects.toBeInstanceOf(ConnectorError);
  });
});
