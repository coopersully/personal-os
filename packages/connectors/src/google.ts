import { createHash, randomUUID } from "node:crypto";
import {
  type CreateEventInput,
  providerAllDayDate,
  providerAllDayEndDate,
  type UpdateEventInput,
} from "@personal-os/domain";
import { z } from "zod";
import { ConnectorError, connectorHttpError } from "./failures.js";
import { providerFetch } from "./http.js";
import {
  calendarAttachmentProjectionOverflow,
  isCalendarMimeType,
  MAIL_SEARCH_TEXT_LIMIT,
  MAX_MAIL_CALENDAR_PARTS_PER_MESSAGE,
  MAX_MAIL_HTML_BYTES,
  MAX_MAIL_MIME_DEPTH,
  MAX_MAIL_MIME_PARTS_PER_MESSAGE,
  mailAttachmentMetadataIsBounded,
} from "./mail-attachments.js";
import { DISABLED_EXTENDED_MAIL_MIME, renderMailMime } from "./mail-delivery-mime.js";
import type {
  CredentialResult,
  GmailScanPageQuery,
  GoogleAuthorizationService,
  GoogleConnector,
  GoogleCredentials,
  MailScanPage,
  MailSearchHeader,
  MailSearchMessage,
  MailSyncResult,
  NormalizedRemoteEvent,
  NormalizedRemoteMailThread,
  ProviderOperationOptions,
  ProviderProfile,
  RemoteCalendar,
  RemoteEventChange,
  RemoteMailbox,
  SyncResult,
} from "./types.js";
import {
  extractConferenceUrl,
  MailSendPreAcceptanceError,
  throwIfProviderOperationCancelled,
} from "./types.js";

const tokenResponseSchema = z.object({
  access_token: z.string(),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().optional(),
  scope: z.string().default(""),
  token_type: z.string().default("Bearer"),
});

/** Google's lightest Drive permission. It shows no files nohmi did not make, only the totals. */
export const driveTotalsScope = "https://www.googleapis.com/auth/drive.file";
export const driveNamesScope = "https://www.googleapis.com/auth/drive.metadata.readonly";
// Google writes byte counts as text.
const bytesSchema = z.coerce.number().int().nonnegative();
const storageSchema = z.object({
  storageQuota: z.object({
    limit: bytesSchema.optional(),
    usage: bytesSchema.default(0),
    usageInDrive: bytesSchema.default(0),
    usageInDriveTrash: bytesSchema.default(0),
  }),
});
const driveFilesSchema = z.object({
  nextPageToken: z.string().optional(),
  files: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      mimeType: z.string().default(""),
      parents: z.array(z.string()).default([]),
      quotaBytesUsed: bytesSchema.default(0),
      modifiedTime: z.iso.datetime(),
      viewedByMeTime: z.iso.datetime().optional(),
    }),
  ),
});

const profileSchema = z.object({
  email: z.email(),
  id: z.string(),
  name: z.string().optional(),
  picture: z.url().optional(),
});

const calendarListEntrySchema = z.object({
  accessRole: z.string(),
  backgroundColor: z.string().optional(),
  id: z.string(),
  primary: z.boolean().optional(),
  selected: z.boolean().optional(),
  summary: z.string(),
  summaryOverride: z.string().optional(),
  timeZone: z.string().optional(),
});

const calendarListResponseSchema = z.object({
  items: z.array(calendarListEntrySchema).default([]),
  nextPageToken: z.string().optional(),
});

const eventDateSchema = z.object({
  date: z.string().optional(),
  dateTime: z.string().optional(),
  timeZone: z.string().optional(),
});

const eventSchema = z.object({
  attendees: z
    .array(
      z.object({
        // Google returns the guest's address as it was typed, or none at all.
        email: z.string().optional(),
        displayName: z.string().optional(),
        organizer: z.boolean().default(false),
        responseStatus: z
          .enum(["needsAction", "accepted", "declined", "tentative"])
          .default("needsAction"),
      }),
    )
    .default([]),
  conferenceData: z
    .object({
      createRequest: z
        .object({
          status: z.object({ statusCode: z.enum(["failure", "pending", "success"]) }),
        })
        .optional(),
      entryPoints: z
        .array(
          z.object({
            entryPointType: z.string().optional(),
            uri: z.url(),
          }),
        )
        .default([]),
    })
    .optional(),
  description: z.string().optional(),
  end: eventDateSchema.optional(),
  etag: z.string().optional(),
  id: z.string(),
  location: z.string().optional(),
  recurrence: z.array(z.string()).optional(),
  start: eventDateSchema.optional(),
  status: z.enum(["confirmed", "tentative", "cancelled"]).default("confirmed"),
  summary: z.string().optional(),
});

const eventListResponseSchema = z.object({
  items: z.array(eventSchema).default([]),
  nextPageToken: z.string().optional(),
  nextSyncToken: z.string().optional(),
  timeZone: z.string().optional(),
});

const labelSchema = z.object({
  id: z.string(),
  messagesTotal: z.number().int().nonnegative().default(0),
  messagesUnread: z.number().int().nonnegative().default(0),
  name: z.string(),
  type: z.enum(["system", "user", "SYSTEM", "USER"]).optional(),
});

const labelListResponseSchema = z.object({ labels: z.array(labelSchema).default([]) });
const gmailThreadListResponseSchema = z.object({
  nextPageToken: z.string().min(1).max(2048).optional(),
  threads: z.array(z.object({ id: z.string() })).default([]),
});
const gmailProfileSchema = z.object({
  historyId: z.string().min(1),
});
const gmailHistoryMessageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
});
const gmailHistoryRecordSchema = z.object({
  id: z.string(),
  labelsAdded: z.array(z.object({ message: gmailHistoryMessageSchema })).default([]),
  labelsRemoved: z.array(z.object({ message: gmailHistoryMessageSchema })).default([]),
  messagesAdded: z.array(z.object({ message: gmailHistoryMessageSchema })).default([]),
  messagesDeleted: z.array(z.object({ message: gmailHistoryMessageSchema })).default([]),
});
const gmailHistoryResponseSchema = z.object({
  history: z.array(gmailHistoryRecordSchema).max(1_000).default([]),
  historyId: z.string().min(1),
  nextPageToken: z.string().optional(),
});
const gmailWatchResponseSchema = z.object({
  expiration: z.string().regex(/^\d+$/u),
  historyId: z.string().min(1),
});
const calendarWatchResponseSchema = z.object({
  expiration: z.string().regex(/^\d+$/u),
  resourceId: z.string().min(1),
});
const gmailHeaderSchema = z.object({ name: z.string(), value: z.string() });
const gmailPartSchema = z.object({
  body: z
    .object({
      attachmentId: z.string().optional(),
      data: z.string().optional(),
      size: z.number().int().optional(),
    })
    .default({}),
  filename: z.string().default(""),
  headers: z.array(gmailHeaderSchema).default([]),
  mimeType: z.string().default(""),
  partId: z.string().optional(),
  parts: z.array(z.unknown()).default([]),
});
const gmailMessageSchema = z.object({
  historyId: z.string().optional(),
  id: z.string(),
  internalDate: z.string().optional(),
  labelIds: z.array(z.string()).default([]),
  payload: gmailPartSchema,
  snippet: z.string().default(""),
});
const gmailThreadSchema = z.object({
  id: z.string(),
  messages: z.array(gmailMessageSchema).min(1),
});
const gmailMinimalThreadSchema = z.object({
  id: z.string(),
  messages: z.array(z.object({ id: z.string(), labelIds: z.array(z.string()).default([]) })).min(1),
});

type GoogleEvent = z.infer<typeof eventSchema>;

/** A local composition or credential-refresh failure before a Mail send request begins. */
export { MailSendPreAcceptanceError } from "./types.js";

type GoogleConnectorOptions = {
  clientId: string;
  clientSecret: string;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  redirectUri: string;
};

