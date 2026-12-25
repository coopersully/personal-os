import {
  type Goal,
  type GoalMeasure,
  localDateAt,
  localDateToIso,
  type TaskWorkspaceItem,
  type TrackedHabit,
} from "@personal-os/domain";
import { amountText, goalDay, showsProgress, timeLeft } from "./goal-logic";
import { habitToday } from "./habit-logic";
import { formatEstimate } from "./presentation";

/** More stones than this would be dots, so each one then stands for several items. */
export const archLimit = 12;
const arch = { x: 195, y: 196, radius: 150 };

export type ArchStone = { x: number; y: number; r: number; state: "done" | "next" | "open" };

/**
 * Today's items as an arch, left to right: finished ones first, then the next one. A stone turns
 * solid only when everything it stands for is finished.
 */
export function archStones(done: number, total: number): { stones: ArchStone[]; each: number } {
  const each = Math.max(1, Math.ceil(total / archLimit));
  const count = Math.ceil(total / each);
  const solid = done >= total ? count : Math.floor(done / each);
  // The first and last stones hang a little above the page below.
  const start = Math.max(0.245, Math.PI / (2 * Math.max(1, count)));
  const step = count > 1 ? (Math.PI - 2 * start) / (count - 1) : 0;
  const r = count > 1 ? Math.min(21, arch.radius * step * 0.4) : 21;
  return {
    each,
    stones: Array.from({ length: count }, (_, index) => {
      const angle = Math.PI - start - index * step;
      return {
        x: arch.x + arch.radius * Math.cos(angle),
        y: arch.y - arch.radius * Math.sin(angle),
        r: index === solid ? r * 1.18 : r,
        state: index < solid ? "done" : index === solid ? "next" : "open",
      };
    }),
  };
}

export type TodayFacts = {
  /** Open items on the page, or null while they are unread. */
  open: number | null;
  /** Finished today, null when that could not be read and undefined while it loads. */
  done: number | null | undefined;
  failed: boolean;
  next?: TaskWorkspaceItem | undefined;
};

const sentence = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** To-do's title, detail and arch. No arch without both counts of the day. */
export function todayPicture({ open, done, failed, next }: TodayFacts) {
  if (failed) return { title: "Today didn’t load", sky: "fog" as const };
  if (open === null || done === undefined)
    return { title: "Looking at your day", sky: "tasks" as const, waiting: true };
  const total = open + (done ?? 0);
  if (!total)
    return {
      // History leaves out finished tasks that someone else owns, so this claims only what is left.
      title: "Nothing left today",
      detail: done === null ? "What you finished couldn’t be counted." : undefined,
      sky: "fog" as const,
    };
  const estimate = next?.kind === "task" ? next.record.estimateMinutes : null;
  const { each } = archStones(done ?? 0, total);
  return {
    title: open ? `${open.toLocaleString("en-US")} left today` : "All done for today",
    detail:
      [
        next && sentence(`Next, ${next.record.title}`),
        estimate &&
          `About ${estimate < 60 ? `${estimate} ${estimate === 1 ? "minute" : "minutes"}` : formatEstimate(estimate)}.`,
        done === null && "What you finished couldn’t be counted.",
        each > 1 && `Each stone is up to ${each} items.`,
      ]
        .filter(Boolean)
        .join(" ") || undefined,
    sky: "tasks" as const,
    arch: { done, total },
  };
}

/**
 * Whether a finished item was one of today's: finished in this day, planned or due by its end
 * (which is what To-do lists), and not someone else's.
 */
export function finishedToday(
  item: TaskWorkspaceItem,
  day: { from: string; to: string; date: string },
  userId: string | undefined,
) {
  const { completedAt, dueAt } = item.record;
  if (!completedAt) return false;
  const by = (at: string | null | undefined) => !!at && Date.parse(at) < Date.parse(day.to);
  const planned =
    item.kind === "task" &&
    ((!!item.record.workDay && item.record.workDay <= day.date) || by(item.record.scheduledAt));
  if (!planned && !by(dueAt)) return false;
  if (item.kind === "task") {
    if (item.record.lifecycle !== "completed") return false;
    if (item.record.assigneeUserId && item.record.assigneeUserId !== userId) return false;
  }
  const at = Date.parse(completedAt);
  return at >= Date.parse(day.from) && at < Date.parse(day.to);
}

type Point = { x: number; y: number };
/** The way up, as cubic curves from the foot to the top. */
const trail: [Point, Point, Point, Point][] = [
  [
    { x: 28, y: 199 },
    { x: 66, y: 203 },
    { x: 98, y: 202 },
    { x: 128, y: 190 },
  ],
  [
    { x: 128, y: 190 },
    { x: 158, y: 178 },
    { x: 172, y: 174 },
    { x: 196, y: 146 },
  ],
  [
    { x: 196, y: 146 },
    { x: 220, y: 118 },
    { x: 236, y: 106 },
    { x: 246, y: 82 },
  ],
  [
    { x: 246, y: 82 },
    { x: 256, y: 58 },
    { x: 266, y: 48 },
    { x: 280, y: 30 },
  ],
];
const trailPoints = [
  trail[0][0],
  ...trail.flatMap(([a, b, c, d]) =>
    Array.from({ length: 24 }, (_, index) => {
      const s = (index + 1) / 24;
      const at = (key: "x" | "y") =>
        (1 - s) ** 3 * a[key] +
        3 * (1 - s) ** 2 * s * b[key] +
        3 * (1 - s) * s ** 2 * c[key] +
        s ** 3 * d[key];
      return { x: at("x"), y: at("y") };
    }),
  ),
];

