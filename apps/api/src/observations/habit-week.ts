import { type ObservationState, readObservationHistory } from "./observations.js";

type ObservationScope = Parameters<typeof readObservationHistory>[1];
export type HabitTarget = { effectiveFromWeek: string; sessions: number; revision: number };
export type HabitWeek = {
  ownerId: string;
  habitId: string;
  trackerId: string;
  /** Persisted with this week, so travel and later defaults cannot shift its boundaries. */
  weekStart: string;
  timeZone: string;
  targets: readonly HabitTarget[];
  paused?: boolean;
  minimumMinutes?: number;
};
export type HabitOccurrence = {
  ownerId: string;
  habitId: string;
  id: string;
  windowId: string;
  localDate: string;
  startsAt: string;
  endsAt: string;
  state: "planned" | "skipped" | "paused";
};
export type HabitLogLink = { ownerId: string; observationId: string; occurrenceId: string };
type Contribution = {
  observationId: string;
  revision: number;
  windowId: string;
  occurrenceId: string;
  value: string | number | boolean;
};
export type HabitWeekProgress = {
  ownerId: string;
  habitId: string;
  weekStart: string;
  timeZone: string;
  coverage: "complete" | "restricted";
  completed: number | null;
  target: HabitTarget | null;
  contributions: Contribution[];
  windows: {
    id: string;
    localDate: string;
    state: "logged" | "skipped" | "paused" | "unknown";
    endsAt: string;
  }[];
  evidence: string | null;
};