const MAX_GMAIL_HISTORY_PAGES = 10;
const MAX_GMAIL_FULL_SYNC_PAGES = 10;
const MAX_GMAIL_SYNC_THREADS = 100;
/** Gmail reads a look through Mail makes at once; keeps one page well inside the per-user quota. */
const GMAIL_SCAN_CONCURRENCY = 5;
const MAX_GMAIL_BATCH_THREADS = 25;
const GMAIL_BATCH_COOLDOWN_MS = 65_000;
const GMAIL_CURSOR_PREFIX = "nohmi:gmail-sync:v1:";
const gmailSyncCursorSchema = z
  .object({
    version: z.literal(1),
    // Pre-backfill cursors only covered the first 100. Drain any pending IDs before
    // starting a fresh traversal for those accounts.
    historical: z.literal(true).optional(),
    // Yield between listing pages for messages that arrived during backfill.
    deltaChecked: z.literal(true).optional(),
    // History and the older listing have independent page tokens. A single
    // history record may exceed a full batch, so retain its consumed prefix.
    delta: z
      .object({
        pageToken: z.string().min(1).max(2048).optional(),
        offset: z.int().nonnegative(),
        prefix: z.string().length(64).optional(),
        recentPages: z.array(z.string().length(16)).max(MAX_GMAIL_HISTORY_PAGES),
      })
      .optional(),
    recentPages: z.array(z.string().length(16)).max(10).optional(),
    arrivals: z.array(z.string().min(1).max(256)).max(1000).optional(),
    traversal: z.enum(["required", "started"]).optional(),
    nextPageToken: z.string().min(1).max(2048).optional(),
    historyId: z.string().min(1).max(256),
    remainingThreadIds: z
      .array(
        z
          .string()
          .min(1)
          .max(256)
          .regex(/^[A-Za-z0-9_/-]+$/u),
      )
      .max(MAX_GMAIL_SYNC_THREADS),
    reset: z.boolean(),
    notBefore: z.iso.datetime(),
  })
  .strict()
  .refine((value) => new Set(value.remainingThreadIds).size === value.remainingThreadIds.length);
type GmailSyncCursor = z.infer<typeof gmailSyncCursorSchema>;

function decodeMailCursor(value: string): GmailSyncCursor {
  try {
    const encoded = value.slice(GMAIL_CURSOR_PREFIX.length);
    if (value.length > 96_000 || !/^[A-Za-z0-9_-]+$/u.test(encoded))
      throw new Error("Invalid cursor");
    const decoded = Buffer.from(encoded, "base64url");
    if (decoded.toString("base64url") !== encoded) throw new Error("Invalid cursor");
    return gmailSyncCursorSchema.parse(JSON.parse(decoded.toString("utf8")));
  } catch {
    throw new ConnectorError({
      category: "invalid_response",
      code: "google_mail_cursor_invalid",
      disposition: "retry",
      message: "Google Mail synchronization progress could not be read safely.",
      status: 502,
    });
  }
}

/** A drained listing is not independent proof of export completeness. */
export function gmailTraversal(token: string | null): "unknown" | "partial" | "traversed" {
  if (!token?.startsWith(GMAIL_CURSOR_PREFIX)) return "unknown";
  try {
    const cursor = decodeMailCursor(token);
    return cursor.traversal === "started" &&
      !cursor.remainingThreadIds.length &&
      !cursor.nextPageToken &&
      !cursor.delta
      ? "traversed"
      : "partial";
  } catch {
    return "unknown";
  }
}

