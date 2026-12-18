import { describe, expect, it } from "vitest";
import {
  answerHabitAdjustment,
  type HabitOccurrence,
  type HabitWeek,
  type HabitWeekInput,
  habitWeekProgress,
  proposeHabitAdjustment,
  readHabitAdjustment,
} from "./habit-week.js";
import { applyObservation, chartObservation, type ObservationState } from "./observations.js";

const tracker = {
  id: "walk",
  kind: "duration" as const,
  unit: "minutes",
  sensitive: false,
  historicalSensitive: false,
};
const owner = {
  trackerDefinitions: [tracker],
  ownerId: "owner",
  actorId: "owner",
  writableTrackerIds: ["walk"],
  sensitiveTrackerIds: [],
};
const scope = {
  ownerId: "owner",
  trackerIds: ["walk"],
  readableTrackerIds: ["walk"],
  sensitiveTrackerIds: [],
  trackerDefinitions: [tracker],
};
const week: HabitWeek = {
  ownerId: "owner",
  habitId: "walks",
  trackerId: "walk",
  weekStart: "2026-12-14",
  timeZone: "America/New_York",
  targets: [
    { effectiveFromWeek: "2026-12-14", sessions: 3, revision: 1 },
    { effectiveFromWeek: "2026-12-21", sessions: 5, revision: 2 },
  ],
};
const occurrence = (
  id: string,
  day: string,
  state: HabitOccurrence["state"] = "planned",
): HabitOccurrence => ({
  ownerId: "owner",
  habitId: "walks",
  id,
  windowId: `window-${id}`,
  localDate: day,
  startsAt: `${day}T05:00:00Z`,
  endsAt: `${day}T23:00:00Z`,
  state,
});
const occurrences = [
  occurrence("mon", "2026-12-14"),
  occurrence("tue", "2026-12-15"),
  occurrence("wed", "2026-12-16", "skipped"),
  occurrence("thu", "2026-12-17"),
  occurrence("fri", "2026-12-18", "paused"),
];
function log(state: ObservationState, id: string, day: string, value = "18", revision = 1) {
  return applyObservation(
    state,
    chartObservation({
      ownerId: "owner",
      occurrenceId: id,
      stepId: "walk",
      sourceRevision: revision,
      definition: tracker,
      actorId: "owner",
      timeZone: "Asia/Tokyo",
      response: {
        id: `${id}-${revision}`,
        requestId: `${id}-${revision}`,
        stepId: "walk",
        value,
        submitted: true,
        observedAt: `${day}T15:00:00Z`,
        recordedAt: "2026-12-19T10:00:00Z",
      },
    }),
    owner,
  );
}
function fixture() {
  const observations = log(log({ records: [] }, "mon", "2026-12-14"), "tue", "2026-12-15");
  const links = observations.records.map((entry, index) => ({
    ownerId: "owner",
    observationId: entry.id,
    occurrenceId: index === 0 ? "mon" : "tue",
  }));
  return { week, scope, observations, occurrences, links };
}
const availability = [
  {
    id: "sat",
    startsAt: "2026-12-19T15:00:00Z",
    endsAt: "2026-12-19T15:20:00Z",
    revision: "p1-v1",
    expiresAt: "2026-12-18T11:00:00Z",
  },
];
const now = "2026-12-18T10:00:00Z";

function request(current: HabitWeekInput = fixture()) {
  return {
    current,
    decisions: [],
    availability,
    availabilityScope: { ownerId: "owner", slotIds: ["sat"] },
    availabilityCoverage: "complete" as const,
    now,
  };
}

