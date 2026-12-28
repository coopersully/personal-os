/**
 * Today's title and the line under it. The title is the most important text on the page, so it
 * says what kind of day it is, never a count of needs or when something was last checked. A source
 * that fell behind is an alert below (`todaySourceAlerts`), and it stops the title from calling the
 * day clear.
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

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const numbers = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const numberWord = (count: number) => numbers[count] ?? String(count);
/** A longer name would push the rest of the sentence off the first lines. */
const shortTitle = 32;

/** What the page says while the first look at the day is still on its way: "Good morning, Cooper". */
export function todayGreeting(name: string | undefined, now: Date, timeZone: string): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone }).format(now),
  );
  const part = hour < 4 || hour >= 18 ? "evening" : hour < 12 ? "morning" : "afternoon";
  const first = name?.trim().split(/\s+/)[0];
  return `Good ${part}${first ? `, ${first}` : ""}`;
}

type HeadlineGlance = Pick<
  TodayGlance,
  | "verdict"
  | "nextEvent"
  | "eventsLeft"
  | "day"
  | "needsYou"
  | "more"
  | "decisions"
  | "agentConnected"
  | "timeZone"
  | "tomorrowEvent"
>;

/** What the calendar still holds: "Lunch at 12:30, then two more." */
function calendarSentence(glance: HeadlineGlance, event: TodayGlanceNextEvent | null) {
  if (!event) return null;
  const at = shortClock(event.startsAt, glance.timeZone);
  const title = eventTitle(event);
  const opening = capital(title);
  const named = title.length <= shortTitle;
  const count = Math.max(1, glance.eventsLeft ?? 1);
  // An older server sends no count, so nothing is said about what follows the next event.
  if (glance.eventsLeft === undefined) return named ? `${opening} at ${at}.` : `Next up at ${at}.`;
  if (count === 1)
    return named ? `${opening} at ${at}, then you’re free.` : `One thing left today, at ${at}.`;
  return named
    ? `${opening} at ${at}, then ${numberWord(count - 1).toLowerCase()} more.`
    : `${numberWord(count)} things left today, starting at ${at}.`;
}

/** The one need worth naming: who is waiting first, then what is due, then what to decide. */
function needSentence(glance: HeadlineGlance) {
  const rows = glance.needsYou.filter((item) => item.kind !== "decision");
  const mail = rows.filter((item) => item.kind === "mail_thread");
  const people = [...new Set(mail.flatMap((item) => item.person ?? []))];
  const beyond = (workspace: string) =>
    glance.more?.find((entry) => entry.workspace === workspace)?.count ?? 0;
  if (mail.length) {
    const [first, second] = people;
    if (!first || people.length > 2 || beyond("mail"))
      return `${numberWord(mail.length + beyond("mail"))} emails need a reply.`;
    return second ? `${first} and ${second} are waiting on you.` : `${first} is waiting on you.`;
  }
  const tasks = rows.filter((item) => item.workspace === "tasks");
  const due = tasks.length + beyond("tasks");
  const [only] = tasks;
  if (due === 1 && only)
    return only.title.length <= shortTitle ? `“${only.title}” is due.` : "One task is due.";
  if (due) return `${numberWord(due)} tasks are due.`;
  const decisions = glance.agentConnected ? (glance.decisions?.length ?? 0) : 0;
  if (decisions)
    return decisions === 1
      ? "One quick decision is waiting."
      : `${numberWord(decisions)} quick decisions are waiting.`;
  const [other] = rows;
  return other ? `${other.title}.` : null;
}

/**
 * The day in a sentence. The coordinator writes it when there is one; otherwise it is put together
 * from the calendar and the one need worth naming. It never counts everything that needs the
 * person, which says nothing about the day. `also` is something outside the workspaces that needs
 * the person: it takes the place of an all-clear and of nothing else.
 */
export function todayHeadline(
  glance: HeadlineGlance,
  now: Date,
  also: string | null = null,
): TodayHeadline {
  const { verdict, timeZone } = glance;
  if (verdict.kind === "not_set_up" || verdict.kind === "no_access")
    return { title: todayGlanceVerdictLine(verdict, timeZone, now), detail: null };
  // A cached glance can outlive its event; one that has started is no longer what comes next.
  const event =
    glance.nextEvent && Date.parse(glance.nextEvent.startsAt) > now.getTime()
      ? glance.nextEvent
      : null;
  const { tomorrowEvent } = glance;
  const evening = isTodayEvening(now, timeZone);
  const tomorrow =
    !event && evening && tomorrowEvent
      ? `Tomorrow starts at ${shortClock(tomorrowEvent.startsAt, timeZone)} with ${eventTitle(tomorrowEvent)}.`
      : null;
  if (glance.day)
    return {
      title: glance.day.sentence,
      detail: event
        ? `${capital(eventTitle(event))} at ${shortClock(event.startsAt, timeZone)}.${leave(event, timeZone)}`
        : tomorrow,
    };
  const calendar = calendarSentence(glance, event);
  const need = needSentence(glance);
  const place = event?.location ? `At ${event.location}.` : "";
  const detail = event ? `${place}${leave(event, timeZone)}`.trim() || null : tomorrow;
  if (calendar || need)
    return {
      title: [calendar, need].filter(Boolean).join(" "),
      detail,
    };
  if (verdict.count > 0) return { title: "A few things are waiting in your workspaces.", detail };
  // Something has not been checked, so this is not an all-clear.
  if (verdict.kind === "stale")
    return {
      title: also ? `${also} Not everything is checked yet.` : "Nothing needs you so far.",
      detail,
    };
  if (also) return { title: also, detail };
  if (evening) return { title: "Nothing left for today.", detail };
  // Without a calendar to read there is nothing to say about it.
  return {
    title:
      glance.eventsLeft === 0
        ? "Nothing left on your calendar, and nothing needs you."
        : "Nothing needs you today.",
    detail,
  };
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