export function createGoogleConnector(options: GoogleConnectorOptions): GoogleConnector {
  const request = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());

  function requireConfiguration(): void {
    if (!options.clientId || !options.clientSecret) {
      throw new ConnectorError({
        category: "configuration",
        code: "google_not_configured",
        disposition: "operator",
        message: "Google Calendar is not configured.",
        status: 503,
      });
    }
  }

  async function parseResponse(response: Response): Promise<unknown> {
    if (!response.ok) throw await connectorHttpError(response, "google");
    return response.status === 204 ? null : response.json();
  }

  async function exchangeToken(
    parameters: URLSearchParams,
    operation?: ProviderOperationOptions,
  ): Promise<z.infer<typeof tokenResponseSchema>> {
    requireConfiguration();
    throwIfProviderOperationCancelled(operation);
    const response = await providerFetch(request, "https://oauth2.googleapis.com/token", {
      body: parameters,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      method: "POST",
    });
    return tokenResponseSchema.parse(await parseResponse(response));
  }

  async function validCredentials(
    credentials: GoogleCredentials,
    operation?: ProviderOperationOptions,
  ): Promise<GoogleCredentials> {
    throwIfProviderOperationCancelled(operation);
    if (new Date(credentials.expiresAt).getTime() > now().getTime() + 60_000) {
      return credentials;
    }
    const token = await exchangeToken(
      new URLSearchParams({
        client_id: options.clientId,
        client_secret: options.clientSecret,
        grant_type: "refresh_token",
        refresh_token: credentials.refreshToken,
      }),
      operation,
    );
    const refreshed = {
      accessToken: token.access_token,
      expiresAt: new Date(now().getTime() + token.expires_in * 1_000).toISOString(),
      refreshToken: token.refresh_token ?? credentials.refreshToken,
      scope: token.scope || credentials.scope,
      tokenType: token.token_type,
    };
    return operation?.persistGoogleCredentials
      ? operation.persistGoogleCredentials(refreshed)
      : refreshed;
  }

  async function authenticatedRequest(
    credentials: GoogleCredentials,
    input: string,
    init: RequestInit = {},
    operation?: ProviderOperationOptions,
  ): Promise<{ credentials: GoogleCredentials; response: Response }> {
    throwIfProviderOperationCancelled(operation);
    const currentCredentials = await validCredentials(credentials, operation);
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${currentCredentials.accessToken}`);
    if (init.body) {
      headers.set("content-type", "application/json");
    }
    return {
      credentials: currentCredentials,
      response: await providerFetch(request, input, {
        ...init,
        headers,
        ...(operation?.signal ? { signal: operation.signal } : {}),
      }),
    };
  }

  async function listCalendars(
    credentials: GoogleCredentials,
    operation?: ProviderOperationOptions,
  ): Promise<CredentialResult<RemoteCalendar[]>> {
    let pageToken: string | undefined;
    let currentCredentials = credentials;
    const calendars: RemoteCalendar[] = [];
    do {
      throwIfProviderOperationCancelled(operation);
      const url = new URL("https://www.googleapis.com/calendar/v3/users/me/calendarList");
      url.searchParams.set("maxResults", "250");
      url.searchParams.set("showDeleted", "false");
      if (pageToken) {
        url.searchParams.set("pageToken", pageToken);
      }
      const result = await authenticatedRequest(currentCredentials, url.toString(), {}, operation);
      currentCredentials = result.credentials;
      const page = calendarListResponseSchema.parse(await parseResponse(result.response));
      calendars.push(
        ...page.items.map((calendar) => ({
          accessRole: calendar.accessRole,
          color: calendar.backgroundColor ?? null,
          id: calendar.id,
          name: calendar.summaryOverride || calendar.summary,
          primary: calendar.primary ?? false,
          selected: calendar.selected ?? true,
          timezone: calendar.timeZone ?? "UTC",
          writable: ["owner", "writer"].includes(calendar.accessRole),
        })),
      );
      pageToken = page.nextPageToken;
    } while (pageToken);
    return { credentials: currentCredentials, value: calendars };
  }

  async function syncOnce(
    credentials: GoogleCredentials,
    remoteCalendarId: string,
    syncToken: string | null,
    operation?: ProviderOperationOptions,
  ): Promise<SyncResult> {
    let pageToken: string | undefined;
    let currentCredentials = credentials;
    let nextSyncToken: string | undefined;
    const changes: RemoteEventChange[] = [];
    do {
      throwIfProviderOperationCancelled(operation);
      const url = new URL(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(remoteCalendarId)}/events`,
      );
      url.searchParams.set("maxResults", "2500");
      url.searchParams.set("showDeleted", "true");
      url.searchParams.set("singleEvents", "true");
      if (syncToken) {
        url.searchParams.set("syncToken", syncToken);
      }
      if (pageToken) {
        url.searchParams.set("pageToken", pageToken);
      }
      const result = await authenticatedRequest(currentCredentials, url.toString(), {}, operation);
      currentCredentials = result.credentials;
      const page = eventListResponseSchema.parse(await parseResponse(result.response));
      changes.push(...page.items.map((event) => normalizeChange(event, page.timeZone ?? "UTC")));
      pageToken = page.nextPageToken;
      nextSyncToken = page.nextSyncToken ?? nextSyncToken;
    } while (pageToken);
    if (!nextSyncToken) {
      throw new ConnectorError({
        category: "invalid_response",
        code: "google_sync_token_missing",
        disposition: "operator",
        message: "Google Calendar did not return a synchronization token.",
        status: 502,
      });
    }
    return {
      credentials: currentCredentials,
      value: { changes, nextSyncToken, reset: false },
    };
  }

  async function listMailboxes(
    credentials: GoogleCredentials,
    operation?: ProviderOperationOptions,
  ): Promise<CredentialResult<RemoteMailbox[]>> {
    const result = await authenticatedRequest(
      credentials,
      "https://gmail.googleapis.com/gmail/v1/users/me/labels",
      {},
      operation,
    );
    const page = labelListResponseSchema.parse(await parseResponse(result.response));
    return {
      credentials: result.credentials,
      value: page.labels.map((label) => ({
        id: label.id,
        name: label.name,
        role: mailboxRole(label.id),
        totalCount: label.messagesTotal,
        unreadCount: label.messagesUnread,
      })),
    };
  }

  const gmailSearchMessageSchema = gmailMessageSchema.extend({ threadId: z.string() });
  const gmailScanListSchema = z.object({
    messages: z.array(z.object({ id: z.string(), threadId: z.string() })).default([]),
    nextPageToken: z.string().max(1_024).optional(),
    resultSizeEstimate: z.number().int().nonnegative().optional(),
  });
  const gmailMetadataSchema = z.object({
    id: z.string(),
    threadId: z.string(),
    internalDate: z.string().optional(),
    payload: z
      .object({ headers: z.array(z.object({ name: z.string(), value: z.string() })).default([]) })
      .default({ headers: [] }),
  });

  /**
   * Reads one message for a look through Mail: `metadata` reads only From, Subject, Date and
   * Authentication-Results;
   * `full` reads the body. A message deleted since the list is skipped.
   */
  async function readScanMessage(
    credentials: GoogleCredentials,
    id: string,
    format: "metadata" | "full",
    operation?: ProviderOperationOptions,
  ) {
    const url = new URL(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}`,
    );
    url.searchParams.set("format", format);
    if (format === "metadata")
      for (const header of ["From", "Subject", "Date", "Authentication-Results"])
        url.searchParams.append("metadataHeaders", header);
    const result = await authenticatedRequest(credentials, url.toString(), {}, operation);
    if (result.response.status === 404) {
      await result.response.body?.cancel().catch(() => undefined);
      return { credentials: result.credentials, value: null };
    }
    return { credentials: result.credentials, value: await parseResponse(result.response) };
  }

  /** Runs `read` over `items` a few at a time, keeping the newest credentials any of them saw. */
  async function bounded<T, R>(
    credentials: GoogleCredentials,
    items: readonly T[],
    read: (credentials: GoogleCredentials, item: T) => Promise<CredentialResult<R>>,
    operation?: ProviderOperationOptions,
  ): Promise<CredentialResult<R[]>> {
    let current = credentials;
    const values: R[] = [];
    for (let offset = 0; offset < items.length; offset += GMAIL_SCAN_CONCURRENCY) {
      throwIfProviderOperationCancelled(operation);
      // Refresh once before the batch so its requests don't each refresh the same token.
      current = await validCredentials(current, operation);
      const batch = await Promise.all(
        items.slice(offset, offset + GMAIL_SCAN_CONCURRENCY).map((item) => read(current, item)),
      );
      for (const result of batch) {
        values.push(result.value);
        if (
          new Date(result.credentials.expiresAt).getTime() > new Date(current.expiresAt).getTime()
        )
          current = result.credentials;
      }
    }
    return { credentials: current, value: values };
  }

  /**
   * One page of a look through Mail. Lists matches, reads each one's sender and subject
   * (`format=metadata`), and opens a body only for a sender `open` accepts. Nothing is stored.
   */
  async function scanMailPage(
    credentials: GoogleCredentials,
    query: GmailScanPageQuery,
    operation?: ProviderOperationOptions,
  ): Promise<CredentialResult<MailScanPage<string>>> {
    throwIfProviderOperationCancelled(operation);
    const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    url.searchParams.set("q", query.gmailQuery);
    url.searchParams.set("maxResults", String(Math.max(1, Math.min(query.pageSize, 100))));
    if (query.pageToken) url.searchParams.set("pageToken", query.pageToken);
    const listed = await authenticatedRequest(credentials, url.toString(), {}, operation);
    const page = gmailScanListSchema.parse(await parseResponse(listed.response));
    const ids = page.messages.slice(0, Math.max(1, Math.min(query.pageSize, 100)));
    const headers = await bounded(
      listed.credentials,
      ids,
      async (current, { id }) => {
        const result = await readScanMessage(current, id, "metadata", operation);
        if (!result.value) return { credentials: result.credentials, value: null };
        const message = gmailMetadataSchema.parse(result.value);
        const header = (name: string) =>
          message.payload.headers.find((row) => row.name.toLowerCase() === name)?.value ?? "";
        const value: MailSearchHeader = {
          remoteMessageId: message.id,
          remoteThreadId: message.threadId,
          from: header("from"),
          subject: header("subject"),
          receivedAt: new Date(Number(message.internalDate ?? 0)).toISOString(),
          authenticationResults: message.payload.headers
            .filter((row) => row.name.toLowerCase() === "authentication-results")
            .slice(0, 20)
            .map((row) => row.value.slice(0, 4_096)),
        };
        return { credentials: result.credentials, value };
      },
      operation,
    );
    const wanted = headers.value
      .filter((header): header is MailSearchHeader => header !== null && query.open(header))
      .slice(0, Math.max(0, query.maxBodies));
    const bodies = await bounded(
      headers.credentials,
      wanted,
      async (current, header) => {
        const result = await readScanMessage(current, header.remoteMessageId, "full", operation);
        if (!result.value) return { credentials: result.credentials, value: null };
        const message = gmailSearchMessageSchema.parse(result.value);
        return {
          credentials: result.credentials,
          value: {
            ...header,
            text: gmailBodies(message.payload).bodyText.slice(0, MAIL_SEARCH_TEXT_LIMIT),
            authenticationResults: gmailHeaders(message, "authentication-results"),
          } satisfies MailSearchMessage,
        };
      },
      operation,
    );
    return {
      credentials: bodies.credentials,
      value: {
        examined: ids.length,
        total: page.resultSizeEstimate ?? null,
        opened: bodies.value.filter((message): message is MailSearchMessage => message !== null),
        cursor: page.nextPageToken ?? null,
      },
    };
  }

  async function fetchMailThread(
    credentials: GoogleCredentials,
    threadId: string,
    operation?: ProviderOperationOptions,
  ): Promise<CredentialResult<NormalizedRemoteMailThread | null>> {
    const result = await authenticatedRequest(
      credentials,
      `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=full`,
      {},
      operation,
    );
    if (result.response.status === 404) {
      await result.response.body?.cancel().catch(() => undefined);
      return { credentials: result.credentials, value: null };
    }
    return {
      credentials: result.credentials,
      value: normalizeMailThread(gmailThreadSchema.parse(await parseResponse(result.response))),
    };
  }

  async function fullMailSync(
    credentials: GoogleCredentials,
    mailboxes: RemoteMailbox[],
    operation?: ProviderOperationOptions,
    upgrading = false,
  ): Promise<MailSyncResult> {
    const profileResult = await authenticatedRequest(
      credentials,
      "https://gmail.googleapis.com/gmail/v1/users/me/profile",
      {},
      operation,
    );
    const profile = gmailProfileSchema.parse(await parseResponse(profileResult.response));
    return listBootstrapPage(
      profileResult.credentials,
      mailboxes,
      profile.historyId,
      undefined,
      operation,
      [],
      upgrading,
    );
  }

  async function listBootstrapPage(
    credentials: GoogleCredentials,
    mailboxes: RemoteMailbox[],
    historyId: string,
    resume: string | undefined,
    operation?: ProviderOperationOptions,
    recentPages: string[] = [],
    historical = true,
    recheckHistory = false,
    caughtUp = false,
  ): Promise<MailSyncResult> {
    // A page holds one batch, so new mail is checked before each page of older conversations.
    // One size throughout: Google does not promise that a page token accepts another size.
    const threadIds: string[] = [];
    let pageToken = resume;
    const seenPageTokens = new Set<string>(resume ? [resume] : []);
    let pageCount = 0;
    let currentCredentials = credentials;
    do {
      throwIfProviderOperationCancelled(operation);
      const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/threads");
      url.searchParams.set("maxResults", String(MAX_GMAIL_BATCH_THREADS - threadIds.length));
      url.searchParams.set("includeSpamTrash", "true");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const result = await authenticatedRequest(currentCredentials, url.toString(), {}, operation);
      currentCredentials = result.credentials;
      if (resume && (result.response.status === 400 || result.response.status === 404)) {
        await result.response.body?.cancel().catch(() => undefined);
        // Only the listing token expired. A fresh profile would skip deliveries
        // since the last history read, including during the quota cooldown.
        return listBootstrapPage(
          currentCredentials,
          mailboxes,
          historyId,
          undefined,
          operation,
          [],
          true,
          true,
          caughtUp,
        );
      }
      const page = gmailThreadListResponseSchema.parse(await parseResponse(result.response));
      pageCount += 1;
      threadIds.push(...page.threads.map((thread) => thread.id));
      const nextPageToken = page.nextPageToken;
      const pageKey =
        nextPageToken && createHash("sha256").update(nextPageToken).digest("hex").slice(0, 16);
      if (
        (pageKey && recentPages.includes(pageKey)) ||
        threadIds.length > MAX_GMAIL_SYNC_THREADS ||
        (nextPageToken &&
          (seenPageTokens.has(nextPageToken) ||
            (pageCount >= MAX_GMAIL_FULL_SYNC_PAGES && threadIds.length === 0)))
      ) {
        throw new ConnectorError({
          category: "invalid_response",
          code: "google_mail_page_limit_exceeded",
          disposition: "retry",
          message: "Google Mail pagination did not complete safely.",
          status: 502,
        });
      }
      if (nextPageToken) seenPageTokens.add(nextPageToken);
      if (pageKey) recentPages = [...recentPages, pageKey].slice(-10);
      pageToken = nextPageToken;
    } while (
      pageToken &&
      threadIds.length < MAX_GMAIL_BATCH_THREADS &&
      pageCount < MAX_GMAIL_FULL_SYNC_PAGES
    );
    return fetchMailBatch(
      currentCredentials,
      mailboxes,
      {
        historyId,
        traversal: "started",
        ...(historical ? { historical: true as const } : {}),
        // A restarted listing may fit in one page. Check the retained fence
        // before declaring that page current, even when there is no next page.
        ...(recheckHistory ? { delta: { offset: 0, recentPages: [] } } : {}),
        ...(pageToken ? { nextPageToken: pageToken, recentPages } : {}),
        remainingThreadIds: [...new Set(threadIds)],
        reset: !resume,
        version: 1,
        notBefore: now().toISOString(),
      },
      operation,
      caughtUp,
    );
  }

  function encodeMailCursor(cursor: GmailSyncCursor): string {
    const token = `${GMAIL_CURSOR_PREFIX}${Buffer.from(JSON.stringify(gmailSyncCursorSchema.parse(cursor))).toString("base64url")}`;
    if (token.length > 96_000)
      throw new ConnectorError({
        category: "invalid_response",
        code: "google_mail_cursor_too_large",
        disposition: "retry",
        message: "Google Mail synchronization progress exceeded the safe limit.",
        status: 502,
      });
    return token;
  }

  async function fetchMailBatch(
    credentials: GoogleCredentials,
    mailboxes: RemoteMailbox[],
    cursor: GmailSyncCursor,
    operation?: ProviderOperationOptions,
    caughtUp = false,
  ): Promise<MailSyncResult> {
    const threads: NormalizedRemoteMailThread[] = [];
    const deletedThreadIds: string[] = [];
    let currentCredentials = credentials;
    const batch = cursor.remainingThreadIds.slice(0, MAX_GMAIL_BATCH_THREADS);
    const arrivals = new Set(cursor.arrivals);
    for (const threadId of batch) {
      throwIfProviderOperationCancelled(operation);
      const result = await fetchMailThread(currentCredentials, threadId, operation);
      currentCredentials = result.credentials;
      if (result.value) {
        // System labels are per message. Retain every message in the projection,
        // but an older discarded reply cannot suppress a live delivery.
        const eligible = result.value.messages?.filter(
          (message) => !message.mailboxIds?.some((id) => id === "SPAM" || id === "TRASH"),
        );
        const historical = cursor.historical || eligible?.length === 0;
        const added = eligible
          ?.filter((message) => arrivals.has(message.remoteMessageId))
          .map((message) => message.remoteMessageId);
        threads.push(
          cursor.arrivals !== undefined
            ? { ...result.value, arrivals: added ?? [] }
            : historical
              ? { ...result.value, historical: true }
              : result.value,
        );
      } else deletedThreadIds.push(threadId);
    }
    const remainingThreadIds = cursor.remainingThreadIds.slice(batch.length);
    // Retain the cooldown even on the terminal batch; manual and push syncs must
    // not immediately spend another full batch in the same provider quota window.
    const notBefore = new Date(now().getTime() + GMAIL_BATCH_COOLDOWN_MS).toISOString();
    const pending =
      remainingThreadIds.length > 0 ||
      Boolean(cursor.nextPageToken || cursor.delta) ||
      cursor.traversal !== "started";
    return {
      credentials: currentCredentials,
      value: {
        deletedThreadIds,
        mailboxes,
        nextSyncToken: encodeMailCursor({
          ...cursor,
          remainingThreadIds,
          notBefore: batch.length ? notBefore : now().toISOString(),
          reset: false,
        }),
        reset: cursor.reset && !pending,
        threads,
        ...(pending
          ? { continuation: { notBefore, ...(caughtUp ? { caughtUp: true as const } : {}) } }
          : {}),
      },
    };
  }

  function providerExpiration(value: string): string {
    const milliseconds = Number(value);
    const date = new Date(milliseconds);
    if (!Number.isSafeInteger(milliseconds) || Number.isNaN(date.getTime())) {
      throw new ConnectorError({
        category: "invalid_response",
        code: "google_watch_expiration_invalid",
        disposition: "operator",
        message: "Google returned an invalid notification expiration.",
        status: 502,
      });
    }
    return date.toISOString();
  }

  async function watchCalendar(
    credentials: GoogleCredentials,
    url: string,
    channel: { address: string; id: string; token: string },
    operation?: ProviderOperationOptions,
  ) {
    const result = await authenticatedRequest(
      credentials,
      url,
      {
        body: JSON.stringify({
          address: channel.address,
          id: channel.id,
          token: channel.token,
          type: "web_hook",
        }),
        method: "POST",
      },
      operation,
    );
    const watch = calendarWatchResponseSchema.parse(await parseResponse(result.response));
    return {
      credentials: result.credentials,
      value: { expiresAt: providerExpiration(watch.expiration), resourceId: watch.resourceId },
    };
  }

  return {
    async downloadMailAttachment(credentials, messageId, attachment, operation) {
      const attachmentError = (
        message: string,
        category: "not_found" | "invalid_response" = "invalid_response",
      ) =>
        new ConnectorError({
          category,
          code: `google_attachment_${category}`,
          disposition: "operator",
          message,
          status: category === "not_found" ? 404 : 502,
        });
      const attachmentId =
        attachment.providerAttachmentId === undefined && !attachment.id.startsWith("part:")
          ? attachment.id
          : attachment.providerAttachmentId;
      const partId =
        attachment.providerPartId ??
        (attachment.id.startsWith("part:") ? attachment.id.slice(5) : null);
      if (!attachmentId && partId === null)
        throw attachmentError("Attachment locator is unavailable.", "not_found");
      const root = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}`;
      const result = await authenticatedRequest(
        credentials,
        attachmentId
          ? `${root}/attachments/${encodeURIComponent(attachmentId)}`
          : `${root}?format=full`,
        {},
        operation,
      );
      if (!result.response.ok) throw await connectorHttpError(result.response, "google");
      const reader = result.response.body?.getReader();
      if (!reader) throw attachmentError("Attachment response is empty.");
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.length;
          if (size > 15 * 1024 * 1024)
            throw attachmentError("Attachment exceeds the download limit.");
          chunks.push(chunk.value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      let payload: { payload?: unknown };
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        throw attachmentError("Google returned malformed attachment data.");
      }
      if (!payload || typeof payload !== "object")
        throw attachmentError("Google returned malformed attachment data.");
      let body: unknown = payload;
      if (!attachmentId) {
        const pending = [payload.payload];
        body = undefined;
        for (let count = 0; pending.length && count < 256; count++) {
          const part = pending.pop();
          if (!part || typeof part !== "object") continue;
          if (
            ("partId" in part && partId !== null && part.partId === partId) ||
            (partId === "root" &&
              part === payload.payload &&
              (!("partId" in part) || part.partId === ""))
          ) {
            body = "body" in part ? part.body : undefined;
            break;
          }
          if ("parts" in part && Array.isArray(part.parts))
            pending.push(...part.parts.slice(0, 256));
        }
      }
      if (!body && !attachmentId)
        throw attachmentError("The attachment is no longer available.", "not_found");
      const parsed = z.object({ data: z.string().regex(/^[A-Za-z0-9_-]*={0,2}$/) }).safeParse(body);
      if (!parsed.success || parsed.data.data.replace(/=+$/, "").length % 4 === 1)
        throw attachmentError("Google returned malformed attachment data.");
      const data = parsed.data.data;
      const bytes = Buffer.from(data, "base64url");
      if (bytes.length > 10 * 1024 * 1024)
        throw attachmentError("Attachment exceeds the download limit.");
      return { credentials: result.credentials, value: bytes };
    },
    authorizationUrl(
      state: string,
      codeChallenge: string,
      loginHint?: string,
      services: GoogleAuthorizationService[] = ["calendar", "mail"],
    ): string {
      requireConfiguration();
      const scopes = ["openid", "email", "profile"];
      if (services.includes("calendar")) {
        scopes.push(
          "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
          "https://www.googleapis.com/auth/calendar.events",
        );
      }
      if (services.includes("mail")) {
        scopes.push(
          "https://www.googleapis.com/auth/gmail.modify",
          "https://www.googleapis.com/auth/gmail.send",
        );
      }
      if (services.includes("storage")) scopes.push(driveTotalsScope);
      if (services.includes("storage_files")) scopes.push(driveNamesScope);
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({
        access_type: "offline",
        client_id: options.clientId,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        include_granted_scopes: "true",
        prompt: "consent",
        redirect_uri: options.redirectUri,
        response_type: "code",
        scope: scopes.join(" "),
        state,
      }).toString();
      if (loginHint) url.searchParams.set("login_hint", loginHint);
      return url.toString();
    },

    async createEvent(credentials, remoteCalendarId, input) {
      const url = new URL(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(remoteCalendarId)}/events`,
      );
      url.searchParams.set("conferenceDataVersion", "1");
      const result = await authenticatedRequest(credentials, url.toString(), {
        body: JSON.stringify(toGoogleEvent(input)),
        method: "POST",
      });
      const event = eventSchema.parse(await parseResponse(result.response));
      return { credentials: result.credentials, value: normalizeEvent(event, input.timezone) };
    },

    async deleteEvent(credentials, remoteCalendarId, remoteEventId, etag) {
      const result = await authenticatedRequest(
        credentials,
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(remoteCalendarId)}/events/${encodeURIComponent(remoteEventId)}`,
        { ...(etag ? { headers: { "if-match": etag } } : {}), method: "DELETE" },
      );
      // Someone already deleted it at Google, which is what was asked for.
      if (![404, 410].includes(result.response.status)) await parseResponse(result.response);
      return result.credentials;
    },

    async exchangeCode(
      code: string,
      codeVerifier: string,
      redirectUri = options.redirectUri,
    ): Promise<GoogleCredentials> {
      const token = await exchangeToken(
        new URLSearchParams({
          client_id: options.clientId,
          client_secret: options.clientSecret,
          code,
          code_verifier: codeVerifier,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }),
      );
      if (!token.refresh_token) {
        throw new ConnectorError({
          category: "invalid_response",
          code: "google_refresh_token_missing",
          disposition: "operator",
          message: "Google did not return an offline refresh token.",
          status: 400,
        });
      }
      return {
        accessToken: token.access_token,
        expiresAt: new Date(now().getTime() + token.expires_in * 1_000).toISOString(),
        refreshToken: token.refresh_token,
        scope: token.scope,
        tokenType: token.token_type,
      };
    },

    async getProfile(credentials: GoogleCredentials): Promise<CredentialResult<ProviderProfile>> {
      const result = await authenticatedRequest(
        credentials,
        "https://www.googleapis.com/oauth2/v2/userinfo",
      );
      const profile = profileSchema.parse(await parseResponse(result.response));
      return {
        credentials: result.credentials,
        value: {
          email: profile.email,
          id: profile.id,
          name: profile.name ?? null,
          pictureUrl: profile.picture ?? null,
        },
      };
    },

    listCalendars,

    async watchGmail(credentials, topicName, operation) {
      const result = await authenticatedRequest(
        credentials,
        "https://gmail.googleapis.com/gmail/v1/users/me/watch",
        { body: JSON.stringify({ topicName }), method: "POST" },
        operation,
      );
      const watch = gmailWatchResponseSchema.parse(await parseResponse(result.response));
      return {
        credentials: result.credentials,
        value: {
          expiresAt: providerExpiration(watch.expiration),
          historyId: watch.historyId,
        },
      };
    },

    async watchCalendarList(credentials, channel, operation) {
      return watchCalendar(
        credentials,
        "https://www.googleapis.com/calendar/v3/users/me/calendarList/watch",
        channel,
        operation,
      );
    },

    async watchCalendarEvents(credentials, remoteCalendarId, channel, operation) {
      return watchCalendar(
        credentials,
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(remoteCalendarId)}/events/watch`,
        channel,
        operation,
      );
    },

    async getStorage(credentials) {
      const url = new URL("https://www.googleapis.com/drive/v3/about");
      url.searchParams.set("fields", "storageQuota");
      const result = await authenticatedRequest(credentials, url.toString());
      const { storageQuota } = storageSchema.parse(await parseResponse(result.response));
      return {
        credentials: result.credentials,
        value: {
          totalBytes: storageQuota.limit ?? null,
          usedBytes: storageQuota.usage,
          driveBytes: storageQuota.usageInDrive,
          trashBytes: storageQuota.usageInDriveTrash,
        },
      };
    },

    async listDriveFiles(credentials, pageToken) {
      const url = new URL("https://www.googleapis.com/drive/v3/files");
      url.search = new URLSearchParams({
        corpora: "user",
        fields:
          "nextPageToken,files(id,name,mimeType,parents,quotaBytesUsed,modifiedTime,viewedByMeTime)",
        pageSize: "1000",
        q: "'me' in owners and trashed = false",
        ...(pageToken ? { pageToken } : {}),
      }).toString();
      const result = await authenticatedRequest(credentials, url.toString());
      const page = driveFilesSchema.parse(await parseResponse(result.response));
      return {
        credentials: result.credentials,
        value: {
          files: page.files.map((file) => ({
            id: file.id,
            name: file.name,
            isFolder: file.mimeType === "application/vnd.google-apps.folder",
            parentId: file.parents[0] ?? null,
            size: file.quotaBytesUsed,
            modifiedAt: file.modifiedTime,
            openedAt: file.viewedByMeTime ?? null,
          })),
          nextPageToken: page.nextPageToken ?? null,
        },
      };
    },

    async revokeAccess(credentials) {
      const response = await providerFetch(request, "https://oauth2.googleapis.com/revoke", {
        body: new URLSearchParams({ token: credentials.refreshToken || credentials.accessToken }),
        headers: { "content-type": "application/x-www-form-urlencoded" },
        method: "POST",
      });
      // Google answers 400 invalid_token once the grant is gone, however it went.
      if (response.status === 400) {
        const body: unknown = await response.json().catch(() => null);
        if (body && typeof body === "object" && "error" in body && body.error === "invalid_token")
          return;
        throw new ConnectorError({
          category: "rejected",
          code: "google_revoke_rejected",
          disposition: "retry",
          message: "Google rejected the request.",
          status: 400,
        });
      }
      if (!response.ok) throw await connectorHttpError(response, "google");
      await response.body?.cancel().catch(() => undefined);
    },

    async stopCalendarWatch(credentials, channelId, resourceId, operation) {
      const result = await authenticatedRequest(
        credentials,
        "https://www.googleapis.com/calendar/v3/channels/stop",
        { body: JSON.stringify({ id: channelId, resourceId }), method: "POST" },
        operation,
      );
      await parseResponse(result.response);
      return result.credentials;
    },

    readMailThread: fetchMailThread,
    async getMailThreadState(credentials, remoteThreadId) {
      const result = await authenticatedRequest(
        credentials,
        `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(remoteThreadId)}?format=minimal`,
      );
      const thread = gmailMinimalThreadSchema.parse(await parseResponse(result.response));
      const mailboxIds = [...new Set(thread.messages.flatMap((message) => message.labelIds))];
      return {
        credentials: result.credentials,
        value: {
          mailboxIds,
          remoteThreadId: thread.id,
          starred: mailboxIds.includes("STARRED"),
          unread: mailboxIds.includes("UNREAD"),
        },
      };
    },

    scanMailPage,
    async syncMail(credentials, syncToken, operation) {
      throwIfProviderOperationCancelled(operation);
      let pending: GmailSyncCursor | undefined;
      if (syncToken?.startsWith("nohmi:gmail-sync:")) {
        if (!syncToken.startsWith(GMAIL_CURSOR_PREFIX)) {
          throw new ConnectorError({
            category: "invalid_response",
            code: "google_mail_cursor_invalid",
            disposition: "retry",
            message: "Google Mail synchronization progress could not be read safely.",
            status: 502,
          });
        }
        pending = decodeMailCursor(syncToken);
        if (Date.parse(pending.notBefore) > now().getTime()) {
          return {
            credentials,
            value: {
              deletedThreadIds: [],
              mailboxes: [],
              nextSyncToken: syncToken,
              reset: false,
              threads: [],
              continuation: { notBefore: pending.notBefore, deferred: true },
            },
          };
        }
        syncToken = pending.historyId;
      }
      const mailboxResult = await listMailboxes(credentials, operation);
      if (pending?.remainingThreadIds.length)
        return fetchMailBatch(mailboxResult.credentials, mailboxResult.value, pending, operation);
      if (pending?.nextPageToken && pending.deltaChecked && !pending.delta)
        return listBootstrapPage(
          mailboxResult.credentials,
          mailboxResult.value,
          pending.historyId,
          pending.nextPageToken,
          operation,
          pending.recentPages,
        );
      if (!syncToken)
        return fullMailSync(mailboxResult.credentials, mailboxResult.value, operation);
      if (pending && !pending.delta && pending.traversal !== "started") {
        // Keep the fence from before the upgrade so an arrival between passes is
        // still observed as a messagesAdded change even if listing cached it first.
        return listBootstrapPage(
          mailboxResult.credentials,
          mailboxResult.value,
          pending.historyId,
          undefined,
          operation,
        );
      }

      const threadIds = new Set<string>();
      const arrivals = new Set<string>();
      let delta = pending?.delta;
      let pageToken = delta?.pageToken;
      let recentPages = delta?.recentPages ?? [];
      let currentCredentials = mailboxResult.credentials;
      let nextSyncToken = syncToken;
      let pageCount = 0;
      historyPages: do {
        throwIfProviderOperationCancelled(operation);
        pageCount += 1;
        const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/history");
        url.searchParams.set("maxResults", "500");
        url.searchParams.set("startHistoryId", syncToken);
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        const result = await authenticatedRequest(
          currentCredentials,
          url.toString(),
          {},
          operation,
        );
        currentCredentials = result.credentials;
        if (pageToken && (result.response.status === 400 || result.response.status === 404)) {
          await result.response.body?.cancel().catch(() => undefined);
          // A page token can expire independently of startHistoryId. Restart
          // from the committed live fence, leaving the older listing intact.
          delta = { offset: 0, recentPages: [] };
          break;
        }
        if (result.response.status === 404) {
          await result.response.body?.cancel().catch(() => undefined);
          return fullMailSync(currentCredentials, mailboxResult.value, operation, true);
        }
        const page = gmailHistoryResponseSchema.parse(await parseResponse(result.response));
        const prefix = createHash("sha256");
        let offset = 0;
        const skip = delta?.offset ?? 0;
        for (const history of page.history) {
          for (const changes of [
            history.messagesAdded,
            history.messagesDeleted,
            history.labelsAdded,
            history.labelsRemoved,
          ]) {
            const added = changes === history.messagesAdded;
            for (const { message } of changes) {
              if (offset >= skip) {
                if (
                  (!threadIds.has(message.threadId) && threadIds.size >= MAX_GMAIL_SYNC_THREADS) ||
                  (added && !arrivals.has(message.id) && arrivals.size >= 1000)
                ) {
                  delta = { pageToken, recentPages, offset, prefix: prefix.digest("hex") };
                  break historyPages;
                }
                threadIds.add(message.threadId);
                if (added) arrivals.add(message.id);
              }
              prefix.update(JSON.stringify([history.id, added, message.threadId, message.id]));
              offset++;
              if (offset === skip && prefix.copy().digest("hex") !== delta?.prefix) {
                // A provider page changed across attempts. Replay the original
                // history fence instead of skipping unrelated changes.
                delta = { offset: 0, recentPages: [] };
                break historyPages;
              }
            }
          }
        }
        if (offset < skip) {
          delta = { offset: 0, recentPages: [] };
          break;
        }
        pageToken = page.nextPageToken;
        if (!pageToken) {
          delta = undefined;
          nextSyncToken = page.historyId;
          break;
        }
        const key = createHash("sha256").update(pageToken).digest("hex").slice(0, 16);
        if (recentPages.includes(key)) {
          throw new ConnectorError({
            category: "invalid_response",
            code: "google_mail_page_limit_exceeded",
            disposition: "retry",
            message: "Google Mail history repeated a page.",
            status: 502,
          });
        }
        recentPages = [...recentPages, key].slice(-MAX_GMAIL_HISTORY_PAGES);
        delta = { pageToken, offset: 0, recentPages };
        if (pageCount >= MAX_GMAIL_HISTORY_PAGES || threadIds.size >= MAX_GMAIL_SYNC_THREADS) break;
      } while (pageToken);
      if (pending?.nextPageToken && !threadIds.size && !delta)
        return listBootstrapPage(
          currentCredentials,
          mailboxResult.value,
          nextSyncToken,
          pending.nextPageToken,
          operation,
          pending.recentPages,
          true,
          false,
          true,
        );
      return fetchMailBatch(
        currentCredentials,
        mailboxResult.value,
        {
          historyId: nextSyncToken,
          traversal: pending?.traversal ?? "required",
          ...(pending?.nextPageToken
            ? {
                nextPageToken: pending.nextPageToken,
                recentPages: pending.recentPages,
                deltaChecked: true as const,
              }
            : {}),
          ...(delta ? { delta } : {}),
          arrivals: [...arrivals],
          remainingThreadIds: [...threadIds],
          reset: false,
          version: 1,
          notBefore: now().toISOString(),
        },
        operation,
        // This batch reads every change the history check found.
        !delta && threadIds.size <= MAX_GMAIL_BATCH_THREADS,
      );
    },

    /* v8 ignore start -- provider command variants are covered by connector contract tests */
    async updateMailThread(credentials, remoteThreadId, input) {
      const result = await authenticatedRequest(
        credentials,
        `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(remoteThreadId)}/modify`,
        {
          body: JSON.stringify({
            ...(input.addMailboxIds?.length ? { addLabelIds: input.addMailboxIds } : {}),
            ...(input.removeMailboxIds?.length ? { removeLabelIds: input.removeMailboxIds } : {}),
          }),
          method: "POST",
        },
      );
      await parseResponse(result.response);
      return result.credentials;
    },

    async trashMailThread(credentials, remoteThreadId) {
      const result = await authenticatedRequest(
        credentials,
        `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(remoteThreadId)}/trash`,
        { method: "POST" },
      );
      await parseResponse(result.response);
      return result.credentials;
    },

    async sendMail(credentials, input) {
      if (!googleMailSendGranted(credentials)) {
        throw new MailSendPreAcceptanceError(
          "Google Mail send authority is missing. Reconnect the account before sending.",
          undefined,
        );
      }
      let currentCredentials: GoogleCredentials;
      let raw: Buffer;
      try {
        raw = (await renderMailMime(input, DISABLED_EXTENDED_MAIL_MIME)).raw;
        currentCredentials = await validCredentials(credentials);
      } catch (error) {
        throw new MailSendPreAcceptanceError(
          "Google Mail could not prepare or authorize the send request.",
          error,
        );
      }
      const response = await providerFetch(
        request,
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
        {
          body: JSON.stringify({
            raw: raw.toString("base64url"),
            ...(input.threadId ? { threadId: input.threadId } : {}),
          }),
          headers: {
            authorization: `Bearer ${currentCredentials.accessToken}`,
            "content-type": "application/json",
          },
          method: "POST",
        },
      );
      try {
        await parseResponse(response);
      } catch (error) {
        // Gmail refused this request, so nothing was sent and the draft can be fixed or tried again.
        // A timeout or a server error leaves that open.
        if (response.status >= 400 && response.status < 500 && response.status !== 408)
          throw new MailSendPreAcceptanceError("Google Mail refused the message.", error);
        throw error;
      }
      return currentCredentials;
    },

    /* v8 ignore stop */
    async syncCalendar(credentials, remoteCalendarId, syncToken, operation) {
      try {
        return await syncOnce(credentials, remoteCalendarId, syncToken, operation);
      } catch (error) {
        if (syncToken && error instanceof ConnectorError && error.status === 410) {
          throwIfProviderOperationCancelled(operation);
          const result = await syncOnce(credentials, remoteCalendarId, null, operation);
          return { ...result, value: { ...result.value, reset: true } };
        }
        throw error;
      }
    },

    async updateEvent(credentials, remoteCalendarId, remoteEventId, etag, input) {
      const url = new URL(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(remoteCalendarId)}/events/${encodeURIComponent(remoteEventId)}`,
      );
      url.searchParams.set("conferenceDataVersion", "1");
      const result = await authenticatedRequest(credentials, url.toString(), {
        body: JSON.stringify(toGoogleEvent(input, { patch: true })),
        ...(etag ? { headers: { "if-match": etag } } : {}),
        method: "PATCH",
      });
      const event = eventSchema.parse(await parseResponse(result.response));
      return {
        credentials: result.credentials,
        value: normalizeEvent(event, input.timezone ?? "UTC"),
      };
    },
  };
}

