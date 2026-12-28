import type {
  CalendarEvent,
  CreateEventInput,
  MailAddress,
  MailAttachment,
  MailAuthenticationEvidence,
  MailboxRole,
  MailServerEndpoint,
  UpdateEventInput,
} from "@personal-os/domain";

const conferenceHosts = [
  "meet.google.com",
  "around.co",
  "gotomeet.me",
  "jitsi.net",
  "meet.jit.si",
  "meet.goto.com",
  "riverside.fm",
  "teams.live.com",
  "teams.microsoft.com",
  "webex.com",
  "whereby.com",
  "zoom.us",
];

/** Anyone can write an invitation, so this must stay linear; `/[.,;:!?]+$/` is not. */
function withoutTrailingPunctuation(value: string): string {
  let end = value.length;
  while (end > 0 && ".,;:!?".includes(value.charAt(end - 1))) end -= 1;
  return value.slice(0, end);
}

export function extractConferenceUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const candidates = value.match(/https?:\/\/[^\s<>()]+/giu) ?? [];
  for (const candidate of candidates) {
    try {
      const url = new URL(withoutTrailingPunctuation(candidate));
      if (
        conferenceHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
      ) {
        return url.toString();
      }
    } catch {
      // Ignore prose that only resembles a URL.
    }
  }
  return null;
}

export type GoogleCredentials = {
  accessToken: string;
  expiresAt: string;
  refreshToken: string;
  scope: string;
  tokenType: string;
};

export type ICloudCredentials = {
  appSpecificPassword: string;
  email: string;
  /** Generic IMAP only: login name when it differs from the address. */
  username?: string;
  /** Generic IMAP only: the person's servers; iCloud uses Apple's fixed hosts. */
  imap?: MailServerEndpoint & { address?: string };
  smtp?: MailServerEndpoint & { address?: string };
};

/** A generic IMAP/SMTP mailbox: the iCloud mail paths with person-supplied servers. */
export type ImapCredentials = ICloudCredentials & {
  imap: MailServerEndpoint;
  smtp: MailServerEndpoint;
};

export type ImapConnector = Required<
  Pick<
    ICloudConnector,
    | "downloadMailAttachment"
    | "listenForMailChanges"
    | "readMailHtml"
    | "sendMail"
    | "updateMailThread"
    | "verifyMail"
  >
> &
  Pick<ICloudConnector, "syncMail">;

export type XCredentials = {
  accessToken: string;
  expiresAt: string;
  refreshToken: string;
  scope: string;
  tokenType: string;
};

export type XProfile = {
  id: string;
  name: string | null;
  username: string;
};

export type XBookmarkFolder = {
  id: string;
  name: string;
};

export type XBookmark = {
  authorId: string | null;
  authorName: string | null;
  authorUsername: string | null;
  postedAt: Date | null;
  raw: Record<string, unknown>;
  remotePostId: string;
  text: string;
  url: string;
};

export type ProviderProfile = {
  email: string;
  id: string;
  name: string | null;
  pictureUrl?: string | null;
};

export type RemoteCalendar = {
  accessRole: string;
  color: string | null;
  id: string;
  name: string;
  primary: boolean;
  selected: boolean;
  timezone: string;
  writable: boolean;
};

export type RemoteMailbox = {
  id: string;
  name: string;
  providerRevision?: string | null;
  role: MailboxRole;
  totalCount: number;
  unreadCount: number;
};

export type NormalizedRemoteMailThread = {
  /** Cache for search and reads only. Never treat historical mail as a new delivery. */
  historical?: true;
  /** Gmail history additions, including [] for changes without deliveries.
   * An absent list preserves first-listing and IMAP insertion semantics. */
  arrivals?: string[];
  bodyText: string;
  from: MailAddress;
  mailboxIds: string[];
  messages?: Array<{
    attachments: MailAttachment[];
    /** Raw, untrusted Authentication-Results header values, topmost first. */
    authenticationResults?: string[];
    authenticationEvidence?: MailAuthenticationEvidence;
    bodyHtml?: string;
    bodyText: string;
    cc: MailAddress[];
    /** Topmost Delivered-To address, when the provider exposes one. */
    deliveredTo?: string | null;
    from: MailAddress;
    /** Message-level membership; thread labels can include other received or sent messages. */
    mailboxIds?: string[];
    providerRevision?: string | null;
    receivedAt: Date;
    messageId?: string | null;
    references?: string[];
    replyTo?: MailAddress[];
    remoteMessageId: string;
    to: MailAddress[];
  }>;
  messagesComplete?: boolean;
  messageCount: number;
  receivedAt: Date;
  remoteThreadId: string;
  snippet: string;
  starred: boolean;
  subject: string;
  to: MailAddress[];
  unread: boolean;
};

