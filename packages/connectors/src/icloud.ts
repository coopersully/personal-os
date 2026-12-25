import { randomUUID } from "node:crypto";
import {
  type CreateEventInput,
  localDateTimeToUtc,
  type MailAddress,
  normalizeProviderAllDayRange,
  providerAllDayDate,
  providerAllDayEndDate,
  type UpdateEventInput,
} from "@personal-os/domain";
import ICAL from "ical.js";
import { type FetchMessageObject, ImapFlow, type SearchObject } from "imapflow";
import { type AddressObject, simpleParser } from "mailparser";
import nodemailer, { type SendMailOptions } from "nodemailer";
import { createDAVClient, type DAVCalendar, type DAVCalendarObject, type DAVResponse } from "tsdav";
import { z } from "zod";
import {
  type AppPasswordProviderBrand,
  ConnectorError,
  classifyICloudError,
  ICLOUD_PROVIDER_BRAND,
} from "./failures.js";
import { PROVIDER_REQUEST_TIMEOUT_MS } from "./http.js";
import {
  boundFlatMailAttachments,
  calendarAttachmentProjectionOverflow,
  MAIL_SEARCH_TEXT_LIMIT,
  MAX_MAIL_HTML_BYTES,
  MAX_MAIL_MIME_PARTS_PER_MESSAGE,
  MAX_MAIL_SOURCE_BYTES,
  redactedProjectionOverflowPartId,
} from "./mail-attachments.js";
import { DISABLED_EXTENDED_MAIL_MIME, mailDeliveryMime } from "./mail-delivery-mime.js";
import { type MailHostLookup, resolveMailServerEndpoint } from "./mail-server.js";
import type {
  ICloudConnector,
  ICloudCredentials,
  ImapScanCursor,
  MailScanPage,
  MailSearchHeader,
  MailSearchMessage,
  MailSyncResult,
  NormalizedRemoteEvent,
  NormalizedRemoteMailThread,
  ProviderOperationOptions,
  RemoteCalendar,
  RemoteEventChange,
  RemoteMailbox,
} from "./types.js";
import {
  extractConferenceUrl,
  MailSendPreAcceptanceError,
  throwIfProviderOperationCancelled,
} from "./types.js";

type DavClient = Awaited<ReturnType<typeof createDAVClient>>;
type ImapClient = Pick<
  ImapFlow,
  | "connect"
  | "close"
  | "fetch"
  | "getMailboxLock"
  | "idle"
  | "list"
  | "logout"
  | "mailboxOpen"
  | "messageFlagsAdd"
  | "messageFlagsRemove"
  | "messageMove"
  | "mailbox"
  | "on"
  | "removeListener"
> &
  Partial<Pick<ImapFlow, "search">>;

type ICloudConnectorOptions = {
  createDavClient?: (
    credentials: ICloudCredentials,
    operation?: ProviderOperationOptions,
  ) => Promise<DavClient>;
  /** Network used by the default CalDAV client; tests replace the global one. */
  davFetch?: typeof globalThis.fetch;
  createImapClient?: (credentials: ICloudCredentials) => ImapClient;
  createSmtpTransport?: (credentials: ICloudCredentials) => {
    close: () => void;
    sendMail: (input: SendMailOptions) => Promise<unknown>;
    verify?: () => Promise<unknown>;
  };
  /** Mail failure naming; generic IMAP reuses these mail paths under its own codes. */
  mailBrand?: AppPasswordProviderBrand;
  /** Resolver for person-supplied mail servers; tests replace the system resolver. */
  lookupMailHost?: MailHostLookup;
};

export function createICloudSmtpTransport(
  credentials: ICloudCredentials,
  endpoint: { host?: string; port?: number } = {},
) {
  if (credentials.smtp) return createMailServerSmtpTransport(credentials, credentials.smtp);
  return nodemailer.createTransport({
    auth: { pass: credentials.appSpecificPassword, user: credentials.email },
    connectionTimeout: PROVIDER_REQUEST_TIMEOUT_MS,
    greetingTimeout: 10_000,
    host: endpoint.host ?? "smtp.mail.me.com",
    port: endpoint.port ?? 587,
    requireTLS: true,
    secure: false,
    socketTimeout: 45_000,
  });
}

/** SMTP submission to a person-supplied server, pinned to its resolved public address. */
function createMailServerSmtpTransport(
  credentials: ICloudCredentials,
  server: NonNullable<ICloudCredentials["smtp"]>,
) {
  const implicitTls = server.security === "tls";
  return nodemailer.createTransport({
    auth: {
      pass: credentials.appSpecificPassword,
      user: credentials.username ?? credentials.email,
    },
    connectionTimeout: PROVIDER_REQUEST_TIMEOUT_MS,
    greetingTimeout: 10_000,
    host: server.address ?? server.host,
    port: server.port,
    requireTLS: !implicitTls,
    secure: implicitTls,
    socketTimeout: 45_000,
    tls: { servername: server.host },
  });
}

const MAX_CALDAV_SYNC_PAGES = 10;
const MAX_CALDAV_SYNC_RESOURCES = 500;
const MAX_CALDAV_MULTIGET_RESOURCES = 100;
const MAX_CALDAV_SYNC_TOKEN_LENGTH = 8_192;
/**
 * Mailer errors that mean the server never took the message: sign-in, TLS, host name, recipient or
 * content refused. A lost connection or a timeout is not here, because it can follow the message.
 */
const SMTP_REFUSALS = new Set(["EAUTH", "EDNS", "EENVELOPE", "EMESSAGE", "ETLS"]);
/** Sender domains in one IMAP search; each extra domain nests one more OR. */
const IMAP_SCAN_DOMAINS_PER_SEARCH = 15;
/** A statement or alert body larger than this is skipped rather than opened. */
const IMAP_SCAN_SOURCE_BYTES = 1_024 * 1_024;
/** The UIDs one look keeps per folder, newest first. */
const IMAP_SCAN_UIDS_PER_FOLDER = 2_000;

/**
 * Signs in to iCloud Calendar. tsdav reports a refused sign-in as a plain Error without a status, so
 * a wrong app password would look like a network failure and be retried forever. Keep the status of
 * the last answer and attach it to the failure. tsdav tries several addresses, so a refusal at one
 * stands when the next only lacks the page.
 */
async function signInToICloudCalendar(
  credentials: ICloudCredentials,
  operation: ProviderOperationOptions | undefined,
  davFetch: typeof globalThis.fetch,
): Promise<DavClient> {
  let lastStatus: number | null = null;
  let refused = false;
  try {
    return await createDAVClient({
      authMethod: "Basic",
      credentials: {
        password: credentials.appSpecificPassword,
        username: credentials.email,
      },
      defaultAccountType: "caldav",
      fetch: async (input, init) => {
        const refusedBefore = refused;
        lastStatus = null;
        refused = false;
        const response = await davFetch(input, init);
        lastStatus = response.status;
        refused = response.status === 401 || (refusedBefore && response.status === 404);
        return response;
      },
      ...(operation?.signal ? { fetchOptions: { signal: operation.signal } } : {}),
      serverUrl: "https://caldav.icloud.com",
    });
  } catch (error) {
    if (lastStatus === null || lastStatus < 400) throw error;
    throw Object.assign(new Error("iCloud Calendar refused the sign-in.", { cause: error }), {
      status: refused ? 401 : lastStatus,
    });
  }
}

