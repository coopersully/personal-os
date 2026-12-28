/**
 * The Today glance: one small, read-only answer to "what needs me today, and is everything else
 * fine?" It feeds Today, widgets, the morning notification, the Mac menu bar and Siri, so every
 * surface tells the same story from the same server computation.
 *
 * Today owns no records. Each row points at its workspace record by `workspace`, `recordId` and an
 * app path; acting on a row goes through that workspace's own API.
 *
 * Honest coverage is part of the contract: every source reports when it was last checked and
 * whether it is covered. An unconnected or failed source is never counted as clear, and a stale
 * result replaces the verdict with "Last checked 6:10".
 *
 * The payload is versioned because native widgets cache it and decode it outside the app. Add
 * optional fields within a version; anything that would break an older decoder bumps `version`.
 * One exception was made before any client decoded version 1: the `no_access` verdict kind and
 * the required `verdict.uncheckedWorkspace` field were added within it. From now on any new verdict
 * kind or required field bumps `version`.
 */

import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { addLocalDays, type LocalDate, localDateAt } from "./time.js";
import { decisionRevisionSchema } from "./workspace-decision.js";

export const TODAY_GLANCE_VERSION = 1;
/** Most rows "needs you" shows, across all workspaces. */
export const TODAY_GLANCE_NEEDS_YOU_LIMIT = 5;
/** Most Tasks daily-checklist items Today shows. */
export const TODAY_GLANCE_CHECKLIST_LIMIT = 3;

export const todayGlanceWorkspaceSchema = z.enum(["tasks", "calendar", "mail", "finances"]);
export type TodayGlanceWorkspace = z.infer<typeof todayGlanceWorkspaceSchema>;

/**
 * - `covered`: checked recently enough to speak for this source.
 * - `stale`: connected, but the last successful check is too old to call clear.
 * - `failed`: connected, and the latest check failed or needs reconnection.
 * - `not_connected`: the person has not set this workspace up.
 * - `no_access`: the caller's grant cannot read this workspace (agents, Siri with limited scope).
 */
export const todayGlanceCoverageSchema = z.enum([
  "covered",
  "stale",
  "failed",
  "not_connected",
  "no_access",
]);
export type TodayGlanceCoverage = z.infer<typeof todayGlanceCoverageSchema>;

export const todayGlanceSourceSchema = z.object({
  workspace: todayGlanceWorkspaceSchema,
  coverage: todayGlanceCoverageSchema,
  /** When this source last finished a successful check, or null before the first one. */
  checkedAt: isoDateTimeSchema.nullable(),
});
export type TodayGlanceSource = z.infer<typeof todayGlanceSourceSchema>;

/**
 * Fixed-rule order with no agent: overdue, then timed today, then due today. Mail rows use Mail's
 * plain rules and sort as `due_today` by waiting time. `decision` rows exist only with an agent.
 */
export const todayGlanceUrgencySchema = z.enum(["overdue", "timed_today", "due_today", "decision"]);
export type TodayGlanceUrgency = z.infer<typeof todayGlanceUrgencySchema>;

export const todayGlanceItemSchema = z.object({
  /** Stable across refreshes for the same record, so widgets and Undo can address it. */
  id: z.string().min(1),
  workspace: todayGlanceWorkspaceSchema,
  kind: z.enum(["task", "reminder", "mail_thread", "event", "finance_review", "decision"]),
  recordId: idSchema,
  title: z.string(),
  /** One useful line of context, for example "Due 3:00 PM" or "From Dana · waiting 2 days". */
  context: z.string().nullable(),
  urgency: todayGlanceUrgencySchema,
  /** The moment that orders the row: due time, event start or waiting-since. */
  at: isoDateTimeSchema.nullable(),
  /** The last moment acting on this row is still useful, when a source gives one. */
  actBy: isoDateTimeSchema.nullable().optional(),
  /** In-app path; native clients prefix `personal-os://`. */
  path: z.string().startsWith("/"),
  /** What a glance surface may do without opening the app. */
  action: z.enum(["complete", "yes_no", "open"]),
  /** Absent on legacy snapshots. Never infer the current revision from a cached row. */
  decisionRevision: decisionRevisionSchema.optional(),
  /** An agent's one-line reason. Always null until an agent is connected. */
  reason: z.string().nullable(),
  /** Who is waiting, for a mail row whose title is only the subject. */
  person: z.string().min(1).optional(),
  /** Their address, so a mail row can carry the same picture and color as in Mail. */
  personAddress: z.string().min(1).optional(),
});
export type TodayGlanceItem = z.infer<typeof todayGlanceItemSchema>;

