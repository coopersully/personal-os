import {
  createICloudConnector,
  createICloudSmtpTransport,
  icalendarAllDayDates,
} from "./icloud.js";

const credentials = {
  appSpecificPassword: "xxxx-xxxx-xxxx-xxxx",
  email: "test@icloud.com",
};
const calendarId = "https://caldav.icloud.com/calendars/test/home/";
const timedIcs = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:event-1",
  "DTSTART:20260715T130000Z",
  "DTEND:20260715T140000Z",
  "SUMMARY:Focus",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");
const floatingIcs = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:event-3",
  "DTSTART:20260715T130000",
  "DTEND:20260715T140000",
  "SUMMARY:Floating",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");

function ok(status = 200, etag?: string): Response {
  return new Response(null, { ...(etag ? { headers: { etag } } : {}), status });
}

/** A CalDAV calendar that publishes no time zone of its own. */
function zonelessDav(overrides: Record<string, unknown> = {}) {
  return {
    createCalendarObject: vi.fn(async () => ok(201)),
    deleteCalendarObject: vi.fn(async () => ok(204)),
    fetchCalendarObjects: vi.fn(async () => [
      { data: timedIcs, etag: "etag-1", url: `${calendarId}event-1.ics` },
    ]),
    fetchCalendars: vi.fn(async () => [{ ctag: "ctag-1", displayName: "Home", url: calendarId }]),
    supportedReportSet: vi.fn(async () => []),
    syncCollection: vi.fn(async () => []),
    updateCalendarObject: vi.fn(async () => ok(200)),
    ...overrides,
  };
}

function connector(client: unknown, imap?: unknown) {
  return createICloudConnector({
    createDavClient: vi.fn(async () => client as never),
    ...(imap ? { createImapClient: vi.fn(() => imap as never) } : {}),
  });
}

const createInput = {
  allDay: false,
  calendarId: "11111111-1111-4111-8111-111111111111",
  endsAt: "2026-07-15T14:00:00.000Z",
  location: null,
  notes: null,
  startsAt: "2026-07-15T13:00:00.000Z",
  title: "Focus",
};

describe("iCloud SMTP transport defaults", () => {
  it("submits through Apple's STARTTLS endpoint when no endpoint is given", () => {
    const transport = createICloudSmtpTransport(credentials);
    expect(transport.options).toMatchObject({
      host: "smtp.mail.me.com",
      port: 587,
      requireTLS: true,
      secure: false,
    });
    transport.close();
  });
});

describe("iCloud all-day date projection", () => {
  it("returns the provider DATE pair only for all-day events", () => {
    expect(
      icalendarAllDayDates(
        [
          "BEGIN:VCALENDAR",
          "BEGIN:VEVENT",
          "DTSTART;VALUE=DATE:20260716",
          "DTEND;VALUE=DATE:20260718",
          "END:VEVENT",
          "END:VCALENDAR",
        ].join("\r\n"),
      ),
    ).toEqual({ start: "2026-07-16", end: "2026-07-18" });
    expect(icalendarAllDayDates(timedIcs)).toBeNull();
    expect(icalendarAllDayDates("BEGIN:VCALENDAR\r\nEND:VCALENDAR")).toBeNull();
    expect(icalendarAllDayDates("not a calendar")).toBeNull();
  });
});

