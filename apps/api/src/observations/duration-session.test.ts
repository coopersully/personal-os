import { describe, expect, it } from "vitest";
import { durationSessionObservation, type StoppedDurationSession } from "./duration-session.js";
import {
  applyObservation,
  chartObservation,
  type ObservationState,
  readObservationHistory,
} from "./observations.js";

const session: StoppedDurationSession = {
  ownerId: "owner",
  sessionId: "session",
  revision: 3,
  status: "stopped",
  activeDurationMs: 18 * 60_000,
  startedAt: "2026-12-18T10:00:00Z",
  stoppedAt: "2026-12-18T10:20:00Z",
  timeZone: "America/New_York",
};
const definition = {
  id: "walk",
  kind: "duration" as const,
  unit: "minutes",
  sensitive: false,
  historicalSensitive: false,
};
const context = {
  ownerId: "owner",
  actorId: "owner",
  writableTrackerIds: ["walk"],
  sensitiveTrackerIds: [],
  trackerDefinitions: [definition],
};
const input = { session, definition, actorId: "owner" };
const confirmation = {
  action: "confirm" as const,
  revision: 1,
  recordedAt: "2026-12-18T10:21:00Z",
};
const read = { ...context, trackerIds: ["walk"], readableTrackerIds: ["walk"] };

describe("stopped duration confirmation bridge", () => {
  it("keeps preview and discard unlogged and excludes pauses from confirmed duration", () => {
    let state: ObservationState = { records: [] };
    for (const action of ["preview", "discard"] as const) {
      state = applyObservation(
        state,
        durationSessionObservation({ ...input, confirmation: { action } }),
        context,
      );
    }
    expect(state.records).toEqual([]);
    const command = durationSessionObservation({ ...input, confirmation });
    state = applyObservation(state, command, context);
    expect(readObservationHistory(state, read).total).toBe(18);
    expect(state.records[0]?.history[0]).toMatchObject({
      observedAt: session.stoppedAt,
      timeZone: session.timeZone,
    });
    // Serialized owner transaction: two devices stopping the same session produce one result.
    state = applyObservation(
      state,
      durationSessionObservation({ ...input, confirmation }),
      context,
    );
    expect(state.records).toHaveLength(1);
    expect(state.records[0]?.history).toHaveLength(1);
  });

  it("corrects 18 to 15 explicitly, links the chart entry and preserves erasure", () => {
    const chart = chartObservation({
      ownerId: "owner",
      actorId: "owner",
      occurrenceId: "morning",
      stepId: "walk",
      sourceRevision: 1,
      definition,
      timeZone: session.timeZone,
      response: {
        id: "chart",
        requestId: "chart",
        stepId: "walk",
        value: "18",
        submitted: true,
        observedAt: session.stoppedAt,
        recordedAt: confirmation.recordedAt,
      },
    });
    let state = applyObservation({ records: [] }, chart, context);
    const id = state.records[0]?.id ?? "missing";
    const corrected = durationSessionObservation({
      ...input,
      confirmation: {
        ...confirmation,
        correctedMinutes: 15,
        linkedObservationId: id,
        expectedObservationRevision: 1,
      },
    });
    state = applyObservation(state, corrected, context);
    expect(state.records).toHaveLength(1);
    expect(state.records[0]?.sources).toHaveLength(2);
    expect(readObservationHistory(state, read).total).toBe(15);
    expect(state.records[0]?.history.map((row) => row.value)).toEqual([18, 15]);
    state = applyObservation(
      state,
      { kind: "erase", id, requestId: "erase", expectedRevision: 2 },
      context,
    );
    state = applyObservation(state, corrected, context);
    expect(state.records[0]?.erased).toBe(true);
    expect(state.records[0]?.history).toEqual([]);
    expect(readObservationHistory(state, read).total).toBe(0);
  });

  it("rejects denied access, stale correction and changed retry", () => {
    const command = durationSessionObservation({ ...input, confirmation });
    expect(() =>
      applyObservation({ records: [] }, command, { ...context, writableTrackerIds: [] }),
    ).toThrow("denied");
    expect(() =>
      applyObservation({ records: [] }, command, { ...context, ownerId: "other" }),
    ).toThrow("owner");
    const state = applyObservation({ records: [] }, command, context);
    expect(() =>
      applyObservation(
        state,
        durationSessionObservation({
          ...input,
          confirmation: {
            ...confirmation,
            correctedMinutes: 15,
          },
        }),
        context,
      ),
    ).toThrow("retry");
    const corrected = durationSessionObservation({
      ...input,
      confirmation: {
        ...confirmation,
        revision: 2,
        correctedMinutes: 15,
        expectedObservationRevision: 1,
      },
    });
    const next = applyObservation(state, corrected, context);
    expect(readObservationHistory(next, read).total).toBe(15);
    // A later stop/reconfirmation must not silently restore the original 18.
    expect(() =>
      durationSessionObservation({
        ...input,
        confirmation: { ...confirmation, revision: 3 },
      }),
    ).toThrow("expected observation revision");
    expect(() =>
      applyObservation(
        next,
        durationSessionObservation({
          ...input,
          confirmation: { ...confirmation, revision: 3, expectedObservationRevision: 1 },
        }),
        context,
      ),
    ).toThrow("conflict");
    expect(readObservationHistory(next, read).total).toBe(15);
    expect(next.records[0]?.history.map((row) => row.value)).toEqual([18, 15]);
    expect(() =>
      applyObservation(
        next,
        durationSessionObservation({
          ...input,
          confirmation: {
            ...confirmation,
            revision: 3,
            correctedMinutes: 14,
            expectedObservationRevision: 1,
          },
        }),
        context,
      ),
    ).toThrow("conflict");
    expect(readObservationHistory(next, { ...read, readableTrackerIds: [] }).total).toBeNull();
  });

  it("rejects invalid measurements and mismatched units", () => {
    for (const activeDurationMs of [-1, Infinity, 21 * 60_000]) {
      expect(() =>
        durationSessionObservation({
          ...input,
          session: { ...session, activeDurationMs },
          confirmation,
        }),
      ).toThrow("duration");
    }
    expect(() =>
      durationSessionObservation({
        ...input,
        definition: { ...definition, unit: "hours" },
        confirmation,
      }),
    ).toThrow("minutes");
    expect(() =>
      durationSessionObservation({
        ...input,
        confirmation: { ...confirmation, correctedMinutes: -1 },
      }),
    ).toThrow("duration");
    expect(() =>
      durationSessionObservation({
        ...input,
        confirmation: { ...confirmation, revision: 2, correctedMinutes: 15 },
      }),
    ).toThrow("expected");
  });
});