export function createICloudConnector(options: ICloudConnectorOptions = {}): ICloudConnector {
  const davFactory =
    options.createDavClient ??
    ((credentials: ICloudCredentials, operation?: ProviderOperationOptions) =>
      signInToICloudCalendar(credentials, operation, options.davFetch ?? globalThis.fetch));
  /* v8 ignore start -- default factories are exercised only against Apple's live services */
  const imapFactory =
    options.createImapClient ??
    ((credentials: ICloudCredentials) => {
      const server = credentials.imap;
      if (server) {
        // A person-supplied server: connect to the pinned address, verify TLS against the name.
        return new ImapFlow({
          auth: {
            pass: credentials.appSpecificPassword,
            user: credentials.username ?? credentials.email,
          },
          connectionTimeout: PROVIDER_REQUEST_TIMEOUT_MS,
          ...(server.security === "starttls" ? { doSTARTTLS: true } : {}),
          greetingTimeout: 10_000,
          host: server.address ?? server.host,
          logger: false,
          port: server.port,
          secure: server.security === "tls",
          servername: server.host,
          socketTimeout: 60_000,
        });
      }
      return new ImapFlow({
        auth: { pass: credentials.appSpecificPassword, user: credentials.email },
        connectionTimeout: PROVIDER_REQUEST_TIMEOUT_MS,
        greetingTimeout: 10_000,
        host: "imap.mail.me.com",
        logger: false,
        port: 993,
        secure: true,
        socketTimeout: 60_000,
      });
    });
  /* v8 ignore stop */
  const brand = options.mailBrand ?? ICLOUD_PROVIDER_BRAND;
  const brandNoun = brand.codePrefix === "icloud" ? "iCloud " : "";
  const mailError = (error: unknown) => classifyICloudError("mail", error, brand);

  /** Pins person-supplied IMAP and SMTP servers to public addresses before any socket opens. */
  async function pinned(credentials: ICloudCredentials): Promise<ICloudCredentials> {
    if (!credentials.imap && !credentials.smtp) return credentials;
    const resolve = (endpoint: NonNullable<ICloudCredentials["imap"]>) =>
      resolveMailServerEndpoint(endpoint, {
        codePrefix: brand.codePrefix,
        label: brand.label,
        ...(options.lookupMailHost ? { lookupHost: options.lookupMailHost } : {}),
      });
    return {
      ...credentials,
      ...(credentials.imap ? { imap: await resolve(credentials.imap) } : {}),
      ...(credentials.smtp ? { smtp: await resolve(credentials.smtp) } : {}),
    };
  }
  async function imapClient(credentials: ICloudCredentials): Promise<ImapClient> {
    try {
      return imapFactory(await pinned(credentials));
    } catch (error) {
      throw mailError(error);
    }
  }

  async function dav(
    credentials: ICloudCredentials,
    operation?: ProviderOperationOptions,
  ): Promise<DavClient> {
    try {
      throwIfProviderOperationCancelled(operation);
      return await davFactory(credentials, operation);
    } catch (error) {
      if (operation?.signal?.aborted) throw operation.signal.reason;
      throw providerError("calendar", error);
    }
  }

  async function calendarByUrl(
    client: DavClient,
    remoteCalendarId: string,
    operation?: ProviderOperationOptions,
  ): Promise<DAVCalendar> {
    throwIfProviderOperationCancelled(operation);
    const calendars = await client.fetchCalendars(fetchOptions(operation));
    const calendar = calendars.find((item) => item.url === remoteCalendarId);
    if (!calendar) {
      throw new ConnectorError({
        category: "not_found",
        code: "icloud_calendar_not_found",
        disposition: "operator",
        message: "The iCloud calendar no longer exists.",
        status: 404,
      });
    }
    return calendar;
  }

  const attachmentError = (
    message: string,
    category: "not_found" | "invalid_response" = "not_found",
  ) =>
    new ConnectorError({
      category,
      code: `${brand.codePrefix}_mail_attachment_${category}`,
      disposition: "operator",
      message,
      status: category === "not_found" ? 404 : 502,
    });
  async function readMessage(
    credentials: ICloudCredentials,
    messageId: string,
    operation?: ProviderOperationOptions,
  ) {
    const match = /^(.*):([0-9]+):([0-9]+)$/.exec(messageId);
    if (!match) throw attachmentError("Message locator is unavailable.");
    const client = await imapClient(credentials);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      try {
        client.close();
      } catch {
        /* Socket already closed. */
      }
    };
    let rejectProvider!: (error: unknown) => void;
    const providerFailure = new Promise<never>((_resolve, reject) => {
      rejectProvider = reject;
    });
    void providerFailure.catch(() => undefined);
    // Keep the listener through socket shutdown, which can emit a late error.
    client.on("error", (error: Error) => {
      rejectProvider(error);
      close();
    });
    const read = <T>(pending: Promise<T>) => Promise.race([pending, providerFailure]);
    const abort = () => {
      rejectProvider(operation?.signal?.reason ?? new Error("Attachment download cancelled."));
      close();
    };
    const timeout = setTimeout(() => {
      rejectProvider(
        new ConnectorError({
          category: "transport",
          code: `${brand.codePrefix}_mail_attachment_timeout`,
          disposition: "retry",
          message: "Attachment download timed out.",
          status: 504,
        }),
      );
      close();
    }, 15_000);
    operation?.signal?.addEventListener("abort", abort, { once: true });
    try {
      throwIfProviderOperationCancelled(operation);
      await read(client.connect());
      const lock = await read(client.getMailboxLock(match[1] ?? ""));
      try {
        if (!client.mailbox || String(client.mailbox.uidValidity) !== match[2])
          throw attachmentError("The mailbox changed. Sync Mail and try again.");
        let message: FetchMessageObject | undefined;
        await read(
          (async () => {
            for await (const fetched of client.fetch(
              match[3] ?? "",
              { source: { maxLength: MAX_MAIL_SOURCE_BYTES + 1 }, size: true },
              { uid: true },
            )) {
              message = fetched;
            }
          })(),
        );
        if (!message?.source) throw attachmentError("The message is no longer available.");
        if (
          (message.size ?? message.source.length) > MAX_MAIL_SOURCE_BYTES ||
          message.source.length > MAX_MAIL_SOURCE_BYTES
        )
          throw attachmentError("The message exceeds the download limit.", "invalid_response");
        return await read(simpleParser(message.source));
      } finally {
        lock.release();
      }
    } catch (error) {
      if (operation?.signal?.aborted) throw operation.signal.reason;
      throw mailError(error);
    } finally {
      clearTimeout(timeout);
      operation?.signal?.removeEventListener("abort", abort);
      close();
    }
  }
  return {
    async readMailHtml(credentials, messageId, operation) {
      const { html } = await readMessage(credentials, messageId, operation);
      return html && Buffer.byteLength(html) <= MAX_MAIL_HTML_BYTES ? html : "";
    },
    async downloadMailAttachment(credentials, messageId, attachment, operation) {
      const part = attachment.providerPartId ?? attachment.id;
      const suffix = part.startsWith(`${messageId}:`) ? part.slice(messageId.length + 1) : "";
      const index = /^[0-9]+$/.test(suffix) ? Number(suffix) : -1;
      if (!Number.isSafeInteger(index) || index < 0)
        throw attachmentError("Attachment locator is unavailable.");
      const parsed = await readMessage(credentials, messageId, operation);
      const file = parsed.attachments[index];
      if (!file) throw attachmentError("The attachment is no longer available.");
      return file.content;
    },
    async listenForMailChanges(credentials, onChange, operation) {
      throwIfProviderOperationCancelled(operation);
      const client = await imapClient(credentials);
      let connected = false;
      let closed = false;
      let settleEvent: (() => void) | undefined;
      let rejectEvent: ((error: Error) => void) | undefined;
      const eventEnd = new Promise<void>((resolveEvent, reject) => {
        settleEvent = resolveEvent;
        rejectEvent = reject;
      });
      const signalChange = () => {
        void Promise.resolve(onChange()).catch(() => undefined);
      };
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          client.close();
        } catch {
          // Closing an already-failed IDLE socket is best effort.
        }
        settleEvent?.();
      };
      const providerClosed = () => close();
      const providerFailed = (error: Error) => rejectEvent?.(error);
      const abort = () => close();
      const sessionTimeout = setTimeout(close, 25 * 60_000);
      operation?.signal?.addEventListener("abort", abort, { once: true });
      client.on("exists", signalChange);
      client.on("expunge", signalChange);
      client.on("flags", signalChange);
      client.on("close", providerClosed);
      client.on("error", providerFailed);
      let failure: ConnectorError | undefined;
      try {
        await client.connect();
        connected = true;
        throwIfProviderOperationCancelled(operation);
        await client.mailboxOpen("INBOX");
        await Promise.race([client.idle().then(() => undefined), eventEnd]);
      } catch (error) {
        if (!operation?.signal?.aborted) failure = mailError(error);
      } finally {
        clearTimeout(sessionTimeout);
        operation?.signal?.removeEventListener("abort", abort);
        client.removeListener("exists", signalChange);
        client.removeListener("expunge", signalChange);
        client.removeListener("flags", signalChange);
        client.removeListener("close", providerClosed);
        client.removeListener("error", providerFailed);
        if (operation?.signal?.aborted || closed) close();
        else if (connected) {
          try {
            await client.logout();
          } catch (error) {
            failure ??= mailError(error);
          }
        }
      }
      if (failure) throw failure;
    },

    async createEvent(credentials, remoteCalendarId, input) {
      const client = await dav(credentials);
      const calendar = await calendarByUrl(client, remoteCalendarId);
      const uid = randomUUID();
      const filename = `${uid}.ics`;
      const data = eventDocument(uid, input);
      const response = await client.createCalendarObject({ calendar, filename, iCalString: data });
      if (!response.ok) {
        throw new ConnectorError({
          category: "rejected",
          code: "icloud_calendar_create_rejected",
          disposition: "operator",
          message: "iCloud rejected the new calendar event.",
          status: response.status,
        });
      }
      const remoteEventId = new URL(filename, calendar.url).toString();
      const etag = response.headers.get("etag") ?? undefined;
      return ownCalendarEvent(
        { data, ...(etag ? { etag } : {}), url: remoteEventId },
        caldavTimezoneId(calendar.timezone) ?? input.timezone ?? "UTC",
      );
    },

    async deleteEvent(credentials, remoteEventId, etag) {
      const client = await dav(credentials);
      const response = await client.deleteCalendarObject({
        calendarObject: { ...(etag ? { etag } : {}), url: remoteEventId },
      });
      if (!response.ok && response.status !== 404) {
        throw new ConnectorError({
          category: "rejected",
          code: "icloud_calendar_delete_rejected",
          disposition: "operator",
          message: "iCloud rejected the calendar event deletion.",
          status: response.status,
        });
      }
    },

    async listCalendars(credentials, operation) {
      const client = await dav(credentials, operation);
      throwIfProviderOperationCancelled(operation);
      const calendars = await client.fetchCalendars(fetchOptions(operation));
      return calendars.filter(holdsEvents).map(remoteCalendar);
    },

    async syncCalendar(credentials, remoteCalendarId, syncToken, operation) {
      try {
        const client = await dav(credentials, operation);
        const calendar = await calendarByUrl(client, remoteCalendarId, operation);
        throwIfProviderOperationCancelled(operation);
        const reports = await client.supportedReportSet({
          collection: calendar,
          ...fetchOptions(operation),
        });
        const supportsCollectionSync = reports.some(
          (report) => report.toLowerCase().replaceAll(/[^a-z]/g, "") === "synccollection",
        );
        if (!supportsCollectionSync) {
          return await fullCalendarSync(client, calendar, operation);
        }

        async function syncCollection(
          activeSyncToken: string | null,
        ): Promise<{ changes: RemoteEventChange[]; nextSyncToken: string; reset: boolean }> {
          const changedResources = new Map<string, "changed" | "deleted">();
          let requestToken = activeSyncToken ?? undefined;
          let nextSyncToken: string | null = null;
          let completed = false;
          for (let page = 0; page < MAX_CALDAV_SYNC_PAGES; page += 1) {
            throwIfProviderOperationCancelled(operation);
            const responses = await client.syncCollection({
              props: { "d:getetag": {} },
              syncLevel: 1,
              ...(requestToken ? { syncToken: requestToken } : {}),
              url: calendar.url,
              ...fetchOptions(operation),
            });
            if (
              responses.some(
                (response) =>
                  response.status === 409 || response.status === 410 || syncTokenRefused(response),
              )
            ) {
              return activeSyncToken
                ? syncCollection(null)
                : fullCalendarSync(client, calendar, operation);
            }
            let truncated = false;
            for (const response of responses) {
              if (response.status === 507) {
                truncated = true;
                continue;
              }
              if (response.status === 401 || response.status === 403) {
                throw providerError("calendar", { status: response.status });
              }
              if (response.status !== 404 && !response.ok) {
                throw new ConnectorError({
                  category: response.status >= 500 ? "temporary" : "invalid_response",
                  code: "icloud_calendar_sync_rejected",
                  disposition: response.status >= 500 ? "retry" : "operator",
                  message: "iCloud Calendar could not synchronize this calendar.",
                  status: response.status,
                });
              }
              if (!response.href) continue;
              const objectUrl = safeCalendarObjectUrl(response.href, calendar.url);
              if (!objectUrl) {
                return await fullCalendarSync(client, calendar, operation);
              }
              changedResources.set(objectUrl, response.status === 404 ? "deleted" : "changed");
              if (changedResources.size > MAX_CALDAV_SYNC_RESOURCES) {
                return await fullCalendarSync(client, calendar, operation);
              }
            }

            const responseToken = collectionSyncToken(responses);
            if (!responseToken) {
              return await fullCalendarSync(client, calendar, operation);
            }

            nextSyncToken = responseToken;
            if (!truncated) {
              completed = true;
              break;
            }
            if (responseToken === requestToken) {
              return await fullCalendarSync(client, calendar, operation);
            }
            requestToken = responseToken;
          }
          if (!completed || !nextSyncToken) {
            return await fullCalendarSync(client, calendar, operation);
          }

          const changedUrls = [...changedResources]
            .filter(([, state]) => state === "changed")
            .map(([url]) => url);
          const objects: DAVCalendarObject[] = [];
          for (
            let offset = 0;
            offset < changedUrls.length;
            offset += MAX_CALDAV_MULTIGET_RESOURCES
          ) {
            throwIfProviderOperationCancelled(operation);
            const objectUrls = changedUrls.slice(offset, offset + MAX_CALDAV_MULTIGET_RESOURCES);
            const expectedUrls = new Set(objectUrls);
            const fetched = await client.fetchCalendarObjects({
              calendar,
              objectUrls,
              ...fetchOptions(operation),
            });
            for (const object of fetched) {
              const objectUrl = safeCalendarObjectUrl(object.url, calendar.url);
              if (!objectUrl || !expectedUrls.has(objectUrl)) {
                return await fullCalendarSync(client, calendar, operation);
              }
              objects.push({ ...object, url: objectUrl });
              expectedUrls.delete(objectUrl);
            }
            if (expectedUrls.size > 0) {
              return await fullCalendarSync(client, calendar, operation);
            }
          }
          const changes: RemoteEventChange[] = objects
            .filter((object): object is DAVCalendarObject & { data: string } =>
              Boolean(typeof object.data === "string" && object.data.includes("BEGIN:VEVENT")),
            )
            .map((object) => ({
              event: ownCalendarEvent(object, caldavTimezoneId(calendar.timezone) ?? "UTC"),
              kind: "upsert" as const,
            }));
          for (const [remoteEventId, state] of changedResources) {
            if (state === "deleted") changes.push({ kind: "delete", remoteEventId });
          }
          return { changes, nextSyncToken, reset: activeSyncToken === null };
        }

        return await syncCollection(syncToken);
      } catch (error) {
        if (operation?.signal?.aborted) throw operation.signal.reason;
        throw providerError("calendar", error);
      }
    },

    /**
     * One page of a look through Mail. Searches the inbox and archive since `since` by subject
     * and, a few domains at a time, by sender; reads each match's envelope; and opens a body only
     * when `open` accepts its sender. The connection is always closed.
     */
    async scanMailPage(credentials, query, operation): Promise<MailScanPage<ImapScanCursor>> {
      throwIfProviderOperationCancelled(operation);
      const client = imapFactory(credentials);
      const close = () => {
        try {
          client.close();
        } catch {
          // A failed or already-destroyed socket must not escape abort dispatch.
        }
      };
      const abort = () => close();
      operation?.signal?.addEventListener("abort", abort, { once: true });
      client.on("error", () => close());
      try {
        await client.connect();
        throwIfProviderOperationCancelled(operation);
        const folders = (await client.list()).filter(
          (mailbox) =>
            !mailbox.flags.has("\\Noselect") &&
            (mailbox.path.toUpperCase() === "INBOX" || mailbox.specialUse === "\\Archive"),
        );
        const searches: SearchObject[] = [
          { since: query.since, or: query.subjects.map((subject) => ({ subject })) },
        ];
        for (
          let offset = 0;
          offset < query.senderDomains.length;
          offset += IMAP_SCAN_DOMAINS_PER_SEARCH
        ) {
          const domains = query.senderDomains.slice(offset, offset + IMAP_SCAN_DOMAINS_PER_SEARCH);
          const [only] = domains;
          searches.push(
            domains.length === 1 && only
              ? { since: query.since, from: only }
              : { since: query.since, or: domains.map((from) => ({ from })) },
          );
        }
        // Every folder is searched each page, so the total stays honest as mail arrives.
        const matches: Array<{ path: string; validity: string; uids: number[] }> = [];
        for (const folder of folders) {
          throwIfProviderOperationCancelled(operation);
          const lock = await client.getMailboxLock(folder.path);
          try {
            const validity = client.mailbox ? String(client.mailbox.uidValidity) : "0";
            const matched = new Set<number>();
            for (const criteria of searches) {
              throwIfProviderOperationCancelled(operation);
              for (const uid of (await client.search?.(criteria, { uid: true })) || [])
                matched.add(uid);
            }
            matches.push({
              path: folder.path,
              validity,
              uids: [...matched].sort((a, b) => b - a).slice(0, IMAP_SCAN_UIDS_PER_FOLDER),
            });
          } finally {
            lock.release();
          }
        }
        const total = matches.reduce((sum, folder) => sum + folder.uids.length, 0);
        const cursor = query.cursor;
        for (let index = cursor?.folder ?? 0; index < matches.length; index += 1) {
          const folder = matches[index];
          if (!folder) break;
          // Resume below the cursor's UID only in the same folder with the same UIDVALIDITY.
          const resume =
            cursor &&
            cursor.folder === index &&
            cursor.path === folder.path &&
            cursor.uidValidity === folder.validity
              ? cursor.below
              : null;
          const remaining = folder.uids.filter((uid) => resume === null || uid < resume);
          const page = remaining.slice(0, Math.max(1, query.pageSize));
          if (!page.length) continue;
          throwIfProviderOperationCancelled(operation);
          const lock = await client.getMailboxLock(folder.path);
          try {
            const validity = client.mailbox ? String(client.mailbox.uidValidity) : "0";
            // The folder was renumbered since the search: start it again under its new UIDVALIDITY.
            // The cursor changes, so the caller reads this as progress rather than a stall.
            if (validity !== folder.validity)
              return {
                examined: 0,
                total,
                opened: [],
                cursor: { folder: index, path: folder.path, uidValidity: validity, below: null },
              };
            const headers: Array<MailSearchHeader & { uid: number }> = [];
            for await (const message of client.fetch(
              page.join(","),
              { envelope: true, internalDate: true, threadId: true, uid: true },
              { uid: true },
            )) {
              throwIfProviderOperationCancelled(operation);
              const sender = message.envelope?.from?.[0];
              const id = `${folder.path}:${validity}:${message.uid}`;
              headers.push({
                uid: message.uid,
                remoteMessageId: id,
                remoteThreadId: message.threadId ?? id,
                // The envelope's own address only: a display name can carry a look-alike address.
                from: sender?.address ?? "",
                subject: message.envelope?.subject ?? "",
                receivedAt: mailDate(message.internalDate).toISOString(),
              });
            }
            const wanted = headers
              .filter((header) => query.open(header))
              .sort((a, b) => b.uid - a.uid)
              .slice(0, Math.max(0, query.maxBodies));
            const opened: MailSearchMessage[] = [];
            if (wanted.length) {
              const byUid = new Map(wanted.map((header) => [header.uid, header]));
              for await (const message of client.fetch(
                wanted.map((header) => header.uid).join(","),
                { source: { maxLength: IMAP_SCAN_SOURCE_BYTES + 1 }, uid: true },
                { uid: true },
              )) {
                throwIfProviderOperationCancelled(operation);
                const header = byUid.get(message.uid);
                if (!header || !message.source || message.source.length > IMAP_SCAN_SOURCE_BYTES)
                  continue;
                const parsed = await simpleParser(message.source, { skipImageLinks: true });
                const { uid: _uid, ...rest } = header;
                opened.push({
                  ...rest,
                  text: (parsed.text || (typeof parsed.html === "string" ? parsed.html : "")).slice(
                    0,
                    MAIL_SEARCH_TEXT_LIMIT,
                  ),
                  authenticationResults: rawHeaderValues(
                    parsed.headerLines,
                    "authentication-results",
                  ),
                });
              }
            }
            const nextFolder = matches.findIndex(
              (later, at) => at > index && later.uids.length > 0,
            );
            const next: ImapScanCursor | null =
              remaining.length > page.length
                ? {
                    folder: index,
                    path: folder.path,
                    uidValidity: folder.validity,
                    below: Math.min(...page),
                  }
                : nextFolder >= 0
                  ? {
                      folder: nextFolder,
                      path: matches[nextFolder]?.path ?? "",
                      uidValidity: matches[nextFolder]?.validity ?? "",
                      below: null,
                    }
                  : null;
            return { examined: page.length, total, opened, cursor: next };
          } finally {
            lock.release();
          }
        }
        return { examined: 0, total, opened: [], cursor: null };
      } catch (error) {
        if (operation?.signal?.aborted) throw operation.signal.reason;
        throw providerError("mail", error);
      } finally {
        operation?.signal?.removeEventListener("abort", abort);
        close();
      }
    },

    /* v8 ignore start -- IMAP projection edge variants are covered by live provider compatibility tests */
    async syncMail(credentials, syncToken, operation) {
      const previousMailboxes = parseMailboxCursor(syncToken);
      const nextMailboxes = new Map<string, MailboxProgress>();
      let pending = false;
      let caughtUp = true;
      throwIfProviderOperationCancelled(operation);
      const client = await imapClient(credentials);
      let connected = false;
      const close = () => {
        try {
          client.close();
        } catch {
          // A failed or already-destroyed socket must not escape abort dispatch.
        }
      };
      const abort = () => close();
      operation?.signal?.addEventListener("abort", abort, { once: true });
      try {
        await client.connect();
        connected = true;
        throwIfProviderOperationCancelled(operation);
        const listed = await client.list({
          statusQuery: {
            highestModseq: true,
            messages: true,
            uidNext: true,
            uidValidity: true,
            unseen: true,
          },
        });
        const selectable = listed.filter((mailbox) => !mailbox.flags.has("\\Noselect"));
        const mailboxes: RemoteMailbox[] = [];
        const remainingMessages: NonNullable<MailSyncResult["value"]["remainingMessages"]> = [];
        const threads: NormalizedRemoteMailThread[] = [];
        for (const mailbox of selectable) {
          throwIfProviderOperationCancelled(operation);
          const lock = await client.getMailboxLock(mailbox.path);
          try {
            const selectedMailbox = client.mailbox;
            if (!selectedMailbox || selectedMailbox.path !== mailbox.path) {
              throw new ConnectorError({
                category: "invalid_response",
                code: `${brand.codePrefix}_mailbox_selection_invalid`,
                disposition: "retry",
                message: `${brand.label} selected an unexpected mailbox.`,
                status: 502,
              });
            }
            const mailboxRevision = selectedMailbox.uidValidity.toString();
            const total = selectedMailbox.exists;
            mailboxes.push({
              id: mailbox.path,
              name: mailbox.name,
              providerRevision: mailboxRevision,
              role: imapMailboxRole(mailbox.specialUse, mailbox.path),
              totalCount: total,
              unreadCount: mailbox.status?.unseen ?? 0,
            });
            const prior = previousMailboxes?.get(mailbox.path);
            const progress = prior?.epoch === mailboxRevision ? prior : undefined;
            const remaining = (uids: number[]) =>
              remainingMessages.push({
                mailboxId: mailbox.path,
                providerRevision: mailboxRevision,
                uids,
              });
            if (total === 0) {
              if (!progress?.compared || progress.total > 0) remaining([]);
              // Keep the epoch even when the folder is empty. Its first delivery
              // belongs to live sync, including a burst larger than one window.
              nextMailboxes.set(mailbox.path, {
                epoch: mailboxRevision,
                fingerprint: null,
                high: 0,
                through: 0,
                nextEnd: null,
                backfillEnd: null,
                uidNext: selectedMailbox.uidNext ?? 1,
                total: 0,
                compared: true,
              });
              continue;
            }
            // CONDSTORE's HIGHESTMODSEQ moves on every flag change, so an equal fingerprint
            // proves nothing in this mailbox changed. Without it, refetch the recent window.
            // LIST and SELECT can straddle a mailbox rebuild; mod-sequences from another
            // UIDVALIDITY epoch prove nothing about this one.
            const sameEpoch = mailbox.status?.uidValidity?.toString() === mailboxRevision;
            const fingerprint = sameEpoch
              ? mailboxFingerprint(mailbox.status, mailboxRevision, total)
              : null;
            if (
              fingerprint &&
              progress?.fingerprint === fingerprint &&
              !progress.nextEnd &&
              !progress.refreshHead &&
              !progress.backfillEnd
            ) {
              nextMailboxes.set(mailbox.path, progress);
              continue;
            }

            // Within a UIDVALIDITY epoch, arrivals only append. Expunges can shift an
            // older message to a lower sequence number, never above our upper bound.
            // Overlap is harmless because the projection upserts by mailbox, epoch and UID.
            // Read before fetching: the client raises this value as messages arrive in a fetch.
            const selectedUidNext = selectedMailbox.uidNext;
            const uidNext = selectedUidNext ?? (sameEpoch ? mailbox.status?.uidNext : undefined);
            const headChanged =
              progress &&
              (progress.refreshHead ||
                total > progress.total ||
                (uidNext && uidNext > progress.uidNext));
            // Refresh arrivals before resuming older pages, even on a busy folder with
            // more than one window of new messages. The two checkpoints never replace each other.
            const historical = Boolean(
              progress?.backfillEnd &&
                !progress.nextEnd &&
                (!headChanged || progress.resumeBackfill),
            );
            const upper = historical ? progress?.backfillEnd : progress?.nextEnd;
            const end = Math.min(total, upper ?? total);
            const start = Math.max(1, end - 24);
            const uids = new Set<number>();
            let refreshHead = false;
            for await (const message of client.fetch(`${start}:${end}`, {
              envelope: true,
              flags: true,
              internalDate: true,
              size: true,
              source: { maxLength: MAX_MAIL_SOURCE_BYTES + 1 },
              threadId: true,
              uid: true,
            })) {
              throwIfProviderOperationCancelled(operation);
              if (!message.source) continue;
              uids.add(message.uid);
              // An expunge can shift a fresh UID into this historical sequence
              // range. Count it for page integrity but let the live pass insert
              // it and emit delivery effects, even if SELECT omitted UIDNEXT.
              if (historical && progress && message.uid > progress.through) {
                refreshHead = true;
                continue;
              }
              // The new fingerprint also covers flags on overlapping UIDs.
              // Project those changes without treating old mail as a delivery.
              const observed = progress && message.uid <= progress.through;
              const sourceOverflow =
                (message.size ?? message.source.length) > MAX_MAIL_SOURCE_BYTES ||
                message.source.length > MAX_MAIL_SOURCE_BYTES;
              const parsed = sourceOverflow
                ? null
                : await simpleParser(message.source, { skipImageLinks: true });
              const bodyText = parsed?.text?.trim() ?? "";
              const overflowPartId = redactedProjectionOverflowPartId(
                `${mailbox.path}:${mailboxRevision}:${String(message.uid)}`,
              );
              // mailparser substitutes the current time for an invalid Date header.
              // Read the unfolded header so a retry cannot make old mail look new.
              const receivedAt = mailDate(
                rawHeaderValues(parsed?.headerLines, "date").at(-1),
                message.envelope?.date,
                message.internalDate,
              );
              threads.push({
                ...(historical || observed || (syncToken && !progress)
                  ? { historical: true as const }
                  : {}),
                bodyText,
                from: parsed
                  ? mailAddress(parsed.from?.value[0])
                  : mailAddress(message.envelope?.from?.[0]),
                mailboxIds: [mailbox.path],
                messages: [
                  {
                    attachments:
                      sourceOverflow ||
                      (parsed?.attachments.length ?? 0) > MAX_MAIL_MIME_PARTS_PER_MESSAGE
                        ? [calendarAttachmentProjectionOverflow(overflowPartId)]
                        : boundFlatMailAttachments(
                            (parsed?.attachments ?? []).map((attachment, index) => ({
                              ...(attachment.cid && attachment.cid.length <= 1024
                                ? { contentId: attachment.cid }
                                : {}),
                              contentType: attachment.contentType || "application/octet-stream",
                              filename: attachment.filename || `attachment-${index + 1}`,
                              id: `${mailbox.path}:${mailboxRevision}:${String(message.uid)}:${index}`,
                              providerAttachmentId: null,
                              providerPartId: `${mailbox.path}:${mailboxRevision}:${String(message.uid)}:${index}`,
                              size: attachment.size,
                            })),
                            overflowPartId,
                          ),
                    ...(parsed?.html && Buffer.byteLength(parsed.html) <= MAX_MAIL_HTML_BYTES
                      ? { bodyHtml: parsed.html }
                      : {}),
                    ...(parsed
                      ? {
                          authenticationResults: rawHeaderValues(
                            parsed.headerLines,
                            "authentication-results",
                          ),
                          deliveredTo:
                            rawHeaderValues(parsed.headerLines, "delivered-to")[0]
                              ?.replace(/^.*<([^>]+)>.*$/, "$1")
                              .trim() || null,
                        }
                      : {}),
                    bodyText,
                    cc: parsed ? parsedAddresses(parsed.cc) : imapAddresses(message.envelope?.cc),
                    from: parsed
                      ? mailAddress(parsed.from?.value[0])
                      : mailAddress(message.envelope?.from?.[0]),
                    mailboxIds: [mailbox.path],
                    messageId: parsed?.messageId ?? null,
                    providerRevision: `${mailboxRevision}:${String(message.uid)}`,
                    receivedAt,
                    references: parsed?.references
                      ? Array.isArray(parsed.references)
                        ? parsed.references
                        : [parsed.references]
                      : [],
                    replyTo: parsed ? parsedAddresses(parsed.replyTo) : [],
                    remoteMessageId: `${mailbox.path}:${mailboxRevision}:${String(message.uid)}`,
                    to: parsed ? parsedAddresses(parsed.to) : imapAddresses(message.envelope?.to),
                  },
                ],
                messageCount: 1,
                messagesComplete: true,
                receivedAt,
                // iCloud's IMAP thread identifier is not portable across mailboxes. Persist
                // the mailbox + UID instead so flag and move actions can write through.
                remoteThreadId: `${mailbox.path}:${mailboxRevision}:${String(message.uid)}`,
                snippet: bodyText.replace(/\s+/g, " ").slice(0, 240),
                starred: message.flags?.has("\\Flagged") ?? false,
                subject: parsed?.subject || message.envelope?.subject || "(No subject)",
                to: parsed ? parsedAddresses(parsed.to) : imapAddresses(message.envelope?.to),
                unread: !(message.flags?.has("\\Seen") ?? false),
              });
            }
            if (uids.size !== end - start + 1) {
              throw new ConnectorError({
                category: "invalid_response",
                code: `${brand.codePrefix}_mailbox_page_incomplete`,
                disposition: "retry",
                message: `${brand.label} did not return a complete mailbox page.`,
                status: 502,
              });
            }
            const refresh = !historical && !progress?.nextEnd;
            const high = refresh ? Math.max(...uids, progress?.high ?? 0) : (progress?.high ?? 0);
            // A message moved or deleted elsewhere leaves no trace in the fetched page. When the
            // folder holds fewer messages than its arrivals explain, read every UID it still has.
            const next = uidNext ?? high + 1;
            let compared = progress?.compared;
            if (
              refresh &&
              !(
                compared &&
                progress &&
                total >= progress.total + Math.max(0, next - progress.uidNext)
              )
            ) {
              const uidsLeft =
                start === 1 && end === total
                  ? [...uids]
                  : await client.search?.({ all: true }, { uid: true });
              // A failed or short list proves nothing, so a later pass compares again.
              const complete = uidsLeft && uidsLeft.length >= total;
              if (complete) remaining(uidsLeft);
              compared = complete ? true : undefined;
            }
            const through = progress?.through ?? 0;
            const more = start > 1 && Math.min(...uids) > through;
            const nextEnd = progress && !historical && more ? start - 1 : null;
            const backfillEnd =
              historical || !progress ? (start > 1 ? start - 1 : null) : progress.backfillEnd;
            const head = refresh ? fingerprint : (progress?.fingerprint ?? null);
            const newMailWaiting = Boolean(refreshHead || nextEnd || (!refresh && headChanged));
            // An arrival that replaces an expunged message leaves the total alone. Only UIDNEXT from
            // this SELECT rules it out for a pass spent on older mail; LIST may have read it before.
            caughtUp &&= !newMailWaiting && !(historical && !selectedUidNext);
            pending ||= Boolean(newMailWaiting || backfillEnd || head !== fingerprint);
            nextMailboxes.set(mailbox.path, {
              epoch: mailboxRevision,
              fingerprint: head,
              through: nextEnd ? through : high,
              high,
              nextEnd,
              backfillEnd,
              // Under constant traffic give history a turn once a live burst drains.
              resumeBackfill: Boolean(backfillEnd && progress && !historical && !nextEnd),
              ...(refreshHead ? { refreshHead: true as const } : {}),
              ...(compared ? { compared } : {}),
              uidNext: refresh ? next : (progress?.uidNext ?? high + 1),
              total: refresh ? total : (progress?.total ?? total),
            });
          } finally {
            lock.release();
          }
        }
        // A folder that was deleted or renamed holds none of its messages any more.
        for (const [path, prior] of previousMailboxes ?? []) {
          if (selectable.some((mailbox) => mailbox.path === path)) continue;
          remainingMessages.push({ mailboxId: path, providerRevision: prior.epoch, uids: [] });
        }
        return {
          deletedThreadIds: [],
          mailboxes,
          ...(remainingMessages.length ? { remainingMessages } : {}),
          nextSyncToken: JSON.stringify({ mailboxes: [...nextMailboxes], version: 2 }),
          ...(pending
            ? {
                continuation: {
                  notBefore: new Date().toISOString(),
                  ...(caughtUp ? { caughtUp: true as const } : {}),
                },
              }
            : {}),
          reset: previousMailboxes === null && !pending,
          threads,
        };
      } catch (error) {
        if (operation?.signal?.aborted) throw operation.signal.reason;
        throw mailError(error);
        /* v8 ignore next -- V8 exposes a synthetic finally branch after both paths are tested */
      } finally {
        operation?.signal?.removeEventListener("abort", abort);
        if (operation?.signal?.aborted) close();
        else if (connected) await client.logout();
      }
    },

    /* v8 ignore stop */
    /* v8 ignore start -- SMTP formatting variants are covered by connector contract tests */
    async sendMail(credentials, input) {
      let message: SendMailOptions;
      try {
        message = mailDeliveryMime(
          { ...input, from: credentials.email },
          DISABLED_EXTENDED_MAIL_MIME,
        );
      } catch (error) {
        throw new MailSendPreAcceptanceError("Mail composition failed before SMTP access.", error);
      }
      let smtpCredentials: ICloudCredentials;
      try {
        smtpCredentials = await pinned(credentials);
      } catch (error) {
        throw mailError(error);
      }
      const transport = (
        options.createSmtpTransport ??
        ((value: ICloudCredentials) => createICloudSmtpTransport(value))
      )(smtpCredentials);
      try {
        await transport.sendMail(message);
      } catch (error) {
        if (error instanceof Error && SMTP_REFUSALS.has(String((error as { code?: unknown }).code)))
          throw new MailSendPreAcceptanceError("The SMTP server refused the message.", error);
        throw mailError(error);
      } finally {
        transport.close();
      }
    },

    /* v8 ignore stop */
    async verifyMail(credentials) {
      const resolved = await pinned(credentials).catch((error: unknown) => {
        throw mailError(error);
      });
      const client = imapFactory(resolved);
      let connected = false;
      try {
        await client.connect();
        connected = true;
      } catch (error) {
        throw mailError(error);
      } finally {
        if (connected) await client.logout().catch(() => client.close());
        else client.close();
      }
      const transport = (
        options.createSmtpTransport ??
        ((value: ICloudCredentials) => createICloudSmtpTransport(value))
      )(resolved);
      try {
        await transport.verify?.();
      } catch (error) {
        throw mailError(error);
      } finally {
        transport.close();
      }
    },

    /* v8 ignore start -- IMAP command variants are covered by connector contract tests */
    async updateMailThread(credentials, remoteThreadId, input) {
      const uidSeparator = remoteThreadId.lastIndexOf(":");
      if (uidSeparator < 0) {
        throw new ConnectorError({
          category: "not_found",
          code: `${brand.codePrefix}_message_not_found`,
          disposition: "operator",
          message: `This ${brandNoun}message can no longer be updated.`,
          status: 404,
        });
      }
      const mailboxAndValidity = remoteThreadId.slice(0, uidSeparator);
      const validitySeparator = mailboxAndValidity.lastIndexOf(":");
      const mailboxPath = mailboxAndValidity.slice(0, validitySeparator);
      const expectedUidValidity = mailboxAndValidity.slice(validitySeparator + 1);
      const uid = Number(remoteThreadId.slice(uidSeparator + 1));
      if (
        validitySeparator < 0 ||
        !mailboxPath ||
        !/^\d+$/u.test(expectedUidValidity) ||
        !Number.isSafeInteger(uid) ||
        uid < 1
      ) {
        throw new ConnectorError({
          category: "not_found",
          code: `${brand.codePrefix}_message_not_found`,
          disposition: "operator",
          message: `This ${brandNoun}message can no longer be updated.`,
          status: 404,
        });
      }
      const client = await imapClient(credentials);
      let connected = false;
      try {
        await client.connect();
        connected = true;
        const mailboxes = await client.list();
        const archive = mailboxes.find(
          (mailbox) => imapMailboxRole(mailbox.specialUse, mailbox.path) === "archive",
        );
        let target = { path: mailboxPath, uid };
        let lock = await client.getMailboxLock(mailboxPath);
        try {
          const selectedMailbox = client.mailbox;
          if (
            !selectedMailbox ||
            selectedMailbox.path !== mailboxPath ||
            selectedMailbox.uidValidity.toString() !== expectedUidValidity
          ) {
            throw new ConnectorError({
              category: "rejected",
              code: `${brand.codePrefix}_message_revision_conflict`,
              disposition: "operator",
              message: `This ${brandNoun}message source revision is no longer current.`,
              status: 409,
            });
          }
          const add = new Set(input.addMailboxIds ?? []);
          const remove = new Set(input.removeMailboxIds ?? []);
          // A move gives the message a new UID in its new folder, and the server ignores a change to
          // the old one. Undo after an archive must reach the message where it is now.
          const here = input.messageId
            ? await client.search?.({ uid: String(uid) }, { uid: true })
            : undefined;
          if (input.messageId && here && here.length === 0) {
            let found: typeof target | undefined;
            // After an undo it is back in its own folder, under another new UID.
            for (const path of new Set([...remove, archive?.path, mailboxPath])) {
              if (!path || !mailboxes.some((mailbox) => mailbox.path === path)) continue;
              lock.release();
              lock = await client.getMailboxLock(path);
              const matches = await client.search?.(
                { header: { "message-id": input.messageId } },
                { uid: true },
              );
              const current = matches ? matches.at(-1) : undefined;
              if (current === undefined) continue;
              found = { path, uid: current };
              break;
            }
            if (!found) {
              throw new ConnectorError({
                category: "not_found",
                code: `${brand.codePrefix}_message_not_found`,
                disposition: "operator",
                message: `This ${brandNoun}message can no longer be updated.`,
                status: 404,
              });
            }
            target = found;
          }
          if (add.delete("STARRED"))
            await client.messageFlagsAdd([target.uid], ["\\Flagged"], { uid: true });
          if (remove.delete("STARRED"))
            await client.messageFlagsRemove([target.uid], ["\\Flagged"], { uid: true });
          if (add.delete("UNREAD"))
            await client.messageFlagsRemove([target.uid], ["\\Seen"], { uid: true });
          if (remove.delete("UNREAD"))
            await client.messageFlagsAdd([target.uid], ["\\Seen"], { uid: true });
          const destination = [...add][0] ?? (remove.has(target.path) ? archive?.path : undefined);
          if (destination && destination !== target.path) {
            await client.messageMove([target.uid], destination, { uid: true });
          }
        } finally {
          lock.release();
        }
      } catch (error) {
        throw mailError(error);
      } finally {
        if (connected) await client.logout();
      }
    },

    /* v8 ignore stop */
    async updateEvent(credentials, remoteCalendarId, remoteEventId, etag, input) {
      const client = await dav(credentials);
      const calendar = await calendarByUrl(client, remoteCalendarId);
      const [existing] = await client.fetchCalendarObjects({
        calendar,
        objectUrls: [remoteEventId],
      });
      if (!existing?.data) {
        throw new ConnectorError({
          category: "not_found",
          code: "icloud_event_not_found",
          disposition: "operator",
          message: "The iCloud event no longer exists.",
          status: 404,
        });
      }
      const data = updateEventDocument(
        String(existing.data),
        input,
        caldavTimezoneId(calendar.timezone) ?? "UTC",
      );
      const response = await client.updateCalendarObject({
        calendarObject: {
          data,
          ...((etag ?? existing.etag) ? { etag: etag ?? existing.etag } : {}),
          url: remoteEventId,
        },
      });
      if (!response.ok) {
        throw new ConnectorError({
          category: "rejected",
          code: "icloud_calendar_update_rejected",
          disposition: "operator",
          message: "iCloud rejected the calendar event update.",
          status: response.status,
        });
      }
      const updatedEtag = response.headers.get("etag") ?? existing.etag;
      return ownCalendarEvent(
        { data, ...(updatedEtag ? { etag: updatedEtag } : {}), url: remoteEventId },
        caldavTimezoneId(calendar.timezone) ?? input.timezone ?? "UTC",
      );
    },
  };
}