export function googleGrantedServices(
  credentials: GoogleCredentials,
): GoogleAuthorizationService[] {
  const scopes = new Set(credentials.scope.split(/\s+/).filter(Boolean));
  const fullCalendar = scopes.has("https://www.googleapis.com/auth/calendar");
  const calendarList =
    fullCalendar ||
    scopes.has("https://www.googleapis.com/auth/calendar.readonly") ||
    scopes.has("https://www.googleapis.com/auth/calendar.calendarlist.readonly");
  const calendarEvents =
    fullCalendar || scopes.has("https://www.googleapis.com/auth/calendar.events");
  const fullMail = scopes.has("https://mail.google.com/");
  const mailManage = fullMail || scopes.has("https://www.googleapis.com/auth/gmail.modify");
  return [
    ...(calendarList && calendarEvents ? (["calendar"] as const) : []),
    ...(mailManage ? (["mail"] as const) : []),
  ];
}

export function googleMailSendGranted(credentials: GoogleCredentials): boolean {
  const scopes = new Set(credentials.scope.split(/\s+/).filter(Boolean));
  return (
    scopes.has("https://mail.google.com/") ||
    scopes.has("https://www.googleapis.com/auth/gmail.send")
  );
}

function mailboxRole(id: string): RemoteMailbox["role"] {
  const roles: Record<string, RemoteMailbox["role"]> = {
    DRAFT: "drafts",
    INBOX: "inbox",
    SENT: "sent",
    SPAM: "spam",
    TRASH: "trash",
  };
  return roles[id] ?? (id === "ALL" || id === "CATEGORY_PERSONAL" ? "archive" : "custom");
}

