import { createHash } from "node:crypto";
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

function exactOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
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
export type HabitWeekInput = {
  week: HabitWeek;
  observations: ObservationState;
  occurrences: readonly HabitOccurrence[];
  links: readonly HabitLogLink[];
  scope: ObservationScope;
};
export function habitWeekProgress(input: HabitWeekInput): HabitWeekProgress {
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
    search: "",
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
  contributions.sort((a, b) => exactOrder(a.observationId, b.observationId));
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
    .sort((a, b) => exactOrder(a.id, b.id));
  // Persist only an opaque digest of versioned references. Observation values stay in scoped reads.
  const refs = [
    "habit-week-v1",
    week.ownerId,
    week.habitId,
    week.weekStart,
    week.timeZone,
    [target.effectiveFromWeek, target.revision],
    contributions.map(({ observationId, revision, windowId, occurrenceId }) => [
      observationId,
      revision,
      windowId,
      occurrenceId,
    ]),
    windows.map(({ id, localDate, state, endsAt }) => [id, localDate, state, endsAt]),
  ];
  const evidence = `sha256:${createHash("sha256").update(JSON.stringify(refs)).digest("hex")}`;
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

export type HabitAdjustmentContext = {
  /** Reloaded inside the owner transaction, never a previously cached progress projection. */
  current: HabitWeekInput;
  /** Current authorized P1 projection; unknown coverage cannot authorize a choice. */
  availability: readonly HabitAvailability[];
  availabilityScope: { ownerId: string; slotIds: readonly string[] };
  availabilityCoverage: "complete" | "unknown";
  now: string;
};

function decisionId(week: HabitWeek): string {
  return JSON.stringify([week.ownerId, week.habitId, week.weekStart]);
}
function currentSlots(input: HabitAdjustmentContext): HabitAvailability[] {
  const { week } = input.current;
  const now = Date.parse(input.now);
  if (!Number.isFinite(now)) throw new Error("Invalid current time");
  if (input.availabilityCoverage !== "complete" || input.availabilityScope.ownerId !== week.ownerId)
    return [];
  const end = weekEnd(week.weekStart);
  return input.availability
    .filter(
      (slot) =>
        input.availabilityScope.slotIds.includes(slot.id) &&
        slot.id &&
        slot.revision &&
        Date.parse(slot.startsAt) >= now &&
        Date.parse(slot.endsAt) - Date.parse(slot.startsAt) >=
          (week.minimumMinutes ?? 20) * 60_000 &&
        Date.parse(slot.expiresAt) > now &&
        localDate(slot.startsAt, week.timeZone) >= week.weekStart &&
        localDate(new Date(Date.parse(slot.endsAt) - 1).toISOString(), week.timeZone) < end,
    )
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || exactOrder(a.id, b.id));
}
function needsAdjustment(week: HabitWeek, progress: HabitWeekProgress, now: string): boolean {
  if (
    week.paused ||
    progress.completed === null ||
    !progress.target ||
    progress.completed >= progress.target.sessions
  )
    return false;
  const remaining = progress.windows.filter(
    (window) => window.state === "unknown" && Date.parse(window.endsAt) > Date.parse(now),
  ).length;
  return remaining < progress.target.sessions - progress.completed;
}
function sameSlot(a: HabitAvailability, b: HabitAvailability): boolean {
  return (
    a.id === b.id &&
    a.revision === b.revision &&
    a.startsAt === b.startsAt &&
    a.endsAt === b.endsAt &&
    a.expiresAt === b.expiresAt
  );
}

function readableDecision(
  decision: HabitAdjustment,
  input: HabitAdjustmentContext,
  progress: HabitWeekProgress,
  slots: readonly HabitAvailability[],
): HabitAdjustment | null {
  const { week } = input.current;
  if (
    progress.coverage !== "complete" ||
    (decision.status === "proposed" && !needsAdjustment(week, progress, input.now)) ||
    decision.id !== decisionId(week) ||
    decision.ownerId !== week.ownerId ||
    decision.habitId !== week.habitId ||
    decision.weekStart !== week.weekStart ||
    !/^sha256:[a-f0-9]{64}$/.test(decision.evidence) ||
    progress.evidence !== decision.evidence ||
    !slots.some((slot) => sameSlot(slot, decision.availability))
  )
    return null;
  return { ...decision, availability: { ...decision.availability } };
}
/** Reopening a saved decision rechecks tracker and availability access before any disclosure. */
export function readHabitAdjustment(
  decision: HabitAdjustment,
  input: HabitAdjustmentContext,
): HabitAdjustment | null {
  const progress = habitWeekProgress(input.current);
  if (progress.coverage !== "complete") return null;
  return readableDecision(decision, input, progress, currentSlots(input));
}

/** Persist under a unique owner/habit/week key in the same transaction as these current reads. */
export function proposeHabitAdjustment(
  input: HabitAdjustmentContext & {
    decisions: readonly HabitAdjustment[];
  },
): HabitAdjustment | null {
  const { week } = input.current;
  const progress = habitWeekProgress(input.current);
  if (progress.coverage !== "complete" || !progress.evidence) return null;
  const id = decisionId(week);
  const existing = input.decisions.find(
    (decision) => decision.id === id && decision.ownerId === week.ownerId,
  );
  // A resolved decision remains in history; it never becomes a live weekly suggestion again.
  if (existing && existing.status !== "proposed") return null;
  const slots = currentSlots(input);
  if (!needsAdjustment(week, progress, input.now)) return null;
  const availability =
    (existing && slots.find((slot) => slot.id === existing.availability.id)) || slots[0];
  if (!availability) return null;
  return {
    id,
    ownerId: week.ownerId,
    habitId: week.habitId,
    weekStart: week.weekStart,
    revision: existing
      ? existing.revision +
        (existing.evidence !== progress.evidence || !sameSlot(existing.availability, availability)
          ? 1
          : 0)
      : 1,
    status: "proposed",
    evidence: progress.evidence,
    availability: { ...availability },
  };
}

/** The answer rechecks current permission, progress and authorized slot; scheduling remains separate. */
export function answerHabitAdjustment(
  decision: HabitAdjustment,
  input: HabitAdjustmentContext & {
    ownerId: string;
    expectedRevision: number;
    evidence: string;
    status: "dismissed" | "accepted";
  },
): HabitAdjustment {
  if (decision.ownerId !== input.ownerId || input.current.week.ownerId !== input.ownerId)
    throw new Error("Habit owner mismatch");
  const progress = habitWeekProgress(input.current);
  if (progress.coverage !== "complete")
    throw new Error("Habit adjustment permission denied or unavailable");
  const slots = currentSlots(input);
  const readable = readableDecision(decision, input, progress, slots);
  if (!readable)
    throw new Error(
      "Habit adjustment stale or permission denied; review current evidence and availability",
    );
  const slot = slots.find((candidate) => sameSlot(candidate, decision.availability));
  if (
    !slot ||
    !needsAdjustment(input.current.week, progress, input.now) ||
    progress.evidence !== decision.evidence ||
    input.evidence !== decision.evidence
  )
    throw new Error("Habit adjustment stale; review current evidence and availability");
  // Replay the exact answer after every current authorization and freshness check above.
  if (decision.status === input.status && decision.revision === input.expectedRevision + 1)
    return readable;
  if (input.expectedRevision !== decision.revision || decision.status !== "proposed")
    throw new Error("Habit adjustment stale; review current evidence and availability");
  return {
    ...readable,
    revision: decision.revision + 1,
    status: input.status,
    availability: { ...slot },
  };
}
