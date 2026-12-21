import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  calendarAccounts,
  calendarAgentEvents,
  calendarEvents,
  calendars,
  type Database,
  mailCalendarCommitmentIntakes as intakes,
  mailMessages,
  mailThreads,
  reminders,
} from "@personal-os/database";
import type { CalendarClashItem, ScheduleProposal } from "@personal-os/domain";
import { and, eq, gt, inArray, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import { readCalendarAvailability } from "./calendar-availability.js";
import { connectionHealthForAccount } from "./connector-sync-health.js";
import { AppError } from "./errors.js";
import {
  calendarCommitmentAttachmentCandidates,
  mailCommitmentSourceFingerprint,
} from "./mail-calendar-intake.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Private metadata in the existing proposal JSON. Never serialize these source references to clients.
type Repair = {
  reservationId: string;
  clash: CalendarClashItem[];
  clashRevision: string;
  availabilityRevision: string;
};
export type StoredProposal = ScheduleProposal & {
  repair?: Repair;
  decisionRevision?: string;
  acceptedSourceRevision?: string;
};

export const generation = (p: StoredProposal) => p.decisionRevision ?? "1";
export const nextGeneration = (p: StoredProposal): StoredProposal => {
  const current = generation(p);
  const next = /^[1-9]\d{0,18}$/.test(current) ? String(BigInt(current) + 1n) : null;
  if (!next || next.length > 19) throw new AppError("conflict", "This decision changed.");
  const { undoOfRevision: _previousUndo, ...proposal } = p;
  return { ...proposal, decisionRevision: next };
};

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Use the same participation rules as P1 for an event's original interval.
// Only the derived busy flag enters the snapshot. Guest details stay in storage.
const eventCalendar = and(
  eq(calendars.id, calendarEvents.calendarId),
  eq(calendars.userId, calendarEvents.userId),
  isNull(calendars.deletedAt),
);
const eventAccount = and(
  eq(calendarAccounts.id, calendars.accountId),
  eq(calendarAccounts.userId, calendarEvents.userId),
);
const blocksPlanning = and(
  eq(calendarAccounts.calendarEnabled, true),
  or(eq(calendars.isWritable, true), eq(calendars.isPrimary, true)),
  eq(calendarEvents.transparency, "busy"),
  or(eq(calendarEvents.allDay, false), eq(calendarEvents.eventType, "out_of_office")),
  sql`not exists (
    select 1 from jsonb_array_elements(${calendarEvents.attendees}) attendee
    where attendee->>'response' = 'declined'
      and lower(trim(attendee->>'email')) = lower(trim(${calendarAccounts.email}))
  )`,
);

// Mail can invalidate a repair, never authorize an event. Follow a fixed booking's
// receipt even when the caller reported just the two Calendar records. The event
// share lock already serializes Mail Undo, which takes the receipt lock first.
async function mailRevisions(
  db: Database | Tx,
  userId: string,
  eventIds: string[],
  explicit: string[],
) {
  const receipts = eventIds.length
    ? await db
        .select({
          id: calendarAgentEvents.id,
          eventId: calendarAgentEvents.eventId,
          messageId: calendarAgentEvents.mailMessageId,
          threadId: calendarAgentEvents.mailThreadId,
        })
        .from(calendarAgentEvents)
        .where(
          and(
            eq(calendarAgentEvents.userId, userId),
            eq(calendarAgentEvents.status, "added"),
            inArray(calendarAgentEvents.eventId, eventIds),
          ),
        )
        .orderBy(calendarAgentEvents.id)
    : [];
  const unavailable = () =>
    new AppError("conflict", "The Mail source changed. Review the conflict again.");
  const ids = new Set(explicit);
  if (ids.size !== explicit.length) throw unavailable();
  for (const receipt of receipts) {
    if (!receipt.messageId || !receipt.threadId) throw unavailable();
    ids.add(receipt.messageId);
  }
  if (!ids.size) return [];
  const messages = await db
    .select({
      id: mailMessages.id,
      threadId: mailThreads.id,
      accountId: calendarAccounts.id,
      threadRevision: mailThreads.updatedAt,
      remoteThreadId: mailThreads.remoteThreadId,
      revision: mailMessages.updatedAt,
      account: {
        syncCapabilities: calendarAccounts.syncCapabilities,
        syncStatus: calendarAccounts.syncStatus,
        syncError: calendarAccounts.syncError,
        syncRecovery: calendarAccounts.syncRecovery,
        nextSyncAt: calendarAccounts.nextSyncAt,
      },
      message: {
        attachments: mailMessages.attachments,
        bodyText: mailMessages.bodyText,
        cc: mailMessages.cc,
        from: mailMessages.from,
        providerMailboxIds: mailMessages.providerMailboxIds,
        providerRevision: mailMessages.providerRevision,
        receivedAt: mailMessages.receivedAt,
        remoteMessageId: mailMessages.remoteMessageId,
        to: mailMessages.to,
      },
    })
    .from(mailMessages)
    .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
    .innerJoin(calendarAccounts, eq(calendarAccounts.id, mailThreads.accountId))
    .where(
      and(
        eq(mailThreads.userId, userId),
        isNull(mailThreads.deletedAt),
        eq(calendarAccounts.userId, userId),
        eq(calendarAccounts.provider, mailThreads.provider),
        eq(calendarAccounts.mailEnabled, true),
        inArray(mailMessages.id, [...ids]),
      ),
    )
    .orderBy(mailMessages.id)
    // Disconnect owns the account before it touches calendars. A repair can
    // already hold calendars and a decision here, so it must never queue behind Mail.
    .for("share", { noWait: true });
  if (messages.length !== ids.size) throw unavailable();
  const projections = await db
    .select()
    .from(intakes)
    .where(and(eq(intakes.userId, userId), inArray(intakes.sourceMessageId, [...ids])))
    .orderBy(intakes.id)
    .for("share", { noWait: true });
  return messages.map(
    ({ id, accountId, account, threadId, threadRevision, remoteThreadId, revision, message }) => {
      const linked = receipts.filter((row) => row.messageId === id);
      if (
        linked.some((row) => row.threadId !== threadId) ||
        connectionHealthForAccount(account, "mail").state !== "ready" ||
        (account.syncCapabilities?.mail
          ? account.syncCapabilities.mail.errorCode
          : account.syncStatus === "error")
      )
        throw unavailable();
      const fingerprint = mailCommitmentSourceFingerprint(message);
      const parts = calendarCommitmentAttachmentCandidates(message.attachments);
      // Mail retains a tombstone for each removed part, including the overflow sentinel.
      // Missing parts alone cannot establish freshness. Newly projected parts can replace them.
      const rows = projections.filter((row) => row.sourceMessageId === id);
      const evidence = rows.filter((row) => row.evidenceKind !== "calendar_attachment_missing");
      if (
        (rows.length > 0 && parts.length === 0) ||
        parts.some((part) => part.projectionIssue) ||
        evidence.length !== parts.length
      )
        throw unavailable();
      for (const row of evidence) {
        const matched = parts.filter(
          (part) => (part.providerPartId ?? part.id) === row.remotePartId,
        );
        if (
          matched.length !== 1 ||
          !isDeepStrictEqual(matched[0], row.attachment) ||
          row.accountId !== accountId ||
          row.sourceThreadId !== threadId ||
          row.remoteThreadId !== remoteThreadId ||
          row.remoteMessageId !== message.remoteMessageId ||
          row.sourceMessageRevision !== message.providerRevision ||
          !isDeepStrictEqual(row.sourceMessageMailboxIds, message.providerMailboxIds) ||
          row.sourceFingerprint !== fingerprint ||
          row.evidenceKind !== "calendar_attachment_metadata" ||
          row.authority !== "provider_projected_unverified" ||
          row.status !== "preview_only"
        )
          throw unavailable();
      }
      // Mail retains the original thread revision when only the thread changes.
      // Bind that revision and the live one. Neither bodies nor MIME parts leave this check.
      const projectionRevisions = evidence.map((row) => [
        row.id,
        row.sourceThreadRevision,
        row.attachmentFingerprint,
        row.providerAccountAddressHintHash,
      ]);
      return {
        id,
        accountId,
        threadId,
        threadRevision,
        revision,
        fingerprint,
        linked,
        projectionRevisions,
      };
    },
  );
}

// Contention is neither a stale decision nor a missing source. Propagate the
// error through the transaction so PostgreSQL rolls back every provisional write.
export class RepairSourceBusy extends AppError {
  constructor() {
    super("service_unavailable", "A calendar source is being updated. Try again.", {
      retryable: true,
    });
  }
}

export async function clashSnapshot(db: Database | Tx, userId: string, clash: CalendarClashItem[]) {
  try {
    return await readClashSnapshot(db, userId, clash);
  } catch (error) {
    // Drizzle wraps PostgreSQL's lock_not_available in a query error.
    for (const cause of [error, error instanceof Error ? error.cause : undefined]) {
      if (cause instanceof Error && "code" in cause && cause.code === "55P03")
        throw new RepairSourceBusy();
    }
    throw error;
  }
}

// Today has sampled its planning clock before checking the queue. Never wait
// for a clash row here and then authorize a deferral against a pre-wait time.
async function readClashSnapshot(db: Database | Tx, userId: string, clash: CalendarClashItem[]) {
  const ids = (kind: CalendarClashItem["kind"]) =>
    clash.filter((item) => item.kind === kind).map((item) => item.id);
  const events = ids("calendar_event").length
    ? await db
        .select({
          id: calendarEvents.id,
          calendarId: calendarEvents.calendarId,
          start: calendarEvents.startsAt,
          end: calendarEvents.endsAt,
          status: calendarEvents.status,
          busy: sql<boolean>`${blocksPlanning}`,
          revision: calendarEvents.updatedAt,
          etag: calendarEvents.remoteEtag,
          remoteIdentity: sql<string[] | null>`case when ${calendarEvents.provider} <> 'local'
            then jsonb_build_array(${calendarAccounts.id}, ${calendars.remoteCalendarId}, ${calendarEvents.remoteEventId}) end`,
        })
        .from(calendarEvents)
        .innerJoin(calendars, eventCalendar)
        .innerJoin(calendarAccounts, eventAccount)
        .where(
          and(
            eq(calendarEvents.userId, userId),
            inArray(calendarEvents.id, ids("calendar_event")),
            isNull(calendarEvents.deletedAt),
            ne(calendarEvents.status, "cancelled"),
          ),
        )
        .orderBy(calendarEvents.id)
        .for("share", { of: calendarEvents, noWait: true })
    : [];
  const items: Array<
    Pick<
      typeof reminders.$inferSelect,
      "id" | "kind" | "taskRevision" | "scheduledAt" | "dueAt"
    > & { revision: Date }
  > = [];
  for (const kind of ["task", "reminder"] as const) {
    if (!ids(kind).length) continue;
    items.push(
      ...(await db
        .select({
          kind: reminders.kind,
          id: reminders.id,
          revision: reminders.updatedAt,
          taskRevision: reminders.taskRevision,
          scheduledAt: reminders.scheduledAt,
          dueAt: reminders.dueAt,
        })
        .from(reminders)
        .where(
          and(
            eq(reminders.userId, userId),
            eq(reminders.kind, kind),
            inArray(reminders.id, ids(kind)),
            isNull(reminders.deletedAt),
            notInArray(reminders.status, ["completed", "cancelled"]),
          ),
        )
        .orderBy(reminders.id)
        .for("share", { noWait: true })),
    );
  }
  if (events.length + items.length + ids("mail_message").length !== clash.length)
    throw new AppError("not_found", "One of the clashing items wasn’t found.");
  const messages = await mailRevisions(db, userId, ids("calendar_event"), ids("mail_message"));
  // Keep local-only snapshots compatible when the provider identity is absent.
  const records = events.map(({ remoteIdentity, ...event }) =>
    remoteIdentity ? { ...event, remoteIdentity } : event,
  );
  return {
    key: digest([records, items, messages]),
    // Legacy channel posts have no snapshot. A later source revision is
    // positive evidence that the person may need a new question.
    changedSince: (at: Date) =>
      events.some((event) => event.revision > at) ||
      items.some((item) => item.revision > at) ||
      messages.some((message) => message.revision > at || message.threadRevision > at),
    sourceRevision: (id: string) => events.find((event) => event.id === id)?.revision.toISOString(),
    assertOverlap(id: string) {
      const source = events.find((event) => event.id === id);
      if (
        !source ||
        events.some(
          (event) => !event.busy || event.start >= source.end || event.end <= source.start,
        )
      )
        throw new AppError("conflict", "These events no longer conflict.");
    },
    // The reservation's own revision already lives in expectedSourceRevision and changes on Undo.
    revisionFor: (reservationId: string) =>
      digest([
        records.map((event) =>
          event.id === reservationId ? { ...event, revision: undefined } : event,
        ),
        items,
        messages,
      ]),
  };
}

async function slotRevision(
  db: Database | Tx,
  userId: string,
  proposal: ScheduleProposal,
  now: Date,
) {
  if (!proposal.endsAt) throw new AppError("conflict", "Missing calendar interval.");
  const from = new Date(proposal.scheduledAt);
  const to = new Date(proposal.endsAt);
  if (from <= now) throw new AppError("conflict", "This time has passed.");
  const result = await readCalendarAvailability(db, {
    userId,
    from,
    to,
    now,
    excludeEventId: proposal.sourceId,
  });
  if (!result.coverage.complete || !result.windows.some((w) => w.from <= from && w.to >= to))
    throw new AppError("conflict", "Check calendar availability again.");
  return result.revision;
}

// Keep bookings and managed task holds in occupancy. Moving a managed hold
// without its Tasks reservation would break the source link and its Undo.
export async function fixedRepairReason(db: Database | Tx, userId: string, eventId: string) {
  const [source] = await db
    .select({
      receiptId: calendarAgentEvents.id,
      taskHold: sql<boolean>`${calendarEvents.raw}->'nohmiTaskHold' is not null`,
    })
    .from(calendarEvents)
    .leftJoin(
      calendarAgentEvents,
      and(
        eq(calendarAgentEvents.userId, userId),
        eq(calendarAgentEvents.eventId, calendarEvents.id),
        eq(calendarAgentEvents.status, "added"),
      ),
    )
    .where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.id, eventId)))
    .limit(1);
  if (source?.taskHold) return "Review this reservation in Tasks before moving it.";
  if (source?.receiptId) return "Keep the Mail booking in place and move the other event.";
  return null;
}

