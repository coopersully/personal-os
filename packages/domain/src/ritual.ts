import { z } from "zod";
import { isoDateTimeSchema } from "./common.js";
import { addLocalDays, localDateAt, localDateToIso, scheduledLocalInstant } from "./time.js";

const key = z.string().min(1).max(100);
const instant = isoDateTimeSchema;
const wallTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/**
 * Ask is a question you answer. Show is a live, read-only view of one source. Decide is a short
 * stack of yes/no decisions from one source, done when you tap Done. A missing type is Ask.
 */
export const ritualStepTypes = ["ask", "show", "decide"] as const;
export type RitualStepType = (typeof ritualStepTypes)[number];
/** The sources each step type can read, as the owning workspaces publish them. */
export const ritualStepSources = {
  show: ["today.glance", "finances.left_to_spend"],
  decide: ["today.needs_you", "finances.open_questions"],
} as const;
export type RitualStepSource =
  (typeof ritualStepSources.show)[number] | (typeof ritualStepSources.decide)[number];
const ritualStepSourceSchema = z.enum([...ritualStepSources.show, ...ritualStepSources.decide]);
export const ritualStepSchema = z
  .object({
    id: key.refine(
      (value) => value !== "." && value !== ".." && !/[/\\%\p{Cc}]/u.test(value),
      "Step IDs cannot contain path separators, escapes, or control characters",
    ),
    label: z.string().trim().min(1).max(240),
    kind: z.enum(["checkbox", "short_text", "time", "date", "number", "multiple_choice"]),
    optional: z.boolean().optional(),
    // Sunday = 0. Omission preserves the original everyday behavior.
    days: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length, "Choose distinct days.")
      .optional(),
    options: z.array(z.string().trim().min(1).max(240)).min(2).max(12).optional(),
    type: z.enum(ritualStepTypes).optional(),
    source: ritualStepSourceSchema.optional(),
    /** Confirmed answers to this Ask step are also logged once to this owner tracker. */
    trackerId: z.uuid().optional(),
    /** A checkbox step that runs a countdown. Clients without one show the checkbox. */
    timerMinutes: z.number().int().min(1).max(180).optional(),
    /**
     * What an Ask step offers instead of its plain field. Clients without one show the field.
     * `today.tasks` (short text) picks up to three things from To-do. `today.sort` (short text)
     * settles what is left of today. `tomorrow` (checkbox) looks at the next day. `rating`
     * (number) is five moons, from 1 to 5.
     */
    suggest: z.enum(["today.tasks", "today.sort", "tomorrow", "rating"]).optional(),
  })
  .refine(
    (step) =>
      step.trackerId === undefined ||
      ((step.type ?? "ask") === "ask" && (step.kind === "checkbox" || step.kind === "number")),
    "Only a checkbox or number Ask step can log to a tracker",
  )
  .refine(
    (step) =>
      step.kind !== "multiple_choice" ||
      (step.options !== undefined && new Set(step.options).size === step.options.length),
    "Multiple choice needs 2–12 distinct options",
  )
  .refine((step) => {
    const type = step.type ?? "ask";
    if (type === "ask") return step.source === undefined;
    // Show and Decide steps are stored as checkboxes so every client can hold their state.
    return (
      step.kind === "checkbox" &&
      step.source !== undefined &&
      (ritualStepSources[type] as readonly string[]).includes(step.source)
    );
  }, "Show and Decide steps need one of their own sources; Ask steps have none");
