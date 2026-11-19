import {
  latestRitualResponses,
  type RitualOccurrence,
  ritualAnswerIsValid,
  ritualShouldPresent,
} from "@personal-os/domain";

import { todaySky } from "../briefing/sky-presentation";

export function remainingRitualSteps(occurrence: RitualOccurrence) {
  const responses = latestRitualResponses(occurrence);
  return occurrence.definition.steps.filter((step) => {
    const response = responses[step.id];
    return !response?.submitted || !ritualAnswerIsValid(step, response.value);
  });
}
export function ritualActivityContent(occurrence: RitualOccurrence | null, now: string) {
  if (!occurrence || !ritualShouldPresent(occurrence, now)) return null;
  const remaining = remainingRitualSteps(occurrence);
  if (!remaining.length) return null;
  const { topColor, bottomColor, ink, secondary } = todaySky(
    Date.parse(occurrence.dueAt),
    occurrence.timeZone || "UTC",
  );
  return {
    sky: { topColor, bottomColor, ink, secondary },
    total: occurrence.definition.steps.length,
    title: occurrence.definition.title,
    remaining: remaining.length,
    // Keep the lock screen bounded; all remaining steps are available on tap.
    steps: remaining.slice(0, 3).map((step) => ({ id: step.id, label: step.label.slice(0, 160) })),
  };
}

/** Bounded native schedule, refreshed whenever the signed-in app synchronizes rituals. */
export function scheduledRitualActivities(occurrences: RitualOccurrence[], now: string) {
  const seen = new Set<string>();
  return occurrences
    .map((occurrence) => ({
      occurrence,
      start: Math.max(
        Date.parse(occurrence.dueAt),
        Date.parse(occurrence.snoozedUntil ?? occurrence.dueAt),
      ),
    }))
    .filter(
      ({ occurrence, start }) =>
        start > Date.parse(now) &&
        start < Date.parse(occurrence.expiresAt) &&
        occurrence.status === "pending",
    )
    .sort((a, b) => a.start - b.start)
    .flatMap(({ occurrence, start }) => {
      if (seen.has(occurrence.id)) return [];
      seen.add(occurrence.id);
      const content = ritualActivityContent(occurrence, new Date(start).toISOString());
      return content
        ? [
            {
              props: { ...content, occurrenceId: occurrence.id, startsAt: start },
              url: `personal-os://ritual?occurrence=${encodeURIComponent(occurrence.id)}`,
              start,
              stale: Date.parse(occurrence.expiresAt),
            },
          ]
        : [];
    })
    .slice(0, 4);
}
