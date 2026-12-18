import { auditEvents, type Database } from "@personal-os/database";
import { type ActorType, idSchema } from "@personal-os/domain";
import { and, desc, eq, sql } from "drizzle-orm";
import { decodeExactCursor, encodeExactCursor, exactCreatedAtKey } from "./pagination.js";
import { type ActivityAccess, activityWindow, readActivity } from "./scoped-read.js";
import type { Principal } from "./types.js";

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

const operation = "activity.read";
type Options = { activityCutoff?: string; activityAccess?: ActivityAccess; now?: () => Date };

export function createAuditService(
  db: Database,
  { activityCutoff, activityAccess, now = () => new Date() }: Options = {},
) {
  // A resume token points only to the caller's own disclosure. The cutoff, grants
  // and exact microsecond boundary never come from a client-supplied payload.
  async function resume(principal: Principal, cursor: string) {
    if (!idSchema.safeParse(cursor).success) return null;
    const [receipt] = await db
      .select({ intentId: auditEvents.requestId, manifest: auditEvents.after })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.id, cursor),
          eq(auditEvents.action, operation),
          eq(auditEvents.userId, principal.userId),
          eq(auditEvents.actorType, principal.actorType),
          eq(auditEvents.actorId, principal.actorId),
          eq(auditEvents.entityType, "disclosure"),
        ),
      );
    const manifest = receipt?.manifest;
    if (
      !receipt ||
      !manifest ||
      manifest.outcome !== "allowed" ||
      typeof manifest.scopeRevision !== "string" ||
      typeof manifest.nextBoundary !== "string" ||
      typeof manifest.cutoff !== "string"
    )
      return null;
    return {
      intentId: receipt.intentId,
      scopeRevision: manifest.scopeRevision,
      cutoff: manifest.cutoff,
      boundary: decodeExactCursor(manifest.nextBoundary),
    };
  }

  return {
    async list(principal: Principal, limit: number) {
      return (await this.listPage(principal, { limit })).events;
    },
    async listPage(principal: Principal, query: { cursor?: string | undefined; limit: number }) {
      const previous = query.cursor ? await resume(principal, query.cursor) : null;
      const cutoff = previous?.cutoff ?? (await activityWindow(db,0,activityCutoff)).until;
      return readActivity(
        db,
        principal,
        {
          operation,
          now,
          cutoff,
          access: activityAccess,
          resume: query.cursor ? previous : undefined,
        },
        async (tx, predicate, attemptId) => {
          const records = await tx
            .select({ event: auditEvents, time: exactCreatedAtKey(auditEvents.createdAt) })
            .from(auditEvents)
            .where(
              and(
                predicate,
                previous
                  ? sql`(${auditEvents.createdAt}, ${auditEvents.id}) < (${previous.boundary.createdAt}::timestamptz, ${previous.boundary.id}::uuid)`
                  : undefined,
              ),
            )
            .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
            .limit(query.limit + 1);
          const page = records.slice(0, query.limit);
          const last = page.at(-1);
          const events = page.map(({ event: record }) => ({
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
          }));
          const nextBoundary =
            records.length > query.limit && last
              ? encodeExactCursor({ createdAt: last.time, id: last.event.id })
              : null;
          return {
            value: { events, nextCursor: nextBoundary ? attemptId : null },
            ...(nextBoundary ? { nextBoundary } : {}),
            fields: Object.keys(events[0] ?? {}),
            recordIds: events.map((event) => event.id),
          };
        },
      );
    },
  };
}