export async function bindRepair(
  db: Tx,
  userId: string,
  proposal: ScheduleProposal,
  clash: CalendarClashItem[],
  clashRevision: string,
  now: Date,
): Promise<StoredProposal> {
  const reason = await fixedRepairReason(db, userId, proposal.sourceId);
  if (reason) throw new AppError("conflict", reason);
  return {
    ...proposal,
    decisionRevision: "1",
    repair: {
      reservationId: proposal.sourceId,
      clash,
      clashRevision,
      availabilityRevision: await slotRevision(db, userId, proposal, now),
    },
  };
}

export function slotHasPassed(proposal: Pick<ScheduleProposal, "scheduledAt">, now: Date) {
  return !(Date.parse(proposal.scheduledAt) > now.getTime());
}

export async function repairCurrent(
  db: Database | Tx,
  userId: string,
  proposal: StoredProposal,
  now: Date,
) {
  const { repair } = proposal;
  if (slotHasPassed(proposal, now)) return false;
  if (!repair) return true;
  if (repair.reservationId !== proposal.sourceId) return false;
  try {
    const snapshot = await clashSnapshot(db, userId, repair.clash);
    return (
      snapshot.sourceRevision(proposal.sourceId) === proposal.expectedSourceRevision &&
      snapshot.revisionFor(proposal.sourceId) === repair.clashRevision &&
      (await slotRevision(db, userId, proposal, now)) === repair.availabilityRevision
    );
  } catch (error) {
    if (error instanceof AppError && ["not_found", "conflict"].includes(error.code)) return false;
    throw error;
  }
}