// IMAP can return an unparseable date as its original string.
function mailDate(...candidates: (Date | string | undefined)[]): Date {
  for (const candidate of candidates) {
    if (candidate === undefined) continue;
    const date = typeof candidate === "string" ? new Date(candidate) : candidate;
    if (Number.isFinite(date.getTime())) return date;
  }
  return new Date(0);
}

/** Reminder lists are CalDAV collections too, but refuse events. */
function holdsEvents(calendar: DAVCalendar): boolean {
  return !calendar.components?.length || calendar.components.includes("VEVENT");
}

function remoteCalendar(calendar: DAVCalendar): RemoteCalendar {
  const name = typeof calendar.displayName === "string" ? calendar.displayName : "iCloud Calendar";
  return {
    accessRole: "owner",
    color: calendar.calendarColor ?? null,
    id: calendar.url,
    name,
    primary: name.toLowerCase() === "calendar",
    selected: true,
    timezone: caldavTimezoneId(calendar.timezone) ?? "UTC",
    writable: true,
  };
}

async function fullCalendarSync(
  client: DavClient,
  calendar: DAVCalendar,
  operation?: ProviderOperationOptions,
) {
  throwIfProviderOperationCancelled(operation);
  const objects = await client.fetchCalendarObjects({
    calendar,
    ...fetchOptions(operation),
  });
  const normalizedObjects = objects.map((object) => {
    const objectUrl = safeCalendarObjectUrl(object.url, calendar.url);
    if (!objectUrl) {
      throw new ConnectorError({
        category: "invalid_response",
        code: "icloud_calendar_object_url_invalid",
        disposition: "operator",
        message: "iCloud Calendar returned an invalid event location.",
        status: 502,
      });
    }
    return { ...object, url: objectUrl };
  });
  const changes = normalizedObjects
    .filter((object): object is DAVCalendarObject & { data: string } =>
      Boolean(typeof object.data === "string" && object.data.includes("BEGIN:VEVENT")),
    )
    .map((object) => ({
      event: ownCalendarEvent(object, caldavTimezoneId(calendar.timezone) ?? "UTC"),
      kind: "upsert" as const,
    }));
  return {
    changes,
    nextSyncToken:
      calendar.ctag ??
      `${normalizedObjects.length}:${normalizedObjects.map((object) => object.etag ?? "").join(",")}`,
    reset: true,
  };
}

