import { createGoogleConnector, projectGmailAttachments } from "./google.js";
import type { GoogleCredentials } from "./types.js";

const now = new Date("2026-07-13T12:00:00.000Z");
const fresh: GoogleCredentials = {
  accessToken: "access",
  expiresAt: "2026-07-13T14:00:00.000Z",
  refreshToken: "refresh",
  scope: "calendar",
  tokenType: "Bearer",
};

function connector(fetch: typeof globalThis.fetch) {
  return createGoogleConnector({
    clientId: "client",
    clientSecret: "secret",
    redirectUri: "https://api.example.com/callback",
    fetch,
    now: () => now,
  });
}

function capture(reply: unknown) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json(reply));
}

const baseInput = {
  allDay: false,
  calendarId: "11111111-1111-4111-8111-111111111111",
  endsAt: "2026-07-13T14:00:00.000Z",
  location: null,
  startsAt: "2026-07-13T13:00:00.000Z",
  timezone: "UTC",
  title: "Sync",
};

describe("withdrawing Google access", () => {
  const answering = (body: unknown, status: number) =>
    vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
      Response.json(body, { status }),
    );

  it("revokes the refresh token, and counts access that is already gone", async () => {
    const fetch = answering({}, 200);
    await connector(fetch).revokeAccess?.(fresh);
    expect(String(fetch.mock.calls[0]?.[0])).toBe("https://oauth2.googleapis.com/revoke");
    expect(String(fetch.mock.calls[0]?.[1]?.body)).toBe("token=refresh");
    const gone = answering({ error: "invalid_token" }, 400);
    await connector(gone).revokeAccess?.({ ...fresh, refreshToken: "" });
    expect(String(gone.mock.calls[0]?.[1]?.body)).toBe("token=access");
  });

  it("reports any other refusal, so it is tried again", async () => {
    await expect(
      connector(answering({ error: "invalid_request" }, 400)).revokeAccess?.(fresh),
    ).rejects.toMatchObject({ code: "google_revoke_rejected" });
    await expect(connector(answering({}, 503)).revokeAccess?.(fresh)).rejects.toMatchObject({
      code: "google_temporary_failure",
    });
  });
});

describe("Google Calendar conference links", () => {
  const providerEvent = (description: string | undefined) => ({
    id: "event-1",
    start: { dateTime: "2026-07-13T13:00:00.000Z" },
    end: { dateTime: "2026-07-13T14:00:00.000Z" },
    status: "confirmed",
    ...(description ? { description } : {}),
  });

  it("adds a supplied link after the notes and reports it as already established", async () => {
    const description = "Agenda\n\nhttps://zoom.us/j/123456789";
    const fetch = capture(providerEvent(description));
    const created = await connector(fetch).createEvent(fresh, "primary", {
      ...baseInput,
      conferenceUrl: "https://zoom.us/j/123456789",
      notes: "Agenda",
    });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      description,
    });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).not.toHaveProperty("conferenceData");
    expect(created.value).toMatchObject({
      conferenceStatus: "success",
      conferenceUrl: "https://zoom.us/j/123456789",
      notes: description,
    });
  });

  it("keeps notes that already contain the supplied link", async () => {
    const notes = "Join at https://zoom.us/j/123456789";
    const fetch = capture(providerEvent(notes));
    await connector(fetch).createEvent(fresh, "primary", {
      ...baseInput,
      conferenceUrl: "https://zoom.us/j/123456789",
      notes,
    });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)).description).toBe(notes);
  });

  it("reports no conference for an event without a link", async () => {
    const fetch = capture(providerEvent(undefined));
    const created = await connector(fetch).createEvent(fresh, "primary", {
      ...baseInput,
      notes: null,
    });
    expect(created.value).toMatchObject({ conferenceStatus: null, conferenceUrl: null });
  });
});

describe("Gmail attachment projection fallbacks", () => {
  it("defaults an untyped named part to a generic binary of unknown size", () => {
    expect(
      projectGmailAttachments({
        body: {},
        filename: "",
        headers: [],
        mimeType: "multipart/mixed",
        parts: [
          {
            body: { attachmentId: "att-1" },
            filename: "statement",
            headers: [],
            mimeType: "",
            partId: "1",
            parts: [],
          },
        ],
      }),
    ).toEqual([
      {
        contentType: "application/octet-stream",
        filename: "statement",
        id: "att-1",
        providerAttachmentId: "att-1",
        providerPartId: "1",
        size: 0,
      },
    ]);
  });
});

describe("Gmail look through Mail sparse metadata", () => {
  it("reads a message without sender, subject or date as empty identity at the epoch", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/messages"))
        return Response.json({ messages: [{ id: "m1", threadId: "t-m1" }] });
      return Response.json({ id: "m1", threadId: "t-m1" });
    });
    const open = vi.fn(() => false);
    const result = await connector(fetch).scanMailPage?.(fresh, {
      gmailQuery: "q",
      pageToken: null,
      pageSize: 1,
      maxBodies: 1,
      open,
    });
    expect(open).toHaveBeenCalledWith({
      authenticationResults: [],
      from: "",
      receivedAt: "1970-01-01T00:00:00.000Z",
      remoteMessageId: "m1",
      remoteThreadId: "t-m1",
      subject: "",
    });
    expect(result?.value).toMatchObject({ examined: 1, opened: [] });
  });
});

describe("Gmail watch expiration", () => {
  it("rejects an expiration beyond the representable millisecond range", async () => {
    const fetch = capture({ expiration: "9007199254740993", historyId: "gmail-history" });
    const google = connector(fetch);
    await expect(
      google.watchGmail?.(fresh, "projects/personal-os/topics/gmail-notifications"),
    ).rejects.toMatchObject({ code: "google_watch_expiration_invalid" });
  });
});

describe("Gmail look through Mail untyped bodies", () => {
  it("reads an inline body part that declares no MIME type as text", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/messages"))
        return Response.json({ messages: [{ id: "m1", threadId: "t-m1" }] });
      if (url.searchParams.get("format") === "metadata")
        return Response.json({
          id: "m1",
          threadId: "t-m1",
          payload: { headers: [{ name: "From", value: "alerts@bank.com" }] },
        });
      return Response.json({
        id: "m1",
        threadId: "t-m1",
        payload: { body: { data: Buffer.from("Balance due").toString("base64url") } },
      });
    });
    const result = await connector(fetch).scanMailPage?.(fresh, {
      gmailQuery: "q",
      pageToken: null,
      pageSize: 1,
      maxBodies: 1,
      open: () => true,
    });
    expect(result?.value.opened).toEqual([
      expect.objectContaining({ from: "alerts@bank.com", text: "Balance due" }),
    ]);
  });
});
