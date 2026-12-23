import { describe, expect, it } from "vitest";
import {
  applyObservation,
  chartObservation,
  type ObservationCommand,
  type ObservationState,
  readObservationHistory,
} from "./observations.js";

const context = {
  trackerDefinitions: [
    {
      id: "walk",
      kind: "duration" as const,
      unit: "minutes",
      sensitive: false,
      historicalSensitive: false,
    },
  ],
  ownerId: "owner",
  actorId: "owner",
  writableTrackerIds: ["walk"],
  sensitiveTrackerIds: [],
};
const definition = {
  id: "walk",
  kind: "duration" as const,
  unit: "minutes",
  sensitive: false,
  historicalSensitive: false,
};
const base = {
  ownerId: "owner",
  occurrenceId: "morning",
  stepId: "walk",
  timeZone: "America/New_York",
  actorId: "owner",
  definition,
};
function chart(
  value: string | boolean,
  submitted: boolean,
  sourceRevision: number,
  requestId = `r${sourceRevision}`,
) {
  return chartObservation({
    ...base,
    sourceRevision,
    response: {
      id: requestId,
      requestId,
      stepId: "walk",
      value,
      submitted,
      observedAt: "2026-12-18T10:00:00Z",
      recordedAt: "2026-12-18T10:01:00Z",
    },
  });
}
const read = {
  ownerId: "owner",
  trackerIds: ["walk"],
  readableTrackerIds: ["walk"],
  sensitiveTrackerIds: [],
  trackerDefinitions: [definition],
};
const total = (state: ObservationState) => readObservationHistory(state, read).total;

