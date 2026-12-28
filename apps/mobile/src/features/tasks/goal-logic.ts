import {
  type CreateGoalInput,
  createGoalInputSchema,
  type Goal,
  type GoalLink,
  type GoalMeasure,
  type UpdateGoalInput,
} from "@personal-os/domain";

export const goalLinks = <K extends GoalLink["kind"]>(goal: Goal, kind: K) =>
  goal.links.filter((link): link is Extract<GoalLink, { kind: K }> => link.kind === kind);

const number = (value: number) => Number(value.toFixed(2)).toLocaleString("en-US");

/** "$4,200" or "6 km". A currency sign stands in front. */
export function amountText(value: number, unit: string | null) {
  if (unit === "$") return `${value < 0 ? "-" : ""}$${number(Math.abs(value))}`;
  return unit ? `${number(value)} ${unit}` : number(value);
}

/** "6 of 10 km", or how far down from the start when the target is lower. */
export function measureText(measure: GoalMeasure) {
  const { baseline, current, target, unit } = measure;
  const now = amountText(current, unit === "$" || target < baseline ? unit : null);
  return target > baseline
    ? `${now} of ${amountText(target, unit)}`
    : `${now}, down to ${amountText(target, unit === "$" ? unit : null)}`;
}

/** "April 12", with the year once it is not this one. */
export function goalDay(date: string, today: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

/** Time left in the largest unit that still says something. Null once the date has passed. */
export function timeLeft(date: string, today: string) {
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  if (days < 0) return null;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 14) return `${days} days`;
  return days < 180 ? `${Math.floor(days / 7)} weeks` : `${Math.floor(days / 30.44)} months`;
}

const horizons = {
  month: "This month",
  quarter: "This quarter",
  year: "This year",
  longer: "Longer term",
} as const;

export const horizonOptions = [
  { value: "", label: "None" },
  ...Object.entries(horizons).map(([value, label]) => ({ value, label })),
];
export const priorityOptions = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

/** One quiet line under the title. A passed date is stated, never scolded. */
export function goalDetail(goal: Goal, today: string) {
  const [parent] = goalLinks(goal, "parent");
  return [
    goal.status === "paused" ? "Paused" : null,
    goal.measure ? measureText(goal.measure) : null,
    goal.targetDate
      ? goal.targetDate < today && goal.status !== "completed"
        ? `Was due ${goalDay(goal.targetDate, today)}`
        : [goalDay(goal.targetDate, today), timeLeft(goal.targetDate, today)]
            .filter(Boolean)
            .join(" · ")
      : goal.horizon
        ? horizons[goal.horizon]
        : null,
    parent ? `Part of ${parent.title}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A goal without a measure has no bar, unless someone set its progress by hand. */
export const showsProgress = (goal: Goal) => goal.measure !== null || goal.progress > 0;

/** High priority first, then the nearest date. */
export function orderGoals(goals: readonly Goal[]) {
  const rank = { high: 0, medium: 1, low: 2 };
  return [...goals].sort(
    (a, b) =>
      Number(a.status === "paused") - Number(b.status === "paused") ||
      rank[a.priority] - rank[b.priority] ||
      (a.targetDate ?? "9999").localeCompare(b.targetDate ?? "9999") ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

/** The one goal to name under a task: its own link first, then its project's. */
export function goalForTask(
  goals: readonly Goal[],
  task: { id: string; projectId?: string | null },
): Goal | undefined {
  const active = orderGoals(goals.filter((goal) => goal.status === "active"));
  const linked = (kind: "task" | "project", id: string) =>
    active.find((goal) => goalLinks(goal, kind).some((link) => link.targetId === id));
  return (
    linked("task", task.id) ?? (task.projectId ? linked("project", task.projectId) : undefined)
  );
}

export type GoalDraft = {
  title: string;
  description: string;
  targetDate: string | null;
  horizon: string;
  priority: Goal["priority"];
  measured: boolean;
  unit: string;
  baseline: string;
  current: string;
  target: string;
};

export function goalDraft(goal?: Goal): GoalDraft {
  const { measure } = goal ?? {};
  return {
    title: goal?.title ?? "",
    description: goal?.description ?? "",
    targetDate: goal?.targetDate ?? null,
    horizon: goal?.horizon ?? "",
    priority: goal?.priority ?? "medium",
    measured: !!measure,
    unit: measure?.unit ?? "",
    baseline: measure ? String(measure.baseline) : "",
    current: measure ? String(measure.current) : "",
    target: measure ? String(measure.target) : "",
  };
}

/** Grouping commas only in the right places, so "12,50" is never read as 1250. */
export function parseMeasure(text: string): number | null {
  const value = text.trim();
  if (!/^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(value)) return null;
  const parsed = Number(value.replaceAll(",", ""));
  return Math.abs(parsed) <= 1_000_000_000 ? parsed : null;
}

/** The measure a draft describes: null when unmeasured, undefined while it is incomplete. */
export function draftMeasure(draft: GoalDraft, name: string | null = null) {
  if (!draft.measured) return null;
  const target = parseMeasure(draft.target);
  const baseline = draft.baseline.trim() ? parseMeasure(draft.baseline) : 0;
  const current = draft.current.trim() ? parseMeasure(draft.current) : baseline;
  if (target === null || baseline === null || current === null || target === baseline)
    return undefined;
  return { name, unit: draft.unit.trim() || null, baseline, current, target };
}

/** What is there now, and what each month has to add to arrive in time. Null once it is there. */
export function goalPace(measure: GoalMeasure, date: string, today: string) {
  const left = Math.abs(measure.target - measure.current);
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  const over =
    measure.target > measure.baseline
      ? measure.current >= measure.target
      : measure.current <= measure.target;
  if (over || days <= 0) return null;
  const amount = (value: number) => amountText(value, measure.unit);
  // Under two weeks there is no rhythm left to spread it over.
  const [parts, word] =
    days < 14 ? [1, " more"] : days < 61 ? [days / 7, " a week"] : [days / 30.44, " a month"];
  return {
    have: `You have ${amount(measure.current)}.`,
    rate: `${amount(Math.ceil(left / parts))}${word}`,
  };
}

export const goalReady = (draft: GoalDraft) =>
  !!draft.title.trim() && draftMeasure(draft) !== undefined;

const fields = (draft: GoalDraft, name?: string | null) => ({
  title: draft.title.trim(),
  description: draft.description.trim() || null,
  targetDate: draft.targetDate,
  horizon: (draft.horizon || null) as Goal["horizon"],
  priority: draft.priority,
  measure: draftMeasure(draft, name) ?? null,
});

export function newGoal(id: string, draft: GoalDraft): CreateGoalInput {
  return createGoalInputSchema.parse({ id, ...fields(draft) });
}

/** Only what changed, so an edit never overwrites a field it did not touch. */
export function goalEdits(goal: Goal, draft: GoalDraft): UpdateGoalInput {
  const next = fields(draft, goal.measure?.name);
  const same = (key: keyof typeof next) =>
    key === "measure" ? sameMeasure(goal.measure, next.measure) : (goal[key] ?? null) === next[key];
  return Object.fromEntries(
    Object.entries(next).filter(([key]) => !same(key as keyof typeof next)),
  );
}

function sameMeasure(a: GoalMeasure | null, b: GoalMeasure | null) {
  if (!a || !b) return a === b;
  return (
    a.name === b.name &&
    a.unit === b.unit &&
    a.baseline === b.baseline &&
    a.current === b.current &&
    a.target === b.target
  );
}