export type NormalizedRemoteEvent = {
  allDay: boolean;
  attendees?: CalendarEvent["attendees"];
  conferenceStatus?: "failure" | "pending" | "success" | null;
  conferenceUrl: string | null;
  endsAt: Date;
  etag: string | null;
  location: string | null;
  notes: string | null;
  raw: Record<string, unknown>;
  recurrence: string[];
  remoteEventId: string;
  startsAt: Date;
  status: "confirmed" | "tentative" | "cancelled";
  timezone: string;
  title: string;
};

export type RemoteEventChange =
  { kind: "delete"; remoteEventId: string } | { event: NormalizedRemoteEvent; kind: "upsert" };

export type CredentialResult<T> = {
  credentials: GoogleCredentials;
  value: T;
};

export type SyncResult = CredentialResult<{
  changes: RemoteEventChange[];
  nextSyncToken: string;
  reset: boolean;
}>;

/** One email a look through Mail opened, with its text. Callers read it and keep nothing. */
export type MailSearchMessage = {
  remoteMessageId: string;
  remoteThreadId: string;
  from: string;
  subject: string;
  receivedAt: string;
  text: string;
  /** Raw, untrusted Authentication-Results header values, topmost first. */
  authenticationResults: string[];
  authenticationEvidence?: MailAuthenticationEvidence;
};

/** Who sent one email, its subject and when, read without its body. */
export type MailSearchHeader = {
  remoteMessageId: string;
  remoteThreadId: string;
  from: string;
  subject: string;
  receivedAt: string;
  /**
   * Raw Authentication-Results values, topmost first, when the provider returns them with the
   * header (Gmail does; IMAP reads them only with the body).
   */
  authenticationResults?: string[];
  authenticationEvidence?: MailAuthenticationEvidence;
};

/**
 * One bounded page of a look through a mailbox. Every match's sender and subject are read; a
 * body is opened only when `open` accepts its header, and at most `maxBodies` are opened.
 */
export type MailScanPageQuery = {
  pageSize: number;
  maxBodies: number;
  open: (header: MailSearchHeader) => boolean;
};

export type GmailScanPageQuery = MailScanPageQuery & {
  gmailQuery: string;
  /** Gmail's opaque page token; `null` starts from the newest match. */
  pageToken: string | null;
};

/**
 * Where an IMAP look got to: the folder (by its position among the searched folders) and the UID
 * below which it continues. A changed UIDVALIDITY restarts that folder.
 */
export type ImapScanCursor = {
  folder: number;
  path: string;
  uidValidity: string;
  below: number | null;
};

export type ImapScanPageQuery = MailScanPageQuery & {
  since: Date;
  subjects: readonly string[];
  /** Domains searched by sender, a few at a time, alongside the subjects. */
  senderDomains: readonly string[];
  cursor: ImapScanCursor | null;
};

export type MailScanPage<Cursor> = {
  /** Headers read on this page. */
  examined: number;
  /** About how many messages match in all; `null` when the provider can't say. */
  total: number | null;
  /** The bodies opened on this page, from senders `open` accepted. */
  opened: MailSearchMessage[];
  /** Where the next page starts; `null` when nothing is left. */
  cursor: Cursor | null;
};

export type MailSyncResult = CredentialResult<{
  /**
   * More work, or a quota cooldown, remains. The pass establishes freshness only when it is
   * `caughtUp`: every new message was read and only older history is left to import.
   */
  continuation?: { notBefore: string; deferred?: boolean; caughtUp?: true };
  deletedThreadIds: string[];
  mailboxes: RemoteMailbox[];
  /**
   * Folders that lost messages, with every UID each one still holds. A stored conversation of the
   * same folder and revision that is not listed is no longer there.
   */
  remainingMessages?: { mailboxId: string; providerRevision: string; uids: number[] }[];
  nextSyncToken: string | null;
  reset: boolean;
  threads: NormalizedRemoteMailThread[];
}>;

export type GmailWatch = {
  expiresAt: string;
  historyId: string;
};

export type GoogleCalendarWatch = {
  expiresAt: string;
  resourceId: string;
};

export type GoogleCalendarWatchChannel = {
  address: string;
  id: string;
  token: string;
};

export type RemoteMailThreadState = {
  mailboxIds: string[];
  remoteThreadId: string;
  starred: boolean;
  unread: boolean;
};

export type UpdateRemoteMailThreadInput = {
  addMailboxIds?: string[];
  /** Finds an IMAP message again after a move gave it a new UID in another folder. */
  messageId?: string;
  removeMailboxIds?: string[];
};

