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
  return {
    question: `Plan “${suggestion.name}” for ${part("weekday")} at ${part("hour")}:${part("minute")} ${part("dayPeriod")}?`,
    detail: `${suggestion.completed} of ${suggestion.daysPerWeek} days so far this week. That time is free.`,
  };
}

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

/** A positive amount, or null while the field cannot be logged. */
export function parseAmount(text: string) {
  const value = Number(text.trim().replace(/,/g, ""));
  return text.trim() && Number.isFinite(value) && value > 0 && value <= 1_000_000 ? value : null;
}
