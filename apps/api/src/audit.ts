import { auditEvents, type Database } from "@personal-os/database";
import type { ActorType } from "@personal-os/domain";
import { and, desc, eq, notLike } from "drizzle-orm";
import { createdAtCursorCondition, decodeCursor, encodeCursor } from "./pagination.js";

type AuditPrincipal = {
  actorId: string;
  actorType: ActorType;
  userId: string;
};

export type AuditMutation = {
  action: string;
  after: Record<string, unknown> | null;
  before: Record<string, unknown> | null;
  entityId: string;
  entityType: string;
  principal: AuditPrincipal;
  requestId: string;
};

export function auditValues(input: AuditMutation): typeof auditEvents.$inferInsert {
  return {
    action: input.action,
    actorId: input.principal.actorId,
    actorType: input.principal.actorType,
    after: input.after,
    before: input.before,
    entityId: input.entityId,
    entityType: input.entityType,
    requestId: input.requestId,
    userId: input.principal.userId,
  };
}

export function createAuditService(db: Database) {
  return {
    /**
     * The owner's activity history. Agents never see memory activity: a row about blocked,
     * restricted or trashed memory would reveal what every memory read hides from them.
     */
    async list(principal: Pick<AuditPrincipal, "actorType" | "userId">, limit: number) {
      return (await this.listPage(principal, { limit })).events;
    },

    /** A keyset page, newest first; follow nextCursor to the oldest event. */
    async listPage(
      principal: Pick<AuditPrincipal, "actorType" | "userId">,
      query: { cursor?: string | undefined; limit: number },
    ) {
      const records = await db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.userId, principal.userId),
            principal.actorType === "user" ? undefined : notLike(auditEvents.action, "knowledge.%"),
            query.cursor
              ? createdAtCursorCondition(auditEvents, auditEvents, decodeCursor(query.cursor), {
                  userId: principal.userId,
                })
              : undefined,
          ),
        )
        .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
        .limit(query.limit + 1);
      const page = records.slice(0, query.limit);
      const last = page.at(-1);
      return {
        events: page.map((record) => ({
          action: record.action,
          actorId: record.actorId,
          actorType: record.actorType,
          after: record.after,
          before: record.before,
          createdAt: record.createdAt.toISOString(),
          entityId: record.entityId,
          entityType: record.entityType,
          id: record.id,
          requestId: record.requestId,
        })),
        nextCursor:
          records.length > query.limit && last
            ? encodeCursor({ createdAt: last.createdAt, id: last.id })
            : null,
      };
    },
  };
}