/** RFC 6578 servers may answer an out-of-date token with 403 and this precondition, not 409. */
function syncTokenRefused(response: DAVResponse): boolean {
  return (
    response.status === 403 &&
    typeof response.raw === "string" &&
    response.raw.includes("valid-sync-token")
  );
}

function collectionSyncToken(responses: DAVResponse[]): string | null {
  for (const response of responses) {
    const raw = response.raw as { multistatus?: { syncToken?: unknown } } | undefined;
    const token = raw?.multistatus?.syncToken;
    if (
      typeof token === "string" &&
      token.length > 0 &&
      token.length <= MAX_CALDAV_SYNC_TOKEN_LENGTH
    ) {
      return token;
    }
  }
  return null;
}

function safeCalendarObjectUrl(href: string, calendarUrl: string): string | null {
  try {
    const calendar = new URL(calendarUrl.endsWith("/") ? calendarUrl : `${calendarUrl}/`);
    const object = new URL(href, calendar);
    if (
      object.origin !== calendar.origin ||
      !object.pathname.startsWith(calendar.pathname) ||
      !object.pathname.toLowerCase().endsWith(".ics")
    ) {
      return null;
    }
    object.hash = "";
    return object.toString();
  } catch {
    return null;
  }
}

/** The event itself. A changed occurrence of a series is a VEVENT too and may be listed first. */
function eventComponent(root: ICAL.Component): ICAL.Component | null {
  const events = root.getAllSubcomponents("vevent");
  return events.find((event) => !event.hasProperty("recurrence-id")) ?? events[0] ?? null;
}

