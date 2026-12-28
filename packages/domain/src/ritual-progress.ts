/**
 * Where a ritual stands: which steps are done, and what is left. The card
 * on Today, the opened ritual and the Live Activity all read this, so they never disagree.
 */

import {
  latestRitualResponses,
  type RitualOccurrence,
  type RitualStep,
  ritualDefinitionForDate,
  ritualStepDone,
} from "./ritual.js";

export type RitualProgress = {
  steps: { step: RitualStep; done: boolean }[];
  doneCount: number;
  /** The first step still open, or null once nothing is left. */
  current: RitualStep | null;
  /** The unfinished steps after the current one, in the ritual's own order. */
  upcoming: RitualStep[];
};

/**
 * Steps can be done in any order, so a step is done only when the person did it. A finished ritual
 * has nothing left, whatever was skipped.
 */
export function ritualProgress(occurrence: RitualOccurrence): RitualProgress {
  const { steps } = ritualDefinitionForDate(occurrence.definition, occurrence.scheduledLocalDate);
  const answers = latestRitualResponses(occurrence);
  const rows = steps.map((step) => ({ step, done: ritualStepDone(step, answers[step.id]) }));
  const open =
    occurrence.status === "completed" ? [] : rows.filter((row) => !row.done).map((row) => row.step);
  return {
    steps: rows,
    doneCount: rows.filter((row) => row.done).length,
    current: open[0] ?? null,
    upcoming: open.slice(1),
  };
}
