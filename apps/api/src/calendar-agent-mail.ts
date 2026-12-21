import {
  auditEvents,
  calendarAccounts,
  calendarAgentEvents,
  calendarEvents,
  calendars,
  type Database,
  domainProfiles,
  mailMessages,
  mailThreads,
} from "@personal-os/database";
import {
  calendarProfilePreferencesSchema,
  domainSourceContextSchema,
  idSchema,
  type ParsedAddCalendarEventFromMail,
} from "@personal-os/domain";
import { and, eq, isNull, ne, notExists, sql } from "drizzle-orm";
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
    sql`select pg_advisory_xact_lock(hashtextextended(${`mail-calendar:${userId}:${input.mailMessageId.toLowerCase()}`}, 0))`,
  );
  const [message] = await tx
    .select({
      id: mailMessages.id,
      threadId: mailMessages.threadId,
      capabilities: calendarAccounts.syncCapabilities,
      status: calendarAccounts.syncStatus,
    })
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
      ),
    )
    .for("share");
  // Calendar can fail independently on the same account. Only legacy
  // accounts without a Mail observation need the aggregate status.
  const mail = message?.capabilities?.mail;
  if (
    !message ||
    (mail
      ? mail.errorCode !== null || !["ready", "syncing"].includes(mail.health.state)
      : message.status === "error")
  )
    throw new AppError("not_found", "That Mail message wasn’t found.");

  // Calendar source removal locks the destination before invalidating the profile.
  const destination = await privateDestination(tx, userId, input.event.calendarId);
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
  return { id: message.id, threadId: message.threadId };
}

async function privateDestination(tx: Tx, userId: string, calendarId: string) {
  const [destination] = await tx
    .select({ id: calendars.id })
    .from(calendars)
    .innerJoin(calendarAccounts, eq(calendarAccounts.id, calendars.accountId))
    .where(
      and(
        eq(calendars.userId, userId),
        eq(calendars.id, calendarId),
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
  return destination;
}

async function refuseProvider(): Promise<never> {
  throw new AppError("forbidden", "Automatic Mail additions require a private local calendar.");
}

function privateCalendar(tx: Tx, now: () => Date) {
  return createCalendarService({
    db: tx,
    now,
    connectedEvents: { create: refuseProvider, update: refuseProvider, delete: refuseProvider },
  });
}

/** Calendar writes its usual event and audit through a savepoint in the host transaction. */
export function createPrivateMailEvent(
  tx: Tx,
  now: () => Date,
  context: { principal: Principal; requestId: string },
  input: ParsedAddCalendarEventFromMail,
) {
  return privateCalendar(tx, now).createEvent(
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

export async function undoPrivateMailEvent(
  tx: Tx,
  now: () => Date,
  context: { principal: Principal; requestId: string },
  receipt: typeof calendarAgentEvents.$inferSelect,
) {
  const userId = context.principal.userId;
  const changed = () =>
    new AppError(
      "conflict",
      "Undo is only available for an unchanged private event without linked blocks. Review the event in Calendar before removing it.",
    );
  if (!receipt.eventId) throw changed();
  const [created] = await tx
    .select({ snapshot: auditEvents.after })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.userId, userId),
        eq(auditEvents.entityType, "calendar_event"),
        eq(auditEvents.entityId, receipt.eventId),
        eq(auditEvents.action, "calendar_event.created"),
        eq(auditEvents.actorType, "agent"),
      ),
    );
  const calendarId = created?.snapshot?.calendarId;
  if (
    typeof calendarId !== "string" ||
    !idSchema.safeParse(calendarId).success ||
    !(await privateDestination(tx, userId, calendarId))
  )
    throw changed();

  // PostgreSQL now() stamps both inserts with the same transaction time. Compare in
  // SQL at full precision. Older, separately committed receipts cannot prove a revision.
  const [original] = await tx
    .select({ id: calendarEvents.id })
    .from(calendarEvents)
    .innerJoin(calendarAgentEvents, eq(calendarAgentEvents.eventId, calendarEvents.id))
    .where(
      and(
        eq(calendarAgentEvents.id, receipt.id),
        eq(calendarEvents.userId, userId),
        eq(calendarEvents.calendarId, calendarId),
        eq(calendarEvents.provider, "local"),
        eq(calendarEvents.visibility, "private"),
        isNull(calendarEvents.remoteEventId),
        isNull(calendarEvents.blockSourceEventId),
        isNull(calendarEvents.deletedAt),
        eq(calendarEvents.title, calendarAgentEvents.title),
        eq(calendarEvents.startsAt, calendarAgentEvents.startsAt),
        eq(calendarEvents.endsAt, calendarAgentEvents.endsAt),
        eq(calendarEvents.timezone, calendarAgentEvents.timezone),
        eq(calendarEvents.createdAt, calendarAgentEvents.createdAt),
        eq(calendarEvents.updatedAt, calendarAgentEvents.createdAt),
        notExists(
          tx
            .select({ id: auditEvents.id })
            .from(auditEvents)
            .where(
              and(
                eq(auditEvents.userId, userId),
                eq(auditEvents.entityType, "calendar_event"),
                eq(auditEvents.entityId, receipt.eventId),
                ne(auditEvents.action, "calendar_event.created"),
              ),
            ),
        ),
      ),
    )
    .for("update");
  if (!original) throw changed();
  try {
    await privateCalendar(tx, now).deleteEvent(original.id, context, {
      expectedUpdatedAt: receipt.createdAt.toISOString(),
      expectedBlockUpdatedAtById: {},
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "conflict") throw changed();
    throw error;
  }
}
