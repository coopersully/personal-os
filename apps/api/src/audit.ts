import { auditEvents, type Database } from "@personal-os/database";
import { type ActorType, idSchema, routineActivityPattern } from "@personal-os/domain";
import { and, desc, eq, getTableColumns, sql } from "drizzle-orm";
import { decodeExactCursor, encodeExactCursor, exactCreatedAtKey } from "./pagination.js";
import {
  type ActivityAccess,
  activityWindow,
  readActivity,
  recordDisclosure,
} from "./scoped-read.js";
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
      typeof manifest.membership !== "string" ||
      typeof manifest.cutoff !== "string"
    )
      return null;
    return {
      intentId: receipt.intentId,
      scopeRevision: manifest.scopeRevision,
      cutoff: manifest.cutoff,
      membership: manifest.membership,
      boundary: decodeExactCursor(manifest.nextBoundary),
    };
  }

  return {
    async recordScopeDenial(principal: Principal, volume: boolean) {
      await recordDisclosure(db, principal, {
        operation: volume ? "activity.volume" : operation,
        outcome: "denied",
        cutoff: now(),
        scopeRevision: "denied",
        recordIds: [],
        fields: [],
      });
    },
    async list(principal: Principal, limit: number) {
      return (await this.listPage(principal, { limit })).events;
    },
    async listPage(
      principal: Principal,
      query: {
        actor?: "agent" | "user" | undefined;
        changes?: "true" | undefined;
        cursor?: string | undefined;
        limit: number;
      },
    ) {
      const previous = query.cursor ? await resume(principal, query.cursor) : null;
      const cutoff = previous?.cutoff ?? (await activityWindow(db, 0, activityCutoff)).until;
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
        async (tx, eligible, attemptId) => {
          // `eligible` stays one operand, whatever it is made of.
          const predicate = sql.join(
            [
              sql`(${eligible})`,
              ...(query.changes ? [sql`${auditEvents.action} !~ ${routineActivityPattern}`] : []),
              ...(query.actor === "user" ? [sql`${auditEvents.actorType} = 'user'`] : []),
              ...(query.actor === "agent" ? [sql`${auditEvents.actorType} <> 'user'`] : []),
            ],
            sql` AND `,
          );
          // A writer can commit an earlier timestamp after page one. Compare the
          // entire eligible population in the SAME statement as the selected page.
          // Only a fixed-size digest survives. Late commits invalidate the cursor.
          const membership = sql<string>`(select count(*)::text || ':' ||
            bit_xor(hashtextextended(${auditEvents.id}::text, 0))::text || ':' ||
            bit_xor(hashtextextended(${auditEvents.id}::text || extract(epoch from ${auditEvents.createdAt})::text, 1))::text
            from ${auditEvents} where ${predicate})`;
          // Snapshots can embed other accounts. Until a domain supplies an
          // authorized projection, scoped reads never load either JSON payload.
          const columns = getTableColumns(auditEvents);
          const records = await tx
            .select({
              event: {
                ...columns,
                // Historic request IDs can contain arbitrary caller-controlled text.
                requestId: activityAccess ? columns.id : columns.requestId,
                before: activityAccess ? sql<null>`null` : columns.before,
                after: activityAccess ? sql<null>`null` : columns.after,
              },
              time: exactCreatedAtKey(auditEvents.createdAt),
              membership,
            })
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
          const population = records[0]?.membership;
          if (previous && previous.membership !== population) return null;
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
            ...(nextBoundary && population ? { nextBoundary, membership: population } : {}),
            fields: Object.keys(events[0] ?? {}),
            recordIds: events.map((event) => event.id),
          };
        },
      );
    },
  };
}
