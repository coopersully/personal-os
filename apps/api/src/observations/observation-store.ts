import { type Database, observationRecords, trackerDefinitions } from "@personal-os/database";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  applyObservation,
  type ObservationCommand,
  type ObservationDefinition,
  type ObservationRecord,
  readObservationHistory,
} from "./observations.js";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type TrackerKind = ObservationDefinition["kind"];

/** Grants come from the verified I1 boundary; the store supplies only authoritative definitions. */
export type ObservationGrants = {
  ownerId: string;
  actorId: string;
  writableTrackerIds: readonly string[];
  sensitiveTrackerIds: readonly string[];
};

export class ObservationStoreError extends Error {}

function definition(row: typeof trackerDefinitions.$inferSelect): ObservationDefinition {
  return {
    id: row.id,
    kind: row.kind,
    unit: row.unit,
    sensitive: row.sensitive,
    historicalSensitive: row.historicalSensitive,
  };
}

/** Serializes every observation write for one owner, across API processes and devices. */
async function lockOwner(tx: Transaction, ownerId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`observations:${ownerId}`}, 0))`,
  );
}

async function loadDefinitions(tx: Transaction, ownerId: string) {
  // Archived trackers stay authoritative for history and erasure; they are not offered for new logs.
  const rows = await tx
    .select()
    .from(trackerDefinitions)
    .where(eq(trackerDefinitions.userId, ownerId));
  return rows.map(definition);
}

async function loadRecords(tx: Transaction, ownerId: string, trackerIds?: readonly string[]) {
  if (trackerIds && !trackerIds.length) return [];
  const rows = await tx
    .select({ record: observationRecords.record })
    .from(observationRecords)
    .where(
      and(
        eq(observationRecords.userId, ownerId),
        trackerIds ? inArray(observationRecords.trackerId, [...trackerIds]) : undefined,
      ),
    );
  return rows.map((row) => row.record as unknown as ObservationRecord);
}

export async function createTrackerDefinition(
  db: Database | Transaction,
  ownerId: string,
  input: {
    name: string;
    kind: TrackerKind;
    unit?: string | null | undefined;
    sensitive?: boolean | undefined;
  },
): Promise<ObservationDefinition> {
  const unit = input.unit?.trim() || null;
  if ((input.kind === "quantity" || input.kind === "duration") && !unit)
    throw new ObservationStoreError("A quantity or duration tracker needs a unit.");
  if ((input.kind === "yes_no" || input.kind === "text") && unit)
    throw new ObservationStoreError("Yes/no and text trackers have no unit.");
  const sensitive = input.sensitive ?? false;
  const [row] = await db
    .insert(trackerDefinitions)
    .values({
      userId: ownerId,
      name: input.name.trim(),
      kind: input.kind,
      unit,
      sensitive,
      historicalSensitive: sensitive,
    })
    .returning();
  if (!row) throw new ObservationStoreError("Tracker was not created.");
  return definition(row);
}

export type TrackerSummary = ObservationDefinition & {
  name: string;
  revision: number;
  archived: boolean;
};

/** Lists an owner's trackers. Callers without a sensitive grant never see sensitive trackers. */
export async function listTrackerDefinitions(
  db: Database,
  ownerId: string,
  options: { includeSensitive: boolean },
): Promise<TrackerSummary[]> {
  const rows = await db
    .select()
    .from(trackerDefinitions)
    .where(eq(trackerDefinitions.userId, ownerId))
    .orderBy(asc(trackerDefinitions.createdAt), asc(trackerDefinitions.id));
  return rows
    .filter((row) => options.includeSensitive || !(row.sensitive || row.historicalSensitive))
    .map((row) => ({
      ...definition(row),
      name: row.name,
      revision: row.revision,
      archived: row.archivedAt !== null,
    }));
}

/** Archive hides a tracker from new logging; history, erasure and reads still use its definition. */
export async function archiveTrackerDefinition(db: Database, ownerId: string, trackerId: string) {
  const [row] = await db
    .update(trackerDefinitions)
    .set({
      archivedAt: new Date(),
      revision: sql`${trackerDefinitions.revision} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(trackerDefinitions.userId, ownerId),
        eq(trackerDefinitions.id, trackerId),
        isNull(trackerDefinitions.archivedAt),
      ),
    )
    .returning({ id: trackerDefinitions.id });
  return Boolean(row);
}