describe("iCloud Calendar edge behavior", () => {
  it("falls back to UTC when neither the calendar nor the request names a zone", async () => {
    const client = zonelessDav();
    const created = await connector(client).createEvent(
      credentials,
      calendarId,
      createInput as never,
    );
    expect(created.timezone).toBe("UTC");
    expect(created.etag).toBeNull();
  });

  it("appends a new conference link after existing notes and keeps one already present", async () => {
    const client = zonelessDav();
    const value = connector(client);
    const appended = await value.createEvent(credentials, calendarId, {
      ...createInput,
      conferenceUrl: "https://meet.google.com/abc-defg-hij",
      notes: "Agenda",
      timezone: "UTC",
    });
    expect(appended.notes).toBe("Agenda\n\nhttps://meet.google.com/abc-defg-hij");
    expect(appended.conferenceUrl).toBe("https://meet.google.com/abc-defg-hij");

    const kept = await value.createEvent(credentials, calendarId, {
      ...createInput,
      conferenceUrl: "https://meet.google.com/abc-defg-hij",
      notes: "Join https://meet.google.com/abc-defg-hij",
      timezone: "UTC",
    });
    expect(kept.notes).toBe("Join https://meet.google.com/abc-defg-hij");

    const linkOnly = await value.createEvent(credentials, calendarId, {
      ...createInput,
      conferenceUrl: "https://meet.google.com/abc-defg-hij",
      timezone: "UTC",
    });
    expect(linkOnly.notes).toBe("https://meet.google.com/abc-defg-hij");
  });

  it("treats a create request without an all-day flag as timed", async () => {
    const client = zonelessDav();
    const { allDay: _allDay, ...withoutAllDay } = createInput;
    const created = await connector(client).createEvent(
      credentials,
      calendarId,
      withoutAllDay as never,
    );
    expect(created.allDay).toBe(false);
    expect(created.startsAt).toEqual(new Date("2026-07-15T13:00:00.000Z"));
  });

  it("moves a floating event in the calendar's fallback zone", async () => {
    const client = zonelessDav({
      fetchCalendarObjects: vi.fn(async () => [
        { data: floatingIcs, url: `${calendarId}event-3.ics` },
      ]),
      updateCalendarObject: vi.fn(async () => ok(200, "etag-moved")),
    });
    const updated = await connector(client).updateEvent(
      credentials,
      calendarId,
      `${calendarId}event-3.ics`,
      null,
      { startsAt: "2026-07-16T09:00:00.000Z", endsAt: "2026-07-16T10:00:00.000Z" },
    );
    expect(updated).toMatchObject({
      etag: "etag-moved",
      startsAt: new Date("2026-07-16T09:00:00.000Z"),
      endsAt: new Date("2026-07-16T10:00:00.000Z"),
      timezone: "UTC",
    });
  });

  it("projects zoneless calendars as UTC during a full reconciliation", async () => {
    const sync = await connector(zonelessDav()).syncCalendar(credentials, calendarId, null);
    expect(sync).toMatchObject({ nextSyncToken: "ctag-1", reset: true });
    expect(sync.changes[0]).toMatchObject({ event: { timezone: "UTC" }, kind: "upsert" });
  });

  it("derives a reconciliation token from object etags when the calendar has no ctag", async () => {
    const client = zonelessDav({
      fetchCalendars: vi.fn(async () => [{ displayName: "Home", url: calendarId.slice(0, -1) }]),
      fetchCalendarObjects: vi.fn(async () => [
        { data: timedIcs, etag: "etag-1", url: `${calendarId}event-1.ics` },
        { data: timedIcs, url: `${calendarId}event-2.ics` },
      ]),
    });
    const sync = await connector(client).syncCalendar(credentials, calendarId.slice(0, -1), null);
    expect(sync.nextSyncToken).toBe("2:etag-1,");
    expect(sync.changes).toHaveLength(2);
  });

  it("rejects a full reconciliation that returns an event outside the calendar", async () => {
    const client = zonelessDav({
      fetchCalendarObjects: vi.fn(async () => [
        { data: timedIcs, url: "https://attacker.example/calendars/event-1.ics" },
      ]),
    });
    await expect(
      connector(client).syncCalendar(credentials, calendarId, null),
    ).rejects.toMatchObject({ code: "icloud_calendar_object_url_invalid", status: 502 });
  });

  it("reconciles fully when a first collection sync is invalidated", async () => {
    const client = zonelessDav({
      supportedReportSet: vi.fn(async () => ["sync-collection"]),
      syncCollection: vi.fn(async () => [{ href: `${calendarId}event-1.ics`, status: 410 }]),
    });
    await expect(connector(client).syncCalendar(credentials, calendarId, null)).resolves.toEqual(
      expect.objectContaining({ nextSyncToken: "ctag-1", reset: true }),
    );
    expect(client.syncCollection).toHaveBeenCalledOnce();
  });

  it("classifies a client-side collection rejection as an operator problem", async () => {
    const client = zonelessDav({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => [
        { href: `${calendarId}event-1.ics`, ok: false, status: 422, statusText: "Bad" },
      ]),
    });
    await expect(
      connector(client).syncCalendar(credentials, calendarId, "opaque"),
    ).rejects.toMatchObject({
      category: "invalid_response",
      code: "icloud_calendar_sync_rejected",
      disposition: "operator",
      status: 422,
    });
  });

  it("projects incremental changes for a zoneless calendar as UTC", async () => {
    const client = zonelessDav({
      supportedReportSet: vi.fn(async () => ["syncCollection"]),
      syncCollection: vi.fn(async () => [
        {
          href: `${calendarId}event-1.ics`,
          ok: true,
          raw: { multistatus: { syncToken: "next" } },
          status: 200,
        },
      ]),
    });
    const sync = await connector(client).syncCalendar(credentials, calendarId, "opaque");
    expect(sync).toMatchObject({ nextSyncToken: "next", reset: false });
    expect(sync.changes[0]).toMatchObject({ event: { timezone: "UTC" }, kind: "upsert" });
  });

  it("reports the caller's cancellation when it lands while the DAV client opens", async () => {
    const controller = new AbortController();
    const reason = new Error("quiescing");
    const value = createICloudConnector({
      createDavClient: vi.fn(async () => {
        controller.abort(reason);
        throw new Error("socket reset");
      }),
    });
    await expect(value.listCalendars(credentials, { signal: controller.signal })).rejects.toBe(
      reason,
    );
  });
});