const line = (points: Point[]) =>
  points.map(({ x, y }, index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");

/** Where a share of the way (0 to 1) is on the trail, with the parts behind and ahead of it. */
export function climb(share: number) {
  const lengths = trailPoints.map((point, index) => {
    const before = trailPoints[index - 1];
    return before ? Math.hypot(point.x - before.x, point.y - before.y) : 0;
  });
  const goal = Math.min(1, Math.max(0, share)) * lengths.reduce((sum, length) => sum + length, 0);
  let walked = 0;
  let index = 1;
  while (index < trailPoints.length - 1 && walked + lengths[index] < goal)
    walked += lengths[index++];
  const from = trailPoints[index - 1];
  const to = trailPoints[index];
  const part = Math.min(1, (goal - walked) / lengths[index]);
  const you = { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
  return {
    you,
    behind: line([...trailPoints.slice(0, index), you]),
    ahead: line([you, ...trailPoints.slice(index)]),
  };
}

/** An amount short enough for the drawing: without its unit, then rounded, when it is long. */
export function shortAmount(value: number, unit: string | null) {
  const whole = amountText(value, unit);
  if (whole.length <= 10) return whole;
  const plain = amountText(value, null);
  if (plain.length <= 9 && unit !== "$") return plain;
  const money = unit === "$" ? ({ style: "currency", currency: "USD" } as const) : {};
  return new Intl.NumberFormat("en-US", {
    ...money,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

/** The two names on the mountain: where the person is and what the top is. */
export function goalLabels(goal: { progress: number; measure: GoalMeasure | null }) {
  const { measure, progress } = goal;
  return {
    top: measure ? shortAmount(measure.target, measure.unit) : "100%",
    // At the top there is only one place to name.
    you:
      progress >= 100
        ? undefined
        : measure
          ? shortAmount(measure.current, measure.unit)
          : `${progress}%`,
  };
}

/** The goal on the mountain: the first active one that can say how far it is. */
export const climbingGoal = (goals: readonly Goal[]) =>
  goals.find((goal) => goal.status === "active" && showsProgress(goal));

/** Keeps up with a straight line from the day the goal was set to its date. */
function onPace(goal: Goal, today: string) {
  if (!goal.targetDate) return false;
  const start = Date.parse(goal.createdAt.slice(0, 10));
  const all = Date.parse(goal.targetDate) - start;
  const gone = Date.parse(today) - start;
  return gone > 0 && gone <= all && goal.progress > 0 && goal.progress / 100 >= gone / all;
}

/** "42% of the way, and on pace", or "with 15 weeks left until April 12." A passed date is stated, never scolded. */
export function climbDetail(goal: Goal, today: string) {
  const way = `${goal.progress}% of the way`;
  if (!goal.targetDate) return `${way}.`;
  if (onPace(goal, today)) return `${way}, and on pace`;
  const date = goalDay(goal.targetDate, today);
  const left = timeLeft(goal.targetDate, today);
  if (left === null) return `${way}. The date was ${date}.`;
  if (left === "today" || left === "tomorrow") return `${way}. The date is ${left}.`;
  return `${way}, with ${left} left until ${date}.`;
}

/** Days of the week that are over. */
const daysOver = (habit: TrackedHabit) => {
  const today = habitToday(habit)?.date;
  return today ? habit.week.days.filter((day) => day.date < today).length : 0;
};
const underPace = (habit: TrackedHabit) =>
  habit.week.completed < Math.round((habit.daysPerWeek * daysOver(habit)) / 7);

/** Behind the pace its own target sets: the same rule nohmi uses before it suggests a time. */
export function habitBehind(habit: TrackedHabit) {
  return (
    daysOver(habit) >= 3 &&
    localDateToIso(localDateAt(new Date(habit.createdAt), habit.week.timeZone)) <
      habit.week.start &&
    underPace(habit)
  );
}

/** Praise needs something done: a new habit or a new week is neither on track nor behind. */
const habitOnTrack = (habit: TrackedHabit) => habit.week.completed > 0 && !underPace(habit);

const habitLeft = (habit: TrackedHabit) => Math.max(0, habit.daysPerWeek - habit.week.completed);

/** Days that can still count, with today until it is logged. */
const daysToGo = (habit: TrackedHabit) =>
  habit.week.days.filter((day) => day.state === "upcoming").length +
  (habitToday(habit)?.state === "open" ? 1 : 0);

const names = ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const counted = (value: number) => names[value] ?? String(value);

/** Habits that count this week, and how many of them keep up with their own target. */
export function habitPace(habits: readonly TrackedHabit[]) {
  const going = habits.filter((habit) => !habit.archived && !habit.paused);
  const behind = going.filter(habitBehind).length;
  return {
    going: going.length,
    behind,
    onTrack: going.filter(habitOnTrack).length,
    /** Days still to log this week, across every habit. */
    left: going.reduce((sum, habit) => sum + habitLeft(habit), 0),
    days: Math.max(0, ...going.filter((habit) => habitLeft(habit) > 0).map(daysToGo)),
    full: going.filter((habit) => habit.week.completed >= habit.daysPerWeek).length,
  };
}

/** The Habits page in one sentence. Without a habit to count it is only the page's name. */
export function habitsTitle(habits: readonly TrackedHabit[]) {
  const { going, behind, onTrack, full, left, days } = habitPace(habits);
  if (!going) return "Habits";
  if (full === going) return going === 1 ? "Done for this week" : "All done for this week";
  if (!behind && onTrack < going)
    return `${left} left this week${days ? `, ${days} ${days === 1 ? "day" : "days"} to go` : ""}`;
  if (!behind)
    return going === 1 ? "On track this week" : `All ${counted(going).toLowerCase()} on track`;
  return onTrack
    ? `${counted(onTrack)} on track, ${counted(behind).toLowerCase()} to rescue`
    : `${counted(behind)} to rescue this week`;
}
