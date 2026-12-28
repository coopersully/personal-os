import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  automationHostSchedules,
  type Database,
  workspaceChatMessages as messages,
} from "@personal-os/database";
import {
  type AutomationHostSchedule,
  type SpecialistWorkspace,
  type WorkspaceChatAgentPost,
  workspaceAgents,
  workspaceChatAgentPostSchema,
} from "@personal-os/domain";
import { and, asc, count, desc, eq, inArray, isNull, lte, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { AppError } from "../errors.js";

import { validateFinanceChannelLinks } from "../finance/conversation-context.js";
import { enqueueNativePushEvent } from "../notifications/native-push-service.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const replies = alias(messages, "replies");
/** Records a Calendar channel post may point at. */
const calendarChannelRecordKinds = new Set([
  "calendar_agent_event",
  "calendar_event",
  "mail_message",
  "reminder",
  "schedule_proposal",
  "task",
]);
/** Records a Tasks channel post may point at. */
const tasksChannelRecordKinds = new Set([
  "tasks_agent_item",
  "task",
  "mail_message",
  "calendar_event",
  "reminder",
]);
/** Only the Calendar and Tasks agent services post links here, after checking each is the owner's. */
const agentChannelRecordKinds: Partial<Record<SpecialistWorkspace, ReadonlySet<string>>> = {
  calendar: calendarChannelRecordKinds,
  tasks: tasksChannelRecordKinds,
};

/** Which registered automation answered, in the words the person sees, such as "Mail agent on Codex". */
export function answeredByLabel(schedule: Pick<AutomationHostSchedule, "label" | "hostSurface">) {
  return `${schedule.label} on ${schedule.hostSurface === "codex_desktop" ? "Codex" : "Claude"}`;
}

export function workspaceChat(tx: Tx, userId: string, workspace: SpecialistWorkspace) {
  const channel = and(eq(messages.userId, userId), eq(messages.workspace, workspace));
  /** Every agent message in a channel speaks as the workspace's agent. */
  const agentName = workspaceAgents[workspace].name;
  // Only the person's messages wait for an answer; an agent's own post never does.
  const unanswered = and(
    channel,
    eq(messages.authorKind, "person"),
    isNull(messages.replyTo),
    notExists(
      tx
        .select({ id: replies.id })
        .from(replies)
        .where(
          and(
            eq(replies.userId, userId),
            eq(replies.workspace, workspace),
            eq(replies.replyTo, messages.id),
          ),
        ),
    ),
  );
  // A reply records the host that answered it; the person sees which run that was.
  async function answeredBy(rows: { authorKind: string; deliveryHostId: string | null }[]) {
    const hostIds = [
      ...new Set(
        rows.flatMap((row) =>
          row.authorKind === "agent" && row.deliveryHostId ? [row.deliveryHostId] : [],
        ),
      ),
    ];
    if (!hostIds.length) return new Map<string, string>();
    const found = await tx
      .select({ id: automationHostSchedules.id, schedule: automationHostSchedules.schedule })
      .from(automationHostSchedules)
      .where(
        and(
          eq(automationHostSchedules.userId, userId),
          inArray(automationHostSchedules.id, hostIds),
        ),
      );
    return new Map(found.map((host) => [host.id, answeredByLabel(host.schedule)]));
  }
  const speaker = (
    row: { authorKind: string; deliveryHostId: string | null },
    hosts: Map<string, string>,
  ) =>
    row.authorKind === "agent"
      ? {
          author: agentName,
          answeredBy: (row.deliveryHostId && hosts.get(row.deliveryHostId)) || null,
        }
      : {};
  return {
    async claim(hostId: string, at: Date) {
      const picked = await tx
        .select({ id: messages.id, text: messages.body })
        .from(messages)
        .where(and(unanswered, or(isNull(messages.deliveryUntil), lte(messages.deliveryUntil, at))))
        .orderBy(asc(messages.createdAt), asc(messages.id))
        .limit(5)
        .for("update", { skipLocked: true });
      if (!picked.length) return [];
      const deliveryId = randomUUID();
      await tx
        .update(messages)
        .set({
          deliveryId,
          deliveryHostId: hostId,
          deliveryUntil: new Date(at.getTime() + 120_000),
        })
        .where(
          and(
            channel,
            inArray(
              messages.id,
              picked.map((m) => m.id),
            ),
          ),
        );
      return picked.map((m) => ({ ...m, deliveryId }));
    },
    async recent() {
      const rows = await tx
        .select({
          id: messages.id,
          text: messages.body,
          replyTo: messages.replyTo,
          authorKind: messages.authorKind,
          deliveryHostId: messages.deliveryHostId,
        })
        .from(messages)
        .where(channel)
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(8);
      const hosts = await answeredBy(rows);
      return rows.reverse().map(({ deliveryHostId, ...row }) => ({
        ...row,
        ...speaker({ ...row, deliveryHostId }, hosts),
      }));
    },
    async history(before?: string) {
      // Earlier manager messages only carry topic labels, not their channel of origin.
      // They remain in the manager transcript; never import them based on content.
      const [cursor] = before
        ? await tx
            .select()
            .from(messages)
            .where(and(channel, eq(messages.id, before)))
        : [];
      if (before && !cursor) throw new AppError("not_found", "Chat message not found.");
      const rows = await tx
        .select()
        .from(messages)
        .where(
          and(
            channel,
            cursor
              ? sql`(${messages.createdAt},${messages.id}) < (${cursor.createdAt.toISOString()}::timestamptz,${cursor.id}::uuid)`
              : undefined,
          ),
        )
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(61);
      const page = rows.slice(0, 60);
      const [waiting] = await tx.select({ total: count() }).from(messages).where(unanswered);
      const hosts = await answeredBy(page);
      return {
        ready: true,
        local: false,
        thinking: false,
        queued: waiting?.total ?? 0,
        before: rows.length > 60 ? page.at(-1)?.id : null,
        messages: page.reverse().map((row) => ({
          id: row.id,
          text: row.body,
          direction: row.authorKind === "agent" ? "outbound" : "inbound",
          authorKind: row.authorKind,
          ...speaker(row, hosts),
          recordRefs: row.recordRefs,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    },
    async send(id: string, text: string) {
      const inserted = await tx
        .insert(messages)
        .values({ userId, workspace, id, body: text })
        .onConflictDoNothing()
        .returning();
      if (!inserted.length) {
        const [saved] = await tx
          .select()
          .from(messages)
          .where(and(channel, eq(messages.id, id)));
        if (saved?.body !== text || saved.authorKind !== "person")
          throw new AppError("conflict", "This message ID already has a different message.");
      }
      return { id, created: !!inserted.length };
    },
    async reply(hostId: string, deliveryId: string, replyTo: string, text: string, at: Date) {
      const [source] = await tx
        .select()
        .from(messages)
        .where(
          and(
            channel,
            eq(messages.id, replyTo),
            eq(messages.authorKind, "person"),
            isNull(messages.replyTo),
          ),
        )
        .for("update");
      if (!source) throw new AppError("not_found", "Queued message not found.");
      if (source.deliveryId !== deliveryId || source.deliveryHostId !== hostId)
        throw new AppError("conflict", "This delivery is no longer assigned to this host.");
      const [prior] = await tx
        .select()
        .from(messages)
        .where(and(channel, eq(messages.replyTo, replyTo)));
      if (prior) {
        if (prior.body !== text)
          throw new AppError("conflict", "This message already has a reply.");
        return { id: prior.id };
      }
      if (!source.deliveryUntil || source.deliveryUntil <= at)
        throw new AppError("conflict", "The delivery expired. Read the pending messages again.");
      const [saved] = await tx
        .insert(messages)
        .values({
          userId,
          workspace,
          replyTo,
          body: text,
          authorKind: "agent",
          // Remember which registered host answered, so the channel can say which run it was.
          deliveryHostId: hostId,
          createdAt: sql`greatest(clock_timestamp(),${source.createdAt.toISOString()}::timestamptz + interval '1 millisecond')`,
        })
        .returning({ id: messages.id });
      if (saved && workspace === "mail") {
        await enqueueNativePushEvent(tx, {
          userId,
          sourceType: "mail_chat",
          kind: "reply",
          sourceId: saved.id,
          sourceRevision: saved.id,
          createdAt: at,
        });
      }
      return saved;
    },
    /** The agent posts on its own, such as a run summary or a card. A retry is stored once. */
    async post(input: WorkspaceChatAgentPost) {
      const post = workspaceChatAgentPostSchema.parse(input);
      // A retry of an accepted post survives deletion of a linked record. A concurrent
      // insert may still win after this read, so check the same payload on conflict.
      const replay = async () => {
        const [saved] = await tx
          .select()
          .from(messages)
          .where(
            and(
              channel,
              eq(messages.authorKind, "agent"),
              eq(messages.idempotencyKey, post.idempotencyKey),
            ),
          );
        if (!saved) return;
        if (saved.body !== post.text || !isDeepStrictEqual(saved.recordRefs, post.recordRefs))
          throw new AppError("conflict", "This post key already has a different message.");
        return { id: saved.id, created: false };
      };
      const existing = await replay();
      if (existing) return existing;
      if (post.recordRefs.length) {
        if (workspace === "finances")
          await validateFinanceChannelLinks(tx, userId, post.recordRefs);
        else if (post.recordRefs.some((ref) => !agentChannelRecordKinds[workspace]?.has(ref.kind)))
          throw new AppError("invalid_request", "This channel does not support record links.");
      }
      const inserted = await tx
        .insert(messages)
        .values({
          userId,
          workspace,
          body: post.text,
          authorKind: "agent",
          recordRefs: post.recordRefs,
          idempotencyKey: post.idempotencyKey,
        })
        .onConflictDoNothing()
        .returning({ id: messages.id });
      if (inserted[0]) return { id: inserted[0].id, created: true };
      const winner = await replay();
      if (!winner) throw new AppError("conflict", "The post could not be recorded.");
      return winner;
    },
  };
}
