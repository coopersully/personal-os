/**
 * Today setup and the daily morning notification (decided December 7, 2026).
 *
 * The morning notification goes out once a day at the person's morning time in their planning
 * time zone, quiet days included ("You're clear"). It is on by default at 7:30 with an off switch.
 * Its text comes from the Today glance and stays counts-only: a locked phone shows it, and titles
 * on locked surfaces are an opt-in that does not exist yet.
 *
 * Setup runs once per account on the real briefing. Its progress is stored server-side so a second
 * device does not ask again.
 */

import { z } from "zod";
import { isoDateTimeSchema } from "./common.js";
import { localDateAt, localDateToIso, parseLocalDate, scheduledLocalInstant } from "./time.js";
import {
  type TodayGlance,
  type TodayGlanceWorkspace,
  todayGlanceVerdictLine,
} from "./today-glance.js";
import { workspaceAgentKeys } from "./workspace-agents.js";

/** 7:30 in the morning, as minutes after local midnight. */
export const TODAY_MORNING_DEFAULT_MINUTE = 7 * 60 + 30;
/**
 * How long after the morning time a missed send (server restart, outage) may still go out. Past
 * it, the day is skipped rather than delivering a "morning" briefing in the afternoon.
 */
export const TODAY_MORNING_GRACE_MINUTES = 180;
/** Most short items after the verdict line in the notification body. */
export const TODAY_MORNING_ITEM_LIMIT = 3;

const minuteSchema = z.int().min(0).max(1439);

export const todayMorningBriefingSchema = z.object({
  enabled: z.boolean(),
  /** Minutes after local midnight in the person's planning time zone. */
  minute: minuteSchema,
});
export type TodayMorningBriefing = z.infer<typeof todayMorningBriefingSchema>;

export const todayMorningBriefingUpdateSchema = z
  .object({ enabled: z.boolean().optional(), minute: minuteSchema.optional() })
  .strict()
  .refine((value) => value.enabled !== undefined || value.minute !== undefined, {
    message: "Change the switch or the time.",
  });
export type TodayMorningBriefingUpdate = z.infer<typeof todayMorningBriefingUpdateSchema>;

/** One alert when a Today choice is about to close. Off by default. */
export const todayDecisionAlertsSchema = z.object({ enabled: z.boolean() }).strict();
export type TodayDecisionAlerts = z.infer<typeof todayDecisionAlertsSchema>;

/** Counts only, like every locked surface: `count` choices in Today stop being useful soon. */
export function decisionAlertBody(count: number): string {
  return count === 1
    ? "1 decision closes soon. Open Today to answer."
    : `${count} decisions close soon. Open Today to answer.`;
}

/**
 * - `not_started`: the sequence has never opened for this account.
 * - `seen`: it opened and was left before the finish screen. Defaults stand: briefing at 7:30,
 *   rituals off. It does not show again.
 * - `completed`: the person reached "You're set up".
 */
export const todaySetupStatusSchema = z.enum(["not_started", "seen", "completed"]);
export type TodaySetupStatus = z.infer<typeof todaySetupStatusSchema>;

/**
 * Which agents have an active hourly automation, by registry key. The coordinator ("nohmi") is
 * offered first during setup; each workspace agent that isn't added is offered after it
 * (decided December 8).
 */
export const todaySetupAgentsSchema = z.object(
  Object.fromEntries(workspaceAgentKeys.map((key) => [key, z.boolean()])) as Record<
    (typeof workspaceAgentKeys)[number],
    z.ZodBoolean
  >,
);
export type TodaySetupAgents = z.infer<typeof todaySetupAgentsSchema>;

