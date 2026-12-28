import { extractConferenceUrl } from "@personal-os/connectors";
import {
  attentionItems,
  auditEvents,
  calendarAccounts,
  calendarEvents,
  calendars,
  type Database,
  domainProfiles,
  users,
} from "@personal-os/database";
import type {
  AttentionItem,
  Calendar,
  CalendarCommitmentProposal,
  CalendarEvent,
  CalendarEventBlock,
  CalendarEventCopies,
  CalendarEventMutationRevision,
  CreateEventBlockInput,
  CreateEventInput,
  CreateLocalCalendarInput,
  DeleteEventBlockInput,
  DeleteEventInput,
  EventBlockMode,
  EventListQuery,
  ParsedPreviewCalendarCommitmentInput,
  RestoreEventInput,
  UpdateEventBlockInput,
  UpdateEventInput,
  UpdateLocalCalendarInput,
  UpsertCalendarAttentionItemInput,
} from "@personal-os/domain";
import {
  addLocalDays,
  calendarProfilePreferencesSchema,
  idSchema,
  localDateAt,
  localDateRange,
  localDateToIso,
  parseLocalDate,
  providerAllDayDate,
  providerAllDayEndDate,
} from "@personal-os/domain";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { auditValues } from "../audit.js";
import type { ConnectedEventGateway } from "../connectors/service.js";
import { connectionHealthForAccount } from "../connectors/sync-health.js";
import { requireDatabaseRecord } from "../database.js";
import { AppError } from "../errors.js";
import {
  auditSnapshot,
  serializeAttentionItem,
  serializeCalendar,
  serializeEvent,
} from "../serialization.js";
import type { Principal } from "../types.js";
import { repairableAllDayProviders, repairCalendarAllDayRange } from "./all-day-repair.js";
import { deduplicateBeforeExpansion, deduplicateEvents, foldedCopies } from "./duplicates.js";
import { invalidateCalendarProfileSources } from "./profile.js";
import { buildCalendarCommitmentProposal } from "./proposal.js";
import {
  type CalendarProviderEffect,
  createCalendarProviderEffectLedger,
} from "./provider-effects.js";
import { eventsDuring } from "./today.js";

type MutationContext = {
  principal: Principal;
  requestId: string;
};

type CalendarServiceOptions = {
  connectedEvents: ConnectedEventGateway;
  db: Database;
  now: () => Date;
  observeProviderFailure?: (entry: CalendarProviderFailureObservation) => void;
};

export type CalendarProviderFailureObservation = {
  actorId: string;
  actorType: Principal["actorType"];
  code: AppError["code"];
  details: unknown;
  message: string;
  operation: string;
  requestId: string;
  status: AppError["status"];
  userId: string;
};

type DatabaseTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type CalendarProfileSourceExecutor = Pick<Database, "select">;
type CalendarRecord = typeof calendars.$inferSelect;
type CalendarAccountRecord = typeof calendarAccounts.$inferSelect;
type CalendarEventRecord = typeof calendarEvents.$inferSelect;
type ConnectedEvent = Awaited<ReturnType<ConnectedEventGateway["update"]>>;
type CalendarEventAttendee = NonNullable<CalendarEventRecord["attendees"]>[number];

function normalizeAttendees(
  attendees:
    | Array<{
        email: string;
        isOrganizer?: boolean | undefined;
        name?: string | null | undefined;
        response?: "accepted" | "declined" | "needs_action" | "tentative" | undefined;
      }>
    | undefined,
): CalendarEventAttendee[] {
  return (attendees ?? []).map((attendee) => ({
    email: attendee.email,
    isOrganizer: attendee.isOrganizer ?? false,
    name: attendee.name ?? null,
    response: attendee.response ?? "needs_action",
  }));
}

function calendarIdentity(record: CalendarRecord) {
  return record.remoteCalendarId ? `${record.provider}:${record.remoteCalendarId}` : record.id;
}

