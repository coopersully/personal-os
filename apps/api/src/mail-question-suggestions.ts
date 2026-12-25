import { type Database, mailboxes, mailMessages, mailThreads } from "@personal-os/database";
import {
  isAutomatedSender,
  type MailQuestionConversation,
  type MailQuestionSuggestion,
} from "@personal-os/domain";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

const dayMs = 86_400_000;
/** A conversation quiet for longer than this is history, not something still in motion. */
export const recentConversationDays = 30;

export function recentConversationSince(now: Date) {
  return new Date(now.getTime() - recentConversationDays * dayMs);
}

/** The answer the latest message points to, from its headers alone, with a reason to check it. */
export function suggestMailDisposition(input: {
  from: string;
  lastMessageFromOwner: boolean;
  receivedAt: Date;
  now: Date;
}): MailQuestionSuggestion {
  const recent = input.receivedAt >= recentConversationSince(input.now);
  if (input.lastMessageFromOwner)
    return recent
      ? { answer: "waiting", reason: "You wrote last, and it was in the past 30 days." }
      : { answer: "reference", reason: "You wrote last, more than 30 days ago." };
  if (isAutomatedSender(input.from))
    return { answer: "reference", reason: "It came from an automated address." };
  return recent
    ? { answer: "active", reason: "They wrote last, and it was in the past 30 days." }
    : { answer: "reference", reason: "Nothing new has arrived for more than 30 days." };
}

/** What each conversation is and where its latest message suggests it belongs, by thread. */
export async function readMailQuestionContext(
  executor: Pick<Database, "select" | "selectDistinctOn">,
  userId: string,
  threadIds: readonly string[],
  now: Date,
) {
  const context = new Map<
    string,
    { conversation: MailQuestionConversation; suggestion: MailQuestionSuggestion }
  >();
  if (threadIds.length === 0) return context;
  const threads = await executor
    .select({
      accountId: mailThreads.accountId,
      from: mailThreads.from,
      id: mailThreads.id,
      receivedAt: mailThreads.receivedAt,
      subject: mailThreads.subject,
    })
    .from(mailThreads)
    .where(and(eq(mailThreads.userId, userId), inArray(mailThreads.id, [...new Set(threadIds)])));
  if (threads.length === 0) return context;
  const latest = await executor
    .selectDistinctOn([mailMessages.threadId], {
      from: mailMessages.from,
      mailboxIds: mailMessages.providerMailboxIds,
      receivedAt: mailMessages.receivedAt,
      threadId: mailMessages.threadId,
    })
    .from(mailMessages)
    .where(
      inArray(
        mailMessages.threadId,
        threads.map((thread) => thread.id),
      ),
    )
    .orderBy(mailMessages.threadId, desc(mailMessages.receivedAt), desc(mailMessages.id));
  const sent = await executor
    .select({ accountId: mailboxes.accountId, remoteMailboxId: mailboxes.remoteMailboxId })
    .from(mailboxes)
    .where(
      and(
        inArray(mailboxes.accountId, [...new Set(threads.map((thread) => thread.accountId))]),
        eq(mailboxes.role, "sent"),
        isNull(mailboxes.deletedAt),
      ),
    );
  const sentMailboxes = new Set(sent.map((row) => `${row.accountId}:${row.remoteMailboxId}`));
  const latestByThread = new Map(latest.map((message) => [message.threadId, message]));
  for (const thread of threads) {
    const message = latestByThread.get(thread.id);
    const from = message?.from ?? thread.from;
    const receivedAt = message?.receivedAt ?? thread.receivedAt;
    context.set(thread.id, {
      conversation: {
        from: from.name?.trim() || from.address,
        receivedAt: receivedAt.toISOString(),
        subject: thread.subject,
      },
      suggestion: suggestMailDisposition({
        from: from.address,
        lastMessageFromOwner:
          message?.mailboxIds.some(
            (id) =>
              id.trim().toUpperCase() === "SENT" || sentMailboxes.has(`${thread.accountId}:${id}`),
          ) ?? false,
        now,
        receivedAt,
      }),
    });
  }
  return context;
}