export const todayGlanceChecklistItemSchema = z.object({
  id: z.string().min(1),
  recordId: idSchema,
  kind: z.enum(["task", "reminder"]),
  title: z.string(),
  done: z.boolean(),
  path: z.string().startsWith("/"),
});
export type TodayGlanceChecklistItem = z.infer<typeof todayGlanceChecklistItemSchema>;

export const todayGlanceNextEventSchema = z.object({
  recordId: idSchema,
  title: z.string(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  location: z.string().nullable(),
  /** When to leave, or null when nohmi has no travel estimate; clients then show the start. */
  leaveBy: isoDateTimeSchema.nullable(),
  path: z.string().startsWith("/"),
});
export type TodayGlanceNextEvent = z.infer<typeof todayGlanceNextEventSchema>;

/** One thing already set for tomorrow: an event, or a task planned for or due that day. */
export const todayGlanceTomorrowItemSchema = z.object({
  recordId: idSchema,
  kind: z.enum(["event", "planned", "due"]),
  title: z.string(),
  at: isoDateTimeSchema,
  location: z.string().nullable(),
  path: z.string().startsWith("/"),
});
export type TodayGlanceTomorrowItem = z.infer<typeof todayGlanceTomorrowItemSchema>;
/** Most rows Today shows about tomorrow. */
export const TODAY_GLANCE_TOMORROW_LIMIT = 4;

export const todayGlanceMoneySchema = z.object({
  /** One plain line, for example "$420 left to spend this month". */
  text: z.string(),
  /** The same money spread over the days it has to last: "$42 a day until Friday". */
  daily: z.string().min(1).optional(),
  /** Finance's own verdict in two or three words: "You’re okay". */
  verdict: z.string().min(1).optional(),
  path: z.string().startsWith("/"),
});
export type TodayGlanceMoney = z.infer<typeof todayGlanceMoneySchema>;

/**
 * - `needs_you`: covered sources found items. `count` covers the caller's authorized scope.
 *   Agents with preview-only access count just those visible rows and receive incomplete
 *   review coverage. People and live coordinators retain the uncapped source count.
 * - `clear`: every connected source is covered and found nothing. Unconnected sources and sources
 *   the caller cannot read are listed in `sources` and are not part of the claim.
 * - `stale`: some connected source is stale or failed, so nohmi cannot say clear. Show
 *   "Last checked {lastCheckedAt}" instead of a verdict, or "Couldn't check {uncheckedWorkspace}"
 *   when that source has no successful check to name, plus any items already known.
 * - `not_set_up`: no workspace is connected yet, and the caller can read every workspace.
 * - `no_access`: nothing readable is connected, but the caller's grant hides at least one
 *   workspace, so nohmi cannot tell whether the person has set anything up.
 *
 * `no_access` was added before any client decoded version 1 (no widget, Siri intent or menu bar
 * shipped with it), so it stays within version 1 as a one-time exception. Any later new kind bumps
 * `version`.
 */
export const todayGlanceVerdictKindSchema = z.enum([
  "needs_you",
  "clear",
  "stale",
  "not_set_up",
  "no_access",
]);
export type TodayGlanceVerdictKind = z.infer<typeof todayGlanceVerdictKindSchema>;

export const todayGlanceVerdictSchema = z.object({
  kind: todayGlanceVerdictKindSchema,
  count: z.int().nonnegative(),
  /**
   * The oldest checked-at among connected sources. When stale, the oldest among the stale or
   * failed sources, so "Last checked 6:10" names the data that is actually behind. Null when a
   * lagging source has never checked successfully: a covered source's time would wrongly read
   * as if the lagging one had just been checked.
   */
  lastCheckedAt: isoDateTimeSchema.nullable(),
  /**
   * When stale with no time to name: the lagging source with no successful check. Added as a
   * required field within version 1 under the same one-time exception as `no_access`.
   */
  uncheckedWorkspace: todayGlanceWorkspaceSchema.nullable(),
});
export type TodayGlanceVerdict = z.infer<typeof todayGlanceVerdictSchema>;

export const todayGlanceSchema = z.object({
  version: z.literal(TODAY_GLANCE_VERSION),
  verdict: todayGlanceVerdictSchema,
  /** Assisted reviews can be incomplete even with healthy sources. Never identify a hidden source. */
  reviewCoverage: z.literal("incomplete").optional(),
  /** All current yes/no rows, including decisions below the glance limit. */
  decisions: z.array(todayGlanceItemSchema).optional(),
  needsYou: z.array(todayGlanceItemSchema).max(TODAY_GLANCE_NEEDS_YOU_LIMIT),
  /** Rows counted in the verdict but not listed here or in `decisions`, by workspace. */
  more: z
    .array(z.object({ workspace: todayGlanceWorkspaceSchema, count: z.int().positive() }))
    .optional(),
  /** Tasks daily-checklist seam: up to three items, checkable in place (writes to Tasks). */
  checklist: z.array(todayGlanceChecklistItemSchema).max(TODAY_GLANCE_CHECKLIST_LIMIT),
  nextEvent: todayGlanceNextEventSchema.nullable(),
  /** Timed events that have not started yet today, `nextEvent` included. */
  eventsLeft: z.int().nonnegative().optional(),
  /** The coordinator's one line about the day, sent only while everything it rests on holds. */
  day: z.object({ sentence: z.string().min(1) }).optional(),
  /** Tomorrow's first timed event. Sent only in the evening, when Today looks ahead. */
  tomorrowEvent: todayGlanceNextEventSchema.optional(),
  /** Tomorrow's first events and tasks in time order, sent with `tomorrowEvent`. */
  tomorrow: z.array(todayGlanceTomorrowItemSchema).max(TODAY_GLANCE_TOMORROW_LIMIT).optional(),
  money: todayGlanceMoneySchema.nullable(),
  /** Work handled for the person since local midnight: rule-filed mail, agent actions. */
  handledCount: z.int().nonnegative(),
  sources: z.array(todayGlanceSourceSchema),
  /** Agent-only features (ranking reasons, decision stack, ritual pre-fill) stay hidden when false. */
  agentConnected: z.boolean(),
  timeZone: z.string(),
  generatedAt: isoDateTimeSchema,
});
export type TodayGlance = z.infer<typeof todayGlanceSchema>;

const urgencyRank: Record<TodayGlanceUrgency, number> = {
  overdue: 0,
  timed_today: 1,
  due_today: 2,
  decision: 3,
};

/**
 * Fixed-rule order with no agent: overdue, then timed today, then due today, each oldest first.
 * Items without a time sort last within their group; ties keep the source order.
 */
export function orderTodayGlanceItems(items: readonly TodayGlanceItem[]): TodayGlanceItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const rank = urgencyRank[left.item.urgency] - urgencyRank[right.item.urgency];
      if (rank !== 0) return rank;
      const leftAt = left.item.at ? Date.parse(left.item.at) : Number.POSITIVE_INFINITY;
      const rightAt = right.item.at ? Date.parse(right.item.at) : Number.POSITIVE_INFINITY;
      if (leftAt !== rightAt) return leftAt < rightAt ? -1 : 1;
      return left.index - right.index;
    })
    .map(({ item }) => item);
}