function deduplicateCalendars(records: CalendarRecord[]): CalendarRecord[] {
  const seen = new Set<string>();
  return records.filter((record) => {
    const key = calendarIdentity(record);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function blockInput(
  source: CalendarEventRecord,
  calendarId: string,
  mode: EventBlockMode,
): CreateEventInput {
  return {
    allDay: source.allDay,
    calendarId,
    endsAt: source.endsAt.toISOString(),
    location: mode === "details" ? source.location : null,
    notes: mode === "details" ? source.notes : null,
    url: mode === "details" ? source.url : null,
    startsAt: source.startsAt.toISOString(),
    timezone: source.timezone,
    title: mode === "details" ? source.title : "Busy",
  };
}

/** The event's notes with its old meeting link replaced by the new one, or taken out. */
function notesWithLink(event: CalendarEventRecord, conferenceUrl: string | null): string | null {
  if (!event.notes || !event.conferenceUrl) return event.notes;
  return event.notes.replaceAll(event.conferenceUrl, conferenceUrl ?? "").trim() || null;
}

/**
 * nohmi's own all-day events start at midnight on the account's clock. An agent often names the
 * dates as UTC midnight instead, the form a connected calendar's all-day events read back in, or as
 * midnight in the zone it sends. The dates are then kept in the account's zone, which busy blocks
 * on connected calendars read them in.
 */
export async function ownAllDayTimes(
  tx: Pick<Database, "select">,
  userId: string,
  event: Pick<CreateEventInput, "startsAt" | "endsAt" | "timezone">,
) {
  const [owner] = await tx
    .select({ timeZone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!owner) throw new AppError("not_found", "Account not found.");
  const home = owner.timeZone;
  const midnightIn = (value: string, zone: string) => {
    const day = localDateAt(new Date(value), zone);
    return localDateRange(day, addLocalDays(day, 1), zone).from === new Date(value).toISOString();
  };
  // The zone whose midnight names the date, or null for a time inside a day.
  const zoneOf = (value: string) =>
    [home, "UTC", event.timezone].find((zone) => midnightIn(value, zone)) ?? null;
  const startZone = zoneOf(event.startsAt);
  if (!startZone) return event;
  const endZone = zoneOf(event.endsAt);
  if (startZone === home && (endZone === home || !endZone))
    return { startsAt: event.startsAt, endsAt: event.endsAt, timezone: home };
  const first = parseLocalDate(providerAllDayDate(event.startsAt, startZone));
  const after = parseLocalDate(providerAllDayEndDate(event.endsAt, endZone ?? event.timezone));
  const range = localDateRange(
    first,
    localDateToIso(after) > localDateToIso(first) ? after : addLocalDays(first, 1),
    home,
  );
  return { startsAt: range.from, endsAt: range.to, timezone: home };
}

function connectedEventValues(remote: ConnectedEvent, timestamp: Date) {
  return {
    allDay: remote.allDay,
    conferenceUrl: remote.conferenceUrl,
    endsAt: remote.endsAt,
    location: remote.location,
    notes: remote.notes,
    raw: remote.raw,
    recurrence: remote.recurrence,
    remoteEtag: remote.etag,
    remoteEventId: remote.remoteEventId,
    startsAt: remote.startsAt,
    status: remote.status,
    syncedAt: timestamp,
    timezone: remote.timezone,
    title: remote.title,
  };
}

function eventBlock(record: CalendarEventRecord): CalendarEventBlock {
  return {
    calendarId: record.calendarId,
    eventId: record.id,
    mode: record.blockMode as EventBlockMode,
    provider: record.provider,
    sourceEventId: record.blockSourceEventId as string,
    updatedAt: record.updatedAt.toISOString(),
  };
}

function standalone(record: CalendarEventRecord): CalendarEventRecord {
  return record.blockSourceEventId
    ? { ...record, blockMode: null, blockSourceEventId: null }
    : record;
}

function eventRevisionWhere(record: CalendarEventRecord, deleted: boolean) {
  return and(
    eq(calendarEvents.id, record.id),
    eq(calendarEvents.userId, record.userId),
    sql`date_trunc('milliseconds', ${calendarEvents.updatedAt}) = ${record.updatedAt}`,
    deleted ? isNotNull(calendarEvents.deletedAt) : isNull(calendarEvents.deletedAt),
    record.remoteEtag === null
      ? isNull(calendarEvents.remoteEtag)
      : eq(calendarEvents.remoteEtag, record.remoteEtag),
  );
}

function assertExpectedUpdatedAt(
  record: CalendarEventRecord,
  expectedUpdatedAt: string | undefined,
): void {
  if (expectedUpdatedAt && record.updatedAt.toISOString() !== expectedUpdatedAt) {
    throw new AppError("conflict", "The calendar event changed since it was loaded.", {
      currentUpdatedAt: record.updatedAt.toISOString(),
      eventId: record.id,
    });
  }
}

function assertExpectedBlockUpdatedAt(
  blocks: CalendarEventRecord[],
  expectedById: Record<string, string> | undefined,
): void {
  if (!expectedById) return;
  const currentById = Object.fromEntries(
    blocks.map((block) => [block.id, block.updatedAt.toISOString()]),
  );
  const expectedIds = Object.keys(expectedById).sort();
  const currentIds = Object.keys(currentById).sort();
  if (
    expectedIds.length !== currentIds.length ||
    expectedIds.some(
      (id, index) => id !== currentIds[index] || expectedById[id] !== currentById[id],
    )
  ) {
    throw new AppError("conflict", "The linked calendar blocks changed since they were loaded.", {
      currentBlockUpdatedAtById: currentById,
    });
  }
}

function requireAgentMutationRevisions(
  context: MutationContext,
  input: object,
  fields: string[],
): void {
  if (context.principal.actorType !== "agent") return;
  const values = input as Record<string, unknown>;
  const missingFields = fields.filter((field) => values[field] === undefined);
  if (missingFields.length > 0) {
    throw new AppError(
      "invalid_request",
      "Agent Calendar mutations require the current source and block revisions.",
      { missingFields },
    );
  }
}

function requireRevisionWrite<T>(record: T | undefined, eventId: string): T {
  if (!record) {
    throw new AppError(
      "conflict",
      "The calendar event changed while provider effects were being projected.",
      { eventId },
    );
  }
  return record;
}

function auditCalendarAttentionMetadata(
  value: typeof attentionItems.$inferSelect | null,
): Record<string, unknown> | null {
  if (!value) return null;
  return {
    domain: value.domain,
    importance: value.importance,
    kind: value.kind,
    relatedEntityType: value.relatedEntityType,
    status: value.status,
    version: value.version,
  };
}

async function requireCurrentRevision(
  transaction: DatabaseTransaction,
  record: CalendarEventRecord,
  deleted: boolean,
): Promise<void> {
  const [current] = await transaction
    .select({ id: calendarEvents.id })
    .from(calendarEvents)
    .where(eventRevisionWhere(record, deleted))
    .for("update")
    .limit(1);
  requireRevisionWrite(current, record.id);
}

async function requireCurrentBlockSet(
  transaction: DatabaseTransaction,
  source: CalendarEventRecord,
  expectedBlocks: CalendarEventRecord[],
  deleted: boolean,
): Promise<void> {
  const currentBlocks = await transaction
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.userId, source.userId),
        eq(calendarEvents.blockSourceEventId, source.id),
        deleted ? isNotNull(calendarEvents.deletedAt) : isNull(calendarEvents.deletedAt),
      ),
    )
    .orderBy(asc(calendarEvents.createdAt), asc(calendarEvents.id))
    .for("update");
  assertExpectedBlockUpdatedAt(
    currentBlocks,
    Object.fromEntries(expectedBlocks.map((block) => [block.id, block.updatedAt.toISOString()])),
  );
}

function providerEffect(
  action: CalendarProviderEffect["action"],
  calendar: CalendarRecord,
  event: CalendarEventRecord | null,
  role: CalendarProviderEffect["role"],
): CalendarProviderEffect {
  if (calendar.provider === "local") {
    throw new AppError("internal_error", "Local Calendar changes are not provider effects.");
  }
  return {
    action,
    calendarId: calendar.id,
    eventId: event?.id ?? null,
    provider: calendar.provider,
    remoteEventId: action === "create" ? null : (event?.remoteEventId ?? null),
    role,
  };
}

function serializeCalendarSource(
  calendar: CalendarRecord,
  account: CalendarAccountRecord,
): Calendar {
  return {
    ...serializeCalendar(calendar),
    source: {
      accountLabel: account.label,
      health: connectionHealthForAccount(account, "calendar"),
      remoteCalendarId: calendar.remoteCalendarId,
      syncError: connectionHealthForAccount(account, "calendar").message
        ? "The connected account needs attention. Synchronize Calendar or review Connections."
        : null,
      syncStatus:
        account.syncStatus === "syncing"
          ? "syncing"
          : account.syncCapabilities?.calendar
            ? account.syncCapabilities.calendar.errorCode
              ? "error"
              : "idle"
            : account.syncStatus,
    },
  };
}

// Keep the same representative and ordering for list, compare-and-set and the reply.
function calendarInventory(
  reader: Pick<Database, "select">,
  userId: string,
  includeDisabled = false,
) {
  return reader
    .select({ account: calendarAccounts, calendar: calendars })
    .from(calendars)
    .innerJoin(calendarAccounts, eq(calendarAccounts.id, calendars.accountId))
    .where(
      and(
        eq(calendars.userId, userId),
        eq(calendarAccounts.userId, userId),
        includeDisabled ? undefined : eq(calendarAccounts.calendarEnabled, true),
        isNull(calendars.deletedAt),
      ),
    )
    .orderBy(
      desc(calendars.isPrimary),
      desc(calendars.isWritable),
      asc(calendars.name),
      asc(calendars.id),
    );
}
type Inventory = Awaited<ReturnType<typeof calendarInventory>>;
function displayed(rows: Inventory): Calendar[] {
  const accountsById = new Map(rows.map(({ account }) => [account.id, account]));
  return deduplicateCalendars(rows.map(({ calendar }) => calendar))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((calendar) => {
      const account = accountsById.get(calendar.accountId);
      if (!account) {
        throw new AppError("internal_error", "The Calendar source account is missing.");
      }
      return serializeCalendarSource(calendar, account);
    });
}

export function createCalendarService({
  connectedEvents,
  db,
  now,
  observeProviderFailure,
}: CalendarServiceOptions) {
  function providerLedger(
    operation: string,
    effects: CalendarProviderEffect[],
    context: MutationContext,
  ) {
    return createCalendarProviderEffectLedger(operation, effects, (error) =>
      observeProviderFailure?.({
        actorId: context.principal.actorId,
        actorType: context.principal.actorType,
        code: error.code,
        details: error.details,
        message: error.message,
        operation,
        requestId: context.requestId,
        status: error.status,
        userId: context.principal.userId,
      }),
    );
  }

  async function findCalendar(userId: string, id: string) {
    const [record] = await db
      .select()
      .from(calendars)
      .where(and(eq(calendars.id, id), eq(calendars.userId, userId), isNull(calendars.deletedAt)))
      .limit(1);
    if (!record) {
      throw new AppError("not_found", "The calendar was not found.");
    }
    return record;
  }

  /** The saved calendar as lists show it, with the name of the account it came from. */
  async function withSource(calendar: CalendarRecord): Promise<Calendar> {
    const [account] = await db
      .select()
      .from(calendarAccounts)
      .where(
        and(
          eq(calendarAccounts.id, calendar.accountId),
          eq(calendarAccounts.userId, calendar.userId),
        ),
      )
      .limit(1);
    return account ? serializeCalendarSource(calendar, account) : serializeCalendar(calendar);
  }

  async function findActiveEvent(userId: string, id: string) {
    // An address that names no event is "not found", never a failed query.
    if (!idSchema.safeParse(id).success)
      throw new AppError("not_found", "The calendar event was not found.");
    const [record] = await db
      .select()
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.id, id),
          eq(calendarEvents.userId, userId),
          isNull(calendarEvents.deletedAt),
        ),
      )
      .limit(1);
    if (!record) {
      throw new AppError("not_found", "The calendar event was not found.");
    }
    // Display and provider writes use the repaired DATE range; identity lookups keep matching the
    // stored timestamps, so a legacy row still finds itself and its mirrors.
    return {
      ...record,
      ...repairCalendarAllDayRange(record),
      stored: { startsAt: record.startsAt, endsAt: record.endsAt },
    };
  }

  async function findActiveBlocks(userId: string, sourceEventId: string) {
    return db
      .select()
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.userId, userId),
          eq(calendarEvents.blockSourceEventId, sourceEventId),
          isNull(calendarEvents.deletedAt),
        ),
      )
      .orderBy(asc(calendarEvents.createdAt), asc(calendarEvents.id));
  }

  /** A block keeps its event's days: on a nohmi calendar a day starts at the account's midnight. */
  async function blockValues(
    source: CalendarEventRecord,
    destination: CalendarRecord,
    mode: EventBlockMode,
  ): Promise<CreateEventInput> {
    const values = blockInput(source, destination.id, mode);
    return values.allDay && source.provider !== "local" && destination.provider === "local"
      ? { ...values, ...(await ownAllDayTimes(db, source.userId, values)) }
      : values;
  }

  async function findMirrorEvents(
    source: CalendarEventRecord & { stored?: Pick<CalendarEventRecord, "startsAt" | "endsAt"> },
    executor: Pick<Database, "select"> = db,
  ): Promise<CalendarEventRecord[]> {
    const range = source.stored ?? source;
    const candidates = await executor
      .select()
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.userId, source.userId),
          eq(calendarEvents.startsAt, range.startsAt),
          eq(calendarEvents.endsAt, range.endsAt),
          eq(calendarEvents.allDay, source.allDay),
          isNull(calendarEvents.blockSourceEventId),
          isNull(calendarEvents.deletedAt),
        ),
      );
    const candidateCalendarIds = [...new Set(candidates.map((candidate) => candidate.calendarId))];
    const candidateCalendars = await executor
      .select()
      .from(calendars)
      .where(
        and(
          eq(calendars.userId, source.userId),
          inArray(calendars.id, candidateCalendarIds),
          isNull(calendars.deletedAt),
        ),
      );
    const accountIdByCalendarId = new Map(
      candidateCalendars.map((calendar) => [calendar.id, calendar.accountId]),
    );
    const selectedCalendarPriority = new Map(
      candidateCalendars
        .filter((calendar) => calendar.isSelected)
        .sort(
          (left, right) =>
            Number(right.isPrimary) - Number(left.isPrimary) ||
            Number(right.isWritable) - Number(left.isWritable) ||
            left.name.localeCompare(right.name) ||
            left.id.localeCompare(right.id),
        )
        .map((calendar, index) => [calendar.id, index]),
    );
    const ordered = candidates.sort(
      (left, right) =>
        (selectedCalendarPriority.get(left.calendarId) ?? Number.MAX_SAFE_INTEGER) -
          (selectedCalendarPriority.get(right.calendarId) ?? Number.MAX_SAFE_INTEGER) ||
        left.createdAt.getTime() - right.createdAt.getTime() ||
        left.id.localeCompare(right.id),
    );
    const identity = deduplicateEvents(ordered, accountIdByCalendarId);
    const canonicalId = identity.canonicalIdBySourceId.get(source.id) ?? source.id;
    return ordered.filter(
      (candidate) => identity.canonicalIdBySourceId.get(candidate.id) === canonicalId,
    );
  }

  async function serializeWithBlocks(record: CalendarEventRecord): Promise<CalendarEvent> {
    const calendar = await findCalendar(record.userId, record.calendarId);
    if (await isManagedBlock(record)) return serializeEvent(record, [], calendar.accountId);
    const blocks = await findActiveBlocks(record.userId, record.id);
    return serializeEvent(standalone(record), blocks.map(eventBlock), calendar.accountId);
  }

  /**
   * Whether another event still manages this block. Its event can disappear at the provider or
   * with its calendar; the block then stands alone, so the person can change or delete it.
   */
  async function isManagedBlock(
    event: CalendarEventRecord,
    executor: Pick<Database, "select"> = db,
  ): Promise<boolean> {
    if (!event.blockSourceEventId) return false;
    const [source] = await executor
      .select({ id: calendarEvents.id })
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.id, event.blockSourceEventId),
          eq(calendarEvents.userId, event.userId),
          isNull(calendarEvents.deletedAt),
        ),
      )
      .limit(1);
    return Boolean(source);
  }

  async function requireSourceEvent(
    event: CalendarEventRecord,
    executor?: Pick<Database, "select">,
  ): Promise<void> {
    if (await isManagedBlock(event, executor)) {
      throw new AppError(
        "conflict",
        "This busy block is managed by its source event. Change the source event instead.",
      );
    }
  }

  function requireWritable(calendar: typeof calendars.$inferSelect): void {
    if (!calendar.isWritable) {
      throw new AppError("forbidden", "This calendar is read-only.");
    }
  }

  function requireLocal(calendar: typeof calendars.$inferSelect): void {
    if (calendar.provider !== "local") {
      throw new AppError("forbidden", "Connected calendars are managed by their provider.");
    }
  }

  async function findCalendarAccount(accountId: string, userId: string) {
    const [account] = await db
      .select()
      .from(calendarAccounts)
      .where(and(eq(calendarAccounts.id, accountId), eq(calendarAccounts.userId, userId)))
      .limit(1);
    if (!account) {
      throw new AppError("not_found", "The calendar source account was not found.");
    }
    return account;
  }

  async function previewCommitment(
    userId: string,
    input: ParsedPreviewCalendarCommitmentInput,
  ): Promise<CalendarCommitmentProposal> {
    const destination = await findCalendar(userId, input.candidate.calendarId);
    const account = await findCalendarAccount(destination.accountId, userId);
    const [duplicate] = await db
      .select({ id: calendarEvents.id })
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.userId, userId),
          eq(calendarEvents.calendarId, destination.id),
          eq(calendarEvents.title, input.candidate.title),
          eq(calendarEvents.startsAt, new Date(input.candidate.startsAt)),
          eq(calendarEvents.endsAt, new Date(input.candidate.endsAt)),
          isNull(calendarEvents.deletedAt),
        ),
      )
      .limit(1);
    const [profile] = await db
      .select()
      .from(domainProfiles)
      .where(
        and(
          eq(domainProfiles.userId, userId),
          eq(domainProfiles.domain, "calendar"),
          ...(input.profileId ? [eq(domainProfiles.id, input.profileId)] : []),
        ),
      )
      .limit(1);
    if (input.profileId && !profile) {
      throw new AppError("not_found", "The Calendar profile was not found.");
    }
    return buildCalendarCommitmentProposal(input, {
      destination: serializeCalendarSource(destination, account),
      evaluatedAt: now(),
      possibleDuplicateEventId: duplicate?.id ?? null,
      profile: profile
        ? {
            preferences: profile.preferences,
            status: profile.status,
            version: profile.version,
          }
        : null,
    });
  }

  /**
   * The events in the range. A repeating event is listed once for each time it happens there, with
   * that time and under the series' own id. `asSeries` returns each repeating event once instead,
   * as stored and whenever it began, for a caller that expands them itself.
   */
  async function readEvents(
    userId: string,
    query: EventListQuery,
    options: { asSeries?: boolean } = {},
  ): Promise<{ events: CalendarEvent[]; copies: CalendarEventCopies[] }> {
    const from = new Date(query.from);
    const to = new Date(query.to);
    const endsAfterFrom = or(
      gt(calendarEvents.endsAt, from),
      sql`jsonb_array_length(${calendarEvents.recurrence}) > 0`,
    );
    // Only provider DATE mirrors need a margin before read repair. Preserve the normal
    // window for timed rows and the expansion caller's older repeating roots.
    const candidates = or(
      and(lt(calendarEvents.startsAt, to), endsAfterFrom),
      and(
        inArray(calendarEvents.provider, [...repairableAllDayProviders]),
        eq(calendarEvents.allDay, true),
        lt(calendarEvents.startsAt, new Date(to.getTime() + 86400000)),
        gt(calendarEvents.endsAt, new Date(from.getTime() - 86400000)),
      ),
    );
    const calendarConditions = [eq(calendars.userId, userId), isNull(calendars.deletedAt)];
    if (query.calendarIds) {
      calendarConditions.push(inArray(calendars.id, query.calendarIds));
    }
    const allCalendarRecords = await db
      .select()
      .from(calendars)
      .where(and(eq(calendars.userId, userId), isNull(calendars.deletedAt)))
      .orderBy(
        desc(calendars.isPrimary),
        desc(calendars.isWritable),
        asc(calendars.name),
        asc(calendars.id),
      );
    const requestedCalendarIds = query.calendarIds ? new Set(query.calendarIds) : null;
    const calendarRecords = requestedCalendarIds
      ? allCalendarRecords.filter((calendar) => requestedCalendarIds.has(calendar.id))
      : allCalendarRecords;
    const calendarIds = deduplicateCalendars(calendarRecords)
      .filter((calendar) => calendar.isSelected)
      .map((calendar) => calendar.id);
    const accountIdByCalendarId = new Map(
      allCalendarRecords.map((calendar) => [calendar.id, calendar.accountId]),
    );
    const repairAndFilter = (records: Array<{ event: typeof calendarEvents.$inferSelect }>) =>
      records
        .map(({ event }) => ({ ...event, ...repairCalendarAllDayRange(event) }))
        .filter(
          (event) => event.startsAt < to && (event.endsAt > from || event.recurrence.length > 0),
        );
    const conditions = [
      eq(calendarEvents.userId, userId),
      isNull(calendarEvents.deletedAt),
      candidates,
      inArray(calendarEvents.calendarId, calendarIds),
    ];
    if (query.query) {
      const pattern = `%${query.query.replace(/[\\%_]/g, "\\$&")}%`;
      const searchCondition = or(
        ilike(calendarEvents.title, pattern),
        ilike(calendarEvents.notes, pattern),
        ilike(calendarEvents.location, pattern),
      );
      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }
    const records = await db
      .select({ event: calendarEvents })
      .from(calendarEvents)
      .innerJoin(
        calendars,
        and(
          eq(calendars.id, calendarEvents.calendarId),
          eq(calendars.isSelected, true),
          isNull(calendars.deletedAt),
        ),
      )
      .where(and(...conditions))
      .orderBy(asc(calendarEvents.startsAt));
    const eventRecords = repairAndFilter(records).sort(
      (left, right) =>
        left.startsAt.getTime() - right.startsAt.getTime() ||
        calendarIds.indexOf(left.calendarId) - calendarIds.indexOf(right.calendarId) ||
        left.id.localeCompare(right.id),
    );
    const identityRecords = await db
      .select({ event: calendarEvents })
      .from(calendarEvents)
      .innerJoin(
        calendars,
        and(eq(calendars.id, calendarEvents.calendarId), isNull(calendars.deletedAt)),
      )
      .where(
        and(
          eq(calendarEvents.userId, userId),
          isNull(calendarEvents.blockSourceEventId),
          isNull(calendarEvents.deletedAt),
          candidates,
        ),
      );
    const selectedCalendarPriority = new Map(
      calendarIds.map((calendarId, index) => [calendarId, index]),
    );
    const identityEvents = repairAndFilter(identityRecords).sort((left, right) => {
      const leftPriority = selectedCalendarPriority.get(left.calendarId);
      const rightPriority = selectedCalendarPriority.get(right.calendarId);
      return (
        left.startsAt.getTime() - right.startsAt.getTime() ||
        (leftPriority ?? Number.MAX_SAFE_INTEGER) - (rightPriority ?? Number.MAX_SAFE_INTEGER) ||
        left.createdAt.getTime() - right.createdAt.getTime() ||
        left.id.localeCompare(right.id)
      );
    });
    const deduplicate = options.asSeries ? deduplicateEvents : deduplicateBeforeExpansion;
    const identity = deduplicate(identityEvents, accountIdByCalendarId);
    const identityCalendarIdsByCanonicalId = new Map<string, Set<string>>();
    for (const record of identityEvents) {
      const canonicalId = identity.canonicalIdBySourceId.get(record.id) ?? record.id;
      const calendarIdsForIdentity = identityCalendarIdsByCanonicalId.get(canonicalId) ?? new Set();
      calendarIdsForIdentity.add(record.calendarId);
      identityCalendarIdsByCanonicalId.set(canonicalId, calendarIdsForIdentity);
    }
    const linkedSourceIds = Array.from(
      new Set(
        eventRecords.flatMap((record) =>
          record.blockSourceEventId ? [record.blockSourceEventId] : [],
        ),
      ),
    );
    const linkedSources =
      linkedSourceIds.length > 0
        ? await db
            .select()
            .from(calendarEvents)
            .where(
              and(
                eq(calendarEvents.userId, userId),
                inArray(calendarEvents.id, linkedSourceIds),
                isNull(calendarEvents.deletedAt),
              ),
            )
        : [];
    const sourcesById = new Map(linkedSources.map((record) => [record.id, record]));
    const visibleCalendarIds = new Set(calendarIds);
    const visibleRecords = eventRecords.filter((record) => {
      if (!record.blockSourceEventId) return true;
      const source = sourcesById.get(record.blockSourceEventId);
      if (!source) return true;
      const canonicalId = identity.canonicalIdBySourceId.get(source.id) ?? source.id;
      return ![...(identityCalendarIdsByCanonicalId.get(canonicalId) ?? [])].some((calendarId) =>
        visibleCalendarIds.has(calendarId),
      );
    });
    const deduplicated = deduplicate(visibleRecords, accountIdByCalendarId);
    const sourceCalendarIdsByCanonicalId = new Map<string, Set<string>>();
    const visibleCanonicalIdBySourceId = new Map<string, string>();
    for (const canonical of deduplicated.records) {
      if (canonical.blockSourceEventId) continue;
      const identityCanonicalId = identity.canonicalIdBySourceId.get(canonical.id) ?? canonical.id;
      sourceCalendarIdsByCanonicalId.set(
        canonical.id,
        new Set(
          identityCalendarIdsByCanonicalId.get(identityCanonicalId) ?? [canonical.calendarId],
        ),
      );
      for (const sourceRecord of identityEvents) {
        if (identity.canonicalIdBySourceId.get(sourceRecord.id) === identityCanonicalId) {
          visibleCanonicalIdBySourceId.set(sourceRecord.id, canonical.id);
        }
      }
    }
    const displayedSourceIds = [...visibleCanonicalIdBySourceId.keys()];
    const blockRecords =
      displayedSourceIds.length > 0
        ? await db
            .select()
            .from(calendarEvents)
            .where(
              and(
                eq(calendarEvents.userId, userId),
                inArray(calendarEvents.blockSourceEventId, displayedSourceIds),
                isNull(calendarEvents.deletedAt),
              ),
            )
            .orderBy(asc(calendarEvents.createdAt), asc(calendarEvents.id))
        : [];
    const blocksBySource = new Map<string, CalendarEventBlock[]>();
    for (const block of blockRecords) {
      const sourceId = block.blockSourceEventId as string;
      const canonicalId = visibleCanonicalIdBySourceId.get(sourceId) ?? sourceId;
      blocksBySource.set(canonicalId, [
        ...(blocksBySource.get(canonicalId) ?? []),
        eventBlock(block),
      ]);
    }
    const show = (record: CalendarEventRecord, sourceIds?: string[]) =>
      serializeEvent(
        record.blockSourceEventId && !sourcesById.has(record.blockSourceEventId)
          ? standalone(record)
          : record,
        blocksBySource.get(record.id) ?? [],
        accountIdByCalendarId.get(record.calendarId) ?? null,
        sourceIds,
      );
    const [owner] = visibleRecords.some((record) => record.recurrence.length > 0)
      ? await db
          .select({ timeZone: users.planningTimezone })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
      : [];
    const span = { from: from.getTime(), to: to.getTime() };
    const shown = deduplicated.records.map((record) => ({
      record,
      event: show(record, [
        ...(sourceCalendarIdsByCanonicalId.get(record.id) ?? new Set([record.calendarId])),
      ]),
    }));
    const during = (event: CalendarEvent, record: CalendarEventRecord) =>
      options.asSeries
        ? [event]
        : eventsDuring(event, record.raw?.data, span, owner?.timeZone ?? "UTC");
    const copies = new Map(
      foldedCopies(visibleRecords, deduplicated).map(({ eventId, records }) => [
        eventId,
        records.flatMap((record) => during(show(record), record)),
      ]),
    );
    const listing = (events: CalendarEvent[]) => {
      const listed = new Set(events.map((event) => event.id));
      return {
        events,
        copies: [...copies]
          .filter(([eventId, folded]) => listed.has(eventId) && folded.length > 0)
          .map(([eventId, folded]) => ({ eventId, copies: folded })),
      };
    };
    if (options.asSeries) return listing(shown.map(({ event }) => event));

    // One occurrence of a series can be the same event as something that happens once, such as the
    // copy Notion Calendar made of it, so occurrences are compared at the times they happen.
    const occurrences = shown
      .flatMap(({ record, event }) =>
        during(event, record).map((found) => ({
          event: found,
          record: {
            ...record,
            id: `${found.id}-${found.startsAt}`,
            title: found.title,
            startsAt: new Date(found.startsAt),
            endsAt: new Date(found.endsAt),
          },
        })),
      )
      .sort(
        (left, right) =>
          left.record.startsAt.getTime() - right.record.startsAt.getTime() ||
          calendarIds.indexOf(left.record.calendarId) -
            calendarIds.indexOf(right.record.calendarId) ||
          left.record.id.localeCompare(right.record.id),
      );
    const occurrenceRecords = occurrences.map(({ record }) => record);
    const met = deduplicateEvents(occurrenceRecords, accountIdByCalendarId);
    const eventByKey = new Map(occurrences.map(({ record, event }) => [record.id, event]));
    const listedIds = new Set(met.records.map(({ id }) => eventByKey.get(id)?.id));
    for (const { eventId: key, records } of foldedCopies(occurrenceRecords, met)) {
      const kept = eventByKey.get(key) as CalendarEvent;
      const folded = records.map(({ id }) => eventByKey.get(id) as CalendarEvent);
      const all = [kept, ...folded];
      eventByKey.set(key, {
        ...kept,
        blocks: all.flatMap((event) => event.blocks),
        sourceCalendarIds: [
          ...new Set(all.flatMap((event) => event.sourceCalendarIds ?? [event.calendarId])),
        ],
      });
      copies.set(kept.id, [
        ...(copies.get(kept.id) ?? []),
        // What was folded into an event that is no longer listed moves along with it.
        ...folded.flatMap((event) => [
          event,
          ...(listedIds.has(event.id) ? [] : (copies.get(event.id) ?? [])),
        ]),
      ]);
    }
    return listing(met.records.map(({ id }) => eventByKey.get(id) as CalendarEvent));
  }

  const service = {
    async validateProfileSources(
      transaction: CalendarProfileSourceExecutor,
      userId: string,
      sourceIds: string[],
      status: "active" | "draft",
      preferences: Record<string, boolean | number | string | string[] | null>,
    ): Promise<void> {
      const uniqueSourceIds = [...new Set(sourceIds)];
      if (uniqueSourceIds.length !== sourceIds.length) {
        throw new AppError("invalid_request", "Calendar source contexts must be unique.");
      }
      if (sourceIds.some((sourceId) => !idSchema.safeParse(sourceId).success)) {
        throw new AppError(
          "invalid_request",
          "Calendar source contexts must use canonical Calendar IDs.",
        );
      }
      const parsedPreferences = calendarProfilePreferencesSchema.safeParse(preferences);
      if (status === "active" && !parsedPreferences.success) {
        throw new AppError(
          "invalid_request",
          "An active Calendar profile requires the complete Calendar preference contract.",
          { issues: parsedPreferences.error.issues },
        );
      }
      if (status === "active" && sourceIds.length === 0) {
        throw new AppError(
          "invalid_request",
          "An active Calendar profile requires at least one owned Calendar source context.",
        );
      }
      const defaultCalendarId = parsedPreferences.success
        ? parsedPreferences.data.defaultCalendarId
        : typeof preferences.defaultCalendarId === "string"
          ? preferences.defaultCalendarId
          : null;
      if (defaultCalendarId && !idSchema.safeParse(defaultCalendarId).success) {
        throw new AppError(
          "invalid_request",
          "The default Calendar destination must use a canonical Calendar ID.",
        );
      }
      const calendarIds = [
        ...new Set([...uniqueSourceIds, ...(defaultCalendarId ? [defaultCalendarId] : [])]),
      ];
      const ownedCalendars =
        calendarIds.length > 0
          ? await transaction
              .select({ id: calendars.id, isWritable: calendars.isWritable })
              .from(calendars)
              .where(
                and(
                  eq(calendars.userId, userId),
                  inArray(calendars.id, calendarIds),
                  isNull(calendars.deletedAt),
                ),
              )
              .orderBy(calendars.id)
              .for("update")
          : [];
      const byId = new Map(ownedCalendars.map((calendar) => [calendar.id, calendar]));
      const unknownSourceId = uniqueSourceIds.find((sourceId) => !byId.has(sourceId));
      if (unknownSourceId) {
        throw new AppError(
          "invalid_request",
          "Calendar source contexts must reference calendars owned by this user.",
          { sourceId: unknownSourceId },
        );
      }
      if (defaultCalendarId) {
        const destination = byId.get(defaultCalendarId);
        if (!destination) {
          throw new AppError(
            "invalid_request",
            "The default Calendar destination must belong to this user.",
          );
        }
        if (!destination.isWritable) {
          throw new AppError(
            "invalid_request",
            "The default Calendar destination must be writable.",
          );
        }
        if (status === "active" && !sourceIds.includes(defaultCalendarId)) {
          throw new AppError(
            "invalid_request",
            "The default Calendar destination must have a source context in the active profile.",
          );
        }
      }
    },

    async createEvent(input: CreateEventInput, context: MutationContext): Promise<CalendarEvent> {
      const calendar = await findCalendar(context.principal.userId, input.calendarId);
      requireWritable(calendar);
      if (input.conferenceProvider === "google_meet" && calendar.provider !== "google") {
        throw new AppError(
          "invalid_request",
          "Google Meet can only be generated on a writable Google calendar.",
        );
      }
      if (
        calendar.provider !== "local" &&
        input.conferenceUrl &&
        !extractConferenceUrl(input.conferenceUrl)
      ) {
        throw new AppError(
          "invalid_request",
          "This connected calendar cannot preserve that conferencing link. Use a supported meeting provider or add it as a related link.",
        );
      }
      const effect =
        calendar.provider === "local" ? null : providerEffect("create", calendar, null, "source");
      const ledger = providerLedger("create_event", effect ? [effect] : [], context);
      const remote =
        effect === null
          ? null
          : await ledger.run(effect, () => connectedEvents.create(calendar, input));
      const times =
        calendar.provider === "local" && input.allDay
          ? await ownAllDayTimes(db, context.principal.userId, input)
          : input;
      const record = await ledger.commit(() =>
        db.transaction(async (transaction) => {
          const created = requireDatabaseRecord(
            (
              await transaction
                .insert(calendarEvents)
                .values({
                  allDay: remote?.allDay ?? input.allDay,
                  attendees: normalizeAttendees(input.attendees),
                  calendarId: calendar.id,
                  conferenceUrl: remote?.conferenceUrl ?? input.conferenceUrl ?? null,
                  endsAt: remote?.endsAt ?? new Date(times.endsAt),
                  eventType: input.eventType ?? "default",
                  location: remote?.location ?? input.location,
                  notes: remote?.notes ?? input.notes,
                  url: input.url,
                  provider: calendar.provider,
                  raw: remote?.raw,
                  recurrence: remote?.recurrence ?? input.recurrence ?? [],
                  reminders: input.reminders ?? [],
                  remoteEtag: remote?.etag,
                  remoteEventId: remote?.remoteEventId,
                  startsAt: remote?.startsAt ?? new Date(times.startsAt),
                  status: remote?.status ?? "confirmed",
                  syncedAt: remote ? now() : null,
                  timezone: remote?.timezone ?? times.timezone,
                  title: remote?.title ?? input.title,
                  transparency: input.transparency ?? "busy",
                  userId: context.principal.userId,
                  visibility: input.visibility ?? "default",
                })
                .returning()
            )[0],
            "The calendar event could not be created.",
          );
          await transaction.insert(auditEvents).values(
            auditValues({
              action: "calendar_event.created",
              after: auditSnapshot(created),
              before: null,
              entityId: created.id,
              entityType: "calendar_event",
              ...context,
            }),
          );
          return created;
        }),
      );
      return serializeEvent(record, [], calendar.accountId);
    },

    async previewCommitment(
      userId: string,
      input: ParsedPreviewCalendarCommitmentInput,
    ): Promise<CalendarCommitmentProposal> {
      return previewCommitment(userId, input);
    },

    async upsertAttentionItem(
      eventId: string,
      input: UpsertCalendarAttentionItemInput,
      context: MutationContext,
    ): Promise<AttentionItem> {
      const saved = await db.transaction(async (transaction) => {
        const event = (
          await transaction
            .select()
            .from(calendarEvents)
            .where(
              and(
                eq(calendarEvents.id, eventId),
                eq(calendarEvents.userId, context.principal.userId),
                isNull(calendarEvents.deletedAt),
              ),
            )
            .for("update")
            .limit(1)
        )[0];
        if (!event) throw new AppError("not_found", "The calendar event was not found.");
        await requireSourceEvent(event, transaction);
        const calendar = (
          await transaction
            .select()
            .from(calendars)
            .where(
              and(
                eq(calendars.id, event.calendarId),
                eq(calendars.userId, context.principal.userId),
                isNull(calendars.deletedAt),
              ),
            )
            .limit(1)
        )[0];
        if (!calendar) throw new AppError("not_found", "The event calendar was not found.");
        const existing = (
          await transaction
            .select()
            .from(attentionItems)
            .where(
              and(
                eq(attentionItems.userId, context.principal.userId),
                eq(attentionItems.domain, "calendar"),
                eq(attentionItems.relatedEntityId, event.id),
                eq(attentionItems.relatedEntityType, "calendar_event"),
                eq(attentionItems.kind, input.kind),
                eq(attentionItems.status, "open"),
              ),
            )
            .for("update")
            .limit(1)
        )[0];
        const values = {
          domain: "calendar" as const,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          importance: input.importance,
          kind: input.kind,
          occursAt: input.occursAt ? new Date(input.occursAt) : null,
          relatedEntityId: event.id,
          relatedEntityType: "calendar_event",
          source: {
            accountId: calendar.accountId,
            provider: event.provider,
            remoteId: event.remoteEventId ?? (event.provider === "local" ? event.id : null),
            revision: event.remoteEtag ?? event.updatedAt.toISOString(),
            sourceType: "calendar_event" as const,
          },
          status: "open" as const,
          summary: input.summary,
          title: input.title,
          userId: context.principal.userId,
        };
        const updatedAt = now();
        const item = requireDatabaseRecord(
          (existing
            ? await transaction
                .update(attentionItems)
                .set({ ...values, updatedAt, version: existing.version + 1 })
                .where(
                  and(
                    eq(attentionItems.id, existing.id),
                    eq(attentionItems.version, existing.version),
                  ),
                )
                .returning()
            : await transaction.insert(attentionItems).values(values).returning())[0],
          "The Calendar attention item could not be saved.",
        );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: existing ? "assistant.attention.updated" : "assistant.attention.created",
            after: auditCalendarAttentionMetadata(item),
            before: auditCalendarAttentionMetadata(existing ?? null),
            entityId: item.id,
            entityType: "attention_item",
            ...context,
          }),
        );
        return item;
      });
      return serializeAttentionItem(saved);
    },

    async createEventBlock(
      sourceEventId: string,
      input: CreateEventBlockInput,
      context: MutationContext,
    ): Promise<CalendarEvent> {
      requireAgentMutationRevisions(context, input, ["expectedUpdatedAt"]);
      const source = await findActiveEvent(context.principal.userId, sourceEventId);
      await requireSourceEvent(source);
      assertExpectedUpdatedAt(source, input.expectedUpdatedAt);
      const destination = await findCalendar(context.principal.userId, input.calendarId);
      requireWritable(destination);
      const mirrored = await blockValues(source, destination, input.mode);
      const lockKey = `calendar-event-block:${context.principal.userId}:${source.startsAt.toISOString()}:${source.endsAt.toISOString()}:${source.allDay}:${destination.id}`;
      let mirrorCalendarIds = new Set<string>();
      let mirrorSourceIds: string[] = [];
      await db.transaction(async (transaction) => {
        await transaction.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
        );
        const mirrorEvents = [
          source,
          ...(await findMirrorEvents(source, transaction)).filter(({ id }) => id !== source.id),
        ];
        mirrorCalendarIds = new Set(mirrorEvents.map((event) => event.calendarId));
        if (mirrorCalendarIds.has(destination.id)) {
          throw new AppError(
            "invalid_request",
            "An event cannot block a calendar that already contains this occurrence.",
          );
        }
        mirrorSourceIds = mirrorEvents.map((event) => event.id).sort();
        const existingBlocks = await transaction
          .select()
          .from(calendarEvents)
          .where(
            and(
              inArray(calendarEvents.blockSourceEventId, mirrorSourceIds),
              isNull(calendarEvents.deletedAt),
            ),
          )
          .orderBy(asc(calendarEvents.createdAt), asc(calendarEvents.id));
        if (existingBlocks.some((block) => block.calendarId === destination.id)) return;

        // A precise, unlinked Busy event can be adopted. This makes the initial migration from
        // separately-created provider events safe without ever merging arbitrary detailed events.
        const adoptionCandidates =
          input.mode === "busy"
            ? await transaction
                .select()
                .from(calendarEvents)
                .where(
                  and(
                    eq(calendarEvents.userId, context.principal.userId),
                    eq(calendarEvents.calendarId, destination.id),
                    eq(calendarEvents.title, "Busy"),
                    eq(calendarEvents.startsAt, new Date(mirrored.startsAt)),
                    eq(calendarEvents.endsAt, new Date(mirrored.endsAt)),
                    eq(calendarEvents.allDay, source.allDay),
                    isNull(calendarEvents.blockSourceEventId),
                    isNull(calendarEvents.deletedAt),
                  ),
                )
                .limit(2)
            : [];
        const adopted = adoptionCandidates.length === 1 ? adoptionCandidates[0] : undefined;
        const effect =
          !adopted && destination.provider !== "local"
            ? providerEffect("create", destination, null, "block")
            : null;
        const ledger = providerLedger("create_event_block", effect ? [effect] : [], context);
        const remote = adopted
          ? null
          : effect
            ? await ledger.run(effect, () => connectedEvents.create(destination, mirrored))
            : null;
        await ledger.commit(async () => {
          await requireCurrentRevision(transaction, source, false);
          const created = adopted
            ? requireRevisionWrite(
                (
                  await transaction
                    .update(calendarEvents)
                    .set({ blockMode: input.mode, blockSourceEventId: source.id, updatedAt: now() })
                    .where(eventRevisionWhere(adopted, false))
                    .returning()
                )[0],
                adopted.id,
              )
            : requireDatabaseRecord(
                (
                  await transaction
                    .insert(calendarEvents)
                    .values({
                      allDay: remote?.allDay ?? mirrored.allDay,
                      blockMode: input.mode,
                      blockSourceEventId: source.id,
                      calendarId: destination.id,
                      conferenceUrl: remote?.conferenceUrl ?? null,
                      endsAt: remote?.endsAt ?? new Date(mirrored.endsAt),
                      location: remote?.location ?? mirrored.location,
                      notes: remote?.notes ?? mirrored.notes,
                      url: mirrored.url,
                      provider: destination.provider,
                      raw: remote?.raw,
                      recurrence: remote?.recurrence ?? [],
                      remoteEtag: remote?.etag,
                      remoteEventId: remote?.remoteEventId,
                      startsAt: remote?.startsAt ?? new Date(mirrored.startsAt),
                      status: remote?.status ?? "confirmed",
                      syncedAt: remote ? now() : null,
                      timezone: remote?.timezone ?? mirrored.timezone,
                      title: remote?.title ?? mirrored.title,
                      userId: context.principal.userId,
                    })
                    .returning()
                )[0],
                "The calendar block could not be created.",
              );
          await transaction.insert(auditEvents).values(
            auditValues({
              action: "calendar_event.blocked",
              after: auditSnapshot({ block: created, source }),
              before: auditSnapshot(source),
              entityId: source.id,
              entityType: "calendar_event",
              ...context,
            }),
          );
        });
      });
      const mirrorBlocks = await db
        .select()
        .from(calendarEvents)
        .where(
          and(
            inArray(calendarEvents.blockSourceEventId, mirrorSourceIds),
            isNull(calendarEvents.deletedAt),
          ),
        )
        .orderBy(asc(calendarEvents.createdAt), asc(calendarEvents.id));
      const sourceCalendar = await findCalendar(source.userId, source.calendarId);
      return serializeEvent(
        standalone(source),
        mirrorBlocks.map(eventBlock),
        sourceCalendar.accountId,
        [...mirrorCalendarIds],
      );
    },

    async createLocalCalendar(
      input: CreateLocalCalendarInput,
      context: MutationContext,
    ): Promise<Calendar> {
      const [account] = await db
        .select()
        .from(calendarAccounts)
        .where(
          and(
            eq(calendarAccounts.userId, context.principal.userId),
            eq(calendarAccounts.provider, "local"),
          ),
        )
        .limit(1);
      if (!account) {
        throw new AppError("internal_error", "The local calendar account is missing.");
      }
      const record = await db.transaction(async (transaction) => {
        const created = requireDatabaseRecord(
          (
            await transaction
              .insert(calendars)
              .values({
                accountId: account.id,
                color: input.color,
                isSelected: true,
                isWritable: true,
                name: input.name,
                provider: "local",
                timezone: input.timezone,
                userId: context.principal.userId,
              })
              .returning()
          )[0],
          "The calendar could not be created.",
        );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "calendar.created",
            after: auditSnapshot(created),
            before: null,
            entityId: created.id,
            entityType: "calendar",
            ...context,
          }),
        );
        return created;
      });
      return serializeCalendar(record);
    },

    async deleteLocalCalendar(id: string, context: MutationContext): Promise<void> {
      const before = await findCalendar(context.principal.userId, id);
      requireLocal(before);
      await db.transaction(async (transaction) => {
        const deletedAt = now();
        const after = requireDatabaseRecord(
          (
            await transaction
              .update(calendars)
              .set({ deletedAt, updatedAt: deletedAt })
              .where(eq(calendars.id, before.id))
              .returning()
          )[0],
          "The calendar could not be deleted.",
        );
        await transaction
          .update(calendarEvents)
          .set({ deletedAt, updatedAt: deletedAt })
          .where(and(eq(calendarEvents.calendarId, before.id), isNull(calendarEvents.deletedAt)));
        await invalidateCalendarProfileSources(transaction, {
          context,
          now: deletedAt,
          unavailableCalendarIds: [before.id],
          userId: context.principal.userId,
        });
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "calendar.deleted",
            after: auditSnapshot(after),
            before: auditSnapshot(before),
            entityId: after.id,
            entityType: "calendar",
            ...context,
          }),
        );
      });
    },

    async deleteEventBlock(
      sourceEventId: string,
      blockEventId: string,
      context: MutationContext,
      input: DeleteEventBlockInput = {},
    ): Promise<CalendarEvent> {
      requireAgentMutationRevisions(context, input, [
        "expectedBlockUpdatedAt",
        "expectedUpdatedAt",
      ]);
      const source = await findActiveEvent(context.principal.userId, sourceEventId);
      await requireSourceEvent(source);
      assertExpectedUpdatedAt(source, input.expectedUpdatedAt);
      const block = await findActiveEvent(context.principal.userId, blockEventId);
      if (block.blockSourceEventId !== source.id) {
        throw new AppError("not_found", "The linked calendar block was not found.");
      }
      assertExpectedUpdatedAt(block, input.expectedBlockUpdatedAt);
      const destination = await findCalendar(context.principal.userId, block.calendarId);
      requireWritable(destination);
      const effect =
        destination.provider === "local"
          ? null
          : providerEffect("delete", destination, block, "block");
      const ledger = providerLedger("delete_event_block", effect ? [effect] : [], context);
      if (effect) {
        await ledger.run(effect, () => connectedEvents.delete(destination, block));
      }
      await ledger.commit(() =>
        db.transaction(async (transaction) => {
          await requireCurrentRevision(transaction, source, false);
          const deletedAt = now();
          const after = requireRevisionWrite(
            (
              await transaction
                .update(calendarEvents)
                .set({ deletedAt, updatedAt: deletedAt })
                .where(eventRevisionWhere(block, false))
                .returning()
            )[0],
            block.id,
          );
          await transaction.insert(auditEvents).values(
            auditValues({
              action: "calendar_event.unblocked",
              after: auditSnapshot(after),
              before: auditSnapshot(block),
              entityId: source.id,
              entityType: "calendar_event",
              ...context,
            }),
          );
        }),
      );
      return serializeWithBlocks(source);
    },

    async deleteEvent(
      id: string,
      context: MutationContext,
      input: DeleteEventInput = {},
    ): Promise<CalendarEventMutationRevision> {
      requireAgentMutationRevisions(context, input, [
        "expectedBlockUpdatedAtById",
        "expectedUpdatedAt",
      ]);
      const before = await findActiveEvent(context.principal.userId, id);
      await requireSourceEvent(before);
      assertExpectedUpdatedAt(before, input.expectedUpdatedAt);
      const calendar = await findCalendar(context.principal.userId, before.calendarId);
      requireWritable(calendar);
      const blocks = await findActiveBlocks(context.principal.userId, before.id);
      assertExpectedBlockUpdatedAt(blocks, input.expectedBlockUpdatedAtById);
      const blockTargets = [];
      for (const block of blocks) {
        const destination = await findCalendar(context.principal.userId, block.calendarId);
        requireWritable(destination);
        blockTargets.push({
          block,
          destination,
          effect:
            destination.provider === "local"
              ? null
              : providerEffect("delete", destination, block, "block"),
        });
      }
      const sourceEffect =
        calendar.provider === "local" ? null : providerEffect("delete", calendar, before, "source");
      const ledger = providerLedger(
        "delete_event",
        [
          ...blockTargets.flatMap(({ effect }) => (effect ? [effect] : [])),
          ...(sourceEffect ? [sourceEffect] : []),
        ],
        context,
      );
      for (const { block, destination, effect } of blockTargets) {
        if (effect) {
          await ledger.run(effect, () => connectedEvents.delete(destination, block));
        }
      }
      if (sourceEffect) {
        await ledger.run(sourceEffect, () => connectedEvents.delete(calendar, before));
      }
      return ledger.commit(() =>
        db.transaction(async (transaction) => {
          await requireCurrentRevision(transaction, before, false);
          await requireCurrentBlockSet(transaction, before, blocks, false);
          const deletedAt = now();
          const after = requireRevisionWrite(
            (
              await transaction
                .update(calendarEvents)
                .set({ deletedAt, updatedAt: deletedAt })
                .where(eventRevisionWhere(before, false))
                .returning()
            )[0],
            before.id,
          );
          await transaction.insert(auditEvents).values(
            auditValues({
              action: "calendar_event.deleted",
              after: auditSnapshot(after),
              before: auditSnapshot(before),
              entityId: after.id,
              entityType: "calendar_event",
              ...context,
            }),
          );
          const blockUpdatedAtById: Record<string, string> = {};
          for (const block of blocks) {
            const deletedBlock = requireRevisionWrite(
              (
                await transaction
                  .update(calendarEvents)
                  .set({ deletedAt, updatedAt: deletedAt })
                  .where(eventRevisionWhere(block, false))
                  .returning()
              )[0],
              block.id,
            );
            blockUpdatedAtById[deletedBlock.id] = deletedBlock.updatedAt.toISOString();
          }
          return {
            blockUpdatedAtById,
            eventId: after.id,
            updatedAt: after.updatedAt.toISOString(),
          };
        }),
      );
    },

    async getEvent(id: string, userId: string): Promise<CalendarEvent> {
      return serializeWithBlocks(await findActiveEvent(userId, id));
    },

    async list(userId: string): Promise<Calendar[]> {
      return displayed(await calendarInventory(db, userId));
    },

    async applyCalendarSelection(
      input: { expected: Array<{ id: string; isSelected: boolean }>; selectedIds: string[] },
      context: MutationContext,
    ): Promise<Calendar[]> {
      const { principal } = context;
      const { userId } = principal;
      if (
        principal.actorType !== "user" ||
        principal.actorId !== userId ||
        !principal.scopes.has("calendar:read") ||
        !principal.scopes.has("calendar:write")
      )
        throw new AppError("forbidden", "Only the account owner can apply a calendar set.");
      const expected = new Map(input.expected.map((row) => [row.id, row.isSelected]));
      const selected = new Set(input.selectedIds);
      if (
        expected.size !== input.expected.length ||
        selected.size !== input.selectedIds.length ||
        input.selectedIds.some((id) => !expected.has(id))
      )
        throw new AppError("invalid_request", "Choose each listed calendar at most once.");
      return db.transaction(async (tx) => {
        // Match the calendar-ID lock order used for booking and repair. Include the
        // account and owner FK targets so an insert cannot bypass the comparison.
        // Discovery can already own a later account and still need the owner's FK.
        // Give up the whole set immediately rather than waiting with earlier locks.
        const locked = await tx
          .select({ id: calendars.id })
          .from(calendars)
          .innerJoin(calendarAccounts, eq(calendarAccounts.id, calendars.accountId))
          .innerJoin(users, eq(users.id, calendars.userId))
          .where(and(eq(calendars.userId, userId), eq(calendarAccounts.userId, userId)))
          .orderBy(calendars.id)
          .for("update", { noWait: true })
          .catch((error: unknown) => {
            const cause = error instanceof Error ? error.cause : undefined;
            if (cause && typeof cause === "object" && "code" in cause && cause.code === "55P03")
              throw new AppError("conflict", "Calendars are being updated. Refresh and try again.");
            throw error;
          });
        const lockedIds = new Set(locked.map((row) => row.id));
        const all = await calendarInventory(tx, userId, true);
        const rows = all.filter(({ account }) => account.calendarEnabled);
        const visible = displayed(rows);
        const changed = () =>
          new AppError("conflict", "Your calendars changed. Refresh before applying this set.");
        if (
          all.some(({ calendar }) => !lockedIds.has(calendar.id)) ||
          visible.length !== expected.size ||
          visible.some((c) => expected.get(c.id) !== c.isSelected)
        )
          throw changed();
        const target = new Map<string, boolean>();
        for (const { calendar } of rows) {
          if (expected.has(calendar.id))
            target.set(calendarIdentity(calendar), selected.has(calendar.id));
        }
        const changes = all.flatMap(({ account, calendar }) => {
          const value = target.get(calendarIdentity(calendar));
          if (value === undefined) return [];
          // Showing or hiding is nohmi's own choice, so an account that needs reconnecting allows it.
          if (!account.calendarEnabled) throw changed();
          return value === calendar.isSelected ? [] : [{ calendar, value }];
        });
        if (!changes.length) return visible;
        const updatedAt = now();
        for (const value of [false, true]) {
          const ids = changes
            .filter((change) => change.value === value)
            .map((change) => change.calendar.id);
          if (!ids.length) continue;
          const updated = await tx
            .update(calendars)
            .set({ isSelected: value, updatedAt })
            .where(
              and(
                eq(calendars.userId, userId),
                inArray(calendars.id, ids),
                isNull(calendars.deletedAt),
              ),
            )
            .returning({ id: calendars.id });
          if (updated.length !== ids.length) throw changed();
        }
        await tx.insert(auditEvents).values(
          changes.map(({ calendar, value }) =>
            auditValues({
              action: value ? "calendar.selected" : "calendar.hidden",
              before: { isSelected: calendar.isSelected },
              after: { isSelected: value },
              entityId: calendar.id,
              entityType: "calendar",
              ...context,
            }),
          ),
        );
        return visible.map((calendar) => ({ ...calendar, isSelected: selected.has(calendar.id) }));
      });
    },

    async listEvents(
      userId: string,
      query: EventListQuery,
      options: { asSeries?: boolean } = {},
    ): Promise<CalendarEvent[]> {
      return (await readEvents(userId, query, options)).events;
    },

    /** The records folded into the events `listEvents` shows, so a person can see and split them. */
    async listEventCopies(userId: string, query: EventListQuery): Promise<CalendarEventCopies[]> {
      return (await readEvents(userId, query)).copies;
    },

    async restoreEvent(
      id: string,
      context: MutationContext,
      input: RestoreEventInput = {},
    ): Promise<CalendarEvent> {
      requireAgentMutationRevisions(context, input, [
        "expectedBlockUpdatedAtById",
        "expectedUpdatedAt",
      ]);
      const [before] = await db
        .select()
        .from(calendarEvents)
        .where(
          and(
            eq(calendarEvents.id, id),
            eq(calendarEvents.userId, context.principal.userId),
            isNotNull(calendarEvents.deletedAt),
          ),
        )
        .limit(1);
      if (!before) {
        throw new AppError("not_found", "The deleted calendar event was not found.");
      }
      await requireSourceEvent(before);
      assertExpectedUpdatedAt(before, input.expectedUpdatedAt);
      const calendar = await findCalendar(context.principal.userId, before.calendarId);
      requireWritable(calendar);
      const deletedBlocks = await db
        .select()
        .from(calendarEvents)
        .where(
          and(
            eq(calendarEvents.userId, context.principal.userId),
            eq(calendarEvents.blockSourceEventId, before.id),
            // Blocks trashed with the event share its time. One removed earlier stays removed.
            eq(calendarEvents.deletedAt, before.deletedAt as Date),
          ),
        )
        .orderBy(asc(calendarEvents.createdAt), asc(calendarEvents.id));
      assertExpectedBlockUpdatedAt(deletedBlocks, input.expectedBlockUpdatedAtById);
      const blockTargets = [];
      for (const block of deletedBlocks) {
        const destination = await findCalendar(context.principal.userId, block.calendarId);
        requireWritable(destination);
        blockTargets.push({
          block,
          destination,
          effect:
            destination.provider === "local"
              ? null
              : providerEffect("create", destination, block, "block"),
        });
      }
      const sourceEffect =
        calendar.provider === "local" ? null : providerEffect("create", calendar, before, "source");
      const ledger = providerLedger(
        "restore_event",
        [
          ...(sourceEffect ? [sourceEffect] : []),
          ...blockTargets.flatMap(({ effect }) => (effect ? [effect] : [])),
        ],
        context,
      );
      const remote =
        sourceEffect !== null
          ? await ledger.run(sourceEffect, () =>
              connectedEvents.create(calendar, {
                allDay: before.allDay,
                calendarId: before.calendarId,
                endsAt: before.endsAt.toISOString(),
                location: before.location,
                notes: before.notes,
                startsAt: before.startsAt.toISOString(),
                timezone: before.timezone,
                title: before.title,
              }),
            )
          : null;
      const projectedSource = {
        ...before,
        ...(remote ? connectedEventValues(remote, now()) : {}),
        deletedAt: null,
      };
      const restoredBlocks: Array<{
        block: CalendarEventRecord;
        remote: ConnectedEvent | null;
        values: CreateEventInput;
      }> = [];
      for (const { block, destination, effect } of blockTargets) {
        const values = await blockValues(
          projectedSource,
          destination,
          block.blockMode as EventBlockMode,
        );
        restoredBlocks.push({
          block,
          remote: effect
            ? await ledger.run(effect, () => connectedEvents.create(destination, values))
            : null,
          values,
        });
      }
      const after = await ledger.commit(() =>
        db.transaction(async (transaction) => {
          const restoredAt = now();
          const restored = requireRevisionWrite(
            (
              await transaction
                .update(calendarEvents)
                .set({
                  ...(remote
                    ? {
                        allDay: remote.allDay,
                        conferenceUrl: remote.conferenceUrl,
                        endsAt: remote.endsAt,
                        location: remote.location,
                        notes: remote.notes,
                        raw: remote.raw,
                        recurrence: remote.recurrence,
                        remoteEtag: remote.etag,
                        remoteEventId: remote.remoteEventId,
                        startsAt: remote.startsAt,
                        status: remote.status,
                        syncedAt: restoredAt,
                        timezone: remote.timezone,
                        title: remote.title,
                      }
                    : {}),
                  deletedAt: null,
                  updatedAt: restoredAt,
                })
                .where(eventRevisionWhere(before, true))
                .returning()
            )[0],
            before.id,
          );
          await transaction.insert(auditEvents).values(
            auditValues({
              action: "calendar_event.restored",
              after: auditSnapshot(restored),
              before: auditSnapshot(before),
              entityId: restored.id,
              entityType: "calendar_event",
              ...context,
            }),
          );
          for (const restoredBlock of restoredBlocks) {
            const blockRemote = restoredBlock.remote;
            requireRevisionWrite(
              (
                await transaction
                  .update(calendarEvents)
                  .set({
                    ...(blockRemote
                      ? connectedEventValues(blockRemote, restoredAt)
                      : {
                          allDay: restoredBlock.values.allDay,
                          endsAt: new Date(restoredBlock.values.endsAt),
                          location: restoredBlock.values.location,
                          notes: restoredBlock.values.notes,
                          startsAt: new Date(restoredBlock.values.startsAt),
                          timezone: restoredBlock.values.timezone,
                          title: restoredBlock.values.title,
                        }),
                    url: restoredBlock.values.url,
                    deletedAt: null,
                    updatedAt: restoredAt,
                  })
                  .where(eventRevisionWhere(restoredBlock.block, true))
                  .returning()
              )[0],
              restoredBlock.block.id,
            );
          }
          return restored;
        }),
      );
      return serializeWithBlocks(after);
    },

    async setSelected(
      id: string,
      isSelected: boolean,
      context: MutationContext,
    ): Promise<Calendar> {
      const before = await findCalendar(context.principal.userId, id);
      const after = await db.transaction(async (transaction) => {
        const updated = requireDatabaseRecord(
          (
            await transaction
              .update(calendars)
              .set({ isSelected, updatedAt: now() })
              .where(eq(calendars.id, before.id))
              .returning()
          )[0],
          "The calendar could not be updated.",
        );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: isSelected ? "calendar.selected" : "calendar.hidden",
            after: auditSnapshot(updated),
            before: auditSnapshot(before),
            entityId: updated.id,
            entityType: "calendar",
            ...context,
          }),
        );
        return updated;
      });
      return withSource(after);
    },

    async updateEventBlock(
      sourceEventId: string,
      blockEventId: string,
      input: UpdateEventBlockInput,
      context: MutationContext,
    ): Promise<CalendarEvent> {
      requireAgentMutationRevisions(context, input, [
        "expectedBlockUpdatedAt",
        "expectedUpdatedAt",
      ]);
      const source = await findActiveEvent(context.principal.userId, sourceEventId);
      await requireSourceEvent(source);
      assertExpectedUpdatedAt(source, input.expectedUpdatedAt);
      const block = await findActiveEvent(context.principal.userId, blockEventId);
      if (block.blockSourceEventId !== source.id) {
        throw new AppError("not_found", "The linked calendar block was not found.");
      }
      assertExpectedUpdatedAt(block, input.expectedBlockUpdatedAt);
      if (block.blockMode === input.mode) return serializeWithBlocks(source);
      const destination = await findCalendar(context.principal.userId, block.calendarId);
      requireWritable(destination);
      const values = await blockValues(source, destination, input.mode);
      const { calendarId: _calendarId, ...update } = values;
      const effect =
        destination.provider === "local"
          ? null
          : providerEffect("update", destination, block, "block");
      const ledger = providerLedger("update_event_block", effect ? [effect] : [], context);
      const remote =
        effect !== null
          ? await ledger.run(effect, () => connectedEvents.update(destination, block, update))
          : null;
      await ledger.commit(() =>
        db.transaction(async (transaction) => {
          await requireCurrentRevision(transaction, source, false);
          const updatedAt = now();
          const after = requireRevisionWrite(
            (
              await transaction
                .update(calendarEvents)
                .set({
                  ...(remote
                    ? connectedEventValues(remote, updatedAt)
                    : {
                        allDay: values.allDay,
                        endsAt: new Date(values.endsAt),
                        location: values.location,
                        notes: values.notes,
                        startsAt: new Date(values.startsAt),
                        timezone: values.timezone,
                        title: values.title,
                      }),
                  url: values.url,
                  blockMode: input.mode,
                  updatedAt,
                })
                .where(eventRevisionWhere(block, false))
                .returning()
            )[0],
            block.id,
          );
          await transaction.insert(auditEvents).values(
            auditValues({
              action: "calendar_event.block_privacy_changed",
              after: auditSnapshot(after),
              before: auditSnapshot(block),
              entityId: source.id,
              entityType: "calendar_event",
              ...context,
            }),
          );
        }),
      );
      return serializeWithBlocks(source);
    },

    async updateEvent(
      id: string,
      input: UpdateEventInput,
      context: MutationContext,
      confirmDecision?: (tx: DatabaseTransaction) => Promise<void>,
      guardDecision?: (tx: DatabaseTransaction) => Promise<void>,
    ): Promise<CalendarEvent> {
      requireAgentMutationRevisions(context, input, [
        "expectedBlockUpdatedAtById",
        "expectedUpdatedAt",
      ]);
      const before = await findActiveEvent(context.principal.userId, id);
      await requireSourceEvent(before);
      const { expectedBlockUpdatedAtById, expectedUpdatedAt, ...changes } = input;
      assertExpectedUpdatedAt(before, expectedUpdatedAt);
      const calendar = await findCalendar(context.principal.userId, before.calendarId);
      requireWritable(calendar);
      if (
        confirmDecision &&
        (calendar.provider !== "local" ||
          before.provider !== "local" ||
          before.remoteEventId ||
          before.allDay ||
          before.status === "cancelled" ||
          before.attendees.length ||
          before.recurrence.length)
      )
        throw new AppError("conflict", "Open this event in Calendar to review it.");
      let startsAt = changes.startsAt ? new Date(changes.startsAt) : before.startsAt;
      let endsAt = changes.endsAt ? new Date(changes.endsAt) : before.endsAt;
      let ownTimezone = changes.timezone;
      if (endsAt <= startsAt) {
        throw new AppError("invalid_request", "Event end must be after its start.");
      }
      if (
        calendar.provider === "local" &&
        (changes.allDay ?? before.allDay) &&
        (changes.startsAt || changes.endsAt)
      ) {
        const times = await ownAllDayTimes(db, context.principal.userId, {
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          timezone: changes.timezone ?? before.timezone,
        });
        startsAt = new Date(times.startsAt);
        endsAt = new Date(times.endsAt);
        ownTimezone = times.timezone;
      }
      const blocks = await findActiveBlocks(context.principal.userId, before.id);
      assertExpectedBlockUpdatedAt(blocks, expectedBlockUpdatedAtById);
      const blockTargets = [];
      for (const block of blocks) {
        const destination = await findCalendar(context.principal.userId, block.calendarId);
        requireWritable(destination);
        blockTargets.push({
          block,
          destination,
          effect:
            destination.provider === "local"
              ? null
              : providerEffect("update", destination, block, "block"),
        });
      }
      const sourceEffect =
        calendar.provider === "local" ? null : providerEffect("update", calendar, before, "source");
      const ledger = providerLedger(
        "update_event",
        [
          ...(sourceEffect ? [sourceEffect] : []),
          ...blockTargets.flatMap(({ effect }) => (effect ? [effect] : [])),
        ],
        context,
      );
      // Providers keep the notes and the meeting link in one description, so send both.
      const providerChanges =
        changes.notes !== undefined &&
        changes.conferenceUrl === undefined &&
        before.conferenceUrl !== null
          ? { ...changes, conferenceUrl: before.conferenceUrl }
          : changes.conferenceUrl !== undefined && changes.notes === undefined
            ? { ...changes, notes: notesWithLink(before, changes.conferenceUrl) }
            : changes;
      const remote =
        sourceEffect !== null
          ? await ledger.run(sourceEffect, () =>
              connectedEvents.update(calendar, before, providerChanges),
            )
          : null;
      const localValues = {
        ...(changes.allDay === undefined ? {} : { allDay: changes.allDay }),
        ...(changes.attendees === undefined
          ? {}
          : { attendees: normalizeAttendees(changes.attendees) }),
        ...(changes.endsAt === undefined ? {} : { endsAt }),
        ...(changes.eventType === undefined ? {} : { eventType: changes.eventType }),
        ...(changes.location === undefined ? {} : { location: changes.location }),
        ...(changes.notes === undefined ? {} : { notes: changes.notes }),
        ...(changes.conferenceUrl === undefined ? {} : { conferenceUrl: changes.conferenceUrl }),
        ...(changes.url === undefined ? {} : { url: changes.url }),
        ...(changes.recurrence === undefined ? {} : { recurrence: changes.recurrence }),
        ...(changes.reminders === undefined ? {} : { reminders: changes.reminders }),
        ...(changes.startsAt === undefined ? {} : { startsAt }),
        ...(ownTimezone === undefined ? {} : { timezone: ownTimezone }),
        ...(changes.title === undefined ? {} : { title: changes.title }),
        ...(changes.transparency === undefined ? {} : { transparency: changes.transparency }),
        ...(changes.visibility === undefined ? {} : { visibility: changes.visibility }),
      };
      const projectedSource: CalendarEventRecord = {
        ...before,
        ...(remote ? connectedEventValues(remote, now()) : localValues),
        ...(changes.url === undefined ? {} : { url: changes.url }),
      };
      const reconciledBlocks: Array<{
        block: CalendarEventRecord;
        remote: ConnectedEvent | null;
        values: CreateEventInput;
      }> = [];
      for (const { block, destination, effect } of blockTargets) {
        const values = await blockValues(
          projectedSource,
          destination,
          block.blockMode as EventBlockMode,
        );
        const { calendarId: _calendarId, ...update } = values;
        reconciledBlocks.push({
          block,
          remote: effect
            ? await ledger.run(effect, () => connectedEvents.update(destination, block, update))
            : null,
          values,
        });
      }
      const after = await ledger.commit(() =>
        db.transaction(async (transaction) => {
          await guardDecision?.(transaction);
          await requireCurrentRevision(transaction, before, false);
          await requireCurrentBlockSet(transaction, before, blocks, false);
          const updatedAt = now();
          const updated = requireRevisionWrite(
            (
              await transaction
                .update(calendarEvents)
                .set({
                  ...(remote ? connectedEventValues(remote, updatedAt) : localValues),
                  ...(changes.url === undefined ? {} : { url: changes.url }),
                  updatedAt,
                })
                .where(eventRevisionWhere(before, false))
                .returning()
            )[0],
            before.id,
          );
          await transaction.insert(auditEvents).values(
            auditValues({
              action: "calendar_event.updated",
              after: auditSnapshot(updated),
              before: auditSnapshot(before),
              entityId: updated.id,
              entityType: "calendar_event",
              ...context,
            }),
          );
          for (const reconciled of reconciledBlocks) {
            requireRevisionWrite(
              (
                await transaction
                  .update(calendarEvents)
                  .set({
                    ...(reconciled.remote
                      ? connectedEventValues(reconciled.remote, updatedAt)
                      : {
                          allDay: reconciled.values.allDay,
                          endsAt: new Date(reconciled.values.endsAt),
                          location: reconciled.values.location,
                          notes: reconciled.values.notes,
                          startsAt: new Date(reconciled.values.startsAt),
                          timezone: reconciled.values.timezone,
                          title: reconciled.values.title,
                        }),
                    url: reconciled.values.url,
                    updatedAt,
                  })
                  .where(eventRevisionWhere(reconciled.block, false))
                  .returning()
              )[0],
              reconciled.block.id,
            );
          }
          await confirmDecision?.(transaction);
          return updated;
        }),
      );
      return serializeWithBlocks(after);
    },

    async updateLocalCalendar(
      id: string,
      input: UpdateLocalCalendarInput,
      context: MutationContext,
    ): Promise<Calendar> {
      const before = await findCalendar(context.principal.userId, id);
      requireLocal(before);
      const after = await db.transaction(async (transaction) => {
        const updated = requireDatabaseRecord(
          (
            await transaction
              .update(calendars)
              .set({
                ...(input.color === undefined ? {} : { color: input.color }),
                ...(input.name === undefined ? {} : { name: input.name }),
                ...(input.timezone === undefined ? {} : { timezone: input.timezone }),
                updatedAt: now(),
              })
              .where(eq(calendars.id, before.id))
              .returning()
          )[0],
          "The calendar could not be updated.",
        );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "calendar.updated",
            after: auditSnapshot(updated),
            before: auditSnapshot(before),
            entityId: updated.id,
            entityType: "calendar",
            ...context,
          }),
        );
        return updated;
      });
      return withSource(after);
    },
  };
  return service;
}
