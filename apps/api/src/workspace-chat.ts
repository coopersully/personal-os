import { randomUUID } from "node:crypto";
import { type Database, workspaceChatMessages as messages } from "@personal-os/database";
import type { SpecialistWorkspace } from "@personal-os/domain";
import { and, asc, count, desc, eq, inArray, isNull, lte, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { AppError } from "./errors.js";

import { enqueueNativePushEvent } from "./native-push-service.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const replies = alias(messages, "replies");
export function workspaceChat(tx: Tx, userId: string, workspace: SpecialistWorkspace) {
  const channel = and(eq(messages.userId, userId), eq(messages.workspace, workspace));
  const unanswered = and(
    channel,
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
        .select({ id: messages.id, text: messages.body, replyTo: messages.replyTo })
        .from(messages)
        .where(channel)
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(8);
      return rows.reverse();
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
      return {
        ready: true,
        local: false,
        thinking: false,
        queued: waiting?.total ?? 0,
        before: rows.length > 60 ? page.at(-1)?.id : null,
        messages: page.reverse().map((row) => ({
          id: row.id,
          text: row.body,
          direction: row.replyTo ? "outbound" : "inbound",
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
        if (saved?.body !== text || saved.replyTo)
          throw new AppError("conflict", "This message ID already has a different message.");
      }
      return { id, created: !!inserted.length };
    },
    async reply(hostId: string, deliveryId: string, replyTo: string, text: string, at: Date) {
      const [source] = await tx
        .select()
        .from(messages)
        .where(and(channel, eq(messages.id, replyTo), isNull(messages.replyTo)))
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
  };
}