/**
 * The provider DATE pair of an all-day iCalendar object, read from the event exactly as
 * normalization does; the end comes from DTEND or DURATION. Null for timed or unreadable data.
 */
export function icalendarAllDayDates(data: string): { start: string; end: string } | null {
  try {
    const component = eventComponent(new ICAL.Component(ICAL.parse(data)));
    if (!component) return null;
    const event = new ICAL.Event(component);
    if (!event.startDate?.isDate || !event.endDate?.isDate) return null;
    return { start: event.startDate.toString(), end: event.endDate.toString() };
  } catch {
    return null;
  }
}

/** What an invitation attached to an email says; null for a cancellation or unreadable data. */
export type CalendarInvite = {
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  location: string | null;
};

export function readCalendarInvite(data: string, fallbackTimezone: string): CalendarInvite | null {
  try {
    if (/^METHOD:(?:CANCEL|REPLY)\s*$/im.test(data)) return null;
    const event = normalizeCalendarObject({ data, url: "invite" }, fallbackTimezone);
    if (event.status === "cancelled") return null;
    let timezone = event.timezone === "Z" ? "UTC" : event.timezone;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    } catch {
      // Outlook names its own zones; the instants are already right without one.
      timezone = fallbackTimezone;
    }
    return {
      allDay: event.allDay,
      endsAt: event.endsAt.toISOString(),
      location: event.location ?? event.conferenceUrl ?? null,
      startsAt: event.startsAt.toISOString(),
      timezone,
      title: event.title,
    };
  } catch {
    return null;
  }
}