// Read the receipt after taking the event lock. A concurrent FK insert that
// committed while we waited must be visible for acceptance and schedule Undo.
export async function lockRepairSource(tx: Tx, userId: string, sourceId: string) {
  const [source] = await tx
    .select({ calendarId: calendarEvents.calendarId })
    .from(calendarEvents)
    .where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.id, sourceId)))
    .for("update");
  if (!source || (await fixedRepairReason(tx, userId, sourceId)))
    throw new AppError("conflict", "This event can no longer be moved. Review it in Calendar.");
  return source;
}

export async function guardRepair(
  tx: Tx,
  userId: string,
  proposal: StoredProposal,
  now: () => Date,
) {
  // Serialize competing repairs across this owner's calendars before reading occupancy.
  const owned = await tx
    .select({ id: calendars.id, writable: calendars.isWritable, provider: calendars.provider })
    .from(calendars)
    .where(and(eq(calendars.userId, userId), isNull(calendars.deletedAt)))
    .orderBy(calendars.id)
    .for("update");
  const source = await lockRepairSource(tx, userId, proposal.sourceId);
  if (
    !owned.some((c) => c.id === source.calendarId && c.writable && c.provider === "local") ||
    !(await repairCurrent(tx, userId, proposal, now()))
  )
    throw new AppError("conflict", "This calendar conflict changed. Check the latest plan.");
  // Old direct proposals have no occupancy revision. Never let them displace a booking.
  if (!proposal.repair) await slotRevision(tx, userId, proposal, now());
}

