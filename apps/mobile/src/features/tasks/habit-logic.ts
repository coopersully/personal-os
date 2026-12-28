import type { TrackerSession } from "@personal-os/api-client";
import {
  type CreateHabitInput,
  createHabitInputSchema,
  type HabitDay,
  type HabitKind,
  type HabitSuggestion,
  type TrackedHabit,
  type UpdateHabitInput,
} from "@personal-os/domain";

/** This week in plain words. A day without an entry is never called missed. */
export function habitProgress(habit: Pick<TrackedHabit, "daysPerWeek" | "week">) {
  return `${habit.week.completed} of ${habit.daysPerWeek}`;
}

export function habitToday(habit: Pick<TrackedHabit, "week">): HabitDay | undefined {
  return habit.week.days.filter((day) => day.state !== "upcoming").at(-1);
}

export function habitDetail(habit: TrackedHabit) {
  if (habit.paused) return "Paused";
  const today = habitToday(habit);
  if (habit.kind !== "yes_no" && today?.entries.length) return `${dayAmount(habit, today)} today`;
  return habit.cue ?? undefined;
}

/** Only a habit logged in minutes can be timed. */
export const canTime = (habit: Pick<TrackedHabit, "archived" | "kind" | "unit">) =>
  habit.kind === "duration" && habit.unit === "minutes" && !habit.archived;

/** Whole minutes to offer. A very short session still offers one, which the person can correct. */
export const sessionMinutes = (session: Pick<TrackerSession, "activeMs">) =>
  Math.min(1440, Math.max(1, Math.round(session.activeMs / 60_000)));

/** What a habit's row says while it has a timer. A stopped session waits for an answer. */
export function timerDetail(sessions: readonly TrackerSession[], trackerId: string) {
  const own = sessions.filter((session) => session.trackerId === trackerId);
  const open = own.find((session) => session.status !== "stopped");
  if (open) return open.status === "running" ? "Timer running" : "Timer paused";
  const [waiting] = own;
  return waiting ? `Log ${sessionMinutes(waiting)} min?` : undefined;
}

/** The day's entries as one amount, such as "35 minutes". */
export function dayAmount(habit: Pick<TrackedHabit, "kind" | "unit">, day: HabitDay) {
  if (!day.entries.length) return "Nothing logged";
  if (habit.kind === "yes_no") return "Done";
  const total = day.entries.reduce((sum, entry) => sum + Number(entry.value), 0);
  const amount = Number(total.toFixed(2)).toLocaleString("en-US");
  return habit.unit ? `${amount} ${habit.unit}` : amount;
}

export function dayLabel(date: string) {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

export function suggestionCopy(suggestion: HabitSuggestion) {
  const when = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    hour: "numeric",
    minute: "2-digit",
    timeZone: suggestion.timeZone,
  }).formatToParts(new Date(suggestion.startsAt));
  const part = (type: string) => when.find((item) => item.type === type)?.value ?? "";
  const minute = part("minute") === "00" ? "" : `:${part("minute")}`;
  const done =
    suggestion.completed === 0
      ? "Not yet"
      : suggestion.completed === 1
        ? "Once"
        : `${suggestion.completed} times`;
  return {
    question: `${suggestion.name} ${part("weekday")} at ${part("hour")}${minute} ${part("dayPeriod")}?`,
    detail: `${done} this week, and that time is free.`,
  };
}

export const habitKinds = [
  { value: "yes_no", label: "Check it off" },
  { value: "duration", label: "Minutes" },
  { value: "count", label: "A count" },
  { value: "quantity", label: "An amount" },
];
export const sessionLengths = [10, 15, 20, 30, 45, 60, 90];

export type HabitDraft = {
  name: string;
  cue: string;
  kind: HabitKind;
  unit: string;
  daysPerWeek: number;
  sessionMinutes: number;
  sensitive: boolean;
};

export function habitDraft(habit?: TrackedHabit): HabitDraft {
  return {
    name: habit?.name ?? "",
    cue: habit?.cue ?? "",
    kind: habit?.kind ?? "yes_no",
    unit: habit?.unit ?? "",
    // An edited target that has not started yet is the one being edited.
    daysPerWeek: habit?.nextDaysPerWeek ?? habit?.daysPerWeek ?? 3,
    sessionMinutes: habit?.sessionMinutes ?? 30,
    sensitive: habit?.sensitive ?? false,
  };
}

export function newHabit(id: string, draft: HabitDraft): CreateHabitInput {
  return createHabitInputSchema.parse({
    id,
    name: draft.name,
    cue: draft.cue.trim() || null,
    kind: draft.kind,
    unit: draft.kind === "quantity" || draft.kind === "count" ? draft.unit.trim() || null : null,
    daysPerWeek: draft.daysPerWeek,
    sessionMinutes: draft.sessionMinutes,
    sensitive: draft.sensitive,
  });
}

/** Only what changed, so an edit never overwrites a field it did not touch. */
export function habitChanges(habit: TrackedHabit, draft: HabitDraft): UpdateHabitInput {
  const before = habitDraft(habit);
  return {
    expectedRevision: habit.revision,
    ...(draft.name.trim() === before.name ? {} : { name: draft.name.trim() }),
    ...(draft.cue.trim() === before.cue ? {} : { cue: draft.cue.trim() || null }),
    ...(draft.daysPerWeek === before.daysPerWeek ? {} : { daysPerWeek: draft.daysPerWeek }),
    ...(draft.sessionMinutes === before.sessionMinutes
      ? {}
      : { sessionMinutes: draft.sessionMinutes }),
  };
}

/** Minutes in a day: no session of a timed habit can be longer. */
export const dayMinutes = 1_440;

/** A positive amount, or null while the field cannot be logged. */
export function parseAmount(text: string) {
  const value = Number(text.trim().replace(/,/g, ""));
  return text.trim() && Number.isFinite(value) && value > 0 && value <= 1_000_000 ? value : null;
}
