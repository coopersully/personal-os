import { readCalendarInvite } from "@personal-os/connectors";
import {
  calendarAccounts,
  calendarEvents,
  type Database,
  mailMessages,
  mailThreadSummaries,
  mailThreads,
  users,
} from "@personal-os/database";
import {
  detectMailEvent,
  type MailBrief,
  type MailBriefEvent,
  mailBriefSchema,
  mailEventTitle,
  mailOpening,
  mailOwnText,
  type SummarizeMailInput,
  wouldFlagByRule,
} from "@personal-os/domain";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import type { ConnectedMailGateway } from "./connector-service.js";
import { AppError } from "./errors.js";
import { isCalendarCommitmentAttachment } from "./mail-calendar-intake.js";

/** An invitation is read from the provider while the person waits, so it gets little time. */
const INVITE_TIMEOUT_MS = 6_000;
const INVITE_MAX_BYTES = 256 * 1024;

type FoundEvent = Omit<MailBriefEvent, "onCalendar">;

const words = (title: string) => new Set(title.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

/** What one conversation comes down to: its summary, the event it is about and the next step. */
export function createMailBriefService({
  db,
  gateway,
  now,
}: {
  db: Database;
  gateway: Pick<ConnectedMailGateway, "downloadAttachment">;
  now: () => Date;
}) {
  async function newest(userId: string, threadId: string) {
    const [record] = await db
      .select({
        accountEmail: calendarAccounts.email,
        accountId: mailThreads.accountId,
        message: {
          attachments: mailMessages.attachments,
          bodyText: mailMessages.bodyText,
          from: mailMessages.from,
          id: mailMessages.id,
          receivedAt: mailMessages.receivedAt,
          remoteMessageId: mailMessages.remoteMessageId,
        },
        messageCount: mailThreads.messageCount,
        subject: mailThreads.subject,
        timeZone: users.planningTimezone,
      })
      .from(mailThreads)
      .innerJoin(users, eq(users.id, mailThreads.userId))
      .innerJoin(calendarAccounts, eq(calendarAccounts.id, mailThreads.accountId))
      .leftJoin(mailMessages, eq(mailMessages.threadId, mailThreads.id))
      .where(
        and(
          eq(mailThreads.id, threadId),
          eq(mailThreads.userId, userId),
          isNull(mailThreads.deletedAt),
        ),
      )
      .orderBy(sql`${mailMessages.receivedAt} desc nulls last`, desc(mailMessages.id))
      .limit(1);
    if (!record) throw new AppError("not_found", "The mail conversation was not found.");
    return record;
  }
  type Newest = Awaited<ReturnType<typeof newest>>;
  type NewestMessage = NonNullable<Newest["message"]>;

  async function invitation(
    userId: string,
    record: Newest,
    message: NewestMessage,
    signal?: AbortSignal,
  ): Promise<FoundEvent | null> {
    const attachment = message.attachments.find(
      (file) =>
        isCalendarCommitmentAttachment(file) &&
        !file.projectionIssue &&
        file.size <= INVITE_MAX_BYTES,
    );
    if (!attachment || !gateway.downloadAttachment) return null;
    const timeout = AbortSignal.timeout(INVITE_TIMEOUT_MS);
    try {
      const bytes = await gateway.downloadAttachment(
        userId,
        record.accountId,
        message.remoteMessageId,
        attachment,
        signal ? AbortSignal.any([signal, timeout]) : timeout,
      );
      const invite = readCalendarInvite(Buffer.from(bytes).toString("utf8"), record.timeZone);
      return invite && { ...invite, source: "invite" };
    } catch {
      // The text may still name the time, and the invitation stays listed as an attachment.
      return null;
    }
  }

  async function onCalendar(userId: string, event: FoundEvent): Promise<boolean> {
    const sameTime = await db
      .select({ title: calendarEvents.title })
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.userId, userId),
          eq(calendarEvents.startsAt, new Date(event.startsAt)),
          isNull(calendarEvents.deletedAt),
          isNull(calendarEvents.blockSourceEventId),
          ne(calendarEvents.status, "cancelled"),
        ),
      )
      .limit(20);
    const wanted = words(event.title);
    return sameTime.some(({ title }) => {
      const saved = words(title);
      return (
        title.trim().toLowerCase() === event.title.trim().toLowerCase() ||
        [...wanted].some((word) => saved.has(word))
      );
    });
  }

  return {
    async getBrief(
      userId: string,
      threadId: string,
      access: { calendar: boolean; signal?: AbortSignal },
    ): Promise<MailBrief> {
      const record = await newest(userId, threadId);
      const { message } = record;
      if (!message)
        return {
          event: null,
          messageId: null,
          next: "done",
          opening: "",
          summary: null,
          threadId,
        };
      const [written] = await db
        .select({ event: mailThreadSummaries.event, summary: mailThreadSummaries.summary })
        .from(mailThreadSummaries)
        .where(
          and(
            eq(mailThreadSummaries.threadId, threadId),
            eq(mailThreadSummaries.userId, userId),
            eq(mailThreadSummaries.messageId, message.id),
          ),
        )
        .limit(1);
      const own = record.accountEmail?.toLowerCase() === message.from.address.toLowerCase();
      let found: FoundEvent | null = own
        ? null
        : await invitation(userId, record, message, access.signal);
      // Once an agent has read the email, its answer stands, including that there is no event.
      if (!found && written) found = written.event && { ...written.event, source: "agent" };
      else if (!found && !own) {
        const detected = detectMailEvent({
          bodyText: message.bodyText,
          receivedAt: message.receivedAt,
          subject: record.subject,
          timeZone: record.timeZone,
        });
        found = detected && { ...detected, allDay: false, source: "text" };
      }
      if (found && new Date(found.endsAt ?? found.startsAt) <= now()) found = null;
      const saved = found && access.calendar ? await onCalendar(userId, found) : null;
      const asks =
        !own &&
        wouldFlagByRule(
          {
            bodyText: message.bodyText,
            from: message.from.address,
            messageCount: record.messageCount,
            ownAddresses: record.accountEmail ? [record.accountEmail] : [],
            receivedAt: message.receivedAt,
            starred: true,
            unread: true,
          },
          now(),
        ) &&
        mailOwnText(message.bodyText)
          .replace(/https?:\/\/\S+/g, "")
          .includes("?");
      const open = found && !saved;
      return mailBriefSchema.parse({
        event: found && {
          ...found,
          onCalendar: saved,
          title: found.title.trim() || mailEventTitle(record.subject),
        },
        messageId: message.id,
        // A question outranks a time found in its text: "Are you free Friday at 3 PM?"
        next:
          open && found?.source !== "text"
            ? "add_to_calendar"
            : asks
              ? "reply"
              : open
                ? "add_to_calendar"
                : "done",
        opening: mailOpening(message.bodyText),
        summary: written?.summary ?? null,
        threadId,
      });
    },

    /** Saves an agent's summary of the newest message; the person sees it before the email. */
    async summarize(userId: string, threadId: string, input: SummarizeMailInput) {
      const { message } = await newest(userId, threadId);
      if (message?.id !== input.messageId)
        throw new AppError(
          "conflict",
          "This conversation has a newer message. Read it again before summarizing.",
        );
      const values = {
        event: input.event,
        messageId: input.messageId,
        summary: input.summary,
        writtenAt: now(),
      };
      await db
        .insert(mailThreadSummaries)
        .values({ ...values, threadId, userId })
        .onConflictDoUpdate({ set: values, target: mailThreadSummaries.threadId });
      return { messageId: input.messageId, summary: input.summary };
    },
  };
}