function normalizeMailThread(
  thread: z.infer<typeof gmailThreadSchema>,
): NormalizedRemoteMailThread {
  // Gmail keeps an unsent reply inside its conversation. Nobody has received it, so it is neither a
  // message here nor the newest one. A conversation that is only a draft stays, for Drafts.
  const delivered = thread.messages.filter((message) => !message.labelIds.includes("DRAFT"));
  const current = delivered.length ? delivered : thread.messages;
  const last = current.at(-1) as z.infer<typeof gmailMessageSchema>;
  const subject = gmailHeader(last, "subject") || "(No subject)";
  const receivedAt = new Date(Number(last.internalDate ?? 0));
  const messages = current.map((message) => ({
    attachments: projectGmailAttachments(message.payload),
    authenticationResults: gmailHeaders(message, "authentication-results"),
    ...gmailBodies(message.payload),
    cc: splitAddresses(gmailHeader(message, "cc")),
    deliveredTo: gmailHeader(message, "delivered-to").trim() || null,
    from: parseMailAddress(gmailHeader(message, "from")),
    mailboxIds: message.labelIds,
    messageId: gmailHeader(message, "message-id") || null,
    providerRevision: message.historyId ?? message.internalDate ?? null,
    receivedAt: normalizedGmailDate(message.internalDate),
    references: splitMessageReferences(gmailHeader(message, "references")),
    replyTo: splitAddresses(gmailHeader(message, "reply-to")),
    remoteMessageId: message.id,
    to: splitAddresses(gmailHeader(message, "to")),
  }));
  return {
    bodyText: messages.at(-1)?.bodyText ?? "",
    from: parseMailAddress(gmailHeader(last, "from")),
    mailboxIds: [...new Set(thread.messages.flatMap((message) => message.labelIds))],
    messages,
    messagesComplete: true,
    messageCount: current.length,
    receivedAt: Number.isNaN(receivedAt.getTime()) ? new Date(0) : receivedAt,
    remoteThreadId: thread.id,
    snippet: last.snippet,
    starred: thread.messages.some((message) => message.labelIds.includes("STARRED")),
    subject,
    to: splitAddresses(gmailHeader(last, "to")),
    unread: thread.messages.some((message) => message.labelIds.includes("UNREAD")),
  };
}