export type RitualStep = z.infer<typeof ritualStepSchema>;
/** Today or one workspace owns a ritual: its card shows there and its agent pre-fills it. */
export const ritualOwners = ["today", "tasks", "calendar", "finances", "mail"] as const;
export type RitualOwner = (typeof ritualOwners)[number];
/** Built-in ritual identities. At most one definition per template exists for an account. */
export const ritualTemplates = ["morning", "evening", "sunday_plan", "payday"] as const;
export type RitualTemplate = (typeof ritualTemplates)[number];
export const ritualEventKinds = ["paycheck_received"] as const;
export type RitualEventKind = (typeof ritualEventKinds)[number];
/** How long a due ritual stays open: until the next ritual, the end of its day, or a wall time. */
export const ritualWindowEndsSchema = z.union([z.enum(["next_ritual", "end_of_day"]), wallTime]);
export type RitualWindowEnds = z.infer<typeof ritualWindowEndsSchema>;
/** Most rituals; more steps are allowed, with a quiet suggestion in the editor. */
export const ritualSuggestedStepLimit = 7;
export const ritualMaximumEnabled = 10;
/** Live Activity is on by default only for these templates. */
export function ritualLiveActivityDefault(template: RitualTemplate | null | undefined): boolean {
  return (
    template === "morning" ||
    template === "evening" ||
    template === "sunday_plan" ||
    template === "payday"
  );
}
export const ritualDefinitionInputSchema = z
  .object({
    requestId: z.uuid(),
    deviceId: key,
    expectedRevision: z.number().int().min(0),
    owner: z.enum(ritualOwners),
    template: z.enum(ritualTemplates).nullable(),
    title: z.string().trim().min(1).max(240),
    enabled: z.boolean(),
    trigger: z.enum(["schedule", "event"]).optional(),
    eventKind: z.enum(ritualEventKinds).nullable().optional(),
    time: wallTime,
    windowEnds: ritualWindowEndsSchema.optional(),
    reminderTime: wallTime.optional(),
    notify: z.boolean().optional(),
    liveActivity: z.boolean().optional(),
    timeZone: z
      .string()
      .max(100)
      .refine((v) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }, "Choose a valid time zone."),
    steps: z
      .array(ritualStepSchema)
      .min(1)
      .max(20)
      .refine((v) => new Set(v.map((s) => s.id)).size === v.length, "Step IDs must be unique."),
  })
  .refine(
    (input) =>
      (input.trigger === "event") === (input.eventKind !== undefined && input.eventKind !== null),
    "An event ritual needs an event, and a scheduled ritual has none.",
  );
