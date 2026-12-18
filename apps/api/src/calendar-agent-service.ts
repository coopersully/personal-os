import { createHash } from "node:crypto";
import {
  auditEvents,
  automationHostSchedules,
  calendarAgentEvents,
  calendarEvents,
  type Database,
  mailMessages,
  mailThreads,
  reminders,
  workspaceChatMessages,
  workspaceScheduleProposals,
} from "@personal-os/database";
import {
  type AddCalendarEventFromMailResult,
  type CalendarAgentEvent,
  type CalendarConflictResult,
  calendarHostScopes,
  type ParsedAddCalendarEventFromMail,
  type SurfaceCalendarConflictInput,
  surfaceCalendarConflictSchema,
} from "@personal-os/domain";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  CALENDAR_AGENT_INSTRUCTION_VERSION,
  calendarAgentBootstrap,
  calendarAgentInstallInstructions,
  calendarAgentWorkflow,
} from "./calendar-agent-instructions.js";
import {
  createPrivateMailEvent,
  requireCalendarMailSetup,
  undoPrivateMailEvent,
} from "./calendar-agent-mail.js";
import type { createCalendarService } from "./calendar-service.js";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";
import {
  createWorkspaceAgentHostService,
  type WorkspaceAgentHostConfig,
} from "./workspace-agent-host-service.js";
import { answeredByLabel, workspaceChat } from "./workspace-chat.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type MutationContext = { principal: Principal; requestId: string };
type Calendar = Pick<ReturnType<typeof createCalendarService>, "deleteEvent" | "getEvent">;
type PrepareProposal = ReturnType<
  typeof import("./routes/schedule-proposals.js").scheduleProposalPreparer
>;

/** Calendar's entry on the shared workspace agent host. Calendar owns only these values. */
export const calendarAgentHostConfig: WorkspaceAgentHostConfig = {
  key: "calendar",
  workspace: "calendar",
  scopes: calendarHostScopes,
  // Calendar reads Mail and Tasks; a broader grant could write where Calendar must not.
  exactGrant: true,
  noun: "Calendar",
  label: "Calendar agent",
  accessMessage:
    "Use the original connected agent with exactly Calendar read and write, Mail read, Tasks read and Reminders read.",
  lockPrefix: "calendar-agent",
  audit: { host: "calendar_host", run: "calendar_maintenance_run", prefix: "calendar.host" },
  instructionVersion: CALENDAR_AGENT_INSTRUCTION_VERSION,
  installInstructions: calendarAgentInstallInstructions,
  bootstrap: calendarAgentBootstrap,
  instructions: (host) =>
    `For this invocation pass host ${JSON.stringify(host)} to add_calendar_event_from_mail and surface_calendar_conflict.\n\n${calendarAgentWorkflow}`,
};

export function createCalendarAgentHostService(db: Database, now: () => Date) {
  return { ...createWorkspaceAgentHostService(db, now, calendarAgentHostConfig), now };
}

const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

function when(value: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(value);
}

/**
 * The Calendar agent's own writes: events from agreed or given times in Mail, Undo, and clash
 * decisions. Every agent write is bound to its live registration through the host service.
 */