/* v8 ignore next -- invalid provider dates and missing attachment metadata are covered by contract validation upstream */
function normalizedGmailDate(value: string | undefined): Date {
  const date = new Date(Number(value ?? 0));
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

export function projectGmailAttachments(part: z.infer<typeof gmailPartSchema>) {
  const attachments = [];
  const pending: Array<{ depth: number; part: z.infer<typeof gmailPartSchema> }> = [
    { depth: 0, part },
  ];
  let calendarParts = 0;
  let visitedParts = 0;
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current) break;
    visitedParts += 1;
    if (
      current.depth > MAX_MAIL_MIME_DEPTH ||
      visitedParts > MAX_MAIL_MIME_PARTS_PER_MESSAGE ||
      current.part.parts.length + pending.length + visitedParts > MAX_MAIL_MIME_PARTS_PER_MESSAGE
    ) {
      return [calendarAttachmentProjectionOverflow("part:projection-overflow")];
    }
    const providerPartId = current.part.partId || "root";
    if (
      !mailAttachmentMetadataIsBounded(
        current.part.mimeType,
        current.part.filename,
        providerPartId,
        current.part.body.attachmentId,
      )
    ) {
      return [calendarAttachmentProjectionOverflow("part:projection-overflow")];
    }
    const calendarPart = isCalendarMimeType(current.part.mimeType);
    if (calendarPart && ++calendarParts > MAX_MAIL_CALENDAR_PARTS_PER_MESSAGE) {
      return [calendarAttachmentProjectionOverflow("part:projection-overflow")];
    }
    const contentId = current.part.headers
      ?.find((h) => h.name.toLowerCase() === "content-id")
      ?.value.trim()
      .replace(/^<|>$/g, "");
    const inlineImage =
      contentId && contentId.length <= 1024 && current.part.mimeType.startsWith("image/");
    if (current.part.filename.length > 0 || calendarPart || inlineImage) {
      attachments.push({
        ...(inlineImage ? { contentId } : {}),
        contentType: current.part.mimeType || "application/octet-stream",
        filename: current.part.filename,
        id: current.part.body.attachmentId ?? `part:${providerPartId}`,
        providerAttachmentId: current.part.body.attachmentId ?? null,
        providerPartId,
        size: current.part.body.size ?? 0,
      });
    }
    for (let index = current.part.parts.length - 1; index >= 0; index -= 1) {
      const parsed = gmailPartSchema.safeParse(current.part.parts[index]);
      if (parsed.success) pending.push({ depth: current.depth + 1, part: parsed.data });
    }
  }
  return attachments;
}

