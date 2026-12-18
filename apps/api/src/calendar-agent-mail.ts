import {
  calendarAccounts,
  calendars,
  type Database,
  domainProfiles,
  mailMessages,
  mailThreads,
} from "@personal-os/database";
import {
  calendarProfilePreferencesSchema,
  domainSourceContextSchema,
  type ParsedAddCalendarEventFromMail,
} from "@personal-os/domain";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { createCalendarService } from "./calendar-service.js";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Hold the source, profile and destination until the local event and Undo commit. */
export async function requireCalendarMailSetup(
  tx: Tx,
  userId: string,
  input: ParsedAddCalendarEventFromMail,
) {
  // Different registrations can process the same message concurrently.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`mail-calendar:${userId}:${input.mailMessageId}`}, 0))`,
  );
  const [message] = await tx
    .select({ id: mailMessages.id, threadId: mailMessages.threadId })
    .from(mailMessages)
    .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
    .innerJoin(calendarAccounts, eq(calendarAccounts.id, mailThreads.accountId))
    .where(
      and(
        eq(mailMessages.id, input.mailMessageId),
        eq(mailThreads.userId, userId),
        isNull(mailThreads.deletedAt),
        eq(calendarAccounts.userId, userId),
        eq(calendarAccounts.provider, mailThreads.provider),
        eq(calendarAccounts.mailEnabled, true),
        ne(calendarAccounts.syncStatus, "error"),
      ),
    )
    .for("share");
  if (!message) throw new AppError("not_found", "That Mail message wasn’t found.");

  // Calendar source removal locks the destination before invalidating the profile.
  const [destination] = await tx
    .select({ id: calendars.id })
    .from(calendars)
    .innerJoin(calendarAccounts, eq(calendarAccounts.id, calendars.accountId))
    .where(
      and(
        eq(calendars.userId, userId),
        eq(calendars.id, input.event.calendarId),
        eq(calendars.provider, "local"),
        isNull(calendars.remoteCalendarId),
        eq(calendars.isWritable, true),
        isNull(calendars.deletedAt),
        eq(calendarAccounts.userId, userId),
        eq(calendarAccounts.provider, "local"),
        eq(calendarAccounts.calendarEnabled, true),
        ne(calendarAccounts.syncStatus, "error"),
      ),
    )
    .for("share");
  if (!destination)
    throw new AppError("forbidden", "Choose a writable local calendar for private Mail additions.");
  const [profile] = await tx
    .select({
      preferences: domainProfiles.preferences,
      sourceContexts: domainProfiles.sourceContexts,
    })
    .from(domainProfiles)
    .where(
      and(
        eq(domainProfiles.userId, userId),
        eq(domainProfiles.domain, "calendar"),
        eq(domainProfiles.status, "active"),
      ),
    )
    .for("share");
  const preferences = calendarProfilePreferencesSchema.safeParse(profile?.preferences);
  const sources = domainSourceContextSchema.array().max(50).safeParse(profile?.sourceContexts);
  if (
    !preferences.success ||
    !sources.success ||
    preferences.data.defaultCalendarId !== destination.id ||
    sources.data.filter((source) => source.sourceId === destination.id).length !== 1
  )
    throw new AppError("forbidden", "Confirm the default calendar in Calendar setup first.");
  if (!preferences.data.automaticEventCreation)
    throw new AppError(
      "forbidden",
      "Calendar is set not to add events by itself. Ask in the Calendar channel instead.",
    );
  // The registered Calendar agent supplies this classification. It does not authorize
  // automatically applying a Mail intake, which still needs verified booking evidence.
  if (!preferences.data.automaticEventEvidence.includes(input.evidence.kind))
    throw new AppError(
      "forbidden",
      "Calendar is set not to add events from this kind of message. Ask in the Calendar channel instead.",
    );
  return message;
}

async function refuseProvider(): Promise<never> {
  throw new AppError("forbidden", "Automatic Mail additions require a private local calendar.");
}

/** Calendar writes its usual event and audit through a savepoint in the host transaction. */
export function createPrivateMailEvent(
  tx: Tx,
  now: () => Date,
  context: { principal: Principal; requestId: string },
  input: ParsedAddCalendarEventFromMail,
) {
  const local = createCalendarService({
    db: tx,
    now,
    connectedEvents: { create: refuseProvider, update: refuseProvider, delete: refuseProvider },
  });
  return local.createEvent(
    {
      ...input.event,
      visibility: "private",
      notes: null,
      attendees: [],
      recurrence: [],
    },
    context,
  );
}
