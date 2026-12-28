import { createServer } from "node:net";
import { ConnectorError } from "./failures.js";
import {
  caldavTimezoneId,
  createICloudConnector,
  createICloudSmtpTransport,
  imapTraversal,
  mailboxFingerprint,
  parseMailboxCursor,
} from "./icloud.js";
import {
  calendarAttachmentProjectionOverflow,
  MAX_MAIL_CALENDAR_PARTS_PER_MESSAGE,
  MAX_MAIL_SOURCE_BYTES,
} from "./mail-attachments.js";

const credentials = {
  appSpecificPassword: "xxxx-xxxx-xxxx-xxxx",
  email: "test@icloud.com",
};
const calendarId = "https://caldav.icloud.com/calendars/test/home/";
const timedIcs = `BEGIN:VCALENDAR\r
VERSION:2.0\r
BEGIN:VEVENT\r
UID:event-1\r
DTSTART:20260715T130000Z\r
DTEND:20260715T140000Z\r
SUMMARY:Focus\r
DESCRIPTION:Notes\r
LOCATION:Desk\r
STATUS:TENTATIVE\r
RRULE:FREQ=DAILY\r
END:VEVENT\r
END:VCALENDAR\r
`;
const allDayIcs = `BEGIN:VCALENDAR\r
VERSION:2.0\r
BEGIN:VEVENT\r
UID:event-2\r
DTSTART;VALUE=DATE:20260716\r
DTEND;VALUE=DATE:20260717\r
STATUS:CANCELLED\r
END:VEVENT\r
END:VCALENDAR\r
`;

function response(status = 200, etag?: string): Response {
  return new Response(null, { ...(etag ? { headers: { etag } } : {}), status });
}

function davClient(overrides: Record<string, unknown> = {}) {
  const calendar = {
    calendarColor: "#123456",
    ctag: "ctag-1",
    displayName: "Calendar",
    timezone: "America/New_York",
    url: calendarId,
  };
  return {
    createCalendarObject: vi.fn(async () => response(201, "etag-new")),
    deleteCalendarObject: vi.fn(async () => response(204)),
    fetchCalendarObjects: vi.fn(async ({ objectUrls }: { objectUrls?: string[] }) =>
      objectUrls
        ? [{ data: timedIcs, etag: "etag-1", url: objectUrls[0] }]
        : [
            { data: timedIcs, etag: "etag-1", url: `${calendarId}event-1.ics` },
            { data: allDayIcs, url: `${calendarId}event-2.ics` },
            { data: "BEGIN:VCALENDAR\r\nEND:VCALENDAR", url: `${calendarId}empty.ics` },
            { url: `${calendarId}missing.ics` },
          ],
    ),
    fetchCalendars: vi.fn(async () => [
      calendar,
      { displayName: { value: "not projected" }, url: "https://example.com/other/" },
    ]),
    supportedReportSet: vi.fn(async () => []),
    syncCollection: vi.fn(async () => []),
    updateCalendarObject: vi.fn(async () => response(200, "etag-updated")),
    ...overrides,
  };
}

function connector(client = davClient(), imap?: Record<string, unknown>) {
  const createDavClient = vi.fn(async () => client as never);
  return {
    client,
    createDavClient,
    value: createICloudConnector({
      createDavClient,
      ...(imap ? { createImapClient: vi.fn(() => imap as never) } : {}),
    }),
  };
}