export type RitualDefinitionInput = z.input<typeof ritualDefinitionInputSchema>;
export type RitualDefinition = {
  id: string;
  revision: number;
  enabledAt: string;
  owner: RitualOwner;
  template: RitualTemplate | null;
  title: string;
  enabled: boolean;
  trigger: "schedule" | "event";
  eventKind: RitualEventKind | null;
  time: string;
  windowEnds: RitualWindowEnds;
  reminderTime?: string;
  notify: boolean;
  liveActivity: boolean;
  timeZone: string;
  steps: RitualStep[];
};
/** Resolve optional input fields to the stored definition shape. */
export function normalizeRitualDefinitionInput(
  input: RitualDefinitionInput,
): Omit<RitualDefinition, "id" | "revision" | "enabledAt"> {
  const trigger = input.trigger ?? "schedule";
  return {
    owner: input.owner,
    template: input.template,
    title: input.title,
    enabled: input.enabled,
    trigger,
    eventKind: trigger === "event" ? (input.eventKind ?? null) : null,
    time: input.time,
    windowEnds: input.windowEnds ?? "next_ritual",
    ...(input.reminderTime ? { reminderTime: input.reminderTime } : {}),
    notify: input.notify ?? true,
    liveActivity: input.liveActivity ?? ritualLiveActivityDefault(input.template),
    timeZone: input.timeZone,
    steps: input.steps,
  };
}
/** The owner as people read it: "Ritual · Tasks". */
export function ritualOwnerLabel(owner: RitualOwner): string {
  return {
    today: "Today",
    tasks: "Tasks",
    calendar: "Calendar",
    finances: "Finances",
    mail: "Mail",
  }[owner];
}
/** The editor's one quiet line from the 8th step on; it never blocks saving. */
export function ritualStepSuggestion(stepCount: number): string | null {
  return stepCount > ritualSuggestedStepLimit
    ? "Rituals over 7 steps usually take more than two minutes."
    : null;
}
/** Morning or evening light for a ritual's sky and sound, from its template or its time. */
export function ritualPhase(
  definition: Pick<RitualDefinition, "template" | "time">,
): "morning" | "evening" {
  if (definition.template === "morning") return "morning";
  if (definition.template === "evening") return "evening";
  const hour = Number(definition.time.slice(0, 2));
  return hour >= 4 && hour < 15 ? "morning" : "evening";
}
export type RitualWindow = {
  ritualId: string;
  definitionRevision: number;
  scheduledLocalDate: string;
  timeZone: string;
  dueAt: string;
  expiresAt: string;
};
export type RitualResponse = {
  id: string;
  requestId: string;
  stepId: string;
  value: string | boolean;
  submitted: boolean;
  observedAt: string;
  recordedAt: string;
};
export type RitualAction = {
  id: string;
  requestId: string;
  deviceId: string;
  /** Snooze kinds are legacy history: read, never written. */
  kind:
    | "snooze_pressed"
    | "snooze_confirmed"
    | "snooze_cancelled"
    | "skip_pressed"
    | "skip_applied"
    | "skip_undone"
    | "complete_applied";
  observedAt: string;
  recordedAt: string;
  count: number;
  outcome: "applied" | "rejected" | "pending";
  challengeId?: string;
};
export type RitualOccurrence = RitualWindow & {
  id: string;
  definition: RitualDefinition;
  status: "pending" | "completed" | "skipped" | "missed" | "cancelled_configuration";
  revision: number;
  settledAt: string | null;
  optionalFollowUp?: {
    dueAt: string;
    stepIds: string[];
    // Absent while a desktop completion is queued for synchronization.
    reminderIds?: string[];
  };
  responses: RitualResponse[];
  actions: RitualAction[];
};
export type RitualState = {
  preview?: boolean;
  definitions: RitualDefinition[];
  current: RitualOccurrence | null;
  upcoming?: RitualOccurrence[];
  serverNow: string;
  streakCount?: number;
  syncStatus: "saved" | "queued" | "conflict";
};
const mutation = {
  requestId: z.uuid(),
  deviceId: key,
  expectedRevision: z.number().int().positive(),
  observedAt: instant,
};
export const ritualResponseInputSchema = z.object({
  ...mutation,
  value: z.union([z.boolean(), z.string().max(5000)]),
  submitted: z.boolean(),
  /** Sent by clients that tick Show steps, so the ritual waits for the unread ones. */
  tracksReading: z.boolean().optional(),
});
export type RitualResponseInput = z.infer<typeof ritualResponseInputSchema>;
export const ritualActionInputSchema = z.object({
  ...mutation,
  /** `undo_skip` reopens a ritual skipped moments ago, while its window is still open. */
  kind: z.enum(["skip", "undo_skip", "complete"]),
  optionalReminderAt: instant.optional(),
});
export type RitualActionInput = z.infer<typeof ritualActionInputSchema>;
export type RitualActionResult = { outcome: "applied" | "conflict"; state: RitualState };
/** Skip can be undone for this long, as the server measures it. The app’s notice leaves sooner. */
export const ritualSkipUndoMs = 10_000;

function boundary(definition: RitualDefinition, date: ReturnType<typeof localDateAt>): string {
  const [hour, minute] = definition.time.split(":").map(Number);
  const start = scheduledLocalInstant(date, (hour ?? 0) * 60 + (minute ?? 0), definition.timeZone);
  if (start === null) throw new Error("Cannot resolve local schedule.");
  return start;
}
function ritualWindows(definitions: RitualDefinition[], now: string, days: number): RitualWindow[] {
  const windows: (Omit<RitualWindow, "expiresAt"> & { endsAt: string | null })[] = [];
  // Event-triggered rituals have no schedule; their occurrences start from the event.
  for (const definition of definitions.filter((d) => d.enabled && d.trigger !== "event")) {
    const date = localDateAt(new Date(now), definition.timeZone);
    for (let delta = -2; delta <= days + 2; delta++) {
      const local = addLocalDays(date, delta);
      const dueAt = boundary(definition, local);
      if (new Date(dueAt).getTime() < new Date(definition.enabledAt).getTime()) continue;
      windows.push({
        ritualId: definition.id,
        definitionRevision: definition.revision,
        scheduledLocalDate: localDateToIso(local),
        timeZone: definition.timeZone,
        dueAt,
        endsAt: ritualWindowEnd(definition, local),
      });
    }
  }
  windows.sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.ritualId.localeCompare(b.ritualId));
  return windows.slice(0, -1).map(({ endsAt, ...window }, index) => {
    const next = windows[index + 1]?.dueAt ?? window.dueAt;
    return { ...window, expiresAt: endsAt && endsAt < next ? endsAt : next };
  });
}
/** The definition's own end of window, or null when it lasts until the next ritual. */
function ritualWindowEnd(
  definition: RitualDefinition,
  local: ReturnType<typeof localDateAt>,
): string | null {
  const ends = definition.windowEnds ?? "next_ritual";
  if (ends === "next_ritual") return null;
  if (ends === "end_of_day")
    return boundary({ ...definition, time: "00:00" }, addLocalDays(local, 1));
  return boundary(
    { ...definition, time: ends },
    ends > definition.time ? local : addLocalDays(local, 1),
  );
}
export function currentRitualWindow(
  definitions: RitualDefinition[],
  now: string,
): RitualWindow | null {
  const window = ritualWindows(definitions, now, 1)
    .filter((w) => Date.parse(w.dueAt) <= Date.parse(now))
    .at(-1);
  // A window that ended early (end of day or a set time) leaves nothing due.
  return window && Date.parse(window.expiresAt) > Date.parse(now) ? window : null;
}
export function upcomingRitualWindows(
  definitions: RitualDefinition[],
  now: string,
): RitualWindow[] {
  const end = Date.parse(now) + 7 * 86400000;
  return ritualWindows(definitions, now, 7).filter(
    (w) => Date.parse(w.dueAt) > Date.parse(now) && Date.parse(w.dueAt) <= end,
  );
}