/**
 * An event on one of the person's calendars. nohmi writes times in UTC, which names no place, so
 * such an event is shown and edited in its calendar's zone.
 */
function ownCalendarEvent(
  object: DAVCalendarObject & { data: string },
  calendarTimezone: string,
): NormalizedRemoteEvent {
  const event = normalizeCalendarObject(object, calendarTimezone);
  return event.timezone === "UTC" ? { ...event, timezone: calendarTimezone } : event;
}

function normalizeCalendarObject(
  object: DAVCalendarObject & { data: string },
  fallbackTimezone: string,
): NormalizedRemoteEvent {
  const component = eventComponent(new ICAL.Component(ICAL.parse(object.data)));
  if (!component) {
    throw new ConnectorError({
      category: "invalid_response",
      code: "icloud_event_invalid",
      disposition: "operator",
      message: "iCloud returned an invalid calendar event.",
      status: 502,
    });
  }
  const event = new ICAL.Event(component);
  const eventZone = event.startDate.zone;
  /* v8 ignore next -- ical.js always assigns a zone to a parsed event time */
  if (!eventZone) {
    throw new ConnectorError({
      category: "invalid_response",
      code: "icloud_event_timezone_invalid",
      disposition: "operator",
      message: "iCloud returned an invalid event time zone.",
      status: 502,
    });
  }
  // Many invitations name an IANA zone without defining it, which reads as a time with no zone.
  const namedZone = (name: "dtstart" | "dtend") => {
    const tzid = component.getFirstProperty(name)?.getParameter("tzid");
    return typeof tzid === "string" ? validTimezone(tzid) : undefined;
  };
  // Outlook defines zones under its own names, which only the document can read.
  const timezone = validTimezone(eventZone.tzid) ?? namedZone("dtstart") ?? fallbackTimezone;
  const allDayRange = event.startDate.isDate ? allDayDates(event) : null;
  // A time with no zone is the person's own clock, not the server's.
  const instant = (time: ICAL.Time, name: "dtstart" | "dtend") =>
    time.zone?.tzid === "floating"
      ? localDateTimeToUtc(
          { year: time.year, month: time.month, day: time.day },
          time.hour * 60 + time.minute,
          namedZone(name) ?? timezone,
        )
      : time.toJSDate();
  const status = String(component.getFirstPropertyValue("status") ?? "confirmed").toLowerCase();
  const recurrence = component.getAllProperties("rrule").map((property) => {
    const value = property.getFirstValue();
    /* v8 ignore next -- ical.js does not return an RRULE property without a parsed value */
    if (!value) return "RRULE:";
    return `RRULE:${value.toString()}`;
  });
  const organizer = String(component.getFirstPropertyValue("organizer") ?? "")
    .replace(/^mailto:/i, "")
    .toLowerCase();
  const attendees = component
    .getAllProperties("attendee")
    .flatMap<NonNullable<NormalizedRemoteEvent["attendees"]>[number]>((property) => {
      const email = String(property.getFirstValue()).replace(/^mailto:/i, "");
      if (!z.email().safeParse(email).success) return [];
      const name = property.getParameter("cn");
      const participation = String(
        property.getParameter("partstat") ?? "NEEDS-ACTION",
      ).toLowerCase();
      const response =
        participation === "accepted" ||
        participation === "declined" ||
        participation === "tentative"
          ? participation
          : "needs_action";
      return [
        {
          email,
          name: typeof name === "string" ? name : null,
          response,
          isOrganizer: email.toLowerCase() === organizer,
        },
      ];
    });
  return {
    allDay: event.startDate.isDate,
    attendees,
    conferenceUrl: extractConferenceUrl(event.description) ?? extractConferenceUrl(event.location),
    endsAt: allDayRange?.endsAt ?? instant(event.endDate, "dtend"),
    etag: object.etag ?? null,
    location: event.location || null,
    notes: event.description || null,
    raw: { data: object.data, url: object.url },
    recurrence,
    remoteEventId: object.url,
    startsAt: allDayRange?.startsAt ?? instant(event.startDate, "dtstart"),
    status: status === "cancelled" || status === "tentative" ? status : "confirmed",
    timezone,
    title: event.summary || "Untitled event",
  };
}

