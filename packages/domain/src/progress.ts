import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { financeAboutMoney, financeMonthMoney, financeMonthName } from "./finance/months-words.js";
import { addDays, dayNumber } from "./time.js";

/**
 * How each workspace is going, compared only with the person's own usual. There is no score and no
 * comparison between people. See docs/product/progress.md.
 */
export const progressWorkspaces = ["tasks", "mail", "calendar", "finances", "notes"] as const;
export const progressWorkspaceSchema = z.enum(progressWorkspaces);
export type ProgressWorkspace = z.infer<typeof progressWorkspaceSchema>;

/** The last weeks that count as now, and the ones before them that make up a usual week. */
export const PROGRESS_RECENT = 3;
export const PROGRESS_EARLIER = 9;
export const PROGRESS_WEEKS = PROGRESS_RECENT + PROGRESS_EARLIER;
/** A task open longer than this has been waiting. */
export const PROGRESS_OLD_TASK_DAYS = 60;
/** "Not now" rests a suggestion this long. */
export const PROGRESS_REST_DAYS = 28;

const progressStateSchema = z.enum(["behind", "steady", "better", "unknown"]);
export type ProgressState = z.infer<typeof progressStateSchema>;

export const progressMeasureKeySchema = z.enum([
  "finished",
  "added",
  "old_open",
  "reply_hours",
  "filed",
  "moved_back",
  "people_hours",
  "evenings_free",
  "clashes",
  "kept",
  "spent",
  "written",
  "returned",
]);
export type ProgressMeasureKey = z.infer<typeof progressMeasureKeySchema>;

const value = z.number().nullable();
export const progressMeasureSchema = z.object({
  key: progressMeasureKeySchema,
  label: z.string(),
  unit: z.enum(["count", "hours", "cents"]),
  /** Which way is better. Null when more or less isn't clearly better, so it is never judged. */
  better: z.enum(["more", "less"]).nullable(),
  /** One for each period, oldest first. Null when nothing is known about that period. */
  values: z.array(value),
  /** The middle of the last three periods. */
  recent: value,
  /** The middle of the periods before those. Null until there are enough of them. */
  usual: value,
  state: progressStateSchema,
});
export type ProgressMeasure = z.infer<typeof progressMeasureSchema>;

export const progressSuggestionSchema = z.object({
  kind: z.enum([
    "sort_old_tasks",
    "measure_goals",
    "clear_replies",
    "fix_filing",
    "free_evenings",
    "fix_clashes",
    "review_spending",
  ]),
  question: z.string(),
  reason: z.string(),
  /** The button that does it. */
  yes: z.string(),
  /** Where the person does it. */
  path: z.string(),
});
export type ProgressSuggestion = z.infer<typeof progressSuggestionSchema>;

const progressHabitSchema = z.object({
  id: idSchema,
  kind: z.enum(["habit", "ritual"]),
  name: z.string(),
  paused: z.boolean(),
  /** One for each week, oldest first. Null before it began. */
  weeks: z.array(
    z.object({ done: z.int().nonnegative(), target: z.int().positive().max(7) }).nullable(),
  ),
});
export type ProgressHabit = z.infer<typeof progressHabitSchema>;

export const workspaceProgressSchema = z.object({
  workspace: progressWorkspaceSchema,
  period: z.enum(["week", "month"]),
  /** The first day of each finished period, oldest first. */
  periods: z.array(z.iso.date()),
  state: progressStateSchema,
  title: z.string(),
  detail: z.string(),
  /** How many periods in a row, up to the last one, were clearly worse than usual. */
  behindFor: z.int().nonnegative(),
  measures: z.array(progressMeasureSchema),
  /** At most one, and none while the person said "Not now". */
  suggestion: progressSuggestionSchema.nullable(),
  /** The person said "Not now" to a suggestion that would still be made, within the last four weeks. */
  putOff: z.boolean(),
  /** Tasks only. Null when the reader may not see them. */
  habits: z.array(progressHabitSchema).nullable(),
  goals: z
    .object({
      active: z.int().nonnegative(),
      withoutMeasure: z.int().nonnegative(),
      pastDate: z.int().nonnegative(),
    })
    .nullable(),
});
export type WorkspaceProgress = z.infer<typeof workspaceProgressSchema>;