describe("revisioned observations", () => {
  it("replays draft, confirmation, offline correction, retry, erasure and import rerun", () => {
    let state: ObservationState = { records: [] };
    const totals = [];
    for (const command of [
      chart("18", false, 1),
      chart("18", true, 2),
      chart("15", true, 3),
      chart("15", true, 3),
    ]) {
      state = applyObservation(state, command, context);
      totals.push(total(state));
    }
    const id = state.records[0]?.id ?? "missing";
    state = applyObservation(
      state,
      { kind: "erase", id, requestId: "erase", expectedRevision: 2 },
      context,
    );
    totals.push(total(state));
    state = applyObservation(state, chart("18", true, 4), context);
    totals.push(total(state));
    expect(totals).toEqual([0, 18, 15, 15, 0, 0]);
    expect(JSON.stringify(state)).not.toContain('"value"');
  });

  it("preserves confirmed No separately from unanswered and observed zero", () => {
    const yesNo = {
      explicitYesNo: true as const,
      ...base,
      definition: { ...definition, kind: "yes_no" as const, unit: null },
    };
    const response = {
      id: "no",
      requestId: "no",
      stepId: "walk",
      value: false,
      submitted: true,
      observedAt: "2026-12-18T10:00:00Z",
      recordedAt: "2026-12-18T10:01:00Z",
    };
    const command = chartObservation({ ...yesNo, sourceRevision: 1, response });
    const state = applyObservation({ records: [] }, command, {
      ...context,
      trackerDefinitions: [yesNo.definition],
    });
    expect(
      readObservationHistory(state, { ...read, trackerDefinitions: [yesNo.definition] }).entries[0]
        ?.value,
    ).toBe(false);
    expect(
      chartObservation({ ...yesNo, sourceRevision: 2, response: { ...response, submitted: false } })
        .kind,
    ).toBe("draft");
    expect(total(applyObservation({ records: [] }, chart("0", true, 1), context))).toBe(0);
  });

  it("rejects stale revisions, altered retries, owner mismatch and invalid units", () => {
    const state = applyObservation({ records: [] }, chart("18", true, 2), context);
    expect(() => applyObservation(state, chart("15", true, 1), context)).toThrow("stale");
    expect(() => applyObservation(state, chart("15", true, 2), context)).toThrow("retry");
    expect(() =>
      applyObservation(state, chart("18", true, 3), { ...context, ownerId: "other" }),
    ).toThrow("owner");
    expect(() =>
      applyObservation(
        state,
        {
          ...chart("18", true, 3),
          definition: { ...definition, unit: "hours" },
        } as ObservationCommand,
        context,
      ),
    ).toThrow("definition");
    expect(() => chart("not minutes", true, 1)).toThrow("number");
  });

  it("links timer and direct entries explicitly to the chart observation", () => {
    let state = applyObservation({ records: [] }, chart("18", true, 1), context);
    const chartCommand = chart("15", true, 2);
    if (chartCommand.kind !== "record") throw new Error("fixture");
    state = applyObservation(
      state,
      {
        ...chartCommand,
        source: { kind: "timer", id: "session" },
        sourceRevision: 1,
        requestId: "timer",
        linkedObservationId: state.records[0]?.id ?? "missing",
        expectedRevision: 1,
      },
      context,
    );
    expect(state.records).toHaveLength(1);
    expect(total(state)).toBe(15);
    expect(state.records[0]?.sources).toHaveLength(2);
  });

  it("filters permissions before searching, history and totals, including sensitive trackers", () => {
    const state = applyObservation({ records: [] }, chart("18", true, 1), context);
    expect(
      readObservationHistory(state, { ...read, readableTrackerIds: [], search: "18" }),
    ).toEqual({ entries: [], total: null, coverage: "restricted" });
    const sensitive = applyObservation(
      { records: [] },
      {
        ...chart("18", true, 1),
        definition: { ...definition, sensitive: true },
      } as ObservationCommand,
      { ...context, trackerDefinitions: [{ ...definition, sensitive: true }] },
    );
    expect(
      readObservationHistory(sensitive, {
        ...read,
        trackerDefinitions: [{ ...definition, sensitive: true }],
        search: "18",
      }).entries,
    ).toEqual([]);
    expect(
      readObservationHistory(sensitive, {
        ...read,
        trackerDefinitions: [{ ...definition, sensitive: true }],
        sensitiveTrackerIds: ["walk"],
      }).entries,
    ).toHaveLength(1);
    expect(readObservationHistory(state, { ...read, ownerId: "other" }).entries).toEqual([]);
  });
  it("requires a sensitive grant for agent writes and erasure", () => {
    const command = {
      ...chart("18", true, 1),
      definition: { ...definition, sensitive: true },
    } as ObservationCommand;
    const state = applyObservation({ records: [] }, command, {
      ...context,
      trackerDefinitions: [{ ...definition, sensitive: true }],
    });
    const agent = {
      ...context,
      actorId: "agent",
      trackerDefinitions: [{ ...definition, sensitive: true }],
    };
    expect(() =>
      applyObservation(
        state,
        {
          kind: "erase",
          id: state.records[0]?.id ?? "missing",
          requestId: "erase",
          expectedRevision: 1,
        },
        agent,
      ),
    ).toThrow("Sensitive");
    expect(() =>
      applyObservation(
        { records: [] },
        { ...command, actorId: "agent" } as ObservationCommand,
        agent,
      ),
    ).toThrow("Sensitive");
    expect(readObservationHistory(state, { ...read, readableTrackerIds: [] }).total).toBeNull();
  });

  it("does not merge separate direct records, and requires a fresh explicit link", () => {
    const command = chart("18", true, 1);
    if (command.kind !== "record") throw new Error("fixture");
    const state = applyObservation({ records: [] }, command, context);
    const direct = {
      ...command,
      requestId: "direct",
      source: { kind: "direct" as const, id: "entry" },
    };
    expect(applyObservation(state, direct, context).records).toHaveLength(2);
    expect(() =>
      applyObservation(
        state,
        { ...direct, linkedObservationId: state.records[0]?.id ?? "missing" },
        context,
      ),
    ).toThrow("expected revision");
    expect(() =>
      applyObservation(
        state,
        { ...direct, linkedObservationId: state.records[0]?.id ?? "missing", expectedRevision: 0 },
        context,
      ),
    ).toThrow("conflict");
    expect(() =>
      applyObservation(state, { ...direct, linkedObservationId: "foreign" }, context),
    ).toThrow("unavailable");
  });
  it("does not reveal a sensitive tracker through empty versus populated coverage", () => {
    const scope = { ...read, trackerDefinitions: [{ ...definition, sensitive: true }] };
    const populated = applyObservation(
      { records: [] },
      {
        ...chart("18", true, 1),
        definition: { ...definition, sensitive: true },
      } as ObservationCommand,
      { ...context, trackerDefinitions: [{ ...definition, sensitive: true }] },
    );
    expect(readObservationHistory(populated, scope)).toEqual(
      readObservationHistory({ records: [] }, scope),
    );
    expect(readObservationHistory(populated, scope).total).toBeNull();
    expect(() => readObservationHistory(populated, read)).toThrow("migrate");
  });

  it("requires a current record revision when switching back from timer to chart", () => {
    const first = chart("18", true, 1);
    if (first.kind !== "record") throw new Error("fixture");
    let state = applyObservation({ records: [] }, first, context);
    state = applyObservation(
      state,
      {
        ...first,
        value: 15,
        requestId: "timer",
        source: { kind: "timer", id: "session" },
        linkedObservationId: state.records[0]?.id ?? "missing",
        expectedRevision: 1,
      },
      context,
    );
    expect(() => applyObservation(state, chart("18", true, 2), context)).toThrow(
      "expected revision",
    );
    expect(total(state)).toBe(15);
    expect(state.records[0]?.history[1]?.source.kind).toBe("timer");
    expect(readObservationHistory(state, read).entries[0]?.history).toHaveLength(2);
  });
  it("checks authoritative definitions for fresh writes and upgraded erasure", () => {
    const secure = {
      ...context,
      actorId: "agent",
      trackerDefinitions: [{ ...definition, sensitive: true }],
    };
    const command = chart("18", true, 1);
    expect(() => applyObservation({ records: [] }, command, secure)).toThrow("Sensitive");
    const state = applyObservation({ records: [] }, command, context);
    expect(() =>
      applyObservation(
        state,
        {
          kind: "erase",
          id: state.records[0]?.id ?? "missing",
          requestId: "erase",
          expectedRevision: 1,
        },
        secure,
      ),
    ).toThrow("Sensitive");
  });

  it("does not replay an old request over a later correction using a newer source revision", () => {
    let state = applyObservation({ records: [] }, chart("18", true, 1, "A"), context);
    state = applyObservation(state, chart("15", true, 2, "B"), context);
    const replayed = applyObservation(state, chart("18", true, 3, "A"), context);
    expect(total(replayed)).toBe(15);
    expect(replayed.records[0]?.history).toHaveLength(2);
    expect(() => applyObservation(state, chart("19", true, 3, "A"), context)).toThrow("retry");
  });
  it("keeps historically sensitive erasure and erased-source replay behind a specific grant after downgrade", () => {
    const sensitive = { ...definition, sensitive: true };
    const original = chart("18", true, 1);
    if (original.kind !== "record") throw new Error("fixture");
    const state = applyObservation(
      { records: [] },
      { ...original, definition: sensitive },
      { ...context, trackerDefinitions: [sensitive] },
    );
    const id = state.records[0]?.id ?? "missing";
    const erase = { kind: "erase" as const, id, requestId: "erase", expectedRevision: 1 };
    const downgradedAgent = { ...context, actorId: "agent" };
    expect(() => applyObservation(state, erase, downgradedAgent)).toThrow("Sensitive");
    const explicitGrant = { ...downgradedAgent, sensitiveTrackerIds: ["walk"] };
    const erased = applyObservation(state, erase, explicitGrant);
    expect(erased.records[0]?.erased).toBe(true);
    expect(applyObservation(state, erase, context).records[0]?.erased).toBe(true);
    expect(() => applyObservation(erased, erase, downgradedAgent)).toThrow("Sensitive");
    const replay = { ...original, actorId: "agent" };
    expect(() => applyObservation(erased, replay, downgradedAgent)).toThrow("Sensitive");
    expect(applyObservation(erased, replay, explicitGrant)).toEqual(erased);
    expect(applyObservation(erased, erase, context)).toEqual(erased);
  });
  it("rejects tracker substitution through erased sources, explicit links and conflicting bindings", () => {
    const trackerA = { ...definition, sensitive: true };
    const trackerB = { ...definition, id: "tracker-b", sensitive: true };
    const authority = {
      ...context,
      writableTrackerIds: [trackerA.id, trackerB.id],
      trackerDefinitions: [trackerA, trackerB],
    };
    const original = chart("18", true, 1);
    if (original.kind !== "record") throw new Error("fixture");
    const state = applyObservation(
      { records: [] },
      { ...original, definition: trackerA },
      authority,
    );
    const idA = state.records[0]?.id ?? "missing";
    const erased = applyObservation(
      state,
      { kind: "erase", id: idA, requestId: "erase", expectedRevision: 1 },
      authority,
    );
    const onlyB = {
      ...authority,
      actorId: "agent",
      writableTrackerIds: [trackerB.id],
      sensitiveTrackerIds: [trackerB.id],
    };
    const forged = { ...original, actorId: "agent", definition: trackerB };
    const before = JSON.stringify(erased);
    expect(() => applyObservation(erased, forged, onlyB)).toThrow("Observation unavailable");
    expect(() =>
      applyObservation(
        erased,
        {
          ...forged,
          source: { kind: "direct", id: "fresh" },
          linkedObservationId: "nonexistent",
          expectedRevision: 2,
        },
        onlyB,
      ),
    ).toThrow("Observation unavailable");
    expect(() =>
      applyObservation(
        erased,
        {
          ...forged,
          source: { kind: "direct", id: "fresh" },
          linkedObservationId: idA,
          expectedRevision: 2,
        },
        onlyB,
      ),
    ).toThrow("Observation unavailable");
    const two = applyObservation(
      erased,
      {
        ...original,
        source: { kind: "direct", id: "tracker-b-source" },
        definition: trackerB,
        requestId: "b",
      },
      authority,
    );
    const idB = two.records.find((entry) => entry.definition.id === trackerB.id)?.id ?? "missing";
    expect(() =>
      applyObservation(two, { ...forged, linkedObservationId: idB, expectedRevision: 1 }, onlyB),
    ).toThrow("Observation unavailable");
    expect(JSON.stringify(erased)).toBe(before);
    expect(two.records.find((entry) => entry.id === idA)?.history).toEqual([]);
  });
  it("conflicts on missing expected targets and rejects a new link to an erased observation", () => {
    const command = chart("18", true, 1);
    if (command.kind !== "record") throw new Error("fixture");
    expect(() =>
      applyObservation({ records: [] }, { ...command, expectedRevision: 1 }, context),
    ).toThrow("conflict");
    const first = applyObservation({ records: [] }, command, context);
    const id = first.records[0]?.id ?? "missing";
    const erased = applyObservation(
      first,
      { kind: "erase", id, requestId: "erase", expectedRevision: 1 },
      context,
    );
    expect(() =>
      applyObservation(
        erased,
        {
          ...command,
          source: { kind: "timer", id: "new" },
          linkedObservationId: id,
          expectedRevision: 2,
        },
        context,
      ),
    ).toThrow("unavailable");
    expect(applyObservation(erased, command, context)).toEqual(erased);
  });

  it("gates historical privacy from tracker metadata for empty, erased and populated reads", () => {
    const privateTracker = { ...definition, sensitive: true, historicalSensitive: true };
    const command = chart("18", true, 1);
    if (command.kind !== "record") throw new Error("fixture");
    const state = applyObservation(
      { records: [] },
      { ...command, definition: privateTracker },
      { ...context, trackerDefinitions: [privateTracker] },
    );
    const id = state.records[0]?.id ?? "missing";
    const erased = applyObservation(
      state,
      { kind: "erase", id, requestId: "erase", expectedRevision: 1 },
      { ...context, trackerDefinitions: [privateTracker] },
    );
    const downgraded = { ...definition, historicalSensitive: true };
    const scope = { ...read, trackerDefinitions: [downgraded], search: "18" };
    const expected = { entries: [], total: null, coverage: "restricted" };
    for (const records of [state, erased, { records: [] }])
      expect(readObservationHistory(records, scope)).toEqual(expected);
    expect(readObservationHistory(state, { ...scope, sensitiveTrackerIds: ["walk"] }).total).toBe(
      18,
    );
    expect(() =>
      applyObservation({ records: [] }, command, {
        ...context,
        actorId: "agent",
        trackerDefinitions: [downgraded],
      }),
    ).toThrow("Sensitive");
    expect(() =>
      applyObservation({ records: [] }, command, { ...context, trackerDefinitions: [downgraded] }),
    ).toThrow("definition");
    const unknown = { ...definition };
    Reflect.deleteProperty(unknown, "historicalSensitive");
    for (const records of [state, erased, { records: [] }])
      expect(readObservationHistory(records, { ...read, trackerDefinitions: [unknown] })).toEqual(
        expected,
      );
  });

  it("detaches nested source references and returns no numeric totals for text or yes/no", () => {
    const state = applyObservation({ records: [] }, chart("18", true, 1), context);
    const result = readObservationHistory(state, read);
    const entry = result.entries[0];
    if (!entry?.history[0]) throw new Error("fixture");
    entry.source.id = "changed";
    entry.history[0].source.id = "also-changed";
    expect(readObservationHistory(state, read).entries[0]?.source.id).not.toBe("changed");
    expect(readObservationHistory(state, read).entries[0]?.history[0]?.source.id).not.toBe(
      "also-changed",
    );
    for (const kind of ["text", "yes_no"] as const) {
      const tracker = { ...definition, kind, unit: null };
      const original = chart("18", true, 1);
      if (original.kind !== "record") throw new Error("fixture");
      const observations = applyObservation(
        { records: [] },
        { ...original, definition: tracker, value: kind === "text" ? "answer" : false },
        { ...context, trackerDefinitions: [tracker] },
      );
      expect(
        readObservationHistory(observations, { ...read, trackerDefinitions: [tracker] }).total,
      ).toBeNull();
      expect(
        readObservationHistory({ records: [] }, { ...read, trackerDefinitions: [tracker] }).total,
      ).toBeNull();
    }
  });

  it("lets tombstones suppress recovered replicas before search and totals in either order", () => {
    const live = applyObservation({ records: [] }, chart("18", true, 1), context);
    const id = live.records[0]?.id ?? "missing";
    const erased = applyObservation(
      live,
      { kind: "erase", id, requestId: "erase", expectedRevision: 1 },
      context,
    );
    for (const records of [
      [...live.records, ...erased.records],
      [...erased.records, ...live.records],
    ]) {
      const recovered = { records };
      expect(readObservationHistory(recovered, { ...read, search: "18" })).toEqual({
        entries: [],
        total: 0,
        coverage: "complete",
      });
      expect(
        readObservationHistory(applyObservation(recovered, chart("18", true, 1), context), read)
          .total,
      ).toBe(0);
    }
    const first = live.records[0];
    if (!first) throw new Error("fixture");
    expect(readObservationHistory({ records: [first, structuredClone(first)] }, read).total).toBe(
      18,
    );
    const changed = structuredClone(first);
    if (!changed.history[0]) throw new Error("fixture");
    changed.history[0].value = 15;
    expect(() => readObservationHistory({ records: [first, changed] }, read)).toThrow(
      "unavailable",
    );
    const deniedA = {
      ...first,
      id: "denied",
      sources: first.sources.map((source) => ({ ...source, id: "denied-source" })),
      definition: { ...definition, id: "denied" },
    };
    const deniedB = {
      ...changed,
      id: "denied",
      sources: changed.sources.map((source) => ({ ...source, id: "denied-source" })),
      definition: { ...definition, id: "denied" },
    };
    const mixed = { records: [...live.records, deniedA, deniedB] };
    expect(readObservationHistory(mixed, read)).toEqual(readObservationHistory(live, read));
    expect(applyObservation(mixed, chart("18", true, 1), context)).toEqual(mixed);
  });

  it("fails closed on a linked source fork beside an erasure, including after unrelated writes", () => {
    const command = chart("18", true, 1);
    if (command.kind !== "record") throw new Error("fixture");
    const first = applyObservation({ records: [] }, command, context);
    const id = first.records[0]?.id ?? "missing";
    const erased = applyObservation(
      first,
      { kind: "erase", id, requestId: "erase", expectedRevision: 1 },
      context,
    );
    const sourceB = {
      ...command,
      source: { kind: "timer" as const, id: "B" },
      requestId: "B",
      linkedObservationId: id,
      expectedRevision: 1,
    };
    const fork = applyObservation(first, sourceB, context);
    const replayB = { ...command, source: sourceB.source, requestId: "B-replay" };
    for (const records of [
      [...erased.records, ...fork.records],
      [...fork.records, ...erased.records],
    ]) {
      const combined = { records };
      const before = JSON.stringify(combined);
      expect(() => readObservationHistory(combined, read)).toThrow("unavailable");
      expect(() => applyObservation(combined, replayB, context)).toThrow("unavailable");
      const other = { ...definition, id: "other" };
      const withOther = applyObservation(
        combined,
        {
          ...command,
          definition: other,
          source: { kind: "direct", id: "unrelated" },
          requestId: "unrelated",
        },
        {
          ...context,
          trackerDefinitions: [definition, other],
          writableTrackerIds: [definition.id, other.id],
        },
      );
      expect(() => applyObservation(withOther, replayB, context)).toThrow("unavailable");
      expect(JSON.stringify(combined)).toBe(before);
    }
  });

  it("denies authority before inspecting empty or conflicting recovered state", () => {
    const command = chart("18", true, 1);
    const first = applyObservation({ records: [] }, command, context);
    const replica = structuredClone(first.records[0]);
    if (!replica?.history[0]) throw new Error("fixture");
    replica.history[0].value = 15;
    const conflict = { records: [...first.records, replica] };
    for (const records of [{ records: [] }, conflict]) {
      expect(() =>
        applyObservation(records, command, { ...context, writableTrackerIds: [] }),
      ).toThrow(/^Tracker write denied$/);
      const privateTracker = { ...definition, historicalSensitive: true };
      expect(() =>
        applyObservation(records, command, {
          ...context,
          actorId: "agent",
          trackerDefinitions: [privateTracker],
        }),
      ).toThrow(/^Sensitive tracker write denied$/);
    }
  });
});

