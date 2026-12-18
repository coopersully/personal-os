import type { ObservationCommand, ObservationDefinition } from "./observations.js";

/** C4 owns timing, persistence and stop concurrency. Pauses are already excluded. */
export type StoppedDurationSession = {
  ownerId: string;
  sessionId: string;
  revision: number;
  status: "stopped";
  activeDurationMs: number;
  startedAt: string;
  stoppedAt: string;
  timeZone: string;
};

type Confirmation =
  | { action: "preview" | "discard" }
  | {
      action: "confirm";
      /** Persisted confirmation revision; retries reuse this number. */
      revision: number;
      recordedAt: string;
      correctedMinutes?: number;
      linkedObservationId?: string;
      expectedObservationRevision?: number;
    };

/** Bridge only. Caller verifies C4's current session revision and locks the owner
 * while applying/persisting the D2 command. This function never starts/stops a timer.
 * A correction changes the confirmation revision, never the measured session.
 */
export function durationSessionObservation(input: {
  session: StoppedDurationSession;
  definition: ObservationDefinition;
  actorId: string;
  confirmation: Confirmation;
}): ObservationCommand {
  const { session, definition, confirmation } = input;
  if (!session.ownerId || !session.sessionId || !input.actorId)
    throw new Error("Missing session identity");
  if (
    session.status !== "stopped" ||
    !Number.isSafeInteger(session.revision) ||
    session.revision < 1
  )
    throw new Error("Stopped session revision required");
  const started = Date.parse(session.startedAt);
  const stopped = Date.parse(session.stoppedAt);
  if (!Number.isFinite(started) || !Number.isFinite(stopped) || stopped < started)
    throw new Error("Invalid session times");
  if (
    !Number.isSafeInteger(session.activeDurationMs) ||
    session.activeDurationMs < 0 ||
    session.activeDurationMs > stopped - started
  )
    throw new Error("Invalid active duration");
  new Intl.DateTimeFormat("en", { timeZone: session.timeZone });
  if (definition.kind !== "duration" || definition.unit !== "minutes")
    throw new Error("Duration tracker in minutes required");
  if (confirmation.action !== "confirm") return { kind: "draft", ownerId: session.ownerId };
  if (!Number.isSafeInteger(confirmation.revision) || confirmation.revision < 1)
    throw new Error("Invalid confirmation revision");
  if (
    !Number.isFinite(Date.parse(confirmation.recordedAt)) ||
    Date.parse(confirmation.recordedAt) < stopped
  )
    throw new Error("Invalid confirmation time");
  const minutes = confirmation.correctedMinutes ?? session.activeDurationMs / 60_000;
  if (!Number.isFinite(minutes) || minutes < 0) throw new Error("Invalid confirmed duration");
  // Even a reconfirmation without an edited value can overwrite a later correction
  // with the original measurement. Every subsequent confirmation must bind to the
  // current observation revision, which D2 checks atomically before applying it.
  if (confirmation.revision > 1 && confirmation.expectedObservationRevision === undefined)
    throw new Error("Confirmation requires expected observation revision");
  return {
    kind: "record",
    ownerId: session.ownerId,
    actorId: input.actorId,
    definition,
    source: { kind: "timer", id: session.sessionId },
    sourceRevision: confirmation.revision,
    requestId: JSON.stringify([session.sessionId, session.revision, confirmation.revision]),
    value: minutes,
    observedAt: session.stoppedAt,
    recordedAt: confirmation.recordedAt,
    timeZone: session.timeZone,
    ...(confirmation.linkedObservationId
      ? { linkedObservationId: confirmation.linkedObservationId }
      : {}),
    ...(confirmation.expectedObservationRevision !== undefined
      ? { expectedRevision: confirmation.expectedObservationRevision }
      : {}),
  };
}