describe("habit weekly progress and adjustments", () => {
  it("shows two walks of three, keeping skipped, paused and unknown distinct without an agent", () => {
    const progress = habitWeekProgress(fixture());
    expect(progress.completed).toBe(2);
    expect(progress.target?.sessions).toBe(3);
    expect(progress.windows.map((entry) => entry.state)).toEqual([
      "paused",
      "logged",
      "unknown",
      "logged",
      "skipped",
    ]);
    expect(progress.contributions).toHaveLength(2);
    expect(proposeHabitAdjustment(request())?.availability.id).toBe("sat");
  });

  it("preserves zone-anchored dates through travel and applies targets prospectively", () => {
    const original = fixture();
    expect(habitWeekProgress(original).completed).toBe(2);
    expect(
      habitWeekProgress({
        ...original,
        week: {
          ...week,
          targets: [
            { effectiveFromWeek: "2026-12-14", sessions: 3, revision: 1 },
            { effectiveFromWeek: "2026-12-21", sessions: 9, revision: 3 },
          ],
        },
      }).evidence,
    ).toBe(habitWeekProgress(original).evidence);
    expect(
      habitWeekProgress({ ...original, week: { ...week, weekStart: "2026-12-21" } }).target
        ?.sessions,
    ).toBe(5);
    expect(() =>
      habitWeekProgress({
        ...original,
        week: { ...week, targets: [{ effectiveFromWeek: "2026-12-16", sessions: 4, revision: 1 }] },
      }),
    ).toThrow("boundary");
  });

  it("counts a log once per eligible window and rejects ambiguous reuse", () => {
    const input = fixture();
    const first = input.links[0];
    if (!first) throw new Error("fixture");
    const progress = habitWeekProgress({ ...input, links: [...input.links, first] });
    expect(progress.completed).toBe(2);
    expect(() =>
      habitWeekProgress({
        ...input,
        links: [
          ...input.links,
          { ownerId: "owner", observationId: first.observationId, occurrenceId: "thu" },
        ],
      }),
    ).toThrow("multiple occurrences");
    expect(habitWeekProgress({ ...input, links: [] }).completed).toBe(0);
    expect(habitWeekProgress({ ...input, occurrences: [] }).completed).toBe(0);
  });

  it("does not erase a recorded walk when its cue is skipped or count a reservation", () => {
    const input = fixture();
    const skipped = habitWeekProgress({
      ...input,
      occurrences: input.occurrences.map((entry) =>
        entry.id === "mon" ? { ...entry, state: "skipped" as const } : entry,
      ),
    });
    expect(skipped.completed).toBe(2);
    expect(skipped.windows.find((entry) => entry.id === "window-mon")?.state).toBe("logged");
    const empty = habitWeekProgress({ ...input, observations: { records: [] } });
    expect(empty.completed).toBe(0);
    expect(empty.windows.find((entry) => entry.id === "window-thu")?.state).toBe("unknown");
  });

  it("withholds sensitive progress and proposals equally with empty and populated observations", () => {
    const input = fixture();
    const denied = { ...scope, trackerDefinitions: [{ ...tracker, sensitive: true }] };
    const populated = habitWeekProgress({ ...input, scope: denied });
    expect(populated).toEqual(
      habitWeekProgress({ ...input, observations: { records: [] }, scope: denied }),
    );
    expect(populated.completed).toBeNull();
    expect(populated.windows).toEqual([]);
    expect(proposeHabitAdjustment(request({ ...input, scope: denied }))).toBeNull();
    expect(() => habitWeekProgress({ ...input, scope: { ...scope, ownerId: "other" } })).toThrow(
      "owner",
    );
  });

  it("retains one dismissed decision through corrections and device retries", () => {
    const input = fixture();
    const context = request(input);
    const proposal = proposeHabitAdjustment(context);
    if (!proposal) throw new Error("fixture");
    const answer = {
      ...context,
      ownerId: "owner",
      expectedRevision: proposal.revision,
      evidence: proposal.evidence,
      status: "dismissed" as const,
    };
    const dismissed = answerHabitAdjustment(proposal, answer);
    expect(answerHabitAdjustment(dismissed, answer)).toEqual(dismissed);
    const corrected = {
      ...input,
      observations: log(input.observations, "mon", "2026-12-14", "15", 2),
    };
    expect(proposeHabitAdjustment({ ...request(corrected), decisions: [dismissed] })).toBeNull();
    expect(habitWeekProgress(corrected).completed).toBe(2);
    expect(
      habitWeekProgress(corrected).contributions.find((entry) => entry.occurrenceId === "mon")
        ?.value,
    ).toBe(15);
  });

  it("refreshes one proposal after correction and rejects stale answers", () => {
    const input = fixture();
    const context = request(input);
    const proposal = proposeHabitAdjustment(context);
    if (!proposal) throw new Error("fixture");
    const corrected = {
      ...input,
      observations: log(input.observations, "mon", "2026-12-14", "15", 2),
    };
    const refreshedContext = request(corrected);
    const refreshed = proposeHabitAdjustment({ ...refreshedContext, decisions: [proposal] });
    if (!refreshed) throw new Error("fixture");
    expect(refreshed.id).toBe(proposal.id);
    expect(refreshed.revision).toBe(2);
    expect(() =>
      answerHabitAdjustment(proposal, {
        ...refreshedContext,
        ownerId: "owner",
        expectedRevision: 1,
        evidence: proposal.evidence,
        status: "accepted",
      }),
    ).toThrow("stale");
    expect(
      answerHabitAdjustment(refreshed, {
        ...refreshedContext,
        ownerId: "owner",
        expectedRevision: refreshed.revision,
        evidence: refreshed.evidence,
        status: "accepted",
      }).status,
    ).toBe("accepted");
  });

  it("honors Sunday weeks and never widens selected tracker scope", () => {
    const input = fixture();
    const sunday = {
      ...week,
      weekStart: "2026-12-13",
      targets: [{ effectiveFromWeek: "2026-12-13", sessions: 3, revision: 1 }],
    };
    expect(habitWeekProgress({ ...input, week: sunday }).completed).toBe(2);
    expect(habitWeekProgress({ ...input, scope: { ...scope, trackerIds: [] } }).coverage).toBe(
      "restricted",
    );
  });

  it("withholds advice for paused, complete, stale, unknown, short or sufficient opportunities", () => {
    const input = fixture();
    const context = request(input);
    expect(
      proposeHabitAdjustment({
        ...context,
        current: { ...input, week: { ...week, paused: true } },
      }),
    ).toBeNull();
    expect(
      proposeHabitAdjustment({
        ...context,
        current: {
          ...input,
          week: {
            ...week,
            targets: [{ effectiveFromWeek: "2026-12-14", sessions: 2, revision: 2 }],
          },
        },
      }),
    ).toBeNull();
    expect(proposeHabitAdjustment({ ...context, availabilityCoverage: "unknown" })).toBeNull();
    expect(
      proposeHabitAdjustment({
        ...context,
        availability: availability.map((slot) => ({ ...slot, expiresAt: now })),
      }),
    ).toBeNull();
    expect(
      proposeHabitAdjustment({
        ...context,
        availability: availability.map((slot) => ({ ...slot, endsAt: "2026-12-19T15:10:00Z" })),
      }),
    ).toBeNull();
    expect(
      proposeHabitAdjustment(
        request({ ...input, occurrences: [...occurrences, occurrence("sat", "2026-12-19")] }),
      ),
    ).toBeNull();
    const extra = log(input.observations, "extra", "2026-12-14");
    const additional = extra.records.find(
      (entry) => !input.observations.records.some((old) => old.id === entry.id),
    );
    if (!additional) throw new Error("fixture");
    expect(
      habitWeekProgress({
        ...input,
        observations: extra,
        links: [
          ...input.links,
          { ownerId: "owner", observationId: additional.id, occurrenceId: "mon" },
        ],
      }).completed,
    ).toBe(2);
  });

  it("stores only opaque versioned evidence and rechecks sensitive access after erasure", () => {
    const secret = "distinctive-private-tracker-answer";
    const sensitive = {
      id: "walk",
      kind: "text" as const,
      unit: null,
      sensitive: true,
      historicalSensitive: true,
    };
    const authority = { ...owner, trackerDefinitions: [sensitive] };
    const observations = applyObservation(
      { records: [] },
      chartObservation({
        ownerId: "owner",
        occurrenceId: "mon",
        stepId: "walk",
        sourceRevision: 1,
        definition: sensitive,
        actorId: "owner",
        timeZone: week.timeZone,
        response: {
          id: "secret",
          requestId: "secret",
          stepId: "walk",
          submitted: true,
          value: secret,
          observedAt: "2026-12-14T15:00:00Z",
          recordedAt: now,
        },
      }),
      authority,
    );
    const id = observations.records[0]?.id;
    if (!id) throw new Error("fixture");
    const input = {
      ...fixture(),
      observations,
      links: [{ ownerId: "owner", observationId: id, occurrenceId: "mon" }],
      scope: { ...scope, trackerDefinitions: [sensitive], sensitiveTrackerIds: ["walk"] },
    };
    const context = request(input);
    const proposal = proposeHabitAdjustment(context);
    if (!proposal) throw new Error("fixture");
    const dismissed = answerHabitAdjustment(proposal, {
      ...context,
      ownerId: "owner",
      expectedRevision: 1,
      evidence: proposal.evidence,
      status: "dismissed",
    });
    expect(proposal.evidence).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify([proposal, dismissed])).not.toContain(secret);
    const erased = applyObservation(
      observations,
      { kind: "erase", id, requestId: "erase", expectedRevision: 1 },
      authority,
    );
    const erasedContext = request({ ...input, observations: erased });
    expect(readHabitAdjustment(proposal, erasedContext)).toBeNull();
    expect(readHabitAdjustment(dismissed, erasedContext)).toBeNull();
    expect(JSON.stringify([proposal, dismissed, erased])).not.toContain(secret);
    const revoked = request({ ...input, scope: { ...input.scope, sensitiveTrackerIds: [] } });
    expect(readHabitAdjustment(proposal, revoked)).toBeNull();
    expect(readHabitAdjustment(dismissed, revoked)).toBeNull();
    expect(proposeHabitAdjustment({ ...revoked, decisions: [proposal] })).toBeNull();
    expect(() =>
      answerHabitAdjustment(dismissed, {
        ...revoked,
        ownerId: "owner",
        expectedRevision: 1,
        evidence: proposal.evidence,
        status: "dismissed",
      }),
    ).toThrow("permission");
  });

  it("revalidates expiry, refreshed deadlines and current availability at answer", () => {
    const context = request();
    const proposal = proposeHabitAdjustment(context);
    if (!proposal) throw new Error("fixture");
    const answer = {
      ...context,
      ownerId: "owner",
      expectedRevision: proposal.revision,
      evidence: proposal.evidence,
      status: "accepted" as const,
    };
    expect(() =>
      answerHabitAdjustment(proposal, { ...answer, now: "2026-12-18T11:00:00Z" }),
    ).toThrow("stale");
    const refreshedContext = {
      ...context,
      availability: availability.map((slot) => ({ ...slot, expiresAt: "2026-12-18T12:00:00Z" })),
    };
    const refreshed = proposeHabitAdjustment({ ...refreshedContext, decisions: [proposal] });
    if (!refreshed) throw new Error("fixture");
    expect(refreshed.availability.expiresAt).toBe("2026-12-18T12:00:00Z");
    expect(refreshed.revision).toBe(2);
    expect(() => answerHabitAdjustment(proposal, { ...answer, ...refreshedContext })).toThrow(
      "stale",
    );
    expect(
      answerHabitAdjustment(refreshed, {
        ...answer,
        ...refreshedContext,
        expectedRevision: 2,
        now: "2026-12-18T11:30:00Z",
      }).status,
    ).toBe("accepted");
    for (const changed of [
      { ...context, availability: [] },
      { ...context, availabilityCoverage: "unknown" as const },
      { ...context, availabilityScope: { ownerId: "owner", slotIds: [] } },
      { ...context, availabilityScope: { ownerId: "other", slotIds: ["sat"] } },
    ]) {
      expect(readHabitAdjustment(proposal, changed)).toBeNull();
      expect(() => answerHabitAdjustment(proposal, { ...answer, ...changed })).toThrow("stale");
    }
    const dismissed = answerHabitAdjustment(proposal, { ...answer, status: "dismissed" });
    const revoked = {
      ...answer,
      availabilityScope: { ownerId: "owner", slotIds: [] },
      status: "dismissed" as const,
    };
    expect(readHabitAdjustment(dismissed, revoked)).toBeNull();
    expect(() => answerHabitAdjustment(dismissed, revoked)).toThrow("stale");
  });
  it("replays the exact accepted answer only while its current authority and evidence remain valid", () => {
    const input = fixture();
    const context = request(input);
    const proposal = proposeHabitAdjustment(context);
    if (!proposal) throw new Error("fixture");
    const answer = {
      ...context,
      ownerId: "owner",
      expectedRevision: proposal.revision,
      evidence: proposal.evidence,
      status: "accepted" as const,
    };
    const accepted = answerHabitAdjustment(proposal, answer);
    const before = JSON.stringify([accepted, input]);
    expect(answerHabitAdjustment(accepted, answer)).toEqual(accepted);
    expect(JSON.stringify([accepted, input])).toBe(before);
    for (const changed of [
      { ...answer, expectedRevision: 0 },
      { ...answer, evidence: "changed" },
      { ...answer, now: "2026-12-18T11:00:00Z" },
      { ...answer, availabilityScope: { ownerId: "owner", slotIds: [] } },
      {
        ...answer,
        current: { ...input, observations: log(input.observations, "mon", "2026-12-14", "15", 2) },
      },
    ])
      expect(() => answerHabitAdjustment(accepted, changed)).toThrow("stale");
    expect(() =>
      answerHabitAdjustment(accepted, {
        ...answer,
        current: { ...input, scope: { ...scope, readableTrackerIds: [] } },
      }),
    ).toThrow("permission");
  });
  it("hashes exact Unicode IDs in a total order independent of input order", () => {
    const input = fixture();
    const variants = ["é", "e\u0301"];
    const renamed = input.occurrences.map((entry, index) => ({
      ...entry,
      windowId: variants[index] ?? entry.windowId,
    }));
    const observations = {
      records: input.observations.records.map((entry, index) => ({
        ...entry,
        id: variants[index] ?? entry.id,
      })),
    };
    const links = observations.records.map((entry, index) => ({
      ownerId: "owner",
      observationId: entry.id,
      occurrenceId: index === 0 ? "mon" : "tue",
    }));
    const current = { ...input, observations, occurrences: renamed, links };
    expect(habitWeekProgress(current).evidence).toBe(
      habitWeekProgress({
        ...current,
        observations: { records: [...observations.records].reverse() },
        occurrences: [...renamed].reverse(),
        links: [...links].reverse(),
      }).evidence,
    );
  });

  it("includes an exact exclusive week-end midnight but not time in the next week", () => {
    const context = request();
    const slot = {
      id: "sunday",
      startsAt: "2026-12-21T04:40:00Z",
      endsAt: "2026-12-21T05:00:00Z",
      expiresAt: "2026-12-18T11:00:00Z",
      revision: "v1",
    };
    const requestWithSlot = {
      ...context,
      availability: [slot],
      availabilityScope: { ownerId: "owner", slotIds: [slot.id] },
    };
    expect(proposeHabitAdjustment(requestWithSlot)?.availability.id).toBe(slot.id);
    expect(
      proposeHabitAdjustment({
        ...requestWithSlot,
        availability: [{ ...slot, endsAt: "2026-12-21T05:00:00.001Z" }],
      }),
    ).toBeNull();
  });

  it("hides paused proposals and replaces an expired slot within the same open weekly decision", () => {
    const context = request();
    const proposal = proposeHabitAdjustment(context);
    if (!proposal) throw new Error("fixture");
    expect(
      readHabitAdjustment(proposal, {
        ...context,
        current: { ...context.current, week: { ...week, paused: true } },
      }),
    ).toBeNull();
    const replacement = {
      ...availability[0],
      id: "replacement",
      startsAt: "2026-12-19T16:00:00Z",
      endsAt: "2026-12-19T16:20:00Z",
      revision: "new",
      expiresAt: "2026-12-18T12:00:00Z",
    };
    const changed = {
      ...context,
      now: "2026-12-18T11:00:00Z",
      availability: [replacement],
      availabilityScope: { ownerId: "owner", slotIds: [replacement.id] },
      decisions: [proposal],
    };
    const refreshed = proposeHabitAdjustment(changed);
    expect(refreshed?.id).toBe(proposal.id);
    expect(refreshed?.revision).toBe(2);
    expect(refreshed?.availability.id).toBe(replacement.id);
    const dismissed = answerHabitAdjustment(proposal, {
      ...context,
      ownerId: "owner",
      expectedRevision: 1,
      evidence: proposal.evidence,
      status: "dismissed",
    });
    expect(proposeHabitAdjustment({ ...changed, decisions: [dismissed] })).toBeNull();
  });
});
