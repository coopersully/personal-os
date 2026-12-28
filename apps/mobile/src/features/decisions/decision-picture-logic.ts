import type { HabitSuggestion, TrackedHabit } from "@personal-os/domain";

/** What the pictures on decision cards work out before they draw. */

/** An instant as the short parts a picture has room for: "Fri", "19", "3:30 PM". */
export function dayParts(at: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).formatToParts(new Date(at));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const minute = part("minute");
  return {
    weekday: part("weekday"),
    day: part("day"),
    time: `${part("hour")}${minute === "00" ? "" : `:${minute}`} ${part("dayPeriod")}`,
  };
}

const hour = 3_600_000;
const dayKey = (at: number, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(at));
/** The minutes past the hour there, which aren't those of UTC everywhere. */
const pastHour = (at: number, timeZone: string) =>
  Number(new Intl.DateTimeFormat("en-US", { minute: "numeric", timeZone }).format(new Date(at))) *
  60_000;

/**
 * The stretch of one day that holds both times, as fractions of its width. Null when they fall on
 * different days, or are so near or far apart that the two would overlap or shrink to nothing.
 */
export function rulerFor({
  from,
  to,
  endsAt,
  timeZone,
}: {
  from: string;
  to: string;
  endsAt?: string | null | undefined;
  timeZone: string;
}) {
  const [before, after] = [Date.parse(from), Date.parse(to)];
  if (dayKey(before, timeZone) !== dayKey(after, timeZone)) return null;
  const apart = Math.abs(before - after);
  const length = Math.min(Math.max(hour, endsAt ? Date.parse(endsAt) - after : hour), 2 * hour);
  if (apart < length || apart > 7 * hour) return null;
  const first = Math.min(before, after);
  const start = first - (pastHour(first, timeZone) || hour / 2);
  const span = Math.max(before, after) + length + hour / 2 - start;
  const place = (at: number) => (at - start) / span;
  const every = span > 6 * hour ? 2 : 1;
  const firstHour = start + ((hour - pastHour(start, timeZone)) % hour);
  const hours: { at: number; label: string }[] = [];
  for (let at = firstHour; at <= start + span; at += every * hour) {
    const part = place(at);
    // A label at either edge would be cut off by the strip.
    if (part > 0.04 && part < 0.96)
      hours.push({ at: part, label: dayParts(new Date(at).toISOString(), timeZone).time });
  }
  const block = (at: number) => ({
    at: place(at),
    width: length / span,
    label: dayParts(new Date(at).toISOString(), timeZone).time.replace(/ [AP]M$/, ""),
  });
  return { hours, from: block(before), to: block(after) };
}

/** The habit's own week with the offered day marked, or nothing when it covers another week. */
export function offeredWeek(suggestion: HabitSuggestion, habit: TrackedHabit | undefined) {
  if (habit?.week.start !== suggestion.weekStart) return null;
  const offered = dayKey(Date.parse(suggestion.startsAt), suggestion.timeZone);
  return habit.week.days.map(({ date, state }) => ({
    key: date,
    letter: new Date(`${date}T12:00:00Z`)
      .toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })
      .slice(0, 1),
    done: state === "logged",
    offered: date === offered && state !== "logged",
  }));
}