describe("Trash and restore", () => {
  const move = (kind: "trash" | "restore", id: string, expectedRevision: number) =>
    ({ kind, id, requestId: `${kind}-${expectedRevision}`, expectedRevision }) as const;

  it("undoes a log into Trash, keeps corrections there and restores the latest value", () => {
    let state = applyObservation({ records: [] }, chart("18", true, 1), context);
    const id = state.records[0]?.id ?? "missing";
    state = applyObservation(state, move("trash", id, 1), context);
    expect(total(state)).toBe(0);
    expect(readObservationHistory(state, { ...read, view: "trash" })).toMatchObject({
      total: null,
      entries: [{ id, value: 18, trashed: true }],
    });
    // A retry on another device is a no-op, and a correction stays in Trash.
    expect(applyObservation(state, move("trash", id, 1), context)).toBe(state);
    state = applyObservation(state, chart("15", true, 2), context);
    expect(total(state)).toBe(0);
    state = applyObservation(state, move("restore", id, 3), context);
    expect(total(state)).toBe(15);
    expect(state.records[0]).toMatchObject({ revision: 4, trashed: false });
    expect(readObservationHistory(state, { ...read, view: "all" }).entries).toHaveLength(1);
  });

  it("rejects a stale restore, an erased record and a denied tracker", () => {
    let state = applyObservation({ records: [] }, chart("18", true, 1), context);
    const id = state.records[0]?.id ?? "missing";
    state = applyObservation(state, move("trash", id, 1), context);
    expect(() => applyObservation(state, move("restore", id, 1), context)).toThrow(
      "Observation revision conflict",
    );
    expect(() =>
      applyObservation(state, move("restore", id, 2), { ...context, writableTrackerIds: [] }),
    ).toThrow("Tracker write denied");
    state = applyObservation(
      state,
      { kind: "erase", id, requestId: "erase", expectedRevision: 2 },
      context,
    );
    expect(() => applyObservation(state, move("restore", id, 3), context)).toThrow(
      "Observation unavailable",
    );
    expect(readObservationHistory(state, { ...read, view: "all" }).entries).toEqual([]);
  });
});