export const todaySetupSchema = z.object({
  morningBriefing: todayMorningBriefingSchema,
  decisionAlerts: todayDecisionAlertsSchema,
  status: todaySetupStatusSchema,
  /**
   * When Today asked "Is this the right order for today?" after an agent was added, or null.
   * Seam: no other workspace records an interrupt question yet, so only Today's own ask counts.
   */
  agentOrderAskedAt: isoDateTimeSchema.nullable(),
  /**
   * Whether any workspace is set up: Mail, a provider calendar or a Finances account is
   * connected, or Tasks/Reminders holds at least one record. Setup is offered and the morning
   * briefing is sent only once this is true. Null when it could not be checked; treat that as
   * "not yet", never as set up.
   */
  workspaceSetUp: z.boolean().nullable(),
  agents: todaySetupAgentsSchema,
});
export type TodaySetup = z.infer<typeof todaySetupSchema>;

export const todaySetupStepSchema = z
  .object({ step: z.enum(["seen", "completed", "agent_order_asked"]) })
  .strict();
export type TodaySetupStep = z.infer<typeof todaySetupStepSchema>;

/** "7:30 AM" for a minute of the day. */
export function formatMorningMinute(minute: number): string {
  const hour = Math.floor(minute / 60);
  const rest = (minute % 60).toString().padStart(2, "0");
  return `${hour % 12 === 0 ? 12 : hour % 12}:${rest} ${hour < 12 ? "AM" : "PM"}`;
}

/** Local calendar date and minute of the day at an instant, or null for an unusable zone. */
export function localClockAt(
  instant: Date,
  timeZone: string,
): { date: string; minute: number } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(instant);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    const minute = Number(parts.find((part) => part.type === "minute")?.value);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return { date: localDateToIso(localDateAt(instant, timeZone)), minute: hour * 60 + minute };
  } catch {
    return null;
  }
}

/**
 * The local date whose morning briefing is due at `instant`, or null when none is.
 *
 * The first occurrence starts the elapsed grace period, including across a repeated hour.
 * A nonexistent minute starts at the first valid minute after the gap. Never cross local dates.
 */
export function morningBriefingDueDate(
  instant: Date,
  timeZone: string,
  minute: number,
  graceMinutes = TODAY_MORNING_GRACE_MINUTES,
): string | null {
  const clock = localClockAt(instant, timeZone);
  if (!clock) return null;
  const start = scheduledLocalInstant(parseLocalDate(clock.date), minute, timeZone);
  if (start === null) return null;
  const elapsed = instant.getTime() - Date.parse(start);
  return elapsed >= 0 && elapsed < graceMinutes * 60_000 ? clock.date : null;
}

const workspaceLabel: Record<TodayGlanceWorkspace, string> = {
  tasks: "Tasks",
  calendar: "Calendar",
  mail: "Mail",
  finances: "Finances",
};

/**
 * The notification body: the verdict line, then up to three counts-only items. It never names a
 * record, sender, amount or event title, because the lock screen shows it.
 *
 * Returns null when the glance has no connected source. The API also suppresses the briefing
 * before any workspace is set up (`TodaySetup.workspaceSetUp`): an empty notification would nag.
 */
export function morningBriefingBody(glance: TodayGlance): string | null {
  const { verdict } = glance;
  if (verdict.kind === "not_set_up") return null;
  // "Today" is the day the glance was read, so a check from yesterday says so.
  const line = todayGlanceVerdictLine(verdict, glance.timeZone, new Date(glance.generatedAt));
  // A stale result only says when it last checked; it never implies the day is clear.
  if (verdict.kind === "stale") return line;
  const items: string[] = [];
  const listed = glance.needsYou.length;
  if (verdict.kind === "needs_you" && listed === verdict.count) {
    const counts = new Map<TodayGlanceWorkspace, number>();
    for (const item of glance.needsYou)
      counts.set(item.workspace, (counts.get(item.workspace) ?? 0) + 1);
    for (const [workspace, count] of counts) items.push(`${workspaceLabel[workspace]} ${count}`);
  }
  const open = glance.checklist.filter((item) => !item.done).length;
  if (open > 0) items.push(open === 1 ? "1 on today's list" : `${open} on today's list`);
  if (glance.handledCount > 0) items.push(`${glance.handledCount} handled for you`);
  const shown = items.slice(0, TODAY_MORNING_ITEM_LIMIT);
  return shown.length ? `${line}\n${shown.join(" · ")}` : line;
}
