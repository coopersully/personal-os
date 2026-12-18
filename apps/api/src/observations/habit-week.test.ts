import { describe, expect, it } from "vitest";
import {
  answerHabitAdjustment,
  type HabitOccurrence,
  type HabitWeek,
  habitWeekProgress,
  proposeHabitAdjustment,
} from "./habit-week.js";
import { applyObservation, chartObservation, type ObservationState } from "./observations.js";

const tracker = { id: "walk", kind: "duration" as const, unit: "minutes", sensitive: false };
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
    expect(
      proposeHabitAdjustment({
        availabilityCoverage: "complete",
        week,
        progress,
        decisions: [],
        availability,
        now,
      })?.availability.id,
    ).toBe("sat");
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
    expect(
      proposeHabitAdjustment({
        availabilityCoverage: "complete",
        week,
        progress: populated,
        decisions: [],
        availability,
        now,
      }),
    ).toBeNull();
    expect(() => habitWeekProgress({ ...input, scope: { ...scope, ownerId: "other" } })).toThrow(
      "owner",
    );
  });

  it("retains one dismissed decision through corrections, retry and another device", () => {
    const input = fixture();
    const progress = habitWeekProgress(input);
    const proposal = proposeHabitAdjustment({
      availabilityCoverage: "complete",
      week,
      progress,
      decisions: [],
      availability,
      now,
    });
    if (!proposal || !progress.evidence) throw new Error("fixture");
    const dismissed = answerHabitAdjustment(proposal, {
      ownerId: "owner",
      expectedRevision: 1,
      evidence: progress.evidence,
      status: "dismissed",
    });
    const corrected = habitWeekProgress({
      ...input,
      observations: log(input.observations, "mon", "2026-12-14", "15", 2),
    });
    expect(
      proposeHabitAdjustment({
        availabilityCoverage: "complete",
        week,
        progress: corrected,
        decisions: [dismissed],
        availability,
        now,
      }),
    ).toBeNull();
    expect(
      answerHabitAdjustment(dismissed, {
        ownerId: "owner",
        expectedRevision: 1,
        evidence: progress.evidence,
        status: "dismissed",
      }),
    ).toEqual(dismissed);
    expect(corrected.completed).toBe(2);
    expect(corrected.contributions.find((entry) => entry.occurrenceId === "mon")?.value).toBe(15);
  });

  it("refreshes the same proposal after a correction and rejects a stale acceptance", () => {
    const input = fixture();
    const progress = habitWeekProgress(input);
    const proposal = proposeHabitAdjustment({
      availabilityCoverage: "complete",
      week,
      progress,
      decisions: [],
      availability,
      now,
    });
    if (!proposal || !progress.evidence) throw new Error("fixture");
    const corrected = habitWeekProgress({
      ...input,
      observations: log(input.observations, "mon", "2026-12-14", "15", 2),
    });
    const refreshed = proposeHabitAdjustment({
      availabilityCoverage: "complete",
      week,
      progress: corrected,
      decisions: [proposal],
      availability,
      now,
    });
    if (!refreshed) throw new Error("fixture");
    expect(refreshed.id).toBe(proposal.id);
    expect(refreshed.revision).toBe(2);
    expect(() =>
      answerHabitAdjustment(refreshed, {
        ownerId: "owner",
        expectedRevision: 1,
        evidence: progress.evidence ?? "missing",
        status: "accepted",
      }),
    ).toThrow("stale");
    expect(
      proposeHabitAdjustment({
        availabilityCoverage: "complete",
        week,
        progress: corrected,
        decisions: [proposal],
        availability: [],
        now,
      }),
    ).toBeNull();
    expect(() =>
      proposeHabitAdjustment({
        availabilityCoverage: "complete",
        week: { ...week, habitId: "other" },
        progress,
        decisions: [],
        availability,
        now,
      }),
    ).toThrow("scope");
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

  it("withholds advice for paused, complete, stale, unknown, short and sufficient existing opportunities", () => {
    const input = fixture();
    const progress = habitWeekProgress(input);
    const request = {
      week,
      progress,
      decisions: [],
      availability,
      now,
      availabilityCoverage: "complete" as const,
    };
    expect(proposeHabitAdjustment({ ...request, week: { ...week, paused: true } })).toBeNull();
    expect(
      proposeHabitAdjustment({ ...request, progress: { ...progress, completed: 3 } }),
    ).toBeNull();
    expect(proposeHabitAdjustment({ ...request, availabilityCoverage: "unknown" })).toBeNull();
    expect(
      proposeHabitAdjustment({
        ...request,
        availability: availability.map((slot) => ({ ...slot, expiresAt: now })),
      }),
    ).toBeNull();
    expect(
      proposeHabitAdjustment({
        ...request,
        availability: availability.map((slot) => ({ ...slot, endsAt: "2026-12-19T15:10:00Z" })),
      }),
    ).toBeNull();
    const future = habitWeekProgress({
      ...input,
      occurrences: [...occurrences, occurrence("sat", "2026-12-19")],
    });
    expect(proposeHabitAdjustment({ ...request, progress: future })).toBeNull();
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
});
