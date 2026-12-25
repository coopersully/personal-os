import { type Database, trackerDefinitions, trackerSessions } from "@personal-os/database";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { durationSessionObservation } from "./duration-session.js";
import { applyStoredObservation, type Transaction } from "./observation-store.js";
import type { ObservationRecord } from "./observations.js";

/**
 * C4 timing for duration habits. Every transition uses the server clock and a revision, so a
 * session survives sleep, restart and a second device. Stopping never logs: only an explicit
 * confirmation writes one observation, through the D2 store, in the same transaction.
 */
type SessionRow = typeof trackerSessions.$inferSelect;

export class TrackerSessionError extends Error {
  constructor(
    readonly code: "not_found" | "conflict" | "invalid_request",
    message: string,
  ) {
    super(message);
  }
}

const conflict = (message: string) => new TrackerSessionError("conflict", message);
const unavailable = () => new TrackerSessionError("not_found", "Session unavailable.");

export type TrackerSession = {
  id: string;
  trackerId: string;
  status: SessionRow["status"];
  outcome: SessionRow["outcome"];
  revision: number;
  startedAt: string;
  pausedAt: string | null;
  stoppedAt: string | null;
  timeZone: string;
  /** Active time so far, excluding pauses; fixed once stopped. */
  activeMs: number;
  confirmationRevision: number;
  observationId: string | null;
};

function activeMs(row: SessionRow, now: Date) {
  const end = row.stoppedAt ?? row.pausedAt ?? now;
  return Math.max(0, end.getTime() - row.startedAt.getTime() - row.pausedMs);
}

export function presentSession(row: SessionRow, now: Date): TrackerSession {
  return {
    id: row.id,
    trackerId: row.trackerId,
    status: row.status,
    outcome: row.outcome,
    revision: row.revision,
    startedAt: row.startedAt.toISOString(),
    pausedAt: row.pausedAt?.toISOString() ?? null,
    stoppedAt: row.stoppedAt?.toISOString() ?? null,
    timeZone: row.timeZone,
    activeMs: activeMs(row, now),
    confirmationRevision: row.confirmationRevision,
    observationId: row.observationId,
  };
}

async function lockSession(tx: Transaction, ownerId: string, id: string) {
  const [row] = await tx
    .select()
    .from(trackerSessions)
    .where(and(eq(trackerSessions.userId, ownerId), eq(trackerSessions.id, id)))
    .for("update");
  return row;
}

async function tracker(tx: Transaction, ownerId: string, trackerId: string) {
  const [row] = await tx
    .select()
    .from(trackerDefinitions)
    .where(and(eq(trackerDefinitions.userId, ownerId), eq(trackerDefinitions.id, trackerId)));
  return row;
}

/** Starts a session. A retried start with the same ID returns the stored session. */
export async function startTrackerSession(
  db: Database,
  ownerId: string,
  input: { id: string; trackerId: string; timeZone: string },
  now: Date,
) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: input.timeZone });
  } catch {
    throw new TrackerSessionError("invalid_request", "Invalid time zone.");
  }
  return db.transaction(async (tx) => {
    const existing = await lockSession(tx, ownerId, input.id);
    if (existing) {
      if (existing.trackerId !== input.trackerId) throw conflict("Session ID already used.");
      return existing;
    }
    const definition = await tracker(tx, ownerId, input.trackerId);
    if (!definition || definition.archivedAt) throw unavailable();
    if (definition.kind !== "duration" || definition.unit !== "minutes")
      throw new TrackerSessionError(
        "invalid_request",
        "Only a duration tracker in minutes can be timed.",
      );
    const [open] = await tx
      .select({ id: trackerSessions.id })
      .from(trackerSessions)
      .where(
        and(
          eq(trackerSessions.userId, ownerId),
          eq(trackerSessions.trackerId, input.trackerId),
          inArray(trackerSessions.status, ["running", "paused"]),
        ),
      );
    if (open) throw conflict("A session is already running for this tracker.");
    const [row] = await tx
      .insert(trackerSessions)
      .values({
        userId: ownerId,
        id: input.id,
        trackerId: input.trackerId,
        status: "running",
        startedAt: now,
        timeZone: input.timeZone,
      })
      .onConflictDoNothing()
      .returning();
    // A concurrent start on another device won the unique open-session index.
    if (!row) throw conflict("A session is already running for this tracker.");
    return row;
  });
}

const targets = { pause: "paused", resume: "running", stop: "stopped" } as const;

/** Pause, resume or stop. Repeating a transition that already happened is a no-op. */
export async function transitionTrackerSession(
  db: Database,
  ownerId: string,
  id: string,
  action: keyof typeof targets,
  expectedRevision: number,
  now: Date,
) {
  return db.transaction(async (tx) => {
    const row = await lockSession(tx, ownerId, id);
    if (!row) throw unavailable();
    if (row.status === targets[action]) return row;
    if (row.status === "stopped") throw conflict("Session already stopped.");
    if (action === "pause" && row.status !== "running") throw conflict("Session isn't running.");
    if (action === "resume" && row.status !== "paused") throw conflict("Session isn't paused.");
    if (row.revision !== expectedRevision) throw conflict("Session revision conflict.");
    // A pause ends at resume or stop; its length never counts as active time.
    const pausedMs = row.pausedMs + (row.pausedAt ? now.getTime() - row.pausedAt.getTime() : 0);
    const [updated] = await tx
      .update(trackerSessions)
      .set({
        status: targets[action],
        revision: row.revision + 1,
        pausedAt: action === "pause" ? now : null,
        pausedMs: Math.max(0, pausedMs),
        ...(action === "stop" ? { stoppedAt: now } : {}),
        updatedAt: now,
      })
      .where(and(eq(trackerSessions.userId, ownerId), eq(trackerSessions.id, id)))
      .returning();
    if (!updated) throw unavailable();
    return updated;
  });
}