/** Some apps end an all-day event on the day it starts, although the end names the day after. */
function allDayDates(event: ICAL.Event) {
  const start = event.startDate.toString();
  const end = event.endDate.toString().slice(0, 10);
  if (end > start) return normalizeProviderAllDayRange(start, end);
  const next = event.startDate.clone();
  next.adjust(1, 0, 0, 0);
  return normalizeProviderAllDayRange(start, next.toString());
}

function eventDocument(uid: string, input: CreateEventInput): string {
  const root = new ICAL.Component(["vcalendar", [], []]);
  root.updatePropertyWithValue("version", "2.0");
  root.updatePropertyWithValue("prodid", "-//nohmi//EN");
  const component = new ICAL.Component("vevent");
  root.addSubcomponent(component);
  const event = new ICAL.Event(component);
  event.uid = uid;
  applyEvent(event, input);
  component.updatePropertyWithValue("dtstamp", ICAL.Time.fromJSDate(new Date(), true));
  return root.toString();
}

function updateEventDocument(
  data: string,
  input: UpdateEventInput,
  fallbackTimezone: string,
): string {
  const root = new ICAL.Component(ICAL.parse(data));
  const component = eventComponent(root);
  if (!component) {
    throw new ConnectorError({
      category: "invalid_response",
      code: "icloud_event_document_invalid",
      disposition: "operator",
      message: "The iCloud event is invalid.",
      status: 502,
    });
  }
  applyEvent(new ICAL.Event(component), input, fallbackTimezone);
  return root.toString();
}

function applyEvent(
  event: ICAL.Event,
  input: CreateEventInput | UpdateEventInput,
  fallbackTimezone = "UTC",
): void {
  const allDay = input.allDay ?? event.startDate?.isDate ?? false;
  const timezone =
    input.timezone ??
    validTimezone(event.startDate?.zone?.tzid) ??
    validTimezone(fallbackTimezone) ??
    "UTC";
  const conferenceUrl = "conferenceUrl" in input ? input.conferenceUrl : undefined;
  if (input.title !== undefined) event.summary = input.title;
  if (input.notes !== undefined || conferenceUrl !== undefined) {
    const notes = input.notes ?? null;
    event.description =
      conferenceUrl && !notes?.includes(conferenceUrl)
        ? [notes, conferenceUrl].filter(Boolean).join("\n\n")
        : (notes ?? "");
  }
  if (input.location !== undefined) event.location = input.location ?? "";
  const zone = documentZone(event, input.timezone);
  if (input.startsAt !== undefined) {
    const before = event.startDate?.clone();
    event.startDate = eventTime(input.startsAt, allDay, timezone, zone);
    if (before) moveOccurrenceNames(event.component, before, event.startDate);
  }
  if (input.endsAt !== undefined) {
    event.endDate = allDay
      ? ICAL.Time.fromDateString(providerAllDayEndDate(input.endsAt, timezone))
      : eventTime(input.endsAt, allDay, timezone, zone);
  }
}