/**
 * The verdict from the full (uncapped) item count and per-source coverage. A connected source
 * that is stale or failed always wins over "clear", so missing data never reads as an all-clear.
 */
export function todayGlanceVerdict(
  sources: readonly TodayGlanceSource[],
  count: number,
): TodayGlanceVerdict {
  const connected = sources.filter(
    (source) => source.coverage !== "not_connected" && source.coverage !== "no_access",
  );
  if (connected.length === 0) {
    // A scope-limited caller cannot see whether the hidden workspaces are set up.
    const hidden = sources.some((source) => source.coverage === "no_access");
    return {
      kind: hidden ? "no_access" : "not_set_up",
      count,
      lastCheckedAt: null,
      uncheckedWorkspace: null,
    };
  }
  const lagging = connected.filter((source) => source.coverage !== "covered");
  if (lagging.length > 0) {
    // The stale line names the source holding the verdict back, never a covered one: a covered
    // source's time would read as if the lagging one had been checked then.
    const unchecked = lagging.find((source) => source.checkedAt === null);
    return {
      kind: "stale",
      count,
      lastCheckedAt: unchecked ? null : oldestCheckedAt(lagging),
      uncheckedWorkspace: unchecked?.workspace ?? null,
    };
  }
  return {
    kind: count > 0 ? "needs_you" : "clear",
    count,
    lastCheckedAt: oldestCheckedAt(connected),
    uncheckedWorkspace: null,
  };
}

