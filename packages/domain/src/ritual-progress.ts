/**
 * Where a ritual stands: which steps are done, which one is next and what comes after it. The card
 * on Today, the opened ritual and the Live Activity all read this, so they never disagree.
 */

import {
  latestRitualResponses,
  type RitualOccurrence,
  type RitualStep,
  ritualDefinitionForDate,
  ritualStepAnswered,
  ritualStepType,
} from "./ritual.js";

export type RitualProgress = {
  steps: { step: RitualStep; done: boolean }[];
  doneCount: number;
  /** The step to do now, or null once every step is done. */
  current: RitualStep | null;
  /** The unfinished steps after the current one, in the order they come up. */
  upcoming: RitualStep[];
};

/**
 * `seen` holds Show steps the person has read: the server treats Show as always answered, so it
 * cannot say. A Show step also counts once a later step has an answer, unless it was put off. `later` holds the steps the
 * person put off, oldest first; they come after everything else.
 */
export function ritualProgress(
  occurrence: RitualOccurrence,
  { seen, later = [] }: { seen?: ReadonlySet<string>; later?: readonly string[] } = {},
): RitualProgress {
  const { steps } = ritualDefinitionForDate(occurrence.definition, occurrence.scheduledLocalDate);
  const answers = latestRitualResponses(occurrence);
  const answered = steps.map(
    (step) => ritualStepType(step) !== "show" && ritualStepAnswered(step, answers[step.id]),
  );
  const lastAnswered = answered.lastIndexOf(true);
  const rows = steps.map((step, index) => ({
    step,
    done:
      ritualStepType(step) === "show"
        ? occurrence.status === "completed" ||
          !!seen?.has(step.id) ||
          (index < lastAnswered && !later.includes(step.id))
        : answered[index] === true,
  }));
  const open = rows.filter((row) => !row.done).map((row) => row.step);
  const queue = [
    ...open.filter((step) => !later.includes(step.id)),
    ...later.flatMap((id) => open.filter((step) => step.id === id)),
  ];
  return {
    steps: rows,
    doneCount: rows.length - open.length,
    current: queue[0] ?? null,
    upcoming: queue.slice(1),
  };
}

/** "Then Shower, Get dressed and 3 more", or "Last one". */
export function ritualThenLine(upcoming: readonly RitualStep[]): string {
  // A question mark in the middle of the line reads as its end.
  const names = upcoming.slice(0, 2).map((step) => step.label.trim().replace(/[?!.]+$/, ""));
  if (!names.length) return "Last one";
  const more = upcoming.length - names.length;
  if (more > 0) return `Then ${names.join(", ")} and ${more} more`;
  return `Then ${names.join(" and ")}`;
}