/** A local preflight failure proves no provider submission was attempted. */
export class MailSendPreAcceptanceError extends Error {
  public override readonly cause: unknown;
  public constructor(message: string, cause: unknown) {
    super(message);
    this.name = "MailSendPreAcceptanceError";
    this.cause = cause;
  }
}

export type SendRemoteMailInput = {
  /** Optional extended data; current live adapters reject it until capability acceptance. */
  html?: string;
  bcc?: MailAddress[];
  files?: import("./mail-delivery-mime.js").VerifiedMailMimeFile[];
  body: string;
  cc: MailAddress[];
  from: string;
  inReplyTo?: string;
  references?: string[];
  subject: string;
  threadId?: string;
  to: MailAddress[];
};

export type ProviderOperationOptions = {
  persistGoogleCredentials?: (credentials: GoogleCredentials) => Promise<GoogleCredentials>;
  deadlineMs?: number;
  signal?: AbortSignal;
};

export function throwIfProviderOperationCancelled(operation?: ProviderOperationOptions): void {
  operation?.signal?.throwIfAborted();
  if (operation?.deadlineMs !== undefined && Date.now() >= operation.deadlineMs) {
    throw new DOMException("Provider operation deadline expired.", "TimeoutError");
  }
}

/** `storage` covers only how full the account is. `storage_files` adds names, sizes and dates. */
export type GoogleAuthorizationService = "calendar" | "mail" | "storage" | "storage_files";

export type GoogleStorage = {
  /** Null when the plan has no limit. */
  totalBytes: number | null;
  /** Everything counted against the plan: Drive with its trash, Gmail and Photos. */
  usedBytes: number;
  /** Drive's share, its trash included. */
  driveBytes: number;
  trashBytes: number;
};
export type GoogleDriveFile = {
  id: string;
  name: string;
  isFolder: boolean;
  parentId: string | null;
  size: number;
  modifiedAt: string;
  openedAt: string | null;
};

export type GoogleConnector = {
  /** Withdraws nohmi's whole grant for this Google account. Access that is already gone counts. */
  revokeAccess?: (credentials: GoogleCredentials) => Promise<void>;
  getStorage?: (credentials: GoogleCredentials) => Promise<CredentialResult<GoogleStorage>>;
  /** One page of the files this person owns, folders included. */
  listDriveFiles?: (
    credentials: GoogleCredentials,
    pageToken: string | null,
  ) => Promise<CredentialResult<{ files: GoogleDriveFile[]; nextPageToken: string | null }>>;
  downloadMailAttachment?: (
    credentials: GoogleCredentials,
    messageId: string,
    attachment: MailAttachment,
    operation?: ProviderOperationOptions,
  ) => Promise<CredentialResult<Uint8Array>>;
  authorizationUrl: (
    state: string,
    codeChallenge: string,
    loginHint?: string,
    services?: GoogleAuthorizationService[],
  ) => string;
  createEvent: (
    credentials: GoogleCredentials,
    remoteCalendarId: string,
    input: CreateEventInput,
  ) => Promise<CredentialResult<NormalizedRemoteEvent>>;
  deleteEvent: (
    credentials: GoogleCredentials,
    remoteCalendarId: string,
    remoteEventId: string,
    etag: string | null,
  ) => Promise<GoogleCredentials>;
  exchangeCode: (
    code: string,
    codeVerifier: string,
    redirectUri?: string,
  ) => Promise<GoogleCredentials>;
  getProfile: (credentials: GoogleCredentials) => Promise<CredentialResult<ProviderProfile>>;
  readMailThread?: (
    credentials: GoogleCredentials,
    remoteThreadId: string,
    operation?: ProviderOperationOptions,
  ) => Promise<CredentialResult<NormalizedRemoteMailThread | null>>;
  scanMailPage?: (
    credentials: GoogleCredentials,
    query: GmailScanPageQuery,
    operation?: ProviderOperationOptions,
  ) => Promise<CredentialResult<MailScanPage<string>>>;
  getMailThreadState?: (
    credentials: GoogleCredentials,
    remoteThreadId: string,
  ) => Promise<CredentialResult<RemoteMailThreadState>>;
  listCalendars: (
    credentials: GoogleCredentials,
    operation?: ProviderOperationOptions,
  ) => Promise<CredentialResult<RemoteCalendar[]>>;
  sendMail?: (
    credentials: GoogleCredentials,
    input: SendRemoteMailInput,
  ) => Promise<GoogleCredentials>;
  updateMailThread?: (
    credentials: GoogleCredentials,
    remoteThreadId: string,
    input: UpdateRemoteMailThreadInput,
  ) => Promise<GoogleCredentials>;
  syncMail?: (
    credentials: GoogleCredentials,
    syncToken: string | null,
    operation?: ProviderOperationOptions,
  ) => Promise<MailSyncResult>;
  trashMailThread?: (
    credentials: GoogleCredentials,
    remoteThreadId: string,
  ) => Promise<GoogleCredentials>;
  stopCalendarWatch?: (
    credentials: GoogleCredentials,
    channelId: string,
    resourceId: string,
    operation?: ProviderOperationOptions,
  ) => Promise<GoogleCredentials>;
  syncCalendar: (
    credentials: GoogleCredentials,
    remoteCalendarId: string,
    syncToken: string | null,
    operation?: ProviderOperationOptions,
  ) => Promise<SyncResult>;
  updateEvent: (
    credentials: GoogleCredentials,
    remoteCalendarId: string,
    remoteEventId: string,
    etag: string | null,
    input: UpdateEventInput,
  ) => Promise<CredentialResult<NormalizedRemoteEvent>>;
  watchCalendarEvents?: (
    credentials: GoogleCredentials,
    remoteCalendarId: string,
    channel: GoogleCalendarWatchChannel,
    operation?: ProviderOperationOptions,
  ) => Promise<CredentialResult<GoogleCalendarWatch>>;
  watchCalendarList?: (
    credentials: GoogleCredentials,
    channel: GoogleCalendarWatchChannel,
    operation?: ProviderOperationOptions,
  ) => Promise<CredentialResult<GoogleCalendarWatch>>;
  watchGmail?: (
    credentials: GoogleCredentials,
    topicName: string,
    operation?: ProviderOperationOptions,
  ) => Promise<CredentialResult<GmailWatch>>;
};