export const progressOverviewSchema = z.object({
  asOf: isoDateTimeSchema,
  timeZone: z.string(),
  title: z.string(),
  /** The one that has been behind the longest, and the only one worth raising. */
  behind: progressWorkspaceSchema.nullable(),
  /** The workspace that is behind first. */
  workspaces: z.array(workspaceProgressSchema),
  /** Workspaces this reader may not see, or that couldn't be read. Never an all-clear. */
  missing: z.array(
    z.object({ workspace: progressWorkspaceSchema, reason: z.enum(["withheld", "unavailable"]) }),
  ),
});
export type ProgressOverview = z.infer<typeof progressOverviewSchema>;

export const progressRecordSchema = z.object({
  id: z.string(),
  title: z.string(),
  at: isoDateTimeSchema,
  path: z.string().nullable(),
});
export type ProgressRecord = z.infer<typeof progressRecordSchema>;
export const progressRecordsSchema = z.object({
  /** Newest first. */
  records: z.array(progressRecordSchema),
  total: z.int().nonnegative(),
});
export type ProgressRecords = z.infer<typeof progressRecordsSchema>;
export const restProgressSchema = z
  .object({ kind: progressSuggestionSchema.shape.kind, resting: z.boolean() })
  .strict();
export type RestProgressInput = z.infer<typeof restProgressSchema>;

/** What makes a good week. The target is a great one. */
export const habitFloor = (target: number) => Math.ceil(target / 2);

/** What the habits and rituals page says. Only the last three weeks count, and a pause never does. */
export function habitProgressWords(habits: readonly ProgressHabit[]): string {
  const going = habits.flatMap(({ name, paused, weeks }) => {
    const last = weeks.slice(-PROGRESS_RECENT).filter((week) => week !== null);
    if (paused || !last.length) return [];
    const good = last.filter(({ done, target }) => done >= habitFloor(target)).length;
    return [{ name, holding: good * 2 >= last.length }];
  });
  const holding = going.filter((habit) => habit.holding).length;
  const [slipped] = going.filter((habit) => !habit.holding);
  if (!going.length) return "Nothing to look back on yet";
  if (!slipped)
    return going.length === 1 ? `${going[0]?.name} is holding` : "All of them are holding";
  if (!holding) return "These have been hard to keep up";
  return going.length - holding === 1
    ? `${holding} ${holding === 1 ? "is" : "are"} holding, ${slipped.name} isn’t`
    : `${holding} of ${going.length} are holding`;
}

/** The Mondays of the last finished weeks, oldest first. */
export function progressWeeks(today: string, count = PROGRESS_WEEKS): string[] {
  const monday = addDays(today, -((dayNumber(today) + 3) % 7));
  return Array.from({ length: count }, (_, index) => addDays(monday, (index - count) * 7));
}

export function middle(values: readonly (number | null)[]): number | null {
  const known = values.filter((item) => item !== null).sort((a, b) => a - b);
  const half = known.length / 2;
  return known.length
    ? ((known[Math.ceil(half) - 1] as number) + (known[Math.floor(half)] as number)) / 2
    : null;
}

type Judged = Pick<ProgressMeasure, "recent" | "usual" | "state"> & { behindFor: number };

/**
 * Compares the last three periods with the person's own usual. One bad period is never a trend: two of
 * the three have to differ by a quarter of usual, and by at least `step`.
 */
export function judgeProgress(
  values: readonly (number | null)[],
  better: ProgressMeasure["better"],
  step: number,
  /** How many earlier periods make a usual one. */
  enough = 3,
): Judged {
  const last = values.slice(-PROGRESS_RECENT);
  const before = values.slice(0, -PROGRESS_RECENT).slice(-PROGRESS_EARLIER);
  const recent = middle(last);
  const known = (items: readonly (number | null)[]) => items.filter((item) => item !== null).length;
  const usual =
    known(before) >= enough &&
    known(last) >= 2 &&
    known(before) + known(last) >= enough + PROGRESS_RECENT
      ? middle(before)
      : null;
  if (usual === null) return { recent, usual, state: "unknown", behindFor: 0 };
  if (!better) return { recent, usual, state: "steady", behindFor: 0 };
  const gap = Math.max(step, Math.abs(usual) / 4);
  const change = (item: number | null) =>
    item === null ? 0 : better === "more" ? item - usual : usual - item;
  const worse = last.filter((item) => change(item) <= -gap).length;
  const improved = last.filter((item) => change(item) >= gap).length;
  let behindFor = 0;
  for (const item of [...values].reverse()) {
    if (change(item) > -gap) break;
    behindFor += 1;
  }
  return {
    recent,
    usual,
    state: worse >= 2 ? "behind" : improved >= 2 ? "better" : "steady",
    behindFor: worse >= 2 ? Math.max(worse, behindFor) : 0,
  };
}