export function createCalendarAgentService({
  db,
  hosts,
  prepareProposal,
}: {
  db: Database;
  calendar: Calendar;
  hosts: ReturnType<typeof createCalendarAgentHostService>;
  prepareProposal: PrepareProposal;
}) {
  async function present(rows: (typeof calendarAgentEvents.$inferSelect)[]) {
    const hostIds = [...new Set(rows.flatMap((row) => row.hostScheduleId ?? []))];
    const found = hostIds.length
      ? await db
          .select({ id: automationHostSchedules.id, schedule: automationHostSchedules.schedule })
          .from(automationHostSchedules)
          .where(inArray(automationHostSchedules.id, hostIds))
      : [];
    const labels = new Map(found.map((host) => [host.id, answeredByLabel(host.schedule)]));
    return rows.map(
      (row): CalendarAgentEvent => ({
        id: row.id,
        status: row.status === "undone" ? "undone" : "added",
        eventId: row.eventId,
        title: row.title,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        timezone: row.timezone,
        mailMessageId: row.mailMessageId,
        mailThreadId: row.mailThreadId,
        evidence: {
          kind: row.evidenceKind as CalendarAgentEvent["evidence"]["kind"],
          summary: row.evidenceSummary,
        },
        addedBy: (row.hostScheduleId && labels.get(row.hostScheduleId)) || null,
        createdAt: row.createdAt.toISOString(),
        undoneAt: row.undoneAt?.toISOString() ?? null,
      }),
    );
  }

  async function postToChannel(
    tx: Tx,
    userId: string,
    post: { text: string; idempotencyKey: string; recordRefs: { kind: string; id: string }[] },
  ) {
    return workspaceChat(tx, userId, "calendar").post(post);
  }

  return {
    async list(userId: string, limit = 50): Promise<CalendarAgentEvent[]> {
      const rows = await db
        .select()
        .from(calendarAgentEvents)
        .where(
          and(
            eq(calendarAgentEvents.userId, userId),
            inArray(calendarAgentEvents.status, ["added", "undone"]),
          ),
        )
        .orderBy(desc(calendarAgentEvents.createdAt))
        .limit(limit);
      return present(rows);
    },

    /**
     * Add one event because a Mail message shows an agreed or given time. The message must be
     * the person's; the event carries no attendees, so nothing reaches anyone else. Once per
     * message: a retry returns the same record, a different event for the same message is refused.
     */
    async addFromMail(
      context: MutationContext,
      input: ParsedAddCalendarEventFromMail,
    ): Promise<AddCalendarEventFromMailResult> {
      const { principal } = context;
      const userId = principal.userId;
      const digest = fingerprint({
        mailMessageId: input.mailMessageId,
        evidence: input.evidence,
        event: input.event,
      });
      const claim = await hosts.asHost(principal, input.host, async (tx, host) => {
        const message = await requireCalendarMailSetup(tx, userId, input);
        const [existing] = await tx
          .select()
          .from(calendarAgentEvents)
          .where(
            and(
              eq(calendarAgentEvents.userId, userId),
              eq(calendarAgentEvents.mailMessageId, input.mailMessageId),
            ),
          )
          .for("update");
        if (existing) {
          if (existing.inputFingerprint !== digest)
            throw new AppError(
              "conflict",
              "An event was already added from this message. One message gives one event.",
            );
          if (existing.status !== "pending") return { replay: existing };
          // Older pending claims might already have reached a provider.
          throw new AppError("conflict", "Check the earlier Calendar addition before retrying.");
        }
        // A forward has a new Mail ID. Serialize the exact-match check across registrations
        // using the same instants as the query, even when offsets differ between messages.
        const startsAt = new Date(input.event.startsAt);
        const endsAt = new Date(input.event.endsAt);
        const eventKey = fingerprint([
          userId,
          input.event.calendarId.toLowerCase(),
          startsAt,
          endsAt,
          input.event.title,
        ]);
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`mail-calendar-event:${eventKey}`}, 0))`,
        );
        const [duplicate] = await tx
          .select({ id: calendarEvents.id })
          .from(calendarEvents)
          .where(
            and(
              eq(calendarEvents.userId, userId),
              eq(calendarEvents.calendarId, input.event.calendarId),
              eq(calendarEvents.startsAt, startsAt),
              eq(calendarEvents.endsAt, endsAt),
              eq(calendarEvents.title, input.event.title),
              isNull(calendarEvents.deletedAt),
            ),
          )
          .limit(1);
        if (duplicate) return { duplicate: duplicate.id };
        // A forward that lost the race has no receipt. Honor the original title,
        // instants and destination after edits or removal without exposing its source.
        const [prior] = await tx
          .select({ status: calendarAgentEvents.status })
          .from(calendarAgentEvents)
          .innerJoin(calendarEvents, eq(calendarEvents.id, calendarAgentEvents.eventId))
          .leftJoin(
            auditEvents,
            and(
              eq(auditEvents.userId, userId),
              eq(auditEvents.entityType, "calendar_event"),
              eq(auditEvents.entityId, calendarAgentEvents.eventId),
              eq(auditEvents.action, "calendar_event.created"),
            ),
          )
          .where(
            and(
              eq(calendarAgentEvents.userId, userId),
              eq(calendarEvents.userId, userId),
              sql`coalesce(${auditEvents.after}->>'calendarId', ${calendarEvents.calendarId}::text) = ${input.event.calendarId.toLowerCase()}`,
              eq(calendarAgentEvents.title, input.event.title),
              eq(calendarAgentEvents.startsAt, startsAt),
              eq(calendarAgentEvents.endsAt, endsAt),
              inArray(calendarAgentEvents.status, ["added", "undone"]),
            ),
          )
          .limit(1);
        if (prior)
          throw new AppError(
            "conflict",
            prior.status === "undone"
              ? "A matching addition was undone. Review it in Calendar before adding it again."
              : "A matching addition changed or was removed. Review it in Calendar before adding it again.",
          );
        // Recheck after any lock waits, with the grant held through the local commit.
        await hosts.bind(tx, principal, input.host);
        const event = await createPrivateMailEvent(tx, hosts.now, context, input);
        const [claimed] = await tx
          .insert(calendarAgentEvents)
          .values({
            userId,
            mailMessageId: message.id,
            mailThreadId: message.threadId,
            hostScheduleId: host.id,
            eventId: event.id,
            status: "added",
            title: input.event.title,
            startsAt,
            endsAt,
            timezone: input.event.timezone,
            evidenceKind: input.evidence.kind,
            evidenceSummary: input.evidence.summary,
            inputFingerprint: digest,
          })
          .returning();
        if (!claimed) throw new AppError("conflict", "The event could not be recorded.");
        await postToChannel(tx, userId, {
          text: `Added “${event.title}” on ${when(new Date(event.startsAt), event.timezone)} from Mail. ${input.evidence.summary} Undo is on the event.`,
          idempotencyKey: `calendar-agent-event:${claimed.id}`,
          recordRefs: [{ kind: "calendar_agent_event", id: claimed.id }],
        });
        return { added: claimed };
      });
      if (claim.duplicate)
        return { outcome: "already_on_calendar", record: null, eventId: claim.duplicate };
      const row = claim.replay ?? claim.added;
      if (!row?.eventId) throw new AppError("conflict", "The event from this message was removed.");
      const [record] = await present([row]);
      if (!record) throw new AppError("conflict", "The event could not be recorded.");
      return { outcome: claim.replay ? "replayed" : "added", record, eventId: row.eventId };
    },

    /** Undo: take the added event off the calendar. Repeating it is safe. */
    async undo(context: MutationContext, id: string): Promise<CalendarAgentEvent> {
      const userId = context.principal.userId;
      const saved = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(calendarAgentEvents)
          .where(and(eq(calendarAgentEvents.userId, userId), eq(calendarAgentEvents.id, id)))
          .for("update");
        if (!row || row.status === "pending")
          throw new AppError("not_found", "That added event wasn’t found.");
        if (row.status === "undone") return row;
        await undoPrivateMailEvent(tx, hosts.now, context, row);
        const at = hosts.now();
        const [updated] = await tx
          .update(calendarAgentEvents)
          .set({ status: "undone", undoneAt: at, updatedAt: at })
          .where(eq(calendarAgentEvents.id, row.id))
          .returning();
        if (!updated) throw new AppError("conflict", "Undo could not be recorded.");
        return updated;
      });
      const [record] = await present([saved]);
      if (!record) throw new AppError("conflict", "Undo could not be recorded.");
      return record;
    },

    /**
     * Ask about one clash once, as a yes/no in the Calendar channel. With a move, the yes/no is
     * also a decision in the stack; a yes moves only an event the person owns locally with no
     * attendees, so nothing reaches anyone else.
     */
    async surfaceConflict(
      principal: Principal,
      raw: SurfaceCalendarConflictInput,
    ): Promise<CalendarConflictResult> {
      const input = surfaceCalendarConflictSchema.parse(raw);
      const userId = principal.userId;
      const clashKey = `calendar-conflict:${fingerprint(
        input.clash.map((item) => `${item.kind}:${item.id}`).sort(),
      )}`;
      // Check the source outside the host lock: it reads the event through the Calendar service.
      const proposal = input.move
        ? await prepareProposal(userId, {
            id: input.id,
            workspace: "calendar",
            sourceId: input.move.eventId,
            expectedSourceRevision: input.move.expectedUpdatedAt,
            scheduledAt: input.move.scheduledAt,
            reason: input.reason,
          })
        : null;
      return hosts.asHost(principal, input.host, async (tx) => {
        const [asked] = await tx
          .select({ id: workspaceChatMessages.id })
          .from(workspaceChatMessages)
          .where(
            and(
              eq(workspaceChatMessages.userId, userId),
              eq(workspaceChatMessages.workspace, "calendar"),
              eq(workspaceChatMessages.authorKind, "agent"),
              eq(workspaceChatMessages.idempotencyKey, clashKey),
            ),
          );
        if (asked) {
          const [earlier] = await tx
            .select({ id: workspaceScheduleProposals.id })
            .from(workspaceScheduleProposals)
            .where(
              and(
                eq(workspaceScheduleProposals.userId, userId),
                eq(workspaceScheduleProposals.workspace, "calendar"),
                eq(workspaceScheduleProposals.id, input.id),
              ),
            );
          return { outcome: "already_asked", messageId: asked.id, proposalId: earlier?.id ?? null };
        }
        await requireOwnedClash(tx, userId, input.clash);
        if (proposal) {
          const inserted = await tx
            .insert(workspaceScheduleProposals)
            .values({
              userId,
              id: input.id,
              sourceId: proposal.sourceId,
              workspace: "calendar",
              proposal,
            })
            .onConflictDoNothing()
            .returning({ id: workspaceScheduleProposals.id });
          if (!inserted.length)
            throw new AppError("conflict", "That decision ID was already used.");
        }
        const text = proposal
          ? `${input.reason} Move “${proposal.title}” to ${when(new Date(proposal.scheduledAt), proposal.timezone)}? It’s in your decisions.`
          : `${input.reason} Want me to change anything? Answer yes or no here.`;
        const { id } = await postToChannel(tx, userId, {
          text,
          idempotencyKey: clashKey,
          recordRefs: [
            ...input.clash.map((item) => ({ kind: item.kind, id: item.id })),
            ...(proposal ? [{ kind: "schedule_proposal", id: proposal.id }] : []),
          ],
        });
        return { outcome: "asked", messageId: id, proposalId: proposal?.id ?? null };
      });
    },
  };
}

/** Every clashing item must be the person's own. Content is never copied into the channel. */
async function requireOwnedClash(tx: Tx, userId: string, clash: { kind: string; id: string }[]) {
  const ids = (kind: string) => clash.filter((item) => item.kind === kind).map((item) => item.id);
  const counts = await Promise.all([
    ids("calendar_event").length
      ? tx
          .select({ id: calendarEvents.id })
          .from(calendarEvents)
          .where(
            and(
              eq(calendarEvents.userId, userId),
              inArray(calendarEvents.id, ids("calendar_event")),
              isNull(calendarEvents.deletedAt),
            ),
          )
      : [],
    ...(["task", "reminder"] as const).map((kind) =>
      ids(kind).length
        ? tx
            .select({ id: reminders.id })
            .from(reminders)
            .where(
              and(
                eq(reminders.userId, userId),
                eq(reminders.kind, kind),
                inArray(reminders.id, ids(kind)),
                isNull(reminders.deletedAt),
              ),
            )
        : [],
    ),
    ids("mail_message").length
      ? tx
          .select({ id: mailMessages.id })
          .from(mailMessages)
          .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
          .where(and(eq(mailThreads.userId, userId), inArray(mailMessages.id, ids("mail_message"))))
      : [],
  ]);
  if (counts.reduce((total, rows) => total + rows.length, 0) !== clash.length)
    throw new AppError("not_found", "One of the clashing items wasn’t found.");
}