export type ICloudConnector = {
  scanMailPage?: (
    credentials: ICloudCredentials,
    query: ImapScanPageQuery,
    operation?: ProviderOperationOptions,
  ) => Promise<MailScanPage<ImapScanCursor>>;
  readMailHtml?: (
    credentials: ICloudCredentials,
    messageId: string,
    operation?: ProviderOperationOptions,
  ) => Promise<string>;
  downloadMailAttachment?: (
    credentials: ICloudCredentials,
    messageId: string,
    attachment: MailAttachment,
    operation?: ProviderOperationOptions,
  ) => Promise<Uint8Array>;
  createEvent: (
    credentials: ICloudCredentials,
    remoteCalendarId: string,
    input: CreateEventInput,
  ) => Promise<NormalizedRemoteEvent>;
  deleteEvent: (
    credentials: ICloudCredentials,
    remoteEventId: string,
    etag: string | null,
  ) => Promise<void>;
  listCalendars: (
    credentials: ICloudCredentials,
    operation?: ProviderOperationOptions,
  ) => Promise<RemoteCalendar[]>;
  listenForMailChanges?: (
    credentials: ICloudCredentials,
    onChange: () => Promise<void> | void,
    operation?: ProviderOperationOptions,
  ) => Promise<void>;
  sendMail?: (credentials: ICloudCredentials, input: SendRemoteMailInput) => Promise<void>;
  /** Signs in to IMAP and SMTP and disconnects, so a connection test reports a real login. */
  verifyMail?: (credentials: ICloudCredentials) => Promise<void>;
  updateMailThread?: (
    credentials: ICloudCredentials,
    remoteThreadId: string,
    input: UpdateRemoteMailThreadInput,
  ) => Promise<void>;
  syncCalendar: (
    credentials: ICloudCredentials,
    remoteCalendarId: string,
    syncToken: string | null,
    operation?: ProviderOperationOptions,
  ) => Promise<SyncResult["value"]>;
  syncMail: (
    credentials: ICloudCredentials,
    syncToken: string | null,
    operation?: ProviderOperationOptions,
  ) => Promise<MailSyncResult["value"]>;
  updateEvent: (
    credentials: ICloudCredentials,
    remoteCalendarId: string,
    remoteEventId: string,
    etag: string | null,
    input: UpdateEventInput,
  ) => Promise<NormalizedRemoteEvent>;
};

export type XConnector = {
  /** Withdraws this sign-in's tokens. Access that is already gone counts. */
  revokeAccess?: (credentials: XCredentials) => Promise<void>;
  authorizationUrl: (state: string, codeChallenge: string) => string;
  exchangeCode: (code: string, codeVerifier: string, redirectUri?: string) => Promise<XCredentials>;
  getProfile: (credentials: XCredentials) => Promise<CredentialResult<XProfile>>;
  listBookmarkFolders: (
    credentials: XCredentials,
    userId: string,
  ) => Promise<CredentialResult<XBookmarkFolder[]>>;
  listFolderBookmarks: (
    credentials: XCredentials,
    userId: string,
    folderId: string,
  ) => Promise<CredentialResult<XBookmark[]>>;
};