export function latestRitualResponses(
  occurrence: RitualOccurrence,
): Record<string, RitualResponse> {
  return Object.fromEntries(occurrence.responses.map((r) => [r.stepId, r]));
}
export function ritualAnswerIsValid(step: RitualStep, value: string | boolean): boolean {
  if (step.kind === "checkbox") return value === true;
  if (typeof value !== "string" || !value.trim()) return false;
  if (step.kind === "time") return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  if (step.kind === "date")
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value
    );
  if (ritualStepWay(step) === "rate") return /^[1-5]$/.test(value);
  if (step.kind === "number")
    return (
      /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) &&
      Number.isFinite(Number(value))
    );
  if (step.kind === "multiple_choice") return step.options?.includes(value) ?? false;
  return true;
}
export function ritualStepType(step: Pick<RitualStep, "type">): RitualStepType {
  return step.type ?? "ask";
}
/** The countdown an Ask checkbox runs, or null. Other answer kinds ignore a leftover setting. */
export function ritualStepTimer(step: RitualStep): number | null {
  return ritualStepWay(step) === "time" ? (step.timerMinutes ?? null) : null;
}
/** The one thing a step lets the person do. Settings that don't fit its answer kind are ignored. */
export type RitualStepWay =
  | "check"
  | "time"
  | "look_ahead"
  | "pick"
  | "sort"
  | "write"
  | "rate"
  | "choose"
  | "enter"
  | "show"
  | "decide";
export function ritualStepWay(step: RitualStep): RitualStepWay {
  const type = ritualStepType(step);
  if (type !== "ask") return type;
  if (step.kind === "checkbox") {
    if (step.suggest === "tomorrow") return "look_ahead";
    return step.timerMinutes ? "time" : "check";
  }
  if (step.kind === "short_text") {
    if (step.suggest === "today.tasks") return "pick";
    return step.suggest === "today.sort" ? "sort" : "write";
  }
  if (step.kind === "number" && step.suggest === "rating") return "rate";
  return step.kind === "multiple_choice" ? "choose" : "enter";
}
/** What each rating is called, from 1 to 5. */
export const ritualRatings = ["Awful", "Poor", "Okay", "Good", "Great"] as const;
/** Several picked things are saved as one answer, a line for each. */
export const ritualPickLimit = 3;
export const ritualPicks = (value: string): string[] => value.split("\n").filter(Boolean);
/** A finished step's answer in a few words, or null when being done says it all. */
export function ritualAnswerLine(step: RitualStep, value: string | boolean): string | null {
  const way = ritualStepWay(step);
  if (way === "time") return `${step.timerMinutes} min`;
  if (typeof value !== "string") return null;
  if (way === "rate") return ritualRatings[Number(value) - 1] ?? value;
  if (way !== "pick") return value;
  const [first = value, ...more] = ritualPicks(value);
  return more.length ? `${first} and ${more.length} more` : first;
}
/** A Show step is always answered; Ask and Decide steps need a submitted, valid answer. */
export function ritualStepAnswered(
  step: RitualStep,
  response: Pick<RitualResponse, "submitted" | "value"> | undefined,
): boolean {
  return ritualStepType(step) === "show" || ritualStepDone(step, response);
}
export function ritualIsAnswered(occurrence: RitualOccurrence): boolean {
  const values = latestRitualResponses(occurrence);
  return occurrence.definition.steps.every(
    (step) => step.optional || ritualStepAnswered(step, values[step.id]),
  );
}