/**
 * Loads the owner's observations under an owner lock, applies one command and persists only
 * changed records with an expected-revision guard. Retries return the stored record unchanged.
 */
export async function applyStoredObservation(
  /** A caller's transaction nests as a savepoint, so the log commits or rolls back with it. */
  db: Database | Transaction,
  command: ObservationCommand,
  grants: ObservationGrants,
): Promise<ObservationRecord | null> {
  return db.transaction(async (tx) => {
    await lockOwner(tx, grants.ownerId);
    const definitions = await loadDefinitions(tx, grants.ownerId);
    if (command.kind === "record") {
      const [row] = await tx
        .select({ archivedAt: trackerDefinitions.archivedAt })
        .from(trackerDefinitions)
        .where(
          and(
            eq(trackerDefinitions.userId, grants.ownerId),
            eq(trackerDefinitions.id, command.definition.id),
          ),
        );
      if (!row || row.archivedAt) throw new Error("Tracker write denied");
    }
    const records = await loadRecords(tx, grants.ownerId);
    const before = new Map(records.map((record) => [record.id, record]));
    const next = applyObservation({ records }, command, {
      ...grants,
      trackerDefinitions: definitions,
    });
    const now = new Date();
    for (const record of next.records) {
      const prior = before.get(record.id);
      if (prior === record) continue;
      if (prior) {
        const [updated] = await tx
          .update(observationRecords)
          .set({
            revision: record.revision,
            erased: record.erased,
            record: record as unknown as Record<string, unknown>,
            updatedAt: now,
          })
          .where(
            and(
              eq(observationRecords.userId, grants.ownerId),
              eq(observationRecords.id, record.id),
              eq(observationRecords.revision, prior.revision),
            ),
          )
          .returning({ id: observationRecords.id });
        if (!updated) throw new Error("Observation revision conflict");
      } else {
        await tx.insert(observationRecords).values({
          userId: grants.ownerId,
          id: record.id,
          trackerId: record.definition.id,
          revision: record.revision,
          erased: record.erased,
          record: record as unknown as Record<string, unknown>,
        });
      }
    }
    if (command.kind === "draft") return null;
    const id =
      command.kind !== "record"
        ? command.id
        : next.records.find(
            (record) =>
              record.ownerId === grants.ownerId &&
              record.sources.some(
                (source) => source.kind === command.source.kind && source.id === command.source.id,
              ),
          )?.id;
    return next.records.find((record) => record.id === id) ?? null;
  });
}

/** Loads only requested trackers; permission filtering happens before search and totals. */
export async function readStoredObservationHistory(
  db: Database,
  context: Omit<Parameters<typeof readObservationHistory>[1], "trackerDefinitions">,
) {
  return db.transaction(
    async (tx) => {
      const definitions = await loadDefinitions(tx, context.ownerId);
      const allowed = context.trackerIds.filter((id) => context.readableTrackerIds.includes(id));
      const records = await loadRecords(tx, context.ownerId, allowed);
      return readObservationHistory({ records }, { ...context, trackerDefinitions: definitions });
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/**
 * Permanently removes chart observations logged from the given ritual occurrences. Deleting a
 * ritual deletes its answers everywhere, and removing the rows (not tombstoning them) lets a
 * recreated occurrence with the same ID log afresh.
 */
export async function deleteChartObservations(
  tx: Transaction,
  ownerId: string,
  occurrenceIds: readonly string[],
) {
  if (!occurrenceIds.length) return 0;
  await lockOwner(tx, ownerId);
  const occurrences = new Set(occurrenceIds);
  const records = await loadRecords(tx, ownerId);
  const ids = records
    .filter((record) =>
      record.sources.some((source) => {
        if (source.kind !== "chart") return false;
        const [occurrenceId] = JSON.parse(source.id) as [string, string];
        return occurrences.has(occurrenceId);
      }),
    )
    .map((record) => record.id);
  if (!ids.length) return 0;
  await tx
    .delete(observationRecords)
    .where(and(eq(observationRecords.userId, ownerId), inArray(observationRecords.id, ids)));
  return ids.length;
}

/** The owner's records for the given trackers, as the habit-week adapter takes them. */
export async function readStoredObservationState(
  db: Database | Transaction,
  ownerId: string,
  trackerIds: readonly string[],
) {
  const definitions = await loadDefinitions(db as Transaction, ownerId);
  return {
    definitions,
    state: { records: await loadRecords(db as Transaction, ownerId, trackerIds) },
  };
}