function date(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Expected local date");
  const instant = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== value)
    throw new Error("Invalid local date");
  return instant;
}
function weekEnd(start: string): string {
  const instant = date(start);
  instant.setUTCDate(instant.getUTCDate() + 7);
  return instant.toISOString().slice(0, 10);
}
function localDate(instant: string, timeZone: string): string {
  if (!Number.isFinite(Date.parse(instant))) throw new Error("Invalid occurrence instant");
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Pure direct-use evaluation. Reservations and missed input never become completion or failure. */
export function habitWeekProgress(input: {
  week: HabitWeek;
  observations: ObservationState;
  occurrences: readonly HabitOccurrence[];
  links: readonly HabitLogLink[];
  scope: ObservationScope;
}): HabitWeekProgress {
  const { week, scope } = input;
  if (scope.ownerId !== week.ownerId) throw new Error("Habit owner mismatch");
  if (!scope.trackerIds.includes(week.trackerId))
    return {
      ownerId: week.ownerId,
      habitId: week.habitId,
      weekStart: week.weekStart,
      timeZone: week.timeZone,
      coverage: "restricted",
      completed: null,
      target: null,
      contributions: [],
      windows: [],
      evidence: null,
    };
  const history = readObservationHistory(input.observations, {
    ...scope,
    trackerIds: [week.trackerId],
    search: undefined,
  });
  if (!scope.trackerIds.includes(week.trackerId) || history.coverage !== "complete")
    return {
      ownerId: week.ownerId,
      habitId: week.habitId,
      weekStart: week.weekStart,
      timeZone: week.timeZone,
      coverage: "restricted",
      completed: null,
      target: null,
      contributions: [],
      windows: [],
      evidence: null,
    };
  const end = weekEnd(week.weekStart);
  // Targets are effective at a prospective week boundary; earlier weeks retain their original revision.
  for (const target of week.targets) {
    weekEnd(target.effectiveFromWeek);
    if (date(target.effectiveFromWeek).getUTCDay() !== date(week.weekStart).getUTCDay())
      throw new Error("Target must start on week boundary");
    if (
      !Number.isInteger(target.sessions) ||
      target.sessions < 1 ||
      !Number.isInteger(target.revision) ||
      target.revision < 1
    )
      throw new Error("Invalid habit target");
  }
  const eligible = week.targets
    .filter((target) => target.effectiveFromWeek <= week.weekStart)
    .sort((a, b) => b.effectiveFromWeek.localeCompare(a.effectiveFromWeek));
  if (new Set(week.targets.map((target) => target.effectiveFromWeek)).size !== week.targets.length)
    throw new Error("Ambiguous target boundary");
  const target = eligible[0];
  if (!target) throw new Error("No effective target");
  const occurrences = input.occurrences.filter(
    (occurrence) =>
      occurrence.ownerId === week.ownerId &&
      occurrence.habitId === week.habitId &&
      occurrence.localDate >= week.weekStart &&
      occurrence.localDate < end,
  );
  if (
    new Set(occurrences.map((occurrence) => occurrence.id)).size !== occurrences.length ||
    new Set(occurrences.map((occurrence) => occurrence.windowId)).size !== occurrences.length
  )
    throw new Error("Duplicate occurrence or window");
  for (const occurrence of occurrences) {
    date(occurrence.localDate);
    if (
      localDate(occurrence.startsAt, week.timeZone) !== occurrence.localDate ||
      Date.parse(occurrence.endsAt) <= Date.parse(occurrence.startsAt) ||
      !Number.isFinite(Date.parse(occurrence.endsAt))
    )
      throw new Error("Invalid occurrence window");
  }
  const contributions: Contribution[] = [];
  for (const entry of history.entries) {
    const links = input.links.filter(
      (link) => link.ownerId === week.ownerId && link.observationId === entry.id,
    );
    // A caller must resolve ambiguous cross-window links rather than awarding a log twice.
    if (new Set(links.map((link) => link.occurrenceId)).size > 1)
      throw new Error("Observation linked to multiple occurrences");
    const occurrence = occurrences.find((candidate) => candidate.id === links[0]?.occurrenceId);
    if (!occurrence || occurrence.state === "paused") continue;
    const observed = Date.parse(entry.observedAt);
    if (observed < Date.parse(occurrence.startsAt) || observed >= Date.parse(occurrence.endsAt))
      continue;
    const qualifies =
      typeof entry.value === "boolean"
        ? entry.value
        : typeof entry.value === "number"
          ? entry.value > 0
          : entry.value.trim().length > 0;
    if (qualifies)
      contributions.push({
        observationId: entry.id,
        revision: entry.revision,
        windowId: occurrence.windowId,
        occurrenceId: occurrence.id,
        value: entry.value,
      });
  }
  contributions.sort((a, b) => a.observationId.localeCompare(b.observationId));
  const windows = occurrences
    .map((occurrence) => ({
      id: occurrence.windowId,
      localDate: occurrence.localDate,
      endsAt: occurrence.endsAt,
      state: contributions.some((entry) => entry.windowId === occurrence.windowId)
        ? ("logged" as const)
        : occurrence.state === "planned"
          ? ("unknown" as const)
          : occurrence.state,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const evidence = JSON.stringify([
    week.ownerId,
    week.habitId,
    week.weekStart,
    week.timeZone,
    target,
    contributions,
    windows,
  ]);
  return {
    ownerId: week.ownerId,
    habitId: week.habitId,
    weekStart: week.weekStart,
    timeZone: week.timeZone,
    coverage: "complete",
    completed: new Set(contributions.map((entry) => entry.windowId)).size,
    target: { ...target },
    contributions,
    windows,
    evidence,
  };
}

/** A fixture-sized P1 seam: these are feasible windows, never calendar reservations or completed sessions. */
export type HabitAvailability = {
  id: string;
  startsAt: string;
  endsAt: string;
  revision: string;
  expiresAt: string;
};
export type HabitAdjustment = {
  id: string;
  ownerId: string;
  habitId: string;
  weekStart: string;
  revision: number;
  status: "proposed" | "dismissed" | "accepted";
  evidence: string;
  availability: HabitAvailability;
};

/** Persist returned decisions under a unique owner/habit/week key in the caller's transaction. */
export function proposeHabitAdjustment(input: {
  week: HabitWeek;
  progress: HabitWeekProgress;
  decisions: readonly HabitAdjustment[];
  availability: readonly HabitAvailability[];
  now: string;
  availabilityCoverage: "complete" | "unknown";
}): HabitAdjustment | null {
  const { week, progress } = input;
  if (
    progress.ownerId !== week.ownerId ||
    progress.habitId !== week.habitId ||
    progress.weekStart !== week.weekStart ||
    progress.timeZone !== week.timeZone
  )
    throw new Error("Habit progress scope mismatch");
  if (
    progress.coverage !== "complete" ||
    progress.completed === null ||
    !progress.target ||
    !progress.evidence
  )
    return null;
  const id = JSON.stringify([week.ownerId, week.habitId, week.weekStart]);
  const existing = input.decisions.find(
    (decision) => decision.id === id && decision.ownerId === week.ownerId,
  );
  // Even corrected evidence and a different device must not resurrect a dismissed weekly suggestion.
  if (existing && existing.status !== "proposed") return null;
  if (
    week.paused ||
    progress.completed >= progress.target.sessions ||
    input.availabilityCoverage !== "complete"
  )
    return null;
  const remaining = progress.windows.filter(
    (window) => window.state === "unknown" && Date.parse(window.endsAt) > Date.parse(input.now),
  ).length;
  if (remaining >= progress.target.sessions - progress.completed) return null;
  if (!Number.isFinite(Date.parse(input.now))) throw new Error("Invalid current time");
  const end = weekEnd(week.weekStart);
  const feasible = input.availability
    .filter(
      (slot) =>
        slot.id &&
        slot.revision &&
        Date.parse(slot.startsAt) >= Date.parse(input.now) &&
        Date.parse(slot.endsAt) - Date.parse(slot.startsAt) >=
          (week.minimumMinutes ?? 20) * 60_000 &&
        Date.parse(slot.expiresAt) > Date.parse(input.now) &&
        localDate(slot.startsAt, week.timeZone) >= week.weekStart &&
        localDate(slot.endsAt, week.timeZone) < end,
    )
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id.localeCompare(b.id));
  const availability = feasible[0];
  if (!availability) return null;
  if (existing) {
    const stillFeasible = feasible.find(
      (slot) =>
        slot.id === existing.availability.id &&
        slot.revision === existing.availability.revision &&
        slot.startsAt === existing.availability.startsAt &&
        slot.endsAt === existing.availability.endsAt &&
        Date.parse(slot.startsAt) >= Date.parse(input.now),
    );
    if (!stillFeasible) return null;
    return {
      ...existing,
      evidence: progress.evidence,
      revision: existing.revision + (existing.evidence === progress.evidence ? 0 : 1),
      availability: { ...existing.availability },
    };
  }
  return {
    id,
    ownerId: week.ownerId,
    habitId: week.habitId,
    weekStart: week.weekStart,
    revision: 1,
    status: "proposed",
    evidence: progress.evidence,
    availability: { ...availability },
  };
}

/** Accepting only records the choice; P1/P4 own a separately authorized scheduling action. */
export function answerHabitAdjustment(
  decision: HabitAdjustment,
  input: {
    ownerId: string;
    expectedRevision: number;
    evidence: string;
    status: "dismissed" | "accepted";
  },
): HabitAdjustment {
  if (decision.ownerId !== input.ownerId) throw new Error("Habit owner mismatch");
  if (decision.status === input.status)
    return { ...decision, availability: { ...decision.availability } };
  if (
    decision.status !== "proposed" ||
    decision.revision !== input.expectedRevision ||
    decision.evidence !== input.evidence
  )
    throw new Error("Habit adjustment stale; review current evidence");
  return {
    ...decision,
    revision: decision.revision + 1,
    status: input.status,
    availability: { ...decision.availability },
  };
}