/** The person may end a ritual early once anything in it is done; that counts as done. */
export function ritualCanFinish(occurrence: RitualOccurrence): boolean {
  const values = latestRitualResponses(occurrence);
  return (
    ritualIsAnswered(occurrence) ||
    occurrence.definition.steps.some((step) => ritualStepDone(step, values[step.id]))
  );
}
/** Whether the person did a step. Reading a Show step is saved as a tick. */
export function ritualStepDone(
  step: RitualStep,
  response: Pick<RitualResponse, "submitted" | "value"> | undefined,
): boolean {
  return response?.submitted === true && ritualAnswerIsValid(step, response.value);
}

/** Every step, optional ones included, has a submitted answer: the ritual finishes by itself. */
export function ritualIsFullyAnswered(occurrence: RitualOccurrence): boolean {
  const values = latestRitualResponses(occurrence);
  return occurrence.definition.steps.every((step) => ritualStepAnswered(step, values[step.id]));
}

/** Resolve the checklist once, at its scheduled local date, for immutable daily history. */
export function ritualDefinitionForDate(
  definition: RitualDefinition,
  date: string,
): RitualDefinition {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return {
    ...definition,
    steps: definition.steps.filter((step) => !step.days || step.days.includes(weekday)),
  };
}

export function unfinishedOptionalRitualSteps(occurrence: RitualOccurrence): RitualStep[] {
  const answers = latestRitualResponses(occurrence);
  return occurrence.definition.steps.filter(
    (step) => step.optional && !ritualStepAnswered(step, answers[step.id]),
  );
}

export function defaultRitualReminderTime(
  definition: Pick<RitualDefinition, "template" | "time" | "reminderTime">,
): string {
  return definition.reminderTime ?? (ritualPhase(definition) === "morning" ? "12:00" : "22:00");
}

/** Next wall-clock occurrence; the UI explicitly labels a next-day reminder. */
export function nextRitualReminderAt(
  definition: RitualDefinition,
  time: string,
  now: string,
): string | null {
  if (!wallTime.safeParse(time).success) return null;
  const date = localDateAt(new Date(now), definition.timeZone);
  const today = boundary({ ...definition, time }, date);
  return Date.parse(today) > Date.parse(now)
    ? today
    : boundary({ ...definition, time }, addLocalDays(date, 1));
}

/** Counts consecutive completed scheduled days, leaving today's pending ritual open. */
export function ritualStreakCount(
  definition: RitualDefinition,
  current: Pick<RitualOccurrence, "scheduledLocalDate" | "status">,
  history: { scheduledLocalDate: string; status: RitualOccurrence["status"]; hasSteps: boolean }[],
): number {
  const byDate = new Map(history.map((entry) => [entry.scheduledLocalDate, entry]));
  const dates = history.map((entry) => entry.scheduledLocalDate).sort();
  const first = dates[0];
  if (!first) return 0;
  let date = current.scheduledLocalDate;
  let count = 0;
  while (date >= first) {
    const entry = byDate.get(date);
    const pendingToday = date === current.scheduledLocalDate && current.status === "pending";
    if (!pendingToday) {
      if (entry?.hasSteps) {
        if (entry.status !== "completed") break;
        count++;
      } else if (!entry && ritualDefinitionForDate(definition, date).steps.length) break;
    }
    const previous = new Date(`${date}T12:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    date = previous.toISOString().slice(0, 10);
  }
  return count;
}

/** A client can present a pending ritual only during its active window. */
export function ritualShouldPresent(
  occurrence: Pick<RitualOccurrence, "status" | "dueAt" | "expiresAt"> | null,
  now: string,
): boolean {
  const at = Date.parse(now);
  return (
    occurrence !== null &&
    occurrence.status === "pending" &&
    Date.parse(occurrence.dueAt) <= at &&
    Date.parse(occurrence.expiresAt) > at
  );
}