function oldestCheckedAt(sources: readonly TodayGlanceSource[]): string | null {
  return (
    sources
      .map((source) => source.checkedAt)
      .filter((value): value is string => value !== null)
      .sort((left, right) => Date.parse(left) - Date.parse(right))[0] ?? null
  );
}

const workspaceNames: Record<TodayGlanceWorkspace, string> = {
  tasks: "Tasks",
  calendar: "Calendar",
  mail: "Mail",
  finances: "Finances",
};

/**
 * The one-line verdict every surface shows or speaks, in the person's time zone. A last-checked
 * time from an earlier day names the day ("Last checked yesterday 6:10").
 */
export function todayGlanceVerdictLine(
  verdict: TodayGlanceVerdict,
  timeZone: string,
  now: Date = new Date(),
): string {
  switch (verdict.kind) {
    case "needs_you":
      return verdict.count === 1 ? "1 thing needs you" : `${verdict.count} things need you`;
    case "clear":
      return "You're clear";
    case "not_set_up":
      return "Set up a workspace to start your briefing";
    case "no_access":
      return "nohmi can't see your workspaces from here";
    case "stale": {
      if (!verdict.lastCheckedAt) {
        return verdict.uncheckedWorkspace
          ? `Couldn't check ${workspaceNames[verdict.uncheckedWorkspace]}`
          : "Not checked yet";
      }
      const checked = new Date(verdict.lastCheckedAt);
      const time = new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZone,
      })
        .format(checked)
        .replace(/\s?[AP]M$/, "");
      return `Last checked ${dayWords(checked, now, timeZone)}${time}`;
    }
  }
}

/** "" for today, "yesterday " for the day before, otherwise "Dec 5 ". */
export function dayWords(checked: Date, now: Date, timeZone: string): string {
  const key = ({ year, month, day }: LocalDate) => `${year}-${month}-${day}`;
  const checkedDay = key(localDateAt(checked, timeZone));
  const today = localDateAt(now, timeZone);
  if (checkedDay === key(today)) return "";
  if (checkedDay === key(addLocalDays(today, -1))) return "yesterday ";
  const date = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone });
  return `${date.format(checked)} `;
}