const measures: Record<
  ProgressMeasureKey,
  Pick<ProgressMeasure, "label" | "unit" | "better"> & { step: number }
> = {
  finished: { label: "Finished", unit: "count", better: "more", step: 2 },
  added: { label: "Added", unit: "count", better: null, step: 0 },
  old_open: {
    label: `Open over ${PROGRESS_OLD_TASK_DAYS} days`,
    unit: "count",
    better: "less",
    step: 5,
  },
  reply_hours: { label: "Time to reply", unit: "hours", better: "less", step: 4 },
  filed: { label: "Filed for you", unit: "count", better: null, step: 0 },
  moved_back: { label: "You moved back", unit: "count", better: "less", step: 2 },
  people_hours: { label: "Hours with people", unit: "hours", better: null, step: 0 },
  evenings_free: { label: "Evenings free", unit: "count", better: "more", step: 2 },
  clashes: { label: "Plans that clash", unit: "count", better: "less", step: 2 },
  kept: { label: "Kept", unit: "cents", better: "more", step: 10_000 },
  spent: { label: "Spent", unit: "cents", better: null, step: 0 },
  written: { label: "Notes written", unit: "count", better: null, step: 0 },
  returned: { label: "Came back to", unit: "count", better: null, step: 0 },
};

/** "1 task", "12 tasks". */
const many = (count: number, one: string, more = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;
const rounded = (amount: number) => Math.round(amount * 10) / 10;

/** A measure's value as a person reads it. */
export function progressValue(amount: number | null, unit: ProgressMeasure["unit"]): string {
  if (amount === null) return "–";
  if (unit === "cents") return financeMonthMoney(amount);
  const shown = amount >= 10 ? Math.round(amount) : rounded(amount);
  return unit === "hours" ? `${shown} h` : shown.toLocaleString("en-US");
}
/** "under an hour", "about 20 hours". */
const hours = (amount: number) =>
  amount < 1 ? "under an hour" : `about ${many(Math.round(amount), "hour")}`;
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export type ProgressSeries = Partial<Record<ProgressMeasureKey, (number | null)[]>>;
export type ProgressFacts = {
  workspace: ProgressWorkspace;
  periods: string[];
  series: ProgressSeries;
  habits?: ProgressHabit[] | null;
  goals?: WorkspaceProgress["goals"];
  /** The kinds the person said "Not now" to, while they rest. */
  resting?: ReadonlySet<ProgressSuggestion["kind"]>;
};

type Words = { title: string; detail: string };
const tooEarly = (period: "week" | "month"): Words => ({
  title: "Too early to tell",
  detail: `nohmi needs about ${period === "week" ? "six weeks" : "five months"} to know what is usual for you.`,
});
const sum = (values: readonly (number | null)[] | undefined) =>
  (values ?? []).reduce<number>((total, item) => total + (item ?? 0), 0);

/** Everything a Progress page, an agent or the coordinator says about one workspace. */
export function workspaceProgress(facts: ProgressFacts): WorkspaceProgress {
  const { workspace, periods, series } = facts;
  const period = workspace === "finances" ? "month" : "week";
  const judged = (Object.keys(series) as ProgressMeasureKey[]).map((key) => {
    const { step, ...about } = measures[key];
    const values = series[key] ?? [];
    return {
      key,
      ...about,
      values,
      ...judgeProgress(values, about.better, step, period === "month" ? 2 : 3),
    };
  });
  const by = (key: ProgressMeasureKey) => judged.find((item) => item.key === key);
  const last = (key: ProgressMeasureKey) => sum(series[key]?.slice(-PROGRESS_RECENT));
  const growing =
    workspace === "tasks"
      ? judgeProgress(
          (series.added ?? []).map((added, index) => {
            const finished = series.finished?.[index] ?? null;
            // Clearing a little less than usual is still clearing.
            return added === null || finished === null ? null : Math.max(0, added - finished);
          }),
          "less",
          3,
        )
      : null;
  // A slip in the balance is only worth a word while more came in than went out.
  const growth =
    growing?.state === "behind" && last("added") <= last("finished")
      ? { ...growing, state: "steady" as const, behindFor: 0 }
      : growing;
  const signals = [...judged.filter((item) => item.better), ...(growth ? [growth] : [])];
  const behind = signals.filter((item) => item.state === "behind");
  const known = (judged.some((item) => item.better) ? signals : judged).some(
    (item) => item.state !== "unknown",
  );
  const state: ProgressState = !known
    ? "unknown"
    : behind.length
      ? "behind"
      : signals.some((item) => item.state === "better")
        ? "better"
        : "steady";
  const is = (key: ProgressMeasureKey, wanted: ProgressState) => by(key)?.state === wanted;
  const near = (key: ProgressMeasureKey) => by(key)?.recent ?? 0;
  const usual = (key: ProgressMeasureKey) => by(key)?.usual ?? 0;

  function words(): Words {
    if (state === "unknown") return tooEarly(period);
    if (workspace === "tasks") {
      const detail = `${last("finished")} finished in the last three weeks, ${last("added")} added.`;
      if (growth?.state === "behind") return { title: "More is coming in than going out", detail };
      if (is("finished", "behind")) return { title: "You’re finishing less than usual", detail };
      if (is("old_open", "behind"))
        return {
          title: "Old tasks are piling up",
          detail: `${many(series.old_open?.at(-1) ?? 0, "has", "have")} waited over ${PROGRESS_OLD_TASK_DAYS} days.`,
        };
      if (last("finished") > last("added") && state === "better")
        return { title: "You’re clearing more than you add", detail };
      if (is("finished", "better")) return { title: "You’re finishing more than usual", detail };
      return { title: "Tasks are moving at your usual pace", detail };
    }
    if (workspace === "mail") {
      const detail = `${sentence(hours(near("reply_hours")))} lately. You usually take ${hours(usual("reply_hours"))}.`;
      if (is("reply_hours", "behind")) return { title: "Your replies are taking longer", detail };
      if (is("moved_back", "behind"))
        return {
          title: "More mail is being filed wrong",
          detail: `You moved back ${last("moved_back")} in the last three weeks.`,
        };
      if (is("reply_hours", "better"))
        return { title: "You’re replying faster than usual", detail };
      return is("reply_hours", "unknown")
        ? { title: "Mail is steady", detail: `${last("filed")} filed in the last three weeks.` }
        : { title: "You’re replying at your usual pace", detail };
    }
    if (workspace === "calendar") {
      const detail = `${sentence(hours(near("people_hours")))} a week with other people lately.`;
      if (is("evenings_free", "behind"))
        return {
          title: "Your evenings are filling up",
          detail: `${progressValue(near("evenings_free"), "count")} free a week lately. You usually have ${progressValue(usual("evenings_free"), "count")}.`,
        };
      if (is("clashes", "behind"))
        return {
          title: "More of your plans clash",
          detail: `${last("clashes")} in the last three weeks.`,
        };
      if (is("evenings_free", "better"))
        return { title: "You have more free evenings than usual", detail };
      return { title: "Your weeks look like they usually do", detail };
    }
    if (workspace === "finances") {
      const kept = series.kept ?? [];
      const index = kept.findLastIndex((item) => item !== null);
      const latest = kept[index] ?? 0;
      const month = financeMonthName((periods[index] ?? "").slice(0, 7));
      const said = (cents: number, money: (cents: number) => string) =>
        cents < 0 ? `${money(-cents)} over` : `${money(cents)} kept`;
      const detail = `${said(latest, financeMonthMoney)} in ${month}. Usually about ${said(usual("kept"), financeAboutMoney)}.`;
      if (state === "behind") return { title: "You’re keeping less than usual", detail };
      if (state === "better") return { title: "You’re keeping more than usual", detail };
      return { title: "You’re keeping about what you usually do", detail };
    }
    const written = last("written");
    return written
      ? {
          title: `${many(written, "new note")} in three weeks`,
          detail: `You came back to ${many(last("returned"), "older one")}.`,
        }
      : {
          title: "Nothing new in Notes lately",
          detail: "That’s fine. It’s here when you want it.",
        };
  }

  function suggest(): ProgressSuggestion[] {
    const offers: ProgressSuggestion[] = [];
    const old = series.old_open?.at(-1) ?? 0;
    if (workspace === "tasks") {
      if (state === "behind" && old > 0)
        offers.push({
          kind: "sort_old_tasks",
          question: `Sort your ${old === 1 ? "oldest task" : `${old} oldest tasks`}?`,
          reason: `${old === 1 ? "It has" : "They’ve"} waited over ${PROGRESS_OLD_TASK_DAYS} days. Keep or remove, one at a time.`,
          yes: "Start sorting",
          path: "/tasks/progress?view=sort",
        });
      const goals = facts.goals;
      if (goals && goals.withoutMeasure > 0 && goals.withoutMeasure * 2 >= goals.active)
        offers.push({
          kind: "measure_goals",
          question: `Say how you’ll know ${goals.withoutMeasure === 1 ? "a goal is" : `${goals.withoutMeasure} goals are`} done?`,
          reason: "Without a measure, nohmi can’t tell if you’re getting closer.",
          yes: "Open Goals",
          path: "/tasks/goals",
        });
    }
    if (is("reply_hours", "behind"))
      offers.push({
        kind: "clear_replies",
        question: "Catch up on replies?",
        reason: `People wait ${hours(near("reply_hours"))} lately, up from ${hours(usual("reply_hours"))}.`,
        yes: "See who’s waiting",
        path: "/mail/overview",
      });
    if (is("moved_back", "behind"))
      offers.push({
        kind: "fix_filing",
        question: "Change how mail is filed for you?",
        reason: `You moved back ${last("moved_back")} in three weeks, more than usual.`,
        yes: "Open Mail settings",
        path: "/settings/mail",
      });
    if (is("evenings_free", "behind"))
      offers.push({
        kind: "free_evenings",
        question: "Find an evening to keep free?",
        reason: `You usually have ${progressValue(usual("evenings_free"), "count")} a week, and lately ${progressValue(near("evenings_free"), "count")}.`,
        yes: "Open Calendar",
        path: "/calendar",
      });
    if (is("clashes", "behind"))
      offers.push({
        kind: "fix_clashes",
        question: "Look at plans that clash?",
        reason: `${last("clashes")} overlapped in the last three weeks.`,
        yes: "Open Calendar",
        path: "/calendar",
      });
    if (is("kept", "behind"))
      offers.push({
        kind: "review_spending",
        question: "See what’s costing more?",
        reason: `You usually keep about ${financeAboutMoney(usual("kept"))} a month.`,
        yes: "Open Months",
        path: "/finances/months",
      });
    return offers;
  }

  const offers = suggest();
  return {
    workspace,
    period,
    periods,
    state,
    ...words(),
    behindFor: Math.max(0, ...behind.map((item) => item.behindFor)),
    measures: judged.map(({ behindFor: _, ...measure }) => measure),
    suggestion: offers.find(({ kind }) => !facts.resting?.has(kind)) ?? null,
    putOff: offers.some(({ kind }) => facts.resting?.has(kind)),
    habits: facts.habits ?? null,
    goals: facts.goals ?? null,
  };
}

export const progressWorkspaceName: Record<ProgressWorkspace, string> = {
  tasks: "Tasks",
  mail: "Mail",
  calendar: "Calendar",
  finances: "Finances",
  notes: "Notes",
};
const rank: Record<ProgressState, number> = { behind: 0, better: 1, steady: 2, unknown: 3 };
const numbers = ["None", "One", "Two", "Three", "Four", "Five"];

/** Finances counts in months. */
const weeksBehind = ({ behindFor, period }: WorkspaceProgress) =>
  period === "month" ? behindFor * 4.3 : behindFor;

/** Every workspace together. Only one is ever named as needing something. */
export function progressOverview(
  input: Pick<ProgressOverview, "asOf" | "timeZone" | "missing" | "workspaces">,
): ProgressOverview {
  const workspaces = [...input.workspaces].sort(
    (a, b) =>
      rank[a.state] - rank[b.state] ||
      weeksBehind(b) - weeksBehind(a) ||
      progressWorkspaces.indexOf(a.workspace) - progressWorkspaces.indexOf(b.workspace),
  );
  const behind = workspaces.filter(({ state }) => state === "behind");
  const fine = workspaces.filter(({ state }) => state === "steady" || state === "better").length;
  const [first] = behind;
  const name = first && progressWorkspaceName[first.workspace];
  const title = first
    ? fine
      ? `${numbers[fine]} ${fine === 1 ? "is" : "are"} fine, ${name} could use a hand`
      : `${name} could use a hand`
    : !fine
      ? "Too early to tell"
      : fine === workspaces.length && !input.missing.length
        ? "Everything is going as usual"
        : `${numbers[fine]} ${fine === 1 ? "is" : "are"} going as usual`;
  return { ...input, workspaces, title, behind: first?.workspace ?? null };
}