describe("iCloud Mail edge behavior", () => {
  it("rejects a message locator that does not name a mailbox UID", async () => {
    const value = connector(zonelessDav(), { connect: vi.fn() });
    await expect(value.readMailHtml?.(credentials, "not-a-locator")).rejects.toMatchObject({
      category: "not_found",
      code: "icloud_mail_attachment_not_found",
    });
  });

  it("returns empty HTML for a plain-text message", async () => {
    const imap = {
      close: vi.fn(),
      connect: vi.fn(async () => undefined),
      fetch: vi.fn(async function* () {
        yield { source: Buffer.from("Content-Type: text/plain\r\n\r\nJust text") };
      }),
      getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
      mailbox: { path: "INBOX", uidValidity: 10n },
      on: vi.fn(),
    };
    await expect(
      connector(zonelessDav(), imap).readMailHtml?.(credentials, "INBOX:10:7"),
    ).resolves.toBe("");
  });

  it("pins person-supplied servers before connecting and refuses literal addresses", async () => {
    const createImapClient = vi.fn((_credentials: unknown) => ({}) as never);
    const literal = createICloudConnector({
      createImapClient,
      mailBrand: { codePrefix: "imap", label: "Mail server" } as never,
    });
    await expect(
      literal.readMailHtml?.(
        { ...credentials, imap: { host: "192.0.2.10", port: 993, security: "tls" } } as never,
        "INBOX:10:7",
      ),
    ).rejects.toMatchObject({ code: "imap_mail_server_host_invalid" });
    expect(createImapClient).not.toHaveBeenCalled();

    const lookupMailHost = vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]);
    const submitOnly = createICloudConnector({
      createImapClient,
      lookupMailHost,
      mailBrand: { codePrefix: "imap", label: "Mail server" } as never,
    });
    await expect(
      submitOnly.readMailHtml?.(
        {
          ...credentials,
          smtp: { host: "smtp.example.com", port: 465, security: "tls" },
        } as never,
        "INBOX:10:7",
      ),
    ).rejects.toBeDefined();
    expect(lookupMailHost).toHaveBeenCalledWith("smtp.example.com");
    expect(createImapClient).toHaveBeenCalledWith(
      expect.objectContaining({
        smtp: expect.objectContaining({ address: "93.184.216.34", host: "smtp.example.com" }),
      }),
    );
    expect(createImapClient.mock.calls.at(-1)?.[0]).not.toHaveProperty("imap");

    await expect(
      submitOnly.readMailHtml?.(
        {
          ...credentials,
          imap: { host: "imap.example.com", port: 993, security: "tls" },
        } as never,
        "INBOX:10:7",
      ),
    ).rejects.toBeDefined();
    expect(createImapClient.mock.calls.at(-1)?.[0]).not.toHaveProperty("smtp");
    expect(createImapClient.mock.calls.at(-1)?.[0]).toMatchObject({
      imap: { address: "93.184.216.34", host: "imap.example.com" },
    });
  });

  function idleClient(overrides: Record<string, unknown> = {}) {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const client = {
      close: vi.fn(),
      connect: vi.fn(async () => undefined),
      emit: (event: string, ...args: unknown[]) => {
        for (const listener of listeners.get(event) ?? []) listener(...args);
      },
      idle: vi.fn(async () => undefined),
      logout: vi.fn(async () => undefined),
      mailboxOpen: vi.fn(async () => ({ path: "INBOX" })),
      on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        const set = listeners.get(event) ?? new Set();
        set.add(listener);
        listeners.set(event, set);
      }),
      removeListener: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.get(event)?.delete(listener);
      }),
      ...overrides,
    };
    return client;
  }

  it("logs out after IDLE ends normally", async () => {
    const client = idleClient();
    await expect(
      connector(zonelessDav(), client).listenForMailChanges?.(credentials, vi.fn()),
    ).resolves.toBeUndefined();
    expect(client.logout).toHaveBeenCalledOnce();
    expect(client.close).not.toHaveBeenCalled();
  });

  it("surfaces a failed IDLE connection without logging out", async () => {
    const client = idleClient({
      connect: vi.fn(async () => {
        throw { authenticationFailed: true };
      }),
    });
    await expect(
      connector(zonelessDav(), client).listenForMailChanges?.(credentials, vi.fn()),
    ).rejects.toMatchObject({ category: "authorization", disposition: "reconnect" });
    expect(client.logout).not.toHaveBeenCalled();
  });

  it("ends without a provider failure when the caller cancels during connect", async () => {
    const controller = new AbortController();
    const client = idleClient({
      connect: vi.fn(async () => {
        controller.abort();
        throw new Error("socket closed by abort");
      }),
    });
    await expect(
      connector(zonelessDav(), client).listenForMailChanges?.(credentials, vi.fn(), {
        signal: controller.signal,
      }),
    ).resolves.toBeUndefined();
    expect(client.close).toHaveBeenCalledOnce();
  });

  it("surfaces a failed logout after a clean IDLE session", async () => {
    const client = idleClient({
      logout: vi.fn(async () => {
        throw new Error("socket reset");
      }),
    });
    await expect(
      connector(zonelessDav(), client).listenForMailChanges?.(credentials, vi.fn()),
    ).rejects.toMatchObject({ category: "transport", disposition: "retry" });
  });

  it("ends quietly when the provider closes the IDLE socket", async () => {
    const client = idleClient();
    client.idle.mockImplementation(
      () =>
        new Promise<undefined>(() => {
          queueMicrotask(() => client.emit("close"));
        }),
    );
    await expect(
      connector(zonelessDav(), client).listenForMailChanges?.(credentials, vi.fn()),
    ).resolves.toBeUndefined();
    expect(client.close).toHaveBeenCalledOnce();
    expect(client.logout).not.toHaveBeenCalled();
  });

  it("surfaces a provider error emitted during IDLE", async () => {
    const client = idleClient();
    client.idle.mockImplementation(
      () =>
        new Promise<undefined>(() => {
          queueMicrotask(() => client.emit("error", new Error("connection lost")));
        }),
    );
    await expect(
      connector(zonelessDav(), client).listenForMailChanges?.(credentials, vi.fn()),
    ).rejects.toMatchObject({ category: "transport" });
  });
});

