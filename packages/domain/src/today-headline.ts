/**
 * Today's title and the line under it. The title is the most important text on the page, so it
 * says what the day needs, never when something was last checked. A source that fell behind is an
 * alert below (`todaySourceAlert`), and it stops the title from calling the day clear.
 */

import { localDateAt, localDateTimeToUtc, sameLocalDate } from "./time.js";
import {
  dayWords,
  type TodayGlance,
  type TodayGlanceNextEvent,
  type TodayGlanceSource,
  type TodayGlanceWorkspace,
  todayGlanceVerdictLine,
} from "./today-glance.js";

export type TodayHeadline = { title: string; detail: string | null };

/** From this local minute the day is winding down and Today looks at tomorrow. */
export const TODAY_EVENING_MINUTE = 18 * 60;
/** An event this close is what the needs have to fit around. */
const NEXT_UP_MS = 3 * 60 * 60_000;

/** "10:30": the page is about today, so the hour alone is never ambiguous for long. */
export function shortClock(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone })
    .format(new Date(at))
    .replace(/\s?[AP]M$/, "");
}

export function isTodayEvening(now: Date, timeZone: string): boolean {
  const evening = localDateTimeToUtc(localDateAt(now, timeZone), TODAY_EVENING_MINUTE, timeZone);
  return now.getTime() >= evening.getTime();
}

const eventTitle = (event: TodayGlanceNextEvent) => event.title.trim() || "an untitled event";
const leave = (event: TodayGlanceNextEvent, timeZone: string) =>
  event.leaveBy ? ` Leave by ${shortClock(event.leaveBy, timeZone)}.` : "";

export function todayHeadline(
  glance: Pick<
    TodayGlance,
    "verdict" | "nextEvent" | "decisions" | "agentConnected" | "timeZone" | "tomorrowEvent"
  >,
  now: Date,
): TodayHeadline {
  const { verdict, timeZone } = glance;
  if (verdict.kind === "not_set_up" || verdict.kind === "no_access")
    return { title: todayGlanceVerdictLine(verdict, timeZone, now), detail: null };
  // A cached glance can outlive its event; one that has started is no longer what comes next.
  const event =
    glance.nextEvent && Date.parse(glance.nextEvent.startsAt) > now.getTime()
      ? glance.nextEvent
      : null;
  const starts = event ? shortClock(event.startsAt, timeZone) : null;
  const soon = !!event && Date.parse(event.startsAt) - now.getTime() <= NEXT_UP_MS;
  const nextLine = event
    ? soon
      ? `Then ${eventTitle(event)}.${leave(event, timeZone)}`
      : `Next is ${eventTitle(event)} at ${starts}.${leave(event, timeZone)}`
    : null;
  const { count } = verdict;
  if (count > 0) {
    const decisions = glance.agentConnected ? (glance.decisions?.length ?? 0) : 0;
    if (decisions === count) {
      const quick = count === 1 ? "1 quick decision" : `${count} quick decisions`;
      return event && soon
        ? {
            title: `${quick}, then ${eventTitle(event)}`,
            detail: `${starts}${event.location ? ` at ${event.location}` : ""}.${leave(event, timeZone)}`,
          }
        : { title: quick, detail: nextLine };
    }
    const needs = count === 1 ? "1 thing needs you" : `${count} things need you`;
    return { title: soon ? `${needs} before ${starts}` : needs, detail: nextLine };
  }
  // Something has not been checked, so this is not an all-clear.
  if (verdict.kind === "stale") return { title: "Nothing needs you so far", detail: nextLine };
  if (event) return { title: `You’re clear until ${starts}`, detail: `Then ${eventTitle(event)}.` };
  if (isTodayEvening(now, timeZone)) {
    const { tomorrowEvent } = glance;
    return {
      title: "That’s everything for today",
      detail: tomorrowEvent
        ? `Tomorrow starts at ${shortClock(tomorrowEvent.startsAt, timeZone)} with ${eventTitle(tomorrowEvent)}.`
        : null,
    };
  }
  return { title: "You’re clear today", detail: null };
}

const sourceCopy: Record<TodayGlanceWorkspace, { name: string; missing: string }> = {
  tasks: { name: "Tasks", missing: "Some tasks may be missing from today." },
  calendar: { name: "Calendar", missing: "New events may be missing from today." },
  mail: { name: "Mail", missing: "New messages may be missing from today." },
  finances: { name: "Finances", missing: "New charges may be missing from today." },
};

export type TodaySourceAlert = {
  /** Changes when the source is checked again, so a dismissed alert returns for new trouble. */
  key: string;
  workspace: TodayGlanceWorkspace;
  title: string;
  detail: string;
};

/** The alert for each connected source that fell behind, in the order the server lists them. */
export function todaySourceAlerts(
  sources: readonly TodayGlanceSource[],
  timeZone: string,
  now: Date,
): TodaySourceAlert[] {
  return sources.flatMap((source) => {
    if (source.coverage !== "stale" && source.coverage !== "failed") return [];
    const { name, missing } = sourceCopy[source.workspace];
    const at = source.checkedAt;
    return [
      {
        key: `${source.workspace}:${at ?? "never"}`,
        workspace: source.workspace,
        title: at
          ? `${name} stopped updating ${updatedWhen(at, timeZone, now)}`
          : `Couldn’t check ${name}`,
        detail: missing,
      },
    ];
  });
}

/** "at 11:15" today, "yesterday" or "on Dec 5" before that. */
function updatedWhen(at: string, timeZone: string, now: Date) {
  const day = dayWords(new Date(at), now, timeZone).trim();
  if (!day) return `at ${shortClock(at, timeZone)}`;
  return day === "yesterday" ? day : `on ${day}`;
}

/** Whether an instant falls on the person's local today. */
export function isLocalToday(at: string, now: Date, timeZone: string): boolean {
  return sameLocalDate(localDateAt(new Date(at), timeZone), localDateAt(now, timeZone));
}
