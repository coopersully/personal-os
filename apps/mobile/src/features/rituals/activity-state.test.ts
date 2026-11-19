import type { RitualOccurrence } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { ritualActivityContent, scheduledRitualActivities } from "./activity-state";

const now = "2026-11-11T12:00:00Z";
const occurrence = {
  id: "morning-today",
  status: "pending",
  dueAt: "2026-11-11T11:00:00Z",
  expiresAt: "2026-11-11T18:00:00Z",
  snoozedUntil: null,
  definition: {
    title: "Morning",
    steps: [
      { id: "a", label: "Drink water", kind: "checkbox" },
      { id: "b", label: "Today's intention", kind: "short_text" },
    ],
  },
  responses: [],
} as unknown as RitualOccurrence;
describe("ritual lock-screen projection", () => {
  it("removes only confirmed valid answers, including the newest response", () => {
    const current = {
      ...occurrence,
      responses: [
        { stepId: "a", submitted: true, value: true },
        { stepId: "b", submitted: false, value: "Focus" },
      ],
    } as RitualOccurrence;
    expect(ritualActivityContent(current, now)).toEqual({
      title: "Morning",
      remaining: 1,
      total: 2,
      sky: {
        topColor: expect.any(String),
        bottomColor: expect.any(String),
        ink: expect.any(String),
        secondary: expect.any(String),
      },
      steps: [{ id: "b", label: "Today's intention" }],
    });
    expect(
      ritualActivityContent(
        {
          ...current,
          responses: [...current.responses, { stepId: "a", submitted: true, value: false }],
        } as RitualOccurrence,
        now,
      )?.remaining,
    ).toBe(2);
  });
  it("ends empty, completed, skipped, snoozed, future and expired activities", () => {
    expect(ritualActivityContent(null, now)).toBeNull();
    for (const patch of [
      { status: "completed" },
      { status: "skipped" },
      { status: "cancelled_configuration" },
      { snoozedUntil: "2026-11-11T13:00:00Z" },
      { dueAt: "2026-11-12T11:00:00Z" },
      { expiresAt: now },
      { definition: { ...occurrence.definition, steps: [] } },
    ])
      expect(
        ritualActivityContent({ ...occurrence, ...patch } as RitualOccurrence, now),
      ).toBeNull();
  });
  it("bounds lock-screen content while counting every unfinished step", () => {
    const current = {
      ...occurrence,
      definition: {
        ...occurrence.definition,
        steps: Array.from({ length: 20 }, (_, i) => ({
          id: String(i),
          label: "x".repeat(500),
          kind: "checkbox" as const,
        })),
      },
    };
    const result = ritualActivityContent(current, now);
    expect(result?.remaining).toBe(20);
    expect(result?.steps).toHaveLength(3);
    expect(result?.steps[0].label).toHaveLength(160);
  });
});

it("schedules the next four distinct valid occurrences and preserves the OS start time", () => {
  const upcoming = Array.from({ length: 7 }, (_, i) => ({
    ...occurrence,
    id: String(i),
    dueAt: `2026-11-${12 + i}T11:00:00Z`,
    expiresAt: `2026-11-${12 + i}T18:00:00Z`,
  }));
  const result = scheduledRitualActivities(
    [...upcoming.reverse(), upcoming[0], { ...occurrence, status: "completed" }],
    now,
  );
  expect(result).toHaveLength(4);
  expect(result.map((entry) => entry.props.occurrenceId)).toEqual(["0", "1", "2", "3"]);
  expect(result[0].start).toBe(Date.parse("2026-11-12T11:00:00Z"));
  expect(result[0].url).toBe("personal-os://ritual?occurrence=0");
});
it("hands a snoozed ritual back to iOS at its confirmed snooze deadline", () => {
  const snoozed = { ...occurrence, snoozedUntil: "2026-11-11T13:00:00Z" };
  expect(scheduledRitualActivities([snoozed], now)[0].start).toBe(Date.parse(snoozed.snoozedUntil));
});