/** Discarding a stopped, unconfirmed session leaves nothing logged. */
export async function discardTrackerSession(db: Database, ownerId: string, id: string, now: Date) {
  return db.transaction(async (tx) => {
    const row = await lockSession(tx, ownerId, id);
    if (!row) throw unavailable();
    if (row.status !== "stopped") throw conflict("Stop the session first.");
    if (row.outcome === "discarded") return row;
    if (row.outcome === "confirmed") throw conflict("Session already logged.");
    const [updated] = await tx
      .update(trackerSessions)
      .set({ outcome: "discarded", updatedAt: now })
      .where(and(eq(trackerSessions.userId, ownerId), eq(trackerSessions.id, id)))
      .returning();
    if (!updated) throw unavailable();
    return updated;
  });
}

/**
 * Confirms a stopped session as one observation. Confirmation revision 1 logs the measured or
 * corrected minutes; each later correction uses the next revision and the observation revision
 * the person saw. A retry of the current revision is a no-op in the store.
 */
export async function confirmTrackerSession(
  db: Database,
  ownerId: string,
  id: string,
  input: {
    confirmationRevision: number;
    correctedMinutes?: number | undefined;
    expectedObservationRevision?: number | undefined;
    linkedObservationId?: string | undefined;
  },
  now: Date,
  /** Who confirmed it, when that is not the owner. */
  actorId = ownerId,
): Promise<{ session: SessionRow; observation: ObservationRecord | null }> {
  return db.transaction(async (tx) => {
    const row = await lockSession(tx, ownerId, id);
    if (!row) throw unavailable();
    if (row.status !== "stopped" || !row.stoppedAt) throw conflict("Stop the session first.");
    if (row.outcome === "discarded") throw conflict("Session was discarded.");
    if (
      input.confirmationRevision !== row.confirmationRevision &&
      input.confirmationRevision !== row.confirmationRevision + 1
    )
      throw conflict("Confirmation revision conflict.");
    const definition = await tracker(tx, ownerId, row.trackerId);
    if (!definition) throw unavailable();
    let command: ReturnType<typeof durationSessionObservation>;
    try {
      command = durationSessionObservation({
        session: {
          ownerId,
          sessionId: row.id,
          revision: row.revision,
          status: "stopped",
          activeDurationMs: activeMs(row, now),
          startedAt: row.startedAt.toISOString(),
          stoppedAt: row.stoppedAt.toISOString(),
          timeZone: row.timeZone,
        },
        definition: {
          id: definition.id,
          kind: definition.kind,
          unit: definition.unit,
          sensitive: definition.sensitive,
          historicalSensitive: definition.historicalSensitive,
        },
        actorId,
        confirmation: {
          action: "confirm",
          revision: input.confirmationRevision,
          recordedAt: now.toISOString(),
          ...(input.correctedMinutes === undefined
            ? {}
            : { correctedMinutes: input.correctedMinutes }),
          ...(input.linkedObservationId ? { linkedObservationId: input.linkedObservationId } : {}),
          ...(input.expectedObservationRevision === undefined
            ? {}
            : { expectedObservationRevision: input.expectedObservationRevision }),
        },
      });
    } catch (error) {
      throw new TrackerSessionError(
        "invalid_request",
        error instanceof Error ? error.message : "Invalid confirmation.",
      );
    }
    const observation = await applyStoredObservation(tx, command, {
      ownerId,
      actorId,
      writableTrackerIds: [definition.id],
      sensitiveTrackerIds: [definition.id],
    });
    const [updated] = await tx
      .update(trackerSessions)
      .set({
        outcome: "confirmed",
        confirmationRevision: Math.max(row.confirmationRevision, input.confirmationRevision),
        observationId: observation?.id ?? row.observationId,
        updatedAt: now,
      })
      .where(and(eq(trackerSessions.userId, ownerId), eq(trackerSessions.id, id)))
      .returning();
    if (!updated) throw unavailable();
    return { session: updated, observation };
  });
}

export async function readTrackerSession(db: Database, ownerId: string, id: string) {
  const [row] = await db
    .select()
    .from(trackerSessions)
    .where(and(eq(trackerSessions.userId, ownerId), eq(trackerSessions.id, id)));
  return row;
}

/** Lists open sessions and stopped ones still awaiting a decision, for the given trackers. */
export async function listTrackerSessions(
  db: Database,
  ownerId: string,
  trackerIds: readonly string[],
) {
  if (!trackerIds.length) return [];
  return db
    .select()
    .from(trackerSessions)
    .where(
      and(
        eq(trackerSessions.userId, ownerId),
        inArray(trackerSessions.trackerId, [...trackerIds]),
        or(
          inArray(trackerSessions.status, ["running", "paused"]),
          and(eq(trackerSessions.status, "stopped"), isNull(trackerSessions.outcome)),
        ),
      ),
    )
    .orderBy(asc(trackerSessions.startedAt));
}