/** The zone the event's own document defines. A series written in UTC would drift at each DST change. */
function documentZone(event: ICAL.Event, requested: string | undefined) {
  const current = event.component.getFirstProperty("dtstart")?.getParameter("tzid");
  for (const id of [requested, current]) {
    const zone = typeof id === "string" ? event.component.getTimeZoneByID(id) : null;
    if (zone) return zone;
  }
  return undefined;
}

/**
 * A removed day (EXDATE) and a changed occurrence (RECURRENCE-ID) are named by the time the series
 * gave them, and its last day (UNTIL) is a time too. When the series moves, they move with it;
 * otherwise removed days come back and the last one can be lost.
 */
function moveOccurrenceNames(master: ICAL.Component, before: ICAL.Time, after: ICAL.Time): void {
  if (before.isDate === after.isDate && before.compare(after) === 0) return;
  const day = (time: ICAL.Time) => Date.UTC(time.year, time.month - 1, time.day) / 86_400_000;
  const moved = (time: ICAL.Time) => {
    const named = time.isDate || !before.zone ? time : time.convertToZone(before.zone);
    const next = after.clone();
    next.adjust(
      day(named) - day(before),
      named.hour - before.hour,
      named.minute - before.minute,
      named.second - before.second,
    );
    return next;
  };
  const rename = (property: ICAL.Property) => {
    const times = property.getValues().map((value) => {
      if (!(value instanceof ICAL.Time)) throw new Error("Unreadable iCloud occurrence time.");
      return moved(value);
    });
    const tzid = after.isDate ? undefined : after.zone?.tzid;
    if (!tzid || tzid === "UTC" || tzid === "floating") property.removeParameter("tzid");
    else property.setParameter("tzid", tzid);
    if (times.length > 1) property.setValues(times);
    else if (times[0]) property.setValue(times[0]);
  };
  for (const property of master.getAllProperties("exdate")) rename(property);
  for (const property of master.getAllProperties("rrule")) {
    const rule = property.getFirstValue();
    if (!(rule instanceof ICAL.Recur) || !rule.until) continue;
    // The last day moves too, or a later time would pass it and drop the last occurrence.
    const until = moved(rule.until);
    const next = rule.clone();
    next.until =
      until.isDate || until.zone?.tzid === "floating"
        ? until
        : until.convertToZone(ICAL.Timezone.utcTimezone);
    property.setValue(next);
  }
  for (const event of master.parent?.getAllSubcomponents("vevent") ?? [])
    for (const property of event.getAllProperties("recurrence-id")) rename(property);
}

/** An IANA zone Intl accepts, or undefined for floating, empty or unknown identifiers. */
function validTimezone(value: string | undefined): string | undefined {
  if (!value || value === "floating") return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return undefined;
  }
}

/**
 * CalDAV `calendar-timezone` is an iCalendar document with a VTIMEZONE, not an IANA identifier.
 * Read its TZID; treat empty or unrecognized metadata as absent.
 */
export function caldavTimezoneId(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const tzid = /^TZID[^:\r\n]*:(.+)$/m.exec(value)?.[1]?.trim();
  return validTimezone(tzid ?? value.trim());
}

function eventTime(
  value: string,
  allDay: boolean,
  timezone: string,
  zone?: ICAL.Timezone,
): ICAL.Time {
  if (allDay) return ICAL.Time.fromDateString(providerAllDayDate(value, timezone));
  const time = ICAL.Time.fromJSDate(new Date(value), true);
  return zone ? time.convertToZone(zone) : time;
}

function imapMailboxRole(specialUse: string | undefined, path: string): RemoteMailbox["role"] {
  const value = `${specialUse ?? ""} ${path}`.toLowerCase();
  if (value.includes("inbox")) return "inbox";
  if (value.includes("sent")) return "sent";
  if (value.includes("draft")) return "drafts";
  if (value.includes("trash") || value.includes("deleted")) return "trash";
  if (value.includes("junk") || value.includes("spam")) return "spam";
  if (value.includes("archive") || value.includes("all mail")) return "archive";
  return "custom";
}

function mailAddress(
  value: { address?: string | undefined; name?: string | undefined } | undefined,
): MailAddress {
  return { address: value?.address ?? "", name: value?.name || null };
}

function parsedAddresses(value: AddressObject | AddressObject[] | undefined): MailAddress[] {
  return (Array.isArray(value) ? value : [value])
    .flatMap((group) => group?.value ?? [])
    .map(mailAddress);
}

function imapAddresses(
  value: Array<{ address?: string | undefined; name?: string | undefined }> | undefined,
): MailAddress[] {
  return (value ?? []).map(mailAddress);
}

function providerError(service: "calendar" | "mail", error: unknown): ConnectorError {
  return classifyICloudError(service, error);
}

function fetchOptions(operation?: ProviderOperationOptions): {
  fetchOptions?: RequestInit;
} {
  return operation?.signal ? { fetchOptions: { signal: operation.signal } } : {};
}

/** Unfolded raw values of a repeatable header, topmost first, bounded. */
export function rawHeaderValues(
  lines: ReadonlyArray<{ key: string; line: string }> | undefined,
  name: string,
): string[] {
  return (lines ?? [])
    .filter((header) => header.key.toLowerCase() === name)
    .slice(0, 20)
    .map((header) =>
      header.line
        .slice(header.line.indexOf(":") + 1)
        .replace(/\r?\n[ \t]+/g, " ")
        .trim()
        .slice(0, 4_096),
    );
}

const mailboxProgress = z.object({
  epoch: z.string().min(1),
  fingerprint: z.string().nullable(),
  high: z.int().nonnegative(),
  through: z.int().nonnegative(),
  nextEnd: z.int().positive().nullable(),
  backfillEnd: z.int().positive().nullable(),
  total: z.int().nonnegative(),
  resumeBackfill: z.boolean().optional(),
  refreshHead: z.literal(true).optional(),
  /** The stored messages of this folder were compared with the ones it still holds. */
  compared: z.literal(true).optional(),
  uidNext: z.int().nonnegative(),
});
type MailboxProgress = z.infer<typeof mailboxProgress>;
const mailboxCursor = z.object({
  version: z.literal(2),
  mailboxes: z.array(z.tuple([z.string(), mailboxProgress])),
});

/** A mailbox's unchanged-since fingerprint, or null when the server cannot prove it unchanged. */
export function mailboxFingerprint(
  status:
    | {
        highestModseq?: bigint | undefined;
        uidNext?: number | undefined;
        unseen?: number | undefined;
      }
    | undefined,
  uidValidity: string,
  messages: number,
): string | null {
  // A zero HIGHESTMODSEQ means the mailbox keeps no persistent mod-sequences (RFC 7162 3.1.7).
  if (
    status?.highestModseq === undefined ||
    status.highestModseq <= 0n ||
    status.uidNext === undefined
  )
    return null;
  return [
    uidValidity,
    status.uidNext,
    messages,
    status.unseen ?? 0,
    status.highestModseq.toString(),
  ].join(":");
}

/** Legacy fingerprints only covered recent messages and must not suppress backfill. */
export function parseMailboxCursor(token: string | null): Map<string, MailboxProgress> | null {
  if (!token) return null;
  try {
    const input: unknown = JSON.parse(token);
    const cursor = mailboxCursor.safeParse(input);
    if (cursor.success) return new Map(cursor.data.mailboxes);
    const legacy = z
      .object({
        version: z.literal(1),
        mailboxes: z.record(z.string(), z.string()),
      })
      .safeParse(input);
    if (!legacy.success) return null;
    const upgraded = new Map<string, MailboxProgress>();
    for (const [path, value] of Object.entries(legacy.data.mailboxes)) {
      // UIDVALIDITY and UIDNEXT identify the live boundary even though a v1
      // fingerprint attests only to a recent window. Never trust its coverage.
      const match = /^([1-9]\d{0,9}):([1-9]\d{0,9}):(\d{1,10}):(\d{1,10}):[1-9]\d{0,19}$/u.exec(
        value,
      );
      if (!match?.[1]) continue;
      const uidNext = Number(match[2]);
      const count = Number(match[3]);
      if (
        Number(match[1]) > 0xffffffff ||
        uidNext > 0xffffffff ||
        count >= uidNext ||
        Number(match[4]) > count
      )
        continue;
      upgraded.set(path, {
        epoch: match[1],
        uidNext,
        through: uidNext - 1,
        high: uidNext - 1,
        // Force one head read, even when SELECT did not report UIDNEXT.
        total: 0,
        fingerprint: null,
        nextEnd: null,
        backfillEnd: count || null,
      });
    }
    return upgraded.size ? upgraded : null;
  } catch {
    return null;
  }
}

export function imapTraversal(token: string | null): "unknown" | "partial" | "traversed" {
  const progress = parseMailboxCursor(token);
  if (!progress) return "unknown";
  return [...progress.values()].some(
    (folder) => folder.backfillEnd || folder.nextEnd || folder.refreshHead,
  )
    ? "partial"
    : "traversed";
}