// The source is already at the proposed time in this transaction. Exclude it
// from occupancy as at preview, without comparing its original clash or revision.
export async function guardRepairDestination(
  tx: Tx,
  userId: string,
  proposal: StoredProposal,
  now: Date,
) {
  const revision = await slotRevision(tx, userId, proposal, now);
  if (proposal.repair && revision !== proposal.repair.availabilityRevision)
    throw new AppError("conflict", "Check calendar availability again.");
}

// Coordinator posts carry just the local event. Derive its overlapping events here instead
// of letting callers choose which occupied records count at acceptance.
export async function bindCalendarProposal(
  tx: Tx,
  userId: string,
  proposal: ScheduleProposal,
  now: Date,
) {
  if (proposal.workspace !== "calendar") return { ...proposal, decisionRevision: "1" };
  const [source] = await tx
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.id, proposal.sourceId)))
    .for("share");
  if (!source || source.updatedAt.toISOString() !== proposal.expectedSourceRevision)
    throw new AppError("conflict", "This event changed.");
  const events = await tx
    .select({ id: calendarEvents.id })
    .from(calendarEvents)
    .innerJoin(calendars, eventCalendar)
    .innerJoin(calendarAccounts, eventAccount)
    .where(
      and(
        eq(calendarEvents.userId, userId),
        ne(calendarEvents.id, source.id),
        isNull(calendarEvents.deletedAt),
        ne(calendarEvents.status, "cancelled"),
        blocksPlanning,
        lt(calendarEvents.startsAt, source.endsAt),
        gt(calendarEvents.endsAt, source.startsAt),
      ),
    );
  const clash = [source, ...events].map(({ id }) => ({ id, kind: "calendar_event" as const }));
  const snapshot = await clashSnapshot(tx, userId, clash);
  return bindRepair(tx, userId, proposal, clash, snapshot.revisionFor(source.id), now);
}