function gmailHeader(message: z.infer<typeof gmailMessageSchema>, name: string): string {
  return message.payload.headers.find((header) => header.name.toLowerCase() === name)?.value ?? "";
}

/** Every value of a repeatable header, in the provider's order (topmost first), bounded. */
function gmailHeaders(message: z.infer<typeof gmailMessageSchema>, name: string): string[] {
  return message.payload.headers
    .filter((header) => header.name.toLowerCase() === name)
    .slice(0, 20)
    .map((header) => header.value.slice(0, 4_096));
}

function splitMessageReferences(value: string): string[] {
  return value.match(/<[^>]+>/gu) ?? [];
}

function gmailPartText(part: z.infer<typeof gmailPartSchema>, bytes: Buffer) {
  const contentType =
    part.headers.find(({ name }) => name.toLowerCase() === "content-type")?.value ?? part.mimeType;
  const match = /(?:^|;)\s*charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i.exec(contentType);
  const charset = match?.[1] ?? match?.[2] ?? match?.[3];
  try {
    return new TextDecoder(charset).decode(bytes).trim();
  } catch {
    return new TextDecoder().decode(bytes).trim();
  }
}

function gmailBodies(root: z.infer<typeof gmailPartSchema>) {
  let visited = 0;
  let plain = "";
  let html = "";
  let fallback = "";
  function visit(part: typeof root, depth: number) {
    visited += 1;
    if (
      depth > MAX_MAIL_MIME_DEPTH ||
      visited + part.parts.length > MAX_MAIL_MIME_PARTS_PER_MESSAGE ||
      (plain && html)
    )
      return;
    if (
      part.filename ||
      part.body.attachmentId ||
      part.mimeType === "message/rfc822" ||
      part.headers.some(
        ({ name, value }) =>
          name.toLowerCase() === "content-disposition" && /^attachment\b/i.test(value.trim()),
      )
    )
      return;
    const mime = part.mimeType.toLowerCase().split(";")[0]?.trim();
    if (part.body.data && (mime === "text/plain" || mime === "text/html" || !mime)) {
      // Keep the previous text fallback for HTML-only mail and unknown inline text parts.
      const bytes = Buffer.from(part.body.data, "base64url");
      const content = gmailPartText(part, bytes);
      fallback ||= content;
      if (mime === "text/plain") plain ||= content;
      if (mime === "text/html" && bytes.length <= MAX_MAIL_HTML_BYTES) html ||= content;
    }
    for (const child of part.parts) {
      const parsed = gmailPartSchema.safeParse(child);
      if (parsed.success) visit(parsed.data, depth + 1);
    }
  }
  visit(root, 0);
  return { bodyText: plain || fallback, ...(html ? { bodyHtml: html } : {}) };
}

