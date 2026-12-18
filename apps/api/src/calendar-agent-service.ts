import { createHash } from "node:crypto";
import {
  automationHostSchedules,
  calendarAgentEvents,
  calendarEvents,
  type Database,
  domainProfiles,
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
  type CalendarEvent,
  calendarHostScopes,
  calendarProfilePreferencesSchema,
  type ParsedAddCalendarEventFromMail,
  type SurfaceCalendarConflictInput,
  surfaceCalendarConflictSchema,
} from "@personal-os/domain";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  CALENDAR_AGENT_INSTRUCTION_VERSION,
  calendarAgentBootstrap,
  calendarAgentInstallInstructions,
  calendarAgentWorkflow,
} from "./calendar-agent-instructions.js";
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
type Calendar = Pick<
  ReturnType<typeof createCalendarService>,
  "createEvent" | "deleteEvent" | "getEvent"
>;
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
  return createWorkspaceAgentHostService(db, now, calendarAgentHostConfig);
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
  calendar,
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
        const [message] = await tx
          .select({ id: mailMessages.id, threadId: mailMessages.threadId })
          .from(mailMessages)
          .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
          .where(
            and(
              eq(mailMessages.id, input.mailMessageId),
              eq(mailThreads.userId, userId),
              isNull(mailThreads.deletedAt),
            ),
          );
        if (!message) throw new AppError("not_found", "That Mail message wasn’t found.");
        const [profile] = await tx
          .select({ preferences: domainProfiles.preferences, status: domainProfiles.status })
          .from(domainProfiles)
          .where(and(eq(domainProfiles.userId, userId), eq(domainProfiles.domain, "calendar")))
          .limit(1);
        // The person's Calendar setup can turn automatic events off or narrow the evidence.
        const preferences =
          profile?.status === "active"
            ? calendarProfilePreferencesSchema.safeParse(profile.preferences)
            : null;
        if (preferences?.success) {
          if (!preferences.data.automaticEventCreation)
            throw new AppError(
              "forbidden",
              "Calendar is set not to add events by itself. Ask in the Calendar channel instead.",
            );
          if (!preferences.data.automaticEventEvidence.includes(input.evidence.kind))
            throw new AppError(
              "forbidden",
              "Calendar is set not to add events from this kind of message. Ask in the Calendar channel instead.",
            );
        }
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
          // An earlier attempt failed before its event was saved; this retry takes it over.
          return { claimed: existing };
        }
        const [duplicate] = await tx
          .select({ id: calendarEvents.id })
          .from(calendarEvents)
          .where(
            and(
              eq(calendarEvents.userId, userId),
              eq(calendarEvents.calendarId, input.event.calendarId),
              eq(calendarEvents.startsAt, new Date(input.event.startsAt)),
              eq(calendarEvents.endsAt, new Date(input.event.endsAt)),
              eq(calendarEvents.title, input.event.title),
              isNull(calendarEvents.deletedAt),
            ),
          )
          .limit(1);
        if (duplicate) return { duplicate: duplicate.id };
        const [claimed] = await tx
          .insert(calendarAgentEvents)
          .values({
            userId,
            mailMessageId: message.id,
            mailThreadId: message.threadId,
            hostScheduleId: host.id,
            title: input.event.title,
            startsAt: new Date(input.event.startsAt),
            endsAt: new Date(input.event.endsAt),
            timezone: input.event.timezone,
            evidenceKind: input.evidence.kind,
            evidenceSummary: input.evidence.summary,
            inputFingerprint: digest,
          })
          .returning();
        if (!claimed) throw new AppError("conflict", "The event could not be recorded.");
        return { claimed };
      });
      if ("duplicate" in claim && claim.duplicate)
        return { outcome: "already_on_calendar", record: null, eventId: claim.duplicate };
      if ("replay" in claim && claim.replay) {
        const [record] = await present([claim.replay]);
        if (!record?.eventId)
          throw new AppError("conflict", "The event from this message was removed.");
        return { outcome: "replayed", record, eventId: record.eventId };
      }
      const claimed = (claim as { claimed: typeof calendarAgentEvents.$inferSelect }).claimed;
      let event: CalendarEvent;
      try {
        event = await calendar.createEvent(
          {
            ...input.event,
            notes: [input.event.notes, `Added by calendar from Mail: ${input.evidence.summary}`]
              .filter(Boolean)
              .join("\n\n"),
            attendees: [],
            recurrence: [],
          },
          context,
        );
      } catch (error) {
        await db
          .delete(calendarAgentEvents)
          .where(
            and(eq(calendarAgentEvents.id, claimed.id), eq(calendarAgentEvents.status, "pending")),
          );
        throw error;
      }
      const saved = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(calendarAgentEvents)
          .set({ eventId: event.id, status: "added", updatedAt: new Date() })
          .where(eq(calendarAgentEvents.id, claimed.id))
          .returning();
        if (!row) throw new AppError("conflict", "The event could not be recorded.");
        await postToChannel(tx, userId, {
          text: `Added “${event.title}” on ${when(new Date(event.startsAt), event.timezone)} from Mail. ${input.evidence.summary} Undo is on the event.`,
          idempotencyKey: `calendar-agent-event:${row.id}`,
          recordRefs: [{ kind: "calendar_agent_event", id: row.id }],
        });
        return row;
      });
      const [record] = await present([saved]);
      if (!record) throw new AppError("conflict", "The event could not be recorded.");
      return { outcome: "added", record, eventId: event.id };
    },

    /** Undo: take the added event off the calendar. Repeating it is safe. */
    async undo(context: MutationContext, id: string): Promise<CalendarAgentEvent> {
      const userId = context.principal.userId;
      const [row] = await db
        .select()
        .from(calendarAgentEvents)
        .where(and(eq(calendarAgentEvents.userId, userId), eq(calendarAgentEvents.id, id)));
      if (!row || row.status === "pending")
        throw new AppError("not_found", "That added event wasn’t found.");
      if (row.status === "added" && row.eventId) {
        const [live] = await db
          .select({ id: calendarEvents.id })
          .from(calendarEvents)
          .where(
            and(
              eq(calendarEvents.userId, userId),
              eq(calendarEvents.id, row.eventId),
              isNull(calendarEvents.deletedAt),
            ),
          );
        if (live) {
          const event = await calendar.getEvent(row.eventId, userId);
          await calendar.deleteEvent(row.eventId, context, {
            expectedUpdatedAt: event.updatedAt,
            expectedBlockUpdatedAtById: Object.fromEntries(
              event.blocks.map((block) => [block.eventId, block.updatedAt]),
            ),
          });
        }
      }
      const [saved] =
        row.status === "undone"
          ? [row]
          : await db
              .update(calendarAgentEvents)
              .set({ status: "undone", undoneAt: new Date(), updatedAt: new Date() })
              .where(eq(calendarAgentEvents.id, row.id))
              .returning();
      const [record] = await present(saved ? [saved] : []);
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