describe("iCloud connector", () => {
  it("reads the IANA zone from CalDAV calendar-timezone metadata", () => {
    const vtimezone = [
      "BEGIN:VCALENDAR",
      "BEGIN:VTIMEZONE",
      "TZID:Asia/Tokyo",
      "END:VTIMEZONE",
      "END:VCALENDAR",
    ].join("\r\n");
    expect(caldavTimezoneId(vtimezone)).toBe("Asia/Tokyo");
    expect(caldavTimezoneId("Europe/Paris")).toBe("Europe/Paris");
    expect(caldavTimezoneId("")).toBeUndefined();
    expect(caldavTimezoneId(undefined)).toBeUndefined();
    expect(caldavTimezoneId("TZID:Not/AZone")).toBeUndefined();
  });

  it("submits a plain-text message once and closes the SMTP transport", async () => {
    const close = vi.fn();
    const sendMail = vi.fn(async () => ({ accepted: ["person@example.com"] }));
    const value = createICloudConnector({
      createSmtpTransport: vi.fn(() => ({ close, sendMail })),
    } as never);
    if (!value.sendMail) throw new Error("iCloud Mail delivery capability is missing.");

    await expect(
      value.sendMail(credentials, {
        body: "Prepared response",
        cc: [{ address: "copy@example.com", name: null }],
        from: credentials.email,
        inReplyTo: "<prior@example.com>",
        references: ["<root@example.com>", "<prior@example.com>"],
        subject: "Follow up",
        to: [{ address: "person@example.com", name: "Person" }],
      }),
    ).resolves.toBeUndefined();

    expect(sendMail).toHaveBeenCalledWith({
      disableFileAccess: true,
      disableUrlAccess: true,
      cc: [{ address: "copy@example.com" }],
      from: credentials.email,
      inReplyTo: "<prior@example.com>",
      references: ["<root@example.com>", "<prior@example.com>"],
      subject: "Follow up",
      text: "Prepared response",
      to: [{ address: "person@example.com", name: "Person" }],
    });
    expect(close).toHaveBeenCalledOnce();
  });

  it.each([
    // A revoked app password, or a recipient the server will not take.
    ["EAUTH", "MailSendPreAcceptanceError"],
    ["EENVELOPE", "MailSendPreAcceptanceError"],
    // The connection can drop after the server took the message.
    ["ECONNECTION", "ConnectorError"],
    ["ETIMEDOUT", "ConnectorError"],
  ])("reports an SMTP send that failed with %s as %s", async (code, name) => {
    const close = vi.fn();
    const sendMail = vi.fn(async () => {
      throw Object.assign(new Error("SMTP send failed"), { code });
    });
    const value = createICloudConnector({
      createSmtpTransport: vi.fn(() => ({ close, sendMail })),
    } as never);
    if (!value.sendMail) throw new Error("iCloud Mail delivery capability is missing.");
    await expect(
      value.sendMail(credentials, {
        body: "Prepared response",
        cc: [],
        from: credentials.email,
        subject: "Follow up",
        to: [{ address: "person@example.com", name: null }],
      }),
    ).rejects.toMatchObject({ name });
    expect(close).toHaveBeenCalledOnce();
  });

  it("never authenticates when a controlled SMTP peer cannot negotiate STARTTLS", async () => {
    const commands: string[] = [];
    const server = createServer((socket) => {
      socket.setEncoding("utf8");
      socket.write("220 localhost ESMTP\r\n");
      let pending = "";
      socket.on("data", (chunk: string) => {
        pending += chunk;
        const lines = pending.split("\r\n");
        pending = lines.pop() ?? "";
        for (const line of lines) {
          commands.push(line);
          if (/^EHLO /u.test(line)) socket.write("250-localhost\r\n250 AUTH PLAIN\r\n");
          else if (line === "STARTTLS") socket.write("454 TLS unavailable\r\n");
          else socket.write("250 OK\r\n");
        }
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("SMTP peer did not bind.");
    const value = createICloudConnector({
      createSmtpTransport: (smtpCredentials) =>
        createICloudSmtpTransport(smtpCredentials, {
          host: "127.0.0.1",
          port: address.port,
        }),
    });
    if (!value.sendMail) throw new Error("iCloud Mail delivery capability is missing.");

    try {
      await expect(
        value.sendMail(credentials, {
          body: "Prepared response",
          cc: [],
          from: credentials.email,
          subject: "Follow up",
          to: [{ address: "person@example.com", name: null }],
        }),
      ).rejects.toBeDefined();
      expect(commands).toContain("STARTTLS");
      expect(commands.some((command) => /^AUTH /u.test(command))).toBe(false);
      expect(commands.join("\n")).not.toContain(credentials.appSpecificPassword);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("uses a bounded abortable IMAP IDLE session only as a change signal", async () => {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    let finishIdle: (() => void) | undefined;
    const idle = new Promise<void>((resolveIdle) => {
      finishIdle = resolveIdle;
    });
    const imap = {
      close: vi.fn(() => finishIdle?.()),
      connect: vi.fn(async () => undefined),
      idle: vi.fn(async () => idle),
      logout: vi.fn(async () => undefined),
      mailboxOpen: vi.fn(async () => ({ path: "INBOX" })),
      on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        const registered = listeners.get(event) ?? new Set();
        registered.add(listener);
        listeners.set(event, registered);
        return imap;
      }),
      removeListener: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.get(event)?.delete(listener);
        return imap;
      }),
    };
    const { value } = connector(davClient(), imap);
    if (!value.listenForMailChanges) throw new Error("iCloud IDLE capability is missing.");
    const controller = new AbortController();
    const onChange = vi.fn(async () => undefined);
    const listening = value.listenForMailChanges(credentials, onChange, {
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(imap.idle).toHaveBeenCalledOnce());
    listeners.get("exists")?.forEach((listener) => {
      listener({ count: 2 });
    });
    listeners.get("expunge")?.forEach((listener) => {
      listener({ seq: 1 });
    });
    listeners.get("flags")?.forEach((listener) => {
      listener({ seq: 1 });
    });
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(3));
    controller.abort();
    await expect(listening).resolves.toBeUndefined();
    expect(imap.mailboxOpen).toHaveBeenCalledWith("INBOX");
    expect(imap.close).toHaveBeenCalledOnce();
    expect(imap.removeListener).toHaveBeenCalledTimes(5);
  });

  it("preserves CalDAV attendee participation and organizer identity", async () => {
    const data = timedIcs.replace(
      "STATUS:TENTATIVE",
      [
        "STATUS:CONFIRMED",
        "ORGANIZER:mailto:host@example.com",
        "ATTENDEE;CN=Cooper;PARTSTAT=DECLINED:mailto:cooper@example.com",
        "ATTENDEE;PARTSTAT=ACCEPTED:mailto:host@example.com",
        "ATTENDEE;PARTSTAT=TENTATIVE:mailto:maybe@example.com",
        "ATTENDEE:mailto:new@example.com",
        "ATTENDEE:urn:uuid:unknown",
      ].join("\r\n"),
    );
    const { value } = connector(
      davClient({
        fetchCalendarObjects: vi.fn(async () => [
          { data, etag: "attendees", url: `${calendarId}attendees.ics` },
        ]),
      }),
    );
    const result = await value.syncCalendar(credentials, calendarId, null);
    expect(result.changes[0]).toMatchObject({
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
  it("extracts supported conference links from CalDAV event descriptions", async () => {
    const meetingIcs = timedIcs.replace(
      "DESCRIPTION:Notes",
      "DESCRIPTION:Join https://zoom.us/j/12345",
    );
    const { value } = connector(
      davClient({
        fetchCalendarObjects: vi.fn(async () => [
          { data: meetingIcs, etag: "etag-1", url: `${calendarId}event-1.ics` },
        ]),
      }),
    );

    await expect(value.syncCalendar(credentials, calendarId, null)).resolves.toMatchObject({
      changes: [
        {
          event: { conferenceUrl: "https://zoom.us/j/12345" },
          kind: "upsert",
        },
      ],
    });
  });

  it("lists calendars and creates, syncs, updates, and deletes CalDAV events", async () => {
    const { client, value } = connector();
    await expect(value.listCalendars(credentials)).resolves.toEqual([
      {
        accessRole: "owner",
        color: "#123456",
        id: calendarId,
        name: "Calendar",
        primary: true,
        selected: true,
        timezone: "America/New_York",
        writable: true,
      },
      {
        accessRole: "owner",
        color: null,
        id: "https://example.com/other/",
        name: "iCloud Calendar",
        primary: false,
        selected: true,
        timezone: "UTC",
        writable: true,
      },
    ]);
    const created = await value.createEvent(credentials, calendarId, {
      allDay: false,
      calendarId: "11111111-1111-4111-8111-111111111111",
      endsAt: "2026-07-15T14:00:00.000Z",
      location: "Desk",
      notes: "Notes",
      startsAt: "2026-07-15T13:00:00.000Z",
      timezone: "UTC",
      title: "Focus",
    });
    expect(created).toMatchObject({
      allDay: false,
      etag: "etag-new",
      location: "Desk",
      notes: "Notes",
      status: "confirmed",
      title: "Focus",
    });
    expect(created.remoteEventId).toMatch(/\.ics$/);
    expect(client.createCalendarObject).toHaveBeenCalledWith(
      expect.objectContaining({
        iCalString: expect.stringContaining("PRODID:-//nohmi//EN"),
      }),
    );

    const sync = await value.syncCalendar(credentials, calendarId, null);
    expect(sync).toMatchObject({ nextSyncToken: "ctag-1", reset: true });
    expect(sync.changes).toHaveLength(2);
    expect(sync.changes[0]).toMatchObject({
      event: { recurrence: ["RRULE:FREQ=DAILY"], status: "tentative", title: "Focus" },
      kind: "upsert",
    });
    expect(sync.changes[1]).toMatchObject({
      event: {
        allDay: true,
        status: "cancelled",
        title: "Untitled event",
        startsAt: new Date("2026-07-16T00:00:00Z"),
        endsAt: new Date("2026-07-17T00:00:00Z"),
      },
    });

    const updated = await value.updateEvent(
      credentials,
      calendarId,
      `${calendarId}event-1.ics`,
      "etag-1",
      { allDay: true, location: null, notes: null, title: "Changed" },
    );
    expect(updated).toMatchObject({
      etag: "etag-updated",
      location: null,
      notes: null,
      title: "Changed",
    });
    await expect(
      value.deleteEvent(credentials, `${calendarId}event-1.ics`, "etag-1"),
    ).resolves.toBeUndefined();
    expect(client.createCalendarObject).toHaveBeenCalledOnce();
    expect(client.updateCalendarObject).toHaveBeenCalledOnce();
    expect(client.deleteCalendarObject).toHaveBeenCalledOnce();
  });

  it("uses WebDAV collection tokens for incremental iCloud Calendar changes", async () => {
    const supportedReportSet = vi.fn(async () => ["syncCollection"]);
    const syncCollection = vi.fn(async () => [
      {
        href: `${calendarId}event-1.ics`,
        ok: true,
        props: { getetag: "etag-2" },
        raw: { multistatus: { syncToken: "opaque-sync-2" } },
        status: 200,
        statusText: "OK",
      },
      {
        href: `${calendarId}event-2.ics`,
        ok: false,
        status: 404,
        statusText: "Not Found",
      },
    ]);
    const client = davClient({ supportedReportSet, syncCollection });
    const { value } = connector(client);

    await expect(
      value.syncCalendar(credentials, calendarId, "opaque-sync-1"),
    ).resolves.toMatchObject({
      changes: [
        { event: { remoteEventId: `${calendarId}event-1.ics` }, kind: "upsert" },
        { kind: "delete", remoteEventId: `${calendarId}event-2.ics` },
      ],
      nextSyncToken: "opaque-sync-2",
      reset: false,
    });
    expect(syncCollection).toHaveBeenCalledWith(
      expect.objectContaining({ syncLevel: 1, syncToken: "opaque-sync-1", url: calendarId }),
    );
    expect(client.fetchCalendarObjects).toHaveBeenCalledWith(
      expect.objectContaining({ objectUrls: [`${calendarId}event-1.ics`] }),
    );
  });

  it("starts an advertised WebDAV collection sync without inventing a provider token", async () => {
    const syncCollection = vi.fn(async () => [
      {
        href: `${calendarId}event-1.ics`,
        ok: true,
        raw: { multistatus: { syncToken: "opaque-initial-token" } },
        status: 200,
        statusText: "OK",
      },
    ]);
    const client = davClient({
      supportedReportSet: vi.fn(async () => ["sync-collection"]),
      syncCollection,
    });

    await expect(
      connector(client).value.syncCalendar(credentials, calendarId, null),
    ).resolves.toMatchObject({
      nextSyncToken: "opaque-initial-token",
      reset: true,
    });
    expect(syncCollection).toHaveBeenCalledWith(
      expect.not.objectContaining({ syncToken: expect.anything() }),
    );
  });

  it("continues a truncated WebDAV collection report from the returned opaque token", async () => {
    const syncCollection = vi
      .fn()
      .mockResolvedValueOnce([
        {
          href: `${calendarId}event-1.ics`,
          ok: true,
          raw: { multistatus: { syncToken: "opaque-page-1" } },
          status: 200,
          statusText: "OK",
        },
        {
          href: calendarId,
          ok: false,
          raw: { multistatus: { syncToken: "opaque-page-1" } },
          status: 507,
          statusText: "Insufficient Storage",
        },
      ])
      .mockResolvedValueOnce([
        {
          href: `${calendarId}event-2.ics`,
          ok: false,
          raw: { multistatus: { syncToken: "opaque-page-2" } },
          status: 404,
          statusText: "Not Found",
        },
      ]);
    const client = davClient({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection,
    });

    await expect(
      connector(client).value.syncCalendar(credentials, calendarId, "opaque-start"),
    ).resolves.toMatchObject({
      changes: [
        { event: { remoteEventId: `${calendarId}event-1.ics` }, kind: "upsert" },
        { kind: "delete", remoteEventId: `${calendarId}event-2.ics` },
      ],
      nextSyncToken: "opaque-page-2",
      reset: false,
    });
    expect(syncCollection).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ syncToken: "opaque-page-1" }),
    );
  });

  it("restarts collection sync once when Apple invalidates its opaque token", async () => {
    const syncCollection = vi
      .fn()
      .mockResolvedValueOnce([{ ok: false, status: 409, statusText: "Conflict" }])
      .mockResolvedValueOnce([
        {
          href: `${calendarId}event-1.ics`,
          ok: true,
          raw: { multistatus: { syncToken: "opaque-recovered-token" } },
          status: 200,
          statusText: "OK",
        },
      ]);
    const client = davClient({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection,
    });
    const { value } = connector(client);

    await expect(
      value.syncCalendar(credentials, calendarId, "expired-token"),
    ).resolves.toMatchObject({
      nextSyncToken: "opaque-recovered-token",
      reset: true,
    });
    expect(syncCollection).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ syncToken: "expired-token" }),
    );
    expect(syncCollection).toHaveBeenNthCalledWith(
      2,
      expect.not.objectContaining({ syncToken: expect.anything() }),
    );
  });

  it("fails closed or reconciles fully for malformed and incomplete collection reports", async () => {
    const report = (
      overrides: Record<string, unknown> = {},
      token: string | null = "opaque-next",
    ) => ({
      href: `${calendarId}event-1.ics`,
      ok: true,
      ...(token ? { raw: { multistatus: { syncToken: token } } } : {}),
      status: 200,
      statusText: "OK",
      ...overrides,
    });
    const expectFullReconciliation = async (client: ReturnType<typeof davClient>) => {
      await expect(
        connector(client).value.syncCalendar(credentials, calendarId, "opaque-current"),
      ).resolves.toMatchObject({ nextSyncToken: "ctag-1", reset: true });
      expect(client.fetchCalendarObjects).toHaveBeenCalledWith(
        expect.not.objectContaining({ objectUrls: expect.anything() }),
      );
    };

    const rejected = davClient({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => [
        report({ ok: false, status: 500, statusText: "provider body" }),
      ]),
    });
    await expect(
      connector(rejected).value.syncCalendar(credentials, calendarId, "opaque-current"),
    ).rejects.toMatchObject({
      category: "temporary",
      code: "icloud_calendar_sync_rejected",
      disposition: "retry",
      message: "iCloud Calendar could not synchronize this calendar.",
    });

    const missingHref = davClient({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => [report({ href: undefined })]),
    });
    await expect(
      connector(missingHref).value.syncCalendar(credentials, calendarId, "opaque-current"),
    ).resolves.toEqual({ changes: [], nextSyncToken: "opaque-next", reset: false });

    await expectFullReconciliation(
      davClient({
        supportedReportSet: vi.fn(async () => ["syncCollection"]),
        syncCollection: vi.fn(async () => [report({ href: "https://attacker.example/event.ics" })]),
      }),
    );
    await expectFullReconciliation(
      davClient({
        supportedReportSet: vi.fn(async () => ["syncCollection"]),
        syncCollection: vi.fn(async () => [report({}, null)]),
      }),
    );
    await expectFullReconciliation(
      davClient({
        supportedReportSet: vi.fn(async () => ["SYNC-COLLECTION"]),
        syncCollection: vi.fn(async () => [report({ ok: false, status: 507 }, "opaque-current")]),
      }),
    );

    const unexpectedObject = davClient({
      fetchCalendarObjects: vi.fn(async ({ objectUrls }: { objectUrls?: string[] }) =>
        objectUrls
          ? [{ data: timedIcs, url: "https://attacker.example/event.ics" }]
          : [{ data: timedIcs, url: `${calendarId}event-1.ics` }],
      ),
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => [report()]),
    });
    await expectFullReconciliation(unexpectedObject);

    const missingObject = davClient({
      fetchCalendarObjects: vi.fn(async ({ objectUrls }: { objectUrls?: string[] }) =>
        objectUrls ? [] : [{ data: timedIcs, url: `${calendarId}event-1.ics` }],
      ),
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => [report()]),
    });
    await expectFullReconciliation(missingObject);
  });

  it("bounds oversized and perpetually truncated collection reports", async () => {
    const oversized = Array.from({ length: 501 }, (_, index) => ({
      href: `${calendarId}event-${index}.ics`,
      ok: true,
      raw: { multistatus: { syncToken: "oversized-next" } },
      status: 200,
      statusText: "OK",
    }));
    const oversizedClient = davClient({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => oversized),
    });
    await expect(
      connector(oversizedClient).value.syncCalendar(credentials, calendarId, "opaque-current"),
    ).resolves.toMatchObject({ reset: true });

    let page = 0;
    const truncatedClient = davClient({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => {
        page += 1;
        return [
          {
            ok: false,
            raw: { multistatus: { syncToken: `page-${page}` } },
            status: 507,
            statusText: "Insufficient Storage",
          },
        ];
      }),
    });
    await expect(
      connector(truncatedClient).value.syncCalendar(credentials, calendarId, "opaque-current"),
    ).resolves.toMatchObject({ nextSyncToken: "ctag-1", reset: true });
    expect(truncatedClient.syncCollection).toHaveBeenCalledTimes(10);
  });

  it("preserves an explicit cancellation reason during collection sync", async () => {
    const controller = new AbortController();
    const reason = new Error("scheduled shutdown");
    const client = davClient({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => {
        controller.abort(reason);
        throw new Error("socket closed");
      }),
    });
    await expect(
      connector(client).value.syncCalendar(credentials, calendarId, "opaque-current", {
        signal: controller.signal,
      }),
    ).rejects.toBe(reason);
  });

  it("classifies WebDAV collection authorization failures without exposing provider details", async () => {
    const client = davClient({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => [
        { ok: false, status: 403, statusText: "provider secret response" },
      ]),
    });

    await expect(
      connector(client).value.syncCalendar(credentials, calendarId, "opaque-token"),
    ).rejects.toMatchObject({
      category: "rejected",
      code: "icloud_calendar_permission_denied",
      disposition: "operator",
      message: "iCloud denied access to this Calendar resource.",
    });

    const unavailable = davClient({
      supportedReportSet: vi.fn(async () => {
        throw Object.assign(new Error("socket timeout with provider response"), {
          code: "ETIMEDOUT",
        });
      }),
    });
    await expect(
      connector(unavailable).value.syncCalendar(credentials, calendarId, "opaque-token"),
    ).rejects.toMatchObject({
      category: "transport",
      code: "icloud_calendar_transport_failure",
      disposition: "retry",
      message: "iCloud Calendar is temporarily unavailable.",
    });
  });

  it("syncs IMAP mailboxes and both recent MIME body alternatives", async () => {
    const release = vi.fn();
    const raw = Buffer.from(
      [
        "Delivered-To: Example User <user@example.com>",
        "Authentication-Results: dkim-verifier.icloud.com;",
        " dkim=pass header.d=example.com",
        "Authentication-Results: dmarc.icloud.com; dmarc=pass header.from=example.com",
        "From: Ada <ada@example.com>",
        "To: Example User <user@example.com>",
        "Subject: Hello from iCloud",
        "Date: Wed, 15 Jul 2026 09:00:00 -0400",
        "Message-ID: <message-1@example.com>",
        'Content-Type: multipart/alternative; boundary="body"',
        "",
        "--body",
        "Content-Type: text/plain; charset=utf-8",
        "",
        "Hello Example User.\n\nThis is a test.",
        "--body",
        "Content-Type: text/html; charset=utf-8",
        "",
        "<h1>Hello Example User.</h1><p>This is a test.</p>",
        "--body--",
      ].join("\r\n"),
    );
    let selectedPath = "INBOX";
    const imap = {
      connect: vi.fn(async () => undefined),
      fetch: vi.fn(async function* () {
        yield {
          flags: new Set(["\\Flagged"]),
          internalDate: "2026-07-15T13:00:00.000Z",
          source: raw,
          threadId: "thread-1",
          uid: 2,
        };
        yield {
          flags: new Set(["\\Seen"]),
          internalDate: "2026-07-15T13:00:00.000Z",
          source: Buffer.from("Subject: No addresses\r\n\r\nBody"),
          uid: 3,
        };
      }),
      get mailbox() {
        return {
          exists: selectedPath === "INBOX" ? 2 : 0,
          path: selectedPath,
          uidValidity: 777n,
        };
      },
      getMailboxLock: vi.fn(async (path: string) => {
        selectedPath = path;
        return { release };
      }),
      list: vi.fn(async () => [
        {
          flags: new Set<string>(),
          name: "Inbox",
          path: "INBOX",
          status: { messages: 2, uidValidity: 777n, unseen: 2 },
        },
        {
          flags: new Set<string>(),
          name: "Sent",
          path: "Sent Messages",
          specialUse: "\\Sent",
          status: { messages: 0 },
        },
        { flags: new Set<string>(), name: "Drafts", path: "Drafts", status: { messages: 0 } },
        {
          flags: new Set<string>(),
          name: "Deleted",
          path: "Deleted Messages",
          status: { messages: 0 },
        },
        { flags: new Set<string>(), name: "Junk", path: "Junk", status: { messages: 0 } },
        { flags: new Set<string>(), name: "Archive", path: "Archive", status: { messages: 0 } },
        { flags: new Set<string>(), name: "Projects", path: "Projects", status: { messages: 0 } },
        {
          flags: new Set(["\\Noselect"]),
          name: "Container",
          path: "Container",
          status: { messages: 0 },
        },
      ]),
      logout: vi.fn(async () => undefined),
    };
    const { value } = connector(davClient(), imap);
    const result = await value.syncMail(credentials, null);
    expect(result.mailboxes.map((mailbox) => mailbox.role)).toEqual([
      "inbox",
      "sent",
      "drafts",
      "trash",
      "spam",
      "archive",
      "custom",
    ]);
    expect(result.threads).toHaveLength(2);
    expect(result.threads[0]).toMatchObject({
      bodyText: "Hello Example User.\n\nThis is a test.",
      from: { address: "ada@example.com", name: "Ada" },
      messagesComplete: true,
      remoteThreadId: "INBOX:777:2",
      starred: true,
      subject: "Hello from iCloud",
      to: [{ address: "user@example.com", name: "Example User" }],
      unread: true,
    });
    expect(result.threads[0]?.messages?.[0]).toMatchObject({
      authenticationResults: [
        "dkim-verifier.icloud.com; dkim=pass header.d=example.com",
        "dmarc.icloud.com; dmarc=pass header.from=example.com",
      ],
      deliveredTo: "user@example.com",
      providerRevision: "777:2",
      bodyHtml: "<h1>Hello Example User.</h1><p>This is a test.</p>",
      remoteMessageId: "INBOX:777:2",
    });
    expect(result.threads[1]?.messages?.[0]).toMatchObject({
      authenticationResults: [],
      deliveredTo: null,
    });
    expect(result.threads[1]).toMatchObject({
      from: { address: "", name: null },
      remoteThreadId: "INBOX:777:3",
      unread: false,
    });
    expect(result.threads[0]?.messages?.[0]?.mailboxIds).toEqual(["INBOX"]);
    expect(release).toHaveBeenCalledTimes(7);
    expect(imap.logout).toHaveBeenCalledOnce();
  });

  it("keeps every message and stable dates across retries with malformed MIME dates", async () => {
    const envelope = new Date("2026-07-14T12:00:00Z");
    const internalDate = new Date("2026-07-13T12:00:00Z");
    const messages = [
      { date: "bad-date", envelope: { date: envelope }, internalDate },
      { date: "", envelope: { date: "bad-date" }, internalDate },
      { date: "unreadable", internalDate: "bad-date" },
      { date: "Wed, 15 Jul 2026\r\n 09:00:00 -0400", envelope: { date: envelope }, internalDate },
    ];
    const imap = {
      connect: vi.fn(async () => undefined),
      fetch: async function* () {
        for (const [index, { date, ...metadata }] of messages.entries()) {
          yield {
            ...metadata,
            uid: index + 1,
            source: Buffer.from(`Date: ${date}\r\n\r\nBody ${index + 1}`),
          };
        }
      },
      mailbox: { exists: messages.length, path: "INBOX", uidValidity: 777n },
      getMailboxLock: async () => ({ release: vi.fn() }),
      list: async () => [{ flags: new Set<string>(), name: "Inbox", path: "INBOX" }],
      logout: vi.fn(async () => undefined),
    };
    const { value } = connector(davClient(), imap);
    const expected = [envelope, internalDate, new Date(0), new Date("2026-07-15T13:00:00Z")];
    for (let attempt = 0; attempt < 2; attempt++) {
      const { threads } = await value.syncMail(credentials, null);
      expect(threads).toMatchObject(
        expected.map((receivedAt, index) => ({
          receivedAt,
          bodyText: `Body ${index + 1}`,
          messages: [{ receivedAt, remoteMessageId: `INBOX:777:${index + 1}` }],
        })),
      );
    }
  });

  it("keeps nested address comments out of synced sender and recipient identities", async () => {
    const imap = {
      connect: vi.fn(async () => undefined),
      fetch: vi.fn(async function* () {
        yield {
          source: Buffer.from(
            "From: Sender (x(y) <wrong@example.net>) <sender@example.com>\r\n" +
              "To: Recipient (x(y) <wrong@example.net>) <recipient@example.com>\r\n" +
              "Subject: Nested comment\r\n\r\nMessage",
          ),
          uid: 7,
        };
      }),
      mailbox: { exists: 1, path: "INBOX", uidValidity: 100n },
      getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
      list: vi.fn(async () => [
        {
          flags: new Set<string>(),
          name: "Inbox",
          path: "INBOX",
          status: { messages: 1, uidValidity: 100n },
        },
      ]),
      logout: vi.fn(async () => undefined),
    };
    const mail = await connector(davClient(), imap).value.syncMail(credentials, null);
    expect(mail.threads[0]?.from?.address).toBe("sender@example.com");
    expect(mail.threads[0]?.to.map((recipient) => recipient.address)).toEqual([
      "recipient@example.com",
    ]);
    expect(mail.threads[0]?.messages?.[0]?.from?.address).toBe("sender@example.com");
    expect(imap.logout).toHaveBeenCalledOnce();
  });

  it("changes iCloud source identity when UIDVALIDITY resets and a UID is reused", async () => {
    let uidValidity = 100n;
    const imap = {
      connect: vi.fn(async () => undefined),
      fetch: vi.fn(async function* () {
        yield {
          source: Buffer.from(
            "From: organizer@example.com\r\nSubject: Invite\r\nContent-Type: text/calendar\r\n\r\nBEGIN:VCALENDAR",
          ),
          uid: 7,
        };
      }),
      mailbox: {
        exists: 1,
        path: "INBOX",
        get uidValidity() {
          return uidValidity;
        },
      },
      getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
      list: vi.fn(async () => [
        {
          flags: new Set<string>(),
          name: "Inbox",
          path: "INBOX",
          status: { messages: 1, uidValidity },
        },
      ]),
      logout: vi.fn(async () => undefined),
    };
    const { value } = connector(davClient(), imap);
    const first = await value.syncMail(credentials, null);
    uidValidity = 101n;
    const second = await value.syncMail(credentials, null);

    expect(first.threads[0]?.remoteThreadId).toBe("INBOX:100:7");
    expect(first.threads[0]?.messages?.[0]).toMatchObject({
      providerRevision: "100:7",
      remoteMessageId: "INBOX:100:7",
    });
    expect(second.threads[0]?.remoteThreadId).toBe("INBOX:101:7");
    expect(second.threads[0]?.messages?.[0]).toMatchObject({
      providerRevision: "101:7",
      remoteMessageId: "INBOX:101:7",
    });
  });

  it("collapses excessive iCloud calendar MIME parts to one provider-scoped marker", async () => {
    const calendarParts = Array.from(
      { length: MAX_MAIL_CALENDAR_PARTS_PER_MESSAGE + 1 },
      (_, index) =>
        [
          "--calendar-parts",
          `Content-Type: text/calendar; name="invite-${String(index)}.ics"`,
          `Content-Disposition: attachment; filename="invite-${String(index)}.ics"`,
          "",
          "BEGIN:VCALENDAR",
          "END:VCALENDAR",
        ].join("\r\n"),
    ).join("\r\n");
    const source = Buffer.from(
      [
        "From: organizer@example.com",
        "Subject: Excessive invitations",
        'Content-Type: multipart/mixed; boundary="calendar-parts"',
        "",
        calendarParts,
        "--calendar-parts--",
      ].join("\r\n"),
    );
    const imap = {
      connect: vi.fn(async () => undefined),
      fetch: vi.fn(async function* () {
        yield { source, uid: 9 };
      }),
      mailbox: { exists: 1, path: "INBOX", uidValidity: 888n },
      getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
      list: vi.fn(async () => [
        {
          flags: new Set<string>(),
          name: "Inbox",
          path: "INBOX",
          status: { messages: 1, uidValidity: 888n },
        },
      ]),
      logout: vi.fn(async () => undefined),
    };
    const mail = await connector(davClient(), imap).value.syncMail(credentials, null);
    expect(mail.threads[0]?.messages?.[0]?.attachments).toEqual([
      expect.objectContaining({
        ...calendarAttachmentProjectionOverflow("ignored"),
        id: expect.stringMatching(/^projection-overflow:[0-9a-f]{64}$/),
        providerPartId: expect.stringMatching(/^projection-overflow:[0-9a-f]{64}$/),
      }),
    ]);
  });

  it.each([
    [new Date(1000), new Date(2000), new Date(1000)],
    ["2026-07-15T13:00:00.000Z", undefined, new Date("2026-07-15T13:00:00.000Z")],
    ["bad-date", "2026-07-16T12:00:00Z", new Date("2026-07-16T12:00:00Z")],
    [new Date(Number.NaN), "bad-date", new Date(0)],
    [undefined, undefined, new Date(0)],
  ])(
    "bounds iCloud RFC822 retrieval and resolves envelope %s with internal date %s",
    async (date, internalDate, expected) => {
      const fetch = vi.fn(async function* () {
        yield {
          internalDate,
          envelope: {
            date,
            from: [{ address: "organizer@example.com", name: "Organizer" }],
            subject: "Oversized source",
            to: [{ address: "user@example.com", name: "User" }],
          },
          size: MAX_MAIL_SOURCE_BYTES + 1,
          source: Buffer.from("truncated-untrusted-source"),
          uid: 10,
        };
      });
      const imap = {
        connect: vi.fn(async () => undefined),
        fetch,
        mailbox: { exists: 1, path: "INBOX", uidValidity: 889n },
        getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
        list: vi.fn(async () => [
          {
            flags: new Set<string>(),
            name: "Inbox",
            path: "INBOX",
            status: { messages: 1, uidValidity: 889n },
          },
        ]),
        logout: vi.fn(async () => undefined),
      };

      const mail = await connector(davClient(), imap).value.syncMail(credentials, null);

      expect(fetch).toHaveBeenCalledWith(
        "1:1",
        expect.objectContaining({
          size: true,
          source: { maxLength: MAX_MAIL_SOURCE_BYTES + 1 },
        }),
      );
      expect(mail.threads[0]).toMatchObject({
        receivedAt: expected,
        messages: [expect.objectContaining({ receivedAt: expected })],
        bodyText: "",
        from: { address: "organizer@example.com", name: "Organizer" },
        subject: "Oversized source",
        to: [{ address: "user@example.com", name: "User" }],
      });
      expect(mail.threads[0]?.messages?.[0]?.attachments).toEqual([
        expect.objectContaining({
          projectionIssue: "calendar_attachment_projection_overflow",
          providerPartId: expect.stringMatching(/^projection-overflow:[0-9a-f]{64}$/),
        }),
      ]);
    },
  );

  it("closes an in-flight multi-mailbox IMAP sync when quiescing", async () => {
    const controller = new AbortController();
    const interrupted = new Error("runtime quiescing");
    let rejectFetch: (error: unknown) => void = () => {};
    let markFetchStarted: () => void = () => {};
    const fetchStarted = new Promise<void>((resolve) => {
      markFetchStarted = resolve;
    });
    const close = vi.fn(() => {
      rejectFetch(new Error("socket closed"));
      throw new Error("socket already destroyed");
    });
    const release = vi.fn();
    const imap = {
      close,
      connect: vi.fn(async () => undefined),
      fetch: vi.fn(async function* () {
        markFetchStarted();
        await new Promise<void>((_resolve, reject) => {
          rejectFetch = reject;
        });
        yield {};
      }),
      get mailbox() {
        return { exists: 1, path: "INBOX", uidValidity: 777n };
      },
      getMailboxLock: vi.fn(async () => ({ release })),
      list: vi.fn(async () => [
        {
          flags: new Set<string>(),
          name: "Inbox",
          path: "INBOX",
          status: { messages: 1, uidValidity: 777n, unseen: 1 },
        },
        {
          flags: new Set<string>(),
          name: "Archive",
          path: "Archive",
          status: { messages: 1, uidValidity: 778n, unseen: 0 },
        },
      ]),
      logout: vi.fn(async () => undefined),
    };
    const { value } = connector(davClient(), imap);
    const sync = value.syncMail(credentials, null, {
      deadlineMs: Date.now() + 105_000,
      signal: controller.signal,
    });
    await fetchStarted;
    expect(() => controller.abort(interrupted)).not.toThrow();

    await expect(sync).rejects.toBe(interrupted);
    expect(close).toHaveBeenCalled();
    expect(imap.logout).not.toHaveBeenCalled();
    expect(imap.fetch).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });

  it("passes the quiesce signal through CalDAV discovery and object fetches", async () => {
    const controller = new AbortController();
    const operation = {
      deadlineMs: Date.now() + 105_000,
      signal: controller.signal,
    };
    const { client, createDavClient, value } = connector();

    await value.syncCalendar(credentials, calendarId, null, operation);

    expect(createDavClient).toHaveBeenCalledWith(credentials, operation);
    expect(client.fetchCalendars).toHaveBeenCalledWith({
      fetchOptions: { signal: controller.signal },
    });
    expect(client.fetchCalendarObjects).toHaveBeenCalledWith({
      calendar: expect.objectContaining({ url: calendarId }),
      fetchOptions: { signal: controller.signal },
    });
  });

  it("writes iCloud flags and mailbox moves through IMAP", async () => {
    const release = vi.fn();
    let selectedUidValidity = 777n;
    const imap = {
      connect: vi.fn(async () => undefined),
      get mailbox() {
        return { exists: 1, path: "INBOX", uidValidity: selectedUidValidity };
      },
      getMailboxLock: vi.fn(async () => ({ release })),
      list: vi.fn(async () => [
        { name: "Inbox", path: "INBOX" },
        { name: "Archive", path: "Archive", specialUse: "\\Archive" },
        { name: "Trash", path: "Trash", specialUse: "\\Trash" },
      ]),
      logout: vi.fn(async () => undefined),
      messageFlagsAdd: vi.fn(async () => true),
      messageFlagsRemove: vi.fn(async () => true),
      messageMove: vi.fn(async () => true),
    };
    const { value } = connector(davClient(), imap);
    if (!value.updateMailThread) throw new Error("Mail updates are unavailable.");
    await value.updateMailThread(credentials, "INBOX:777:42", {
      addMailboxIds: ["Trash", "STARRED"],
      removeMailboxIds: ["INBOX", "UNREAD"],
    });
    expect(imap.messageFlagsAdd).toHaveBeenCalledWith([42], ["\\Flagged"], { uid: true });
    expect(imap.messageFlagsAdd).toHaveBeenCalledWith([42], ["\\Seen"], { uid: true });
    expect(imap.messageMove).toHaveBeenCalledWith([42], "Trash", { uid: true });
    expect(release).toHaveBeenCalledOnce();
    expect(imap.logout).toHaveBeenCalledOnce();
    await expect(value.updateMailThread(credentials, "not-a-message", {})).rejects.toMatchObject({
      status: 404,
    });
    selectedUidValidity = 778n;
    await expect(
      value.updateMailThread(credentials, "INBOX:777:42", { addMailboxIds: ["STARRED"] }),
    ).rejects.toMatchObject({ status: 409 });
    expect(release).toHaveBeenCalledTimes(2);
  });

  it("changes a message where it is now after a move gave it a new UID", async () => {
    // Message 42 was archived, where it has UID 7. Message 41 never left the inbox.
    const uids: Record<string, number[]> = { Archive: [7], INBOX: [41], Trash: [] };
    let selected = "INBOX";
    const imap = {
      connect: vi.fn(async () => undefined),
      get mailbox() {
        return { exists: 1, path: selected, uidValidity: 777n };
      },
      getMailboxLock: vi.fn(async (path: string) => {
        selected = path;
        return { release: vi.fn() };
      }),
      list: vi.fn(async () => [
        { name: "Inbox", path: "INBOX" },
        { name: "Archive", path: "Archive", specialUse: "\\Archive" },
        { name: "Trash", path: "Trash", specialUse: "\\Trash" },
      ]),
      logout: vi.fn(async () => undefined),
      messageFlagsAdd: vi.fn(async () => true),
      messageFlagsRemove: vi.fn(async () => true),
      messageMove: vi.fn(async () => true),
      search: vi.fn(async (query: { header?: Record<string, string>; uid?: string }) =>
        query.uid
          ? uids[selected]?.filter((uid) => String(uid) === query.uid)
          : query.header?.["message-id"] === "<hello@example.com>"
            ? uids[selected]
            : [],
      ),
    };
    const { value } = connector(davClient(), imap);
    // Undo after an archive in nohmi.
    await value.updateMailThread?.(credentials, "INBOX:777:42", {
      addMailboxIds: ["INBOX", "UNREAD"],
      messageId: "<hello@example.com>",
    });
    expect(imap.messageFlagsRemove).toHaveBeenCalledWith([7], ["\\Seen"], { uid: true });
    expect(imap.messageMove).toHaveBeenCalledExactlyOnceWith([7], "INBOX", { uid: true });

    await value.updateMailThread?.(credentials, "INBOX:777:41", {
      addMailboxIds: ["STARRED"],
      messageId: "<still-here@example.com>",
    });
    expect(imap.messageFlagsAdd).toHaveBeenCalledExactlyOnceWith([41], ["\\Flagged"], {
      uid: true,
    });

    // The undo gave the message a new UID in the inbox. It can still be changed before a sync.
    uids.Archive = [];
    uids.INBOX = [41, 43];
    await value.updateMailThread?.(credentials, "INBOX:777:42", {
      messageId: "<hello@example.com>",
      removeMailboxIds: ["UNREAD"],
    });
    expect(imap.messageFlagsAdd).toHaveBeenLastCalledWith([43], ["\\Seen"], { uid: true });
    await value.updateMailThread?.(credentials, "INBOX:777:42", {
      messageId: "<hello@example.com>",
      removeMailboxIds: ["INBOX"],
    });
    expect(imap.messageMove).toHaveBeenLastCalledWith([43], "Archive", { uid: true });
    imap.messageFlagsAdd.mockClear();

    // A message that is nowhere to be found is reported, not silently skipped.
    await expect(
      value.updateMailThread?.(credentials, "INBOX:777:42", {
        addMailboxIds: ["STARRED"],
        messageId: "<gone@example.com>",
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(imap.messageFlagsAdd).not.toHaveBeenCalled();
  });

  it("normalizes sparse CalDAV and IMAP responses", async () => {
    const sparseCalendar = { displayName: "Sparse", url: calendarId };
    const sparseDav = davClient({
      createCalendarObject: vi.fn(async () => response(201)),
      fetchCalendarObjects: vi.fn(async ({ objectUrls }: { objectUrls?: string[] }) => [
        { data: timedIcs, url: objectUrls?.[0] ?? `${calendarId}event-1.ics` },
      ]),
      fetchCalendars: vi.fn(async () => [sparseCalendar]),
      updateCalendarObject: vi.fn(async () => response(200)),
    });
    const raw = Buffer.from(
      [
        "From: <anonymous@example.com>",
        "To: first@example.com",
        "To: second@example.com",
        'Content-Type: multipart/mixed; boundary="part"',
        "",
        "--part",
        "Content-Type: application/octet-stream",
        "Content-Transfer-Encoding: base64",
        "Content-Disposition: attachment; filename=test.bin",
        "",
        "AA==",
        "--part--",
      ].join("\r\n"),
    );
    const release = vi.fn();
    let selectedSparsePath = "Empty";
    const sparseImap = {
      connect: vi.fn(async () => undefined),
      fetch: vi.fn(async function* () {
        yield { source: raw, uid: 9 };
      }),
      get mailbox() {
        return {
          exists: selectedSparsePath === "INBOX" ? 1 : 0,
          path: selectedSparsePath,
          uidValidity: 888n,
        };
      },
      getMailboxLock: vi.fn(async (path: string) => {
        selectedSparsePath = path;
        return { release };
      }),
      list: vi.fn(async () => [
        { flags: new Set<string>(), name: "Empty", path: "Empty" },
        {
          flags: new Set<string>(),
          name: "Inbox",
          path: "INBOX",
          status: { messages: 1, uidValidity: 888n },
        },
      ]),
      logout: vi.fn(async () => undefined),
    };
    const { value } = connector(sparseDav, sparseImap);
    await expect(
      value.createEvent(credentials, calendarId, {
        allDay: false,
        calendarId: "11111111-1111-4111-8111-111111111111",
        endsAt: "2026-07-15T14:00:00.000Z",
        location: null,
        notes: null,
        startsAt: "2026-07-15T13:00:00.000Z",
        timezone: "UTC",
        title: "Sparse",
      }),
    ).resolves.toMatchObject({ etag: null });
    await expect(value.syncCalendar(credentials, calendarId, null)).resolves.toMatchObject({
      nextSyncToken: "1:",
    });
    await expect(
      value.updateEvent(credentials, calendarId, `${calendarId}event-1.ics`, null, {
        endsAt: "2026-07-15T16:00:00.000Z",
        startsAt: "2026-07-15T15:00:00.000Z",
      }),
    ).resolves.toMatchObject({ etag: null, timezone: "UTC" });

    const mail = await value.syncMail(credentials, null);
    expect(mail.mailboxes).toEqual([
      expect.objectContaining({ totalCount: 0, unreadCount: 0 }),
      expect.objectContaining({ totalCount: 1, unreadCount: 0 }),
    ]);
    expect(mail.threads[0]).toMatchObject({
      bodyText: "",
      from: { address: "anonymous@example.com", name: null },
      receivedAt: new Date(0),
      starred: false,
      subject: "(No subject)",
      unread: true,
    });
    expect(mail.threads[0]?.to.map((address) => address.address)).toEqual([
      "first@example.com",
      "second@example.com",
    ]);
    expect(mail.threads[0]?.messages?.[0]).toMatchObject({
      attachments: [
        expect.objectContaining({
          id: "INBOX:888:9:0",
          providerPartId: "INBOX:888:9:0",
        }),
      ],
      providerRevision: "888:9",
      remoteMessageId: "INBOX:888:9",
    });
    expect(release).toHaveBeenCalledTimes(2);
  });

  it("rejects a CalDAV object that mentions an event without containing one", async () => {
    const malformed = connector(
      davClient({
        fetchCalendarObjects: vi.fn(async () => [
          {
            data: "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-BAD:BEGIN:VEVENT\r\nEND:VCALENDAR\r\n",
            url: "event.ics",
          },
        ]),
      }),
    ).value;
    await expect(malformed.syncCalendar(credentials, calendarId, null)).rejects.toThrow(
      "invalid calendar event",
    );
  });

  it("surfaces CalDAV and IMAP provider failures and rejected writes", async () => {
    const missing = connector(davClient({ fetchCalendars: vi.fn(async () => []) })).value;
    await expect(
      missing.createEvent(credentials, calendarId, {
        allDay: false,
        calendarId: "11111111-1111-4111-8111-111111111111",
        endsAt: "2026-07-15T14:00:00.000Z",
        location: null,
        notes: null,
        startsAt: "2026-07-15T13:00:00.000Z",
        timezone: "UTC",
        title: "Focus",
      }),
    ).rejects.toMatchObject({ status: 404 });

    const rejectedCreate = connector(
      davClient({ createCalendarObject: vi.fn(async () => response(500)) }),
    ).value;
    await expect(
      rejectedCreate.createEvent(credentials, calendarId, {
        allDay: false,
        calendarId: "11111111-1111-4111-8111-111111111111",
        endsAt: "2026-07-15T14:00:00.000Z",
        location: null,
        notes: null,
        startsAt: "2026-07-15T13:00:00.000Z",
        timezone: "UTC",
        title: "Focus",
      }),
    ).rejects.toThrow("rejected");

    const deleted = connector(
      davClient({ deleteCalendarObject: vi.fn(async () => response(404)) }),
    ).value;
    await expect(deleted.deleteEvent(credentials, "missing", null)).resolves.toBeUndefined();
    const rejectedDelete = connector(
      davClient({ deleteCalendarObject: vi.fn(async () => response(500)) }),
    ).value;
    await expect(rejectedDelete.deleteEvent(credentials, "event", null)).rejects.toThrow(
      "deletion",
    );

    const absentUpdate = connector(
      davClient({ fetchCalendarObjects: vi.fn(async () => []) }),
    ).value;
    await expect(
      absentUpdate.updateEvent(credentials, calendarId, "missing", null, { title: "Changed" }),
    ).rejects.toMatchObject({ status: 404 });
    const rejectedUpdate = connector(
      davClient({ updateCalendarObject: vi.fn(async () => response(500)) }),
    ).value;
    await expect(
      rejectedUpdate.updateEvent(credentials, calendarId, "event", null, { title: "Changed" }),
    ).rejects.toThrow("update");

    const invalid = connector(
      davClient({
        fetchCalendarObjects: vi.fn(async () => [
          { data: "BEGIN:VCALENDAR\r\nEND:VCALENDAR", url: "event" },
        ]),
      }),
    ).value;
    await expect(
      invalid.updateEvent(credentials, calendarId, "event", null, { title: "Changed" }),
    ).rejects.toThrow("invalid");

    const connectFailure = connector(davClient(), {
      connect: vi.fn(async () => {
        throw new Error("bad password");
      }),
      fetch: vi.fn(),
      getMailboxLock: vi.fn(),
      list: vi.fn(),
      logout: vi.fn(),
      mailbox: false,
    }).value;
    await expect(connectFailure.syncMail(credentials, null)).rejects.toMatchObject({
      category: "transport",
      disposition: "retry",
      status: null,
    });

    const authorizationFailure = connector(davClient(), {
      connect: vi.fn(async () => {
        throw { authenticationFailed: true };
      }),
      fetch: vi.fn(),
      getMailboxLock: vi.fn(),
      list: vi.fn(),
      logout: vi.fn(),
      mailbox: false,
    }).value;
    await expect(authorizationFailure.syncMail(credentials, null)).rejects.toMatchObject({
      category: "authorization",
      disposition: "reconnect",
    });

    const connectorFailure = createICloudConnector({
      createDavClient: vi.fn(async () => {
        throw new ConnectorError({
          category: "temporary",
          code: "icloud_calendar_temporary_failure",
          disposition: "retry",
          message: "iCloud Calendar is temporarily unavailable.",
          status: 503,
        });
      }),
    });
    await expect(connectorFailure.listCalendars(credentials)).rejects.toMatchObject({
      status: 503,
    });
  });
});

describe("iCloud Calendar sign-in", () => {
  // These run the real CalDAV client, so a tsdav upgrade that changes its errors fails here.
  const listWith = (davFetch: typeof globalThis.fetch) =>
    createICloudConnector({ davFetch }).listCalendars(credentials);

  it("asks to reconnect when Apple refuses the app password", async () => {
    await expect(
      listWith(async () => new Response("", { status: 401, statusText: "Unauthorized" })),
    ).rejects.toMatchObject({
      category: "authorization",
      code: "icloud_calendar_authorization_failed",
      disposition: "reconnect",
      status: 401,
    });
  });

  it("still asks to reconnect when a refusal is followed by a missing page", async () => {
    const seen: string[] = [];
    await expect(
      listWith(async (input) => {
        const { pathname } = new URL(String(input));
        seen.push(pathname);
        if (pathname === "/.well-known/caldav")
          return new Response(null, { status: 301, headers: { Location: "/dav/" } });
        return new Response("", { status: pathname === "/dav/" ? 401 : 404 });
      }),
    ).rejects.toMatchObject({ disposition: "reconnect", status: 401 });
    expect(seen.at(-1)).not.toBe("/dav/");
  });

  it("reports a forbidden calendar as denied, not as a network failure", async () => {
    await expect(
      listWith(async () => new Response("", { status: 403, statusText: "Forbidden" })),
    ).rejects.toMatchObject({
      code: "icloud_calendar_permission_denied",
      disposition: "operator",
      status: 403,
    });
  });

  it("keeps retrying when Apple is unavailable or the network fails", async () => {
    await expect(
      listWith(async () => new Response("", { status: 503, statusText: "Unavailable" })),
    ).rejects.toMatchObject({
      code: "icloud_calendar_transport_failure",
      disposition: "retry",
      status: 503,
    });

    let calls = 0;
    await expect(
      listWith(async () => {
        calls += 1;
        // An earlier refusal must not turn a later network failure into a reconnect.
        if (calls === 1) return new Response("", { status: 401 });
        throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
      }),
    ).rejects.toMatchObject({
      disposition: "retry",
      status: null,
      transportCode: "ECONNRESET",
    });
  });
});

describe("iCloud attachment retrieval", () => {
  const file = {
    id: "INBOX:10:7:0",
    providerPartId: "INBOX:10:7:0",
    filename: "notes.txt",
    contentType: "text/plain",
    size: 5,
  };
  const source = Buffer.from(
    'From: sender@example.com\r\nTo: me@example.com\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="part"\r\n\r\n--part\r\nContent-Type: text/plain\r\n\r\nMessage\r\n--part\r\nContent-Type: text/plain\r\nContent-Disposition: attachment; filename="notes.txt"\r\nContent-Transfer-Encoding: base64\r\n\r\naGVsbG8=\r\n--part--\r\n',
  );
  function imap() {
    return {
      connect: vi.fn(async () => undefined),
      on: vi.fn(),
      close: vi.fn(),
      mailbox: { path: "INBOX", uidValidity: 10n },
      getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
      fetch: vi.fn(async function* (): AsyncGenerator<{ source?: Buffer; size?: number }> {
        yield { source, size: source.length };
      }),
    };
  }
  it.each(["timeout", "abort"])(
    "settles a stalled socket on %s even when close emits no event",
    async (mode) => {
      vi.useFakeTimers();
      try {
        const client = imap();
        client.connect.mockImplementation(() => new Promise<undefined>(() => {}));
        const controller = new AbortController();
        const reason = new Error("Cancelled by caller");
        const pending = connector(davClient(), client).value.downloadMailAttachment?.(
          credentials,
          "INBOX:10:7",
          file,
          { signal: controller.signal },
        );
        const assertion =
          mode === "abort"
            ? expect(pending).rejects.toBe(reason)
            : expect(pending).rejects.toMatchObject({ code: "icloud_mail_attachment_timeout" });
        if (mode === "abort") controller.abort(reason);
        else await vi.advanceTimersByTimeAsync(15_000);
        await assertion;
        expect(client.close).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    },
  );
  it("handles socket error events during attachment retrieval", async () => {
    const client = imap();
    client.connect.mockImplementation(async () => {
      const handler = client.on.mock.calls.find((call) => call[0] === "error")?.[1];
      if (typeof handler !== "function") throw new Error("Missing error listener");
      handler(new Error("socket failed"));
    });
    await expect(
      connector(davClient(), client).value.downloadMailAttachment?.(
        credentials,
        "INBOX:10:7",
        file,
      ),
    ).rejects.toThrow();
    expect(client.close).toHaveBeenCalled();
  });
  it.each(["", " ", "0.0", "+0", "-1", "1e0", "9007199254740992"])(
    "rejects malformed attachment index %j before opening a socket",
    async (suffix) => {
      const client = imap();
      await expect(
        connector(davClient(), client).value.downloadMailAttachment?.(credentials, "INBOX:10:7", {
          ...file,
          providerPartId: `INBOX:10:7:${suffix}`,
        }),
      ).rejects.toMatchObject({ category: "not_found" });
      expect(client.connect).not.toHaveBeenCalled();
    },
  );
  it("recovers the original HTML by mailbox identity and UID", async () => {
    const client = imap();
    client.fetch.mockImplementation(async function* () {
      yield {
        source: Buffer.from(
          "MIME-Version: 1.0\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<table><tr><td>Original message</td></tr></table>",
        ),
      };
    });
    const provider = connector(davClient(), client).value;
    await expect(provider.readMailHtml?.(credentials, "INBOX:10:7")).resolves.toContain("<table>");
    await expect(provider.readMailHtml?.(credentials, "INBOX:11:7")).rejects.toMatchObject({
      category: "not_found",
    });
  });
  it("retrieves the matching UID attachment and closes the socket", async () => {
    const client = imap();
    const result = await connector(davClient(), client).value.downloadMailAttachment?.(
      credentials,
      "INBOX:10:7",
      file,
    );
    expect(Buffer.from(result ?? []).toString()).toBe("hello");
    expect(client.fetch).toHaveBeenCalledWith(
      "7",
      { source: { maxLength: MAX_MAIL_SOURCE_BYTES + 1 }, size: true },
      { uid: true },
    );
    expect(client.close).toHaveBeenCalled();
  });
  it("uses legacy locators and source lengths when optional metadata is missing", async () => {
    const client = imap();
    client.fetch.mockImplementation(async function* () {
      yield { source };
    });
    client.close.mockImplementation(() => {
      throw new Error("Already closed");
    });
    const { providerPartId: _part, ...legacy } = file;
    const result = await connector(davClient(), client).value.downloadMailAttachment?.(
      credentials,
      "INBOX:10:7",
      legacy,
    );
    expect(Buffer.from(result ?? []).toString()).toBe("hello");
    expect(client.close).toHaveBeenCalledOnce();
  });
  it("rejects removed messages and locators for another message", async () => {
    const client = imap();
    await expect(
      connector(davClient(), client).value.downloadMailAttachment?.(credentials, "INBOX:10:7", {
        ...file,
        providerPartId: "INBOX:10:8:0",
      }),
    ).rejects.toMatchObject({ category: "not_found" });
    expect(client.connect).not.toHaveBeenCalled();
    client.fetch.mockImplementation(async function* () {});
    await expect(
      connector(davClient(), client).value.downloadMailAttachment?.(
        credentials,
        "INBOX:10:7",
        file,
      ),
    ).rejects.toThrow("message is no longer available");
    expect(client.close).toHaveBeenCalledOnce();
  });
  it("classifies provider failures and preserves cancellation reasons", async () => {
    const client = imap();
    client.connect.mockRejectedValueOnce({ authenticationFailed: true });
    await expect(
      connector(davClient(), client).value.downloadMailAttachment?.(
        credentials,
        "INBOX:10:7",
        file,
      ),
    ).rejects.toMatchObject({ category: "authorization", disposition: "reconnect" });
    expect(client.close).toHaveBeenCalled();
    const controller = new AbortController();
    const reason = new Error("Cancelled by caller");
    client.connect.mockImplementationOnce(async () => {
      controller.abort(reason);
      throw new Error("socket closed");
    });
    await expect(
      connector(davClient(), client).value.downloadMailAttachment?.(
        credentials,
        "INBOX:10:7",
        file,
        { signal: controller.signal },
      ),
    ).rejects.toBe(reason);
  });
  it("rejects reused mailbox UIDs before reading bytes", async () => {
    const client = imap();
    client.mailbox.uidValidity = 11n;
    await expect(
      connector(davClient(), client).value.downloadMailAttachment?.(
        credentials,
        "INBOX:10:7",
        file,
      ),
    ).rejects.toMatchObject({
      category: "not_found",
      status: 404,
      message: expect.stringContaining("mailbox changed"),
    });
    expect(client.fetch).not.toHaveBeenCalled();
    expect(client.close).toHaveBeenCalled();
  });
  it("rejects missing files and oversized source messages", async () => {
    const client = imap();
    await expect(
      connector(davClient(), client).value.downloadMailAttachment?.(credentials, "INBOX:10:7", {
        ...file,
        providerPartId: "INBOX:10:7:1",
      }),
    ).rejects.toThrow("no longer available");
    client.fetch.mockImplementation(async function* () {
      yield { source, size: MAX_MAIL_SOURCE_BYTES + 1 };
    });
    await expect(
      connector(davClient(), client).value.downloadMailAttachment?.(
        credentials,
        "INBOX:10:7",
        file,
      ),
    ).rejects.toThrow("download limit");
  });
});

it.each([
  ["Asia/Tokyo", "2026-07-15T15:00:00Z", "2026-07-16T15:00:00Z"],
  ["America/New_York", "2026-07-16T00:00:00Z", "2026-07-17T00:00:00Z"],
])("preserves all-day source dates on edits in %s", async (timezone, startsAt, endsAt) => {
  const client = davClient({
    fetchCalendars: vi.fn(async () => [{ url: calendarId, timezone }]),
    fetchCalendarObjects: vi.fn(async () => [
      { data: allDayIcs, url: `${calendarId}event-2.ics`, etag: "etag-1" },
    ]),
  });
  const { value } = connector(client);
  const updated = await value.updateEvent(
    credentials,
    calendarId,
    `${calendarId}event-2.ics`,
    "etag-1",
    {
      startsAt,
      endsAt,
      allDay: true,
      timezone,
    },
  );
  expect(client.updateCalendarObject).toHaveBeenCalledWith(
    expect.objectContaining({
      calendarObject: expect.objectContaining({
        data: expect.stringContaining("DTSTART;VALUE=DATE:20260716"),
      }),
    }),
  );
  expect(updated.endsAt.toISOString()).toBe("2026-07-17T00:00:00.000Z");
  expect(updated.startsAt.toISOString()).toBe("2026-07-16T00:00:00.000Z");
});

describe("iCloud look through Mail", () => {
  const since = new Date("2025-12-06T00:00:00.000Z");
  const source = (text: string) =>
    Buffer.from(`From: Bank <alerts@chase.com>\r\nSubject: Statement\r\n\r\n${text}`);
  const envelope = (uid: number, address: string, subject = "Statement") => ({
    uid,
    threadId: `thread-${uid}`,
    internalDate: new Date(`2026-11-${String(uid).padStart(2, "0")}T12:00:00.000Z`),
    envelope: { subject, from: [{ name: "Sender", address }] },
  });
  /** A fake IMAP server: `uids` are the search matches per folder, `senders` their senders. */
  function server(uids: Record<string, number[]>, senders: Record<number, string>) {
    let selected = "";
    const search = vi.fn(async (_criteria: unknown) => uids[selected] ?? []);
    const fetched: Array<{ range: string; source: boolean }> = [];
    const fetch = vi.fn(async function* (range: string, query: { source?: unknown }) {
      fetched.push({ range, source: Boolean(query.source) });
      for (const uid of range.split(",").map(Number))
        yield query.source
          ? { uid, source: source(`Card ending in ${String(uid).padStart(4, "0")}`) }
          : envelope(uid, senders[uid] ?? "someone@example.com");
    });
    const imap = {
      close: vi.fn(),
      connect: vi.fn(async () => {}),
      on: vi.fn(),
      search,
      fetch,
      get mailbox() {
        return { path: selected, uidValidity: 5n };
      },
      getMailboxLock: vi.fn(async (path: string) => {
        selected = path;
        return { release: vi.fn() };
      }),
      list: vi.fn(async () => [
        { flags: new Set<string>(), path: "INBOX" },
        { flags: new Set<string>(), path: "Archive", specialUse: "\\Archive" },
        { flags: new Set<string>(), path: "Sent Messages", specialUse: "\\Sent" },
      ]),
    };
    return { imap, search, fetched };
  }
  const query = (cursor: unknown = null) => ({
    since,
    subjects: ["statement", "alert"],
    senderDomains: Array.from({ length: 16 }, (_, n) => `bank${n}.com`),
    cursor: cursor as never,
    pageSize: 2,
    maxBodies: 10,
    open: (header: { from: string }) => header.from.includes("@chase.com"),
  });

  it("searches by subject and sender domain, reads envelopes and opens only known senders", async () => {
    const f = server({ INBOX: [3, 9, 7], Archive: [4] }, { 9: "alerts@chase.com" });
    const page = await connector(davClient(), f.imap).value.scanMailPage?.(credentials, query());
    // Subjects in one search, then domains fifteen at a time; the sixteenth searched alone.
    expect(f.search).toHaveBeenCalledWith(
      { since, or: [{ subject: "statement" }, { subject: "alert" }] },
      { uid: true },
    );
    expect(f.search).toHaveBeenCalledWith(
      { since, or: Array.from({ length: 15 }, (_, n) => ({ from: `bank${n}.com` })) },
      { uid: true },
    );
    expect(f.search).toHaveBeenCalledWith({ since, from: "bank15.com" }, { uid: true });
    expect(f.fetched).toEqual([
      { range: "9,7", source: false },
      { range: "9", source: true },
    ]);
    expect(page).toEqual({
      examined: 2,
      total: 4,
      opened: [
        {
          remoteMessageId: "INBOX:5:9",
          remoteThreadId: "thread-9",
          from: "alerts@chase.com",
          subject: "Statement",
          receivedAt: "2026-11-09T12:00:00.000Z",
          text: "Card ending in 0009",
          authenticationResults: [],
        },
      ],
      cursor: { folder: 0, path: "INBOX", uidValidity: "5", below: 7 },
    });
    expect(f.imap.close).toHaveBeenCalled();
  });

  it("resumes below its cursor, moves on to the archive and ends there", async () => {
    const f = server({ INBOX: [3, 9, 7], Archive: [4] }, {});
    const value = connector(davClient(), f.imap).value;
    const inbox = await value.scanMailPage?.(credentials, {
      ...query({ folder: 0, path: "INBOX", uidValidity: "5", below: 7 }),
    });
    expect(inbox).toMatchObject({
      examined: 1,
      opened: [],
      cursor: { folder: 1, path: "Archive", uidValidity: "5", below: null },
    });
    const archive = await value.scanMailPage?.(credentials, query(inbox?.cursor));
    expect(archive).toMatchObject({ examined: 1, total: 4, cursor: null });
    // A cursor from before UIDVALIDITY changed starts that folder over.
    const restarted = await value.scanMailPage?.(credentials, {
      ...query({ folder: 0, path: "INBOX", uidValidity: "4", below: 3 }),
    });
    expect(restarted?.cursor).toMatchObject({ folder: 0, below: 7 });
    const empty = server({}, {});
    await expect(
      connector(davClient(), empty.imap).value.scanMailPage?.(credentials, query()),
    ).resolves.toEqual({ examined: 0, total: 0, opened: [], cursor: null });
  });

  it("reads envelopes without names or dates, skips oversized bodies and reads HTML-only mail", async () => {
    let selected = "";
    let validity = 5n;
    const html = Buffer.from(
      "From: alerts@chase.com\r\nContent-Type: text/html\r\n\r\n<p>Card ending in 4242</p>",
    );
    const imap = {
      close: vi.fn(() => {
        throw new Error("already closed");
      }),
      connect: vi.fn(async () => {}),
      on: vi.fn(),
      search: vi.fn(async () => (selected === "INBOX" ? [1, 2, 3, 4] : false)),
      fetch: vi.fn(async function* (range: string, query: { source?: unknown }) {
        if (query.source) {
          yield { uid: 1, source: html };
          yield { uid: 2, source: Buffer.alloc(1_024 * 1_024 + 1) };
          yield { uid: 3 };
          yield { uid: 99, source: html };
          return;
        }
        for (const uid of range.split(",").map(Number))
          yield uid === 4
            ? { uid }
            : {
                uid,
                internalDate: uid === 1 ? "bad-date" : undefined,
                envelope: { from: [{ address: "alerts@chase.com" }] },
              };
      }),
      get mailbox() {
        return selected ? { path: selected, uidValidity: validity } : undefined;
      },
      getMailboxLock: vi.fn(async (path: string) => {
        selected = path;
        return { release: vi.fn() };
      }),
      list: vi.fn(async () => [{ flags: new Set<string>(), path: "INBOX" }]),
    };
    const value = connector(davClient(), imap).value;
    const page = await value.scanMailPage?.(credentials, {
      ...query(),
      senderDomains: ["chase.com"],
      pageSize: 10,
      open: (header) => header.from === "alerts@chase.com",
    });
    expect(page).toEqual({
      examined: 4,
      total: 4,
      cursor: null,
      opened: [
        {
          remoteMessageId: "INBOX:5:1",
          remoteThreadId: "INBOX:5:1",
          from: "alerts@chase.com",
          subject: "",
          receivedAt: "1970-01-01T00:00:00.000Z",
          text: expect.stringContaining("Card ending in 4242"),
          authenticationResults: [],
        },
      ],
    });
    expect(imap.search).toHaveBeenCalledWith({ since, from: "chase.com" }, { uid: true });

    // UIDVALIDITY changing between the search and the read starts the folder again, under a new
    // cursor so the caller sees progress rather than a stall.
    let locks = 0;
    imap.getMailboxLock.mockImplementation(async (path: string) => {
      locks += 1;
      if (locks === 2) validity = 6n;
      selected = path;
      return { release: vi.fn() };
    });
    const cursor = { folder: 0, path: "INBOX", uidValidity: "5", below: 3 };
    await expect(value.scanMailPage?.(credentials, query(cursor))).resolves.toEqual({
      examined: 0,
      total: 4,
      opened: [],
      cursor: { folder: 0, path: "INBOX", uidValidity: "6", below: null },
    });
  });

  it("stops and closes when the operation is cancelled", async () => {
    const f = server({ INBOX: [1] }, {});
    const controller = new AbortController();
    f.imap.connect.mockImplementationOnce(async () => controller.abort(new Error("deadline")));
    await expect(
      connector(davClient(), f.imap).value.scanMailPage?.(credentials, query(), {
        signal: controller.signal,
      }),
    ).rejects.toThrow("deadline");
    expect(f.imap.close).toHaveBeenCalled();
    expect(f.imap.on).toHaveBeenCalledWith("error", expect.any(Function));
    // A socket error closes the connection without escaping.
    const onError = f.imap.on.mock.calls[0]?.[1] as (() => void) | undefined;
    onError?.();
  });

  it("always closes the connection, including when the provider fails", async () => {
    const f = server({ INBOX: [1] }, {});
    f.imap.connect.mockRejectedValueOnce(new Error("Authentication failed"));
    await expect(
      connector(davClient(), f.imap).value.scanMailPage?.(credentials, query()),
    ).rejects.toBeInstanceOf(Error);
    expect(f.imap.close).toHaveBeenCalledTimes(1);
    f.search.mockRejectedValueOnce(new Error("Too many commands"));
    await expect(
      connector(davClient(), f.imap).value.scanMailPage?.(credentials, query()),
    ).rejects.toBeInstanceOf(Error);
    expect(f.imap.close).toHaveBeenCalledTimes(2);
  });
});

describe("iCloud incremental Mail sync", () => {
  function changingImap() {
    const state = { modseq: 50n, uidNext: 8 };
    const imap = {
      connect: vi.fn(async () => undefined),
      fetch: vi.fn(async function* () {
        yield { source: Buffer.from("Subject: Hello\r\n\r\nBody"), uid: 7 };
      }),
      mailbox: { exists: 1, path: "INBOX", uidValidity: 100n },
      getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
      list: vi.fn(async () => [
        {
          flags: new Set<string>(),
          name: "Inbox",
          path: "INBOX",
          status: {
            highestModseq: state.modseq,
            messages: 1,
            uidNext: state.uidNext,
            uidValidity: 100n,
            unseen: 1,
          },
        },
      ]),
      logout: vi.fn(async () => undefined),
    };
    return { imap, state };
  }

  it("resumes the 26th IMAP invoice after interruption despite unchanged CONDSTORE", async () => {
    let interrupted = true;
    const base = changingImap();
    base.state.uidNext = 27;
    const imap = {
      ...base.imap,
      mailbox: { exists: 26, path: "INBOX", uidValidity: 100n },
      fetch: vi.fn(async function* (range: string) {
        const [first, last] = range.split(":");
        if (first === "1" && interrupted) throw new Error("connection lost");
        for (let uid = Number(first); uid <= (last === "*" ? 26 : Number(last)); uid++) {
          yield {
            source: Buffer.from(`Subject: ${uid === 1 ? "Older invoice" : "Hello"}\r\n\r\nBody`),
            uid,
            seq: uid,
          };
        }
      }),
    };
    const sync = (token: string | null) =>
      connector(davClient(), imap).value.syncMail(credentials, token);
    const initial = await sync(null);
    expect(initial.threads).toHaveLength(25);
    expect(initial.continuation).toBeDefined();
    expect(imapTraversal(initial.nextSyncToken)).toBe("partial");
    await expect(sync(initial.nextSyncToken)).rejects.toBeDefined();
    interrupted = false;
    const resumed = await sync(initial.nextSyncToken);
    expect(resumed.threads).toMatchObject([
      { historical: true, remoteThreadId: "INBOX:100:1", subject: "Older invoice" },
    ]);
    expect(resumed.continuation).toBeUndefined();
    expect(imapTraversal(resumed.nextSyncToken)).toBe("traversed");
    expect((await sync(resumed.nextSyncToken)).threads).toHaveLength(0);
  });

  it("delivers 26 new messages during IMAP backfill and restarts after UIDVALIDITY changes", async () => {
    const base = changingImap();
    base.state.uidNext = 27;
    const imap = {
      ...base.imap,
      mailbox: { exists: 26, path: "INBOX", uidValidity: 100n },
      fetch: vi.fn(async function* (range: string) {
        const [start, end] = range.split(":");
        for (let uid = Number(start); uid <= Number(end); uid++)
          yield { source: Buffer.from("Subject: Invoice\r\n\r\nBody"), uid };
      }),
    };
    const sync = (token: string | null) =>
      connector(davClient(), imap).value.syncMail(credentials, token);
    const first = await sync(null);
    imap.mailbox.exists = 52;
    base.state.uidNext = 53;
    const fresh = await sync(first.nextSyncToken);
    const last = await sync(fresh.nextSyncToken);
    // Only the pass that leaves nothing but older history can vouch for new mail.
    expect(first.continuation?.caughtUp).toBe(true);
    expect(fresh.continuation?.caughtUp).toBeUndefined();
    expect(last.continuation?.caughtUp).toBe(true);
    const arrivals = [...fresh.threads, ...last.threads].filter((thread) => !thread.historical);
    expect(arrivals.map((thread) => thread.remoteThreadId).sort()).toEqual(
      Array.from({ length: 26 }, (_, i) => `INBOX:100:${27 + i}`).sort(),
    );
    expect(last.continuation).toBeDefined();
    imap.mailbox.exists = 53;
    base.state.uidNext = 54;
    const older = await sync(last.nextSyncToken);
    expect(older.threads).toMatchObject([{ historical: true, remoteThreadId: "INBOX:100:1" }]);
    expect(older.continuation).toBeDefined();
    expect(older.continuation?.caughtUp).toBeUndefined();
    const caughtUp = await sync(older.nextSyncToken);
    expect(
      caughtUp.threads.some(
        (thread) => !thread.historical && thread.remoteThreadId === "INBOX:100:53",
      ),
    ).toBe(true);
    expect(caughtUp.continuation).toBeUndefined();
    imap.mailbox.uidValidity = 101n;
    const reset = await sync(last.nextSyncToken);
    expect(reset.threads).toHaveLength(25);
    expect(reset.threads[0]?.remoteThreadId).toBe("INBOX:101:29");
    expect(reset.continuation).toBeDefined();
  });

  it.each([
    ["the server reports no UIDNEXT", undefined],
    ["only LIST reported UIDNEXT, before the folder was opened", 61],
  ])("does not vouch for new IMAP mail during history when %s", async (_case, uidNext) => {
    const imap = {
      connect: vi.fn(async () => undefined),
      mailbox: { exists: 60, path: "INBOX", uidValidity: 100n } as {
        exists: number;
        path: string;
        uidNext?: number;
        uidValidity: bigint;
      },
      getMailboxLock: vi.fn(async () => {
        delete imap.mailbox.uidNext;
        return { release: vi.fn() };
      }),
      list: vi.fn(async () => [
        {
          flags: new Set<string>(),
          name: "Inbox",
          path: "INBOX",
          status: { uidNext, uidValidity: 100n },
        },
      ]),
      logout: vi.fn(async () => undefined),
      fetch: vi.fn(async function* (range: string) {
        const [start, end] = range.split(":");
        for (let uid = Number(start); uid <= Number(end); uid++) {
          // ImapFlow raises the open folder's UIDNEXT from the messages it fetches.
          imap.mailbox.uidNext = uid + 1;
          yield { source: Buffer.from("Subject: Invoice\r\n\r\nBody"), uid };
        }
      }),
    };
    const sync = (token: string | null) =>
      connector(davClient(), imap).value.syncMail(credentials, token);
    const first = await sync(null);
    expect(first.continuation?.caughtUp).toBe(true);
    const older = await sync(first.nextSyncToken);
    expect(older.threads[0]?.historical).toBe(true);
    expect(older.continuation).toBeDefined();
    expect(older.continuation?.caughtUp).toBeUndefined();
  });

  it("preserves the v1 IMAP delivery boundary while backfilling the original window", async () => {
    const base = changingImap();
    base.state.uidNext = 28;
    const imap = {
      ...base.imap,
      mailbox: { exists: 27, path: "INBOX", uidValidity: 100n },
      fetch: vi.fn(async function* (range: string) {
        const [start, end] = range.split(":");
        for (let uid = Number(start); uid <= Number(end); uid++)
          yield { source: Buffer.from("Subject: Invoice\r\n\r\nBody"), uid };
      }),
    };
    const sync = (token: string | null) =>
      connector(davClient(), imap).value.syncMail(credentials, token);
    const token = JSON.stringify({ version: 1, mailboxes: { INBOX: "100:27:26:0:1" } });
    expect(imapTraversal(token)).toBe("partial");
    const first = await sync(token);
    expect(
      first.threads.filter((thread) => !thread.historical).map((thread) => thread.remoteThreadId),
    ).toEqual(["INBOX:100:27"]);
    expect(first.threads.filter((thread) => thread.historical)).toHaveLength(24);
    const second = await sync(first.nextSyncToken);
    const third = await sync(second.nextSyncToken);
    const history = [...second.threads, ...third.threads];
    expect(history).toHaveLength(26);
    expect(history.every((thread) => thread.historical)).toBe(true);
    expect(imapTraversal(third.nextSyncToken)).toBe("traversed");
    imap.mailbox.uidValidity = 101n;
    expect((await sync(token)).threads.every((thread) => thread.historical)).toBe(true);
  });

  it("reports what an IMAP folder still holds once messages left it elsewhere", async () => {
    let uids = Array.from({ length: 30 }, (_, index) => index + 1);
    const base = changingImap();
    base.state.uidNext = 31;
    const imap = {
      ...base.imap,
      get mailbox() {
        return { exists: uids.length, path: "INBOX", uidValidity: 100n };
      },
      fetch: vi.fn(async function* (range: string) {
        const [first = 1, last] = range.split(":").map(Number);
        for (const uid of uids.slice(first - 1, last))
          yield { source: Buffer.from("Subject: Hello\r\n\r\nBody"), uid };
      }),
      search: vi.fn(async () => uids as number[] | false),
    };
    const { value } = connector(davClient(), imap);
    let token: string | null = null;
    const pass = async () => {
      const result = await value.syncMail(credentials, token);
      token = result.nextSyncToken;
      base.state.modseq += 1n;
      return result;
    };
    const held = (list: number[]) => [{ mailboxId: "INBOX", providerRevision: "100", uids: list }];
    // The first read compares once, and older history does not ask again.
    expect((await pass()).remainingMessages).toEqual(held(uids));
    expect((await pass()).remainingMessages).toBeUndefined();
    expect(imap.search).toHaveBeenCalledExactlyOnceWith({ all: true }, { uid: true });

    uids = uids.filter((uid) => uid !== 3 && uid !== 28);
    // A server that cannot answer proves nothing, so the next pass asks again.
    imap.search.mockResolvedValueOnce(false);
    expect((await pass()).remainingMessages).toBeUndefined();
    expect((await pass()).remainingMessages).toEqual(held(uids));
    imap.search.mockClear();

    // An arrival or a read message is not a removal.
    uids = [...uids, 31];
    base.state.uidNext = 32;
    expect((await pass()).remainingMessages).toBeUndefined();
    expect((await pass()).remainingMessages).toBeUndefined();
    expect(imap.search).not.toHaveBeenCalled();

    uids = [];
    expect((await pass()).remainingMessages).toEqual(held([]));
    expect((await pass()).remainingMessages).toBeUndefined();
  });

  it("reports a deleted or renamed IMAP folder as holding nothing", async () => {
    const { imap } = changingImap();
    const [inbox] = await imap.list();
    if (!inbox) throw new Error("The inbox fixture is missing.");
    const { value } = connector(davClient(), imap);
    imap.getMailboxLock.mockImplementation((async (path: string) => {
      imap.mailbox.path = path;
      return { release: vi.fn() };
    }) as never);
    imap.list.mockResolvedValueOnce([inbox, { ...inbox, name: "Projects", path: "Projects" }]);
    const first = await value.syncMail(credentials, null);
    expect(first.mailboxes.map((mailbox) => mailbox.id)).toEqual(["INBOX", "Projects"]);
    const second = await value.syncMail(credentials, first.nextSyncToken);
    expect(second.remainingMessages).toEqual([
      { mailboxId: "Projects", providerRevision: "100", uids: [] },
    ]);
    expect((await value.syncMail(credentials, second.nextSyncToken)).remainingMessages).toBe(
      undefined,
    );
  });

  it("treats the first arrival in an empty IMAP mailbox as live mail", async () => {
    const { imap } = changingImap();
    const { value } = connector(davClient(), imap);
    imap.mailbox.exists = 0;
    const empty = await value.syncMail(credentials, null);
    imap.mailbox.exists = 1;
    const arrival = await value.syncMail(credentials, empty.nextSyncToken);
    expect(arrival.threads).toHaveLength(1);
    expect(arrival.threads[0]?.historical).toBeUndefined();
    expect(arrival.continuation).toBeUndefined();
  });

  it("does not checkpoint an incomplete IMAP page", async () => {
    const { imap } = changingImap();
    imap.mailbox.exists = 2;
    await expect(
      connector(davClient(), imap).value.syncMail(credentials, null),
    ).rejects.toMatchObject({ code: "icloud_mailbox_page_incomplete", disposition: "retry" });
  });

  it("skips mailboxes whose CONDSTORE fingerprint is unchanged and refetches when it moves", async () => {
    const { imap, state } = changingImap();
    const { value } = connector(davClient(), imap);

    const first = await value.syncMail(credentials, null);
    expect(first).toMatchObject({ reset: true, threads: [expect.anything()] });
    expect(first.nextSyncToken).toEqual(expect.any(String));

    const unchanged = await value.syncMail(credentials, first.nextSyncToken);
    expect(unchanged).toMatchObject({
      mailboxes: [expect.objectContaining({ id: "INBOX", totalCount: 1 })],
      reset: false,
      threads: [],
    });
    expect(imap.fetch).toHaveBeenCalledTimes(1);

    state.modseq = 51n;
    const flagged = await value.syncMail(credentials, unchanged.nextSyncToken);
    expect(flagged.threads).toMatchObject([{ historical: true, remoteThreadId: "INBOX:100:7" }]);
    expect(imap.fetch).toHaveBeenCalledTimes(2);
  });

  it("always refetches when the server cannot prove a mailbox unchanged", () => {
    expect(mailboxFingerprint({ uidNext: 8, unseen: 1 }, "100", 1)).toBeNull();
    expect(mailboxFingerprint({ highestModseq: 5n }, "100", 1)).toBeNull();
    expect(mailboxFingerprint(undefined, "100", 1)).toBeNull();
    expect(mailboxFingerprint({ highestModseq: 0n, uidNext: 8, unseen: 1 }, "100", 1)).toBeNull();
    expect(mailboxFingerprint({ highestModseq: 5n, uidNext: 8 }, "100", 1)).toBe("100:8:1:0:5");
  });

  it("ignores cursors it did not write", () => {
    expect(imapTraversal(null)).toBe("unknown");
    expect(parseMailboxCursor(null)).toBeNull();
    expect(parseMailboxCursor("not json")).toBeNull();
    expect(parseMailboxCursor("null")).toBeNull();
    expect(parseMailboxCursor(JSON.stringify({ version: 2, mailboxes: {} }))).toBeNull();
    expect(parseMailboxCursor(JSON.stringify({ version: 1 }))).toBeNull();
    expect(
      parseMailboxCursor(JSON.stringify({ version: 1, mailboxes: { INBOX: "a", Bad: 3 } })),
    ).toBeNull();
  });
});