function splitAddresses(value: string): Array<{ address: string; name: string | null }> {
  return (
    value
      .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
      .map((entry) => parseMailAddress(entry))
      // `undisclosed-recipients:;` names nobody.
      .filter((entry) => entry.address.includes("@"))
  );
}

function parseMailAddress(value: string): { address: string; name: string | null } {
  const match = value.trim().match(/^(.*)<([^<>]+)>$/s);
  if (!match) return { address: value.trim(), name: null };
  const name = String(match[1]).trim();
  // Quotes around the whole name are syntax; quotes inside it, as in John "Johnny" Doe, are the name.
  const quoted = name.match(/^"((?:[^"\\]|\\.)*)"$/)?.[1]?.replace(/\\(.)/g, "$1");
  return { address: String(match[2]).trim(), name: (quoted ?? name).trim() || null };
}

function normalizeChange(event: GoogleEvent, fallbackTimezone: string): RemoteEventChange {
  if (event.status === "cancelled" || !event.start || !event.end) {
    return { kind: "delete", remoteEventId: event.id };
  }
  return { event: normalizeEvent(event, fallbackTimezone), kind: "upsert" };
}

function normalizeEvent(event: GoogleEvent, fallbackTimezone: string): NormalizedRemoteEvent {
  if (!event.start || !event.end) {
    throw new ConnectorError({
      category: "invalid_response",
      code: "google_event_range_missing",
      disposition: "operator",
      message: "Google returned an event without start or end data.",
      status: 502,
    });
  }
  const allDay = Boolean(event.start.date);
  const startValue =
    event.start.dateTime ?? (event.start.date ? `${event.start.date}T00:00:00.000Z` : "");
  const endValue = event.end.dateTime ?? (event.end.date ? `${event.end.date}T00:00:00.000Z` : "");
  const startsAt = new Date(startValue);
  const endsAt = new Date(endValue);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new ConnectorError({
      category: "invalid_response",
      code: "google_event_range_invalid",
      disposition: "operator",
      message: "Google returned an event with invalid dates.",
      status: 502,
    });
  }
  const conferenceUrl =
    event.conferenceData?.entryPoints.find((entryPoint) => entryPoint.entryPointType === "video")
      ?.uri ??
    extractConferenceUrl(event.description) ??
    extractConferenceUrl(event.location);
  return {
    allDay,
    attendees: event.attendees.flatMap((attendee) => {
      const email = z.email().safeParse(attendee.email);
      if (!email.success) return [];
      return [
        {
          email: email.data,
          name: attendee.displayName ?? null,
          isOrganizer: attendee.organizer,
          response:
            attendee.responseStatus === "needsAction" ? "needs_action" : attendee.responseStatus,
        },
      ];
    }),
    conferenceStatus:
      event.conferenceData?.createRequest?.status.statusCode ?? (conferenceUrl ? "success" : null),
    conferenceUrl,
    endsAt,
    etag: event.etag ?? null,
    location: event.location ?? null,
    notes: event.description ?? null,
    raw: event,
    recurrence: event.recurrence ?? [],
    remoteEventId: event.id,
    startsAt,
    status: event.status,
    timezone: event.start.timeZone ?? event.end.timeZone ?? fallbackTimezone,
    title: event.summary ?? "Untitled event",
  };
}

function toGoogleEvent(
  input: CreateEventInput | UpdateEventInput,
  options: { patch?: boolean } = {},
): Record<string, unknown> {
  const value: Record<string, unknown> = {};
  // PATCH merges start and end with what is stored, and Google refuses an event holding both a
  // date and a time, so switching all-day on or off clears the other form.
  const timed = options.patch ? { date: null } : {};
  const dated = options.patch ? { dateTime: null } : {};
  const conferenceUrl = "conferenceUrl" in input ? input.conferenceUrl : undefined;
  const conferenceProvider = "conferenceProvider" in input ? input.conferenceProvider : undefined;
  if (input.title !== undefined) value.summary = input.title;
  if (input.notes !== undefined || conferenceUrl !== undefined) {
    value.description = eventDescription(input.notes ?? null, conferenceUrl ?? null);
  }
  if (input.location !== undefined) value.location = input.location;
  if (conferenceProvider === "google_meet") {
    value.conferenceData = {
      createRequest: {
        conferenceSolutionKey: { type: "hangoutsMeet" },
        requestId: randomUUID(),
      },
    };
  }
  const allDay = input.allDay ?? false;
  if (input.startsAt !== undefined) {
    value.start = allDay
      ? { ...dated, date: providerAllDayDate(input.startsAt, input.timezone ?? "UTC") }
      : { ...timed, dateTime: input.startsAt, timeZone: input.timezone };
  }
  if (input.endsAt !== undefined) {
    value.end = allDay
      ? { ...dated, date: providerAllDayEndDate(input.endsAt, input.timezone ?? "UTC") }
      : { ...timed, dateTime: input.endsAt, timeZone: input.timezone };
  }
  return value;
}

function eventDescription(notes: string | null, conferenceUrl: string | null): string | null {
  if (!conferenceUrl || notes?.includes(conferenceUrl)) return notes;
  return [notes, conferenceUrl].filter(Boolean).join("\n\n");
}