describe("iCloud look through Mail edge behavior", () => {
  it("treats an unselected mailbox and a missing search result as empty identity", async () => {
    const fetched: string[] = [];
    const imap = {
      close: vi.fn(),
      connect: vi.fn(async () => undefined),
      fetch: vi.fn(async function* (range: string, query: { source?: unknown }) {
        fetched.push(range);
        if (query.source) {
          yield { uid: 2, source: Buffer.from("Content-Type: image/png\r\n\r\nAAAA") };
          yield { uid: 3, source: Buffer.from("Content-Type: text/html\r\n\r\n<p></p>") };
          return;
        }
        yield { uid: 2, internalDate: new Date("2026-11-02T00:00:00Z") };
        yield {
          uid: 3,
          internalDate: new Date("2026-11-03T00:00:00Z"),
          envelope: { from: [{ address: "alerts@bank.com" }], subject: "Bill" },
        };
      }),
      getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
      list: vi.fn(async () => [{ flags: new Set<string>(), path: "INBOX" }]),
      mailbox: false,
      on: vi.fn(),
      search: vi
        .fn()
        .mockResolvedValueOnce([2, 3])
        .mockResolvedValueOnce(undefined)
        .mockResolvedValue(false),
    };
    const page = await connector(zonelessDav(), imap).scanMailPage?.(credentials, {
      cursor: null,
      maxBodies: 5,
      open: () => true,
      pageSize: 5,
      senderDomains: ["bank.com"],
      since: new Date("2026-10-01T00:00:00Z"),
      subjects: ["bill"],
    });
    expect(page).toMatchObject({ examined: 2, total: 2, cursor: null });
    expect(page?.opened.map((message) => [message.remoteMessageId, message.text])).toEqual([
      ["INBOX:0:2", ""],
      ["INBOX:0:3", "<p></p>"],
    ]);
    expect(page?.opened[0]).toMatchObject({ from: "", subject: "", remoteThreadId: "INBOX:0:2" });
  });
});
