/**
 * Times as a person reads them: "5 min ago", "in 3h", "Oct 25", "Today at 8:00 PM". Never a raw
 * locale stamp such as "10/25/2026, 8:00:00 PM".
 */
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

function span(ms: number) {
  const minutes = Math.max(1, Math.round(ms / minute));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(ms / hour);
  return hours < 24 ? `${hours}h` : `${Math.round(ms / day)}d`;
}

/** "in 3h", "5 min ago" or "just now". A week or more away reads as the date. */
export function relativeTime(value: string, now = Date.now()) {
  const away = Date.parse(value) - now;
  if (Number.isNaN(away)) return "Unknown";
  if (Math.abs(away) < minute) return "just now";
  if (Math.abs(away) >= 7 * day) return shortDate(value, now);
  return away > 0 ? `in ${span(away)}` : `${span(-away)} ago`;
}

/** "Oct 25", or "Oct 25, 2025" outside the current year. */
export function shortDate(value: string, now = Date.now(), timeZone?: string) {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "Unknown";
  const year = (date: Date) => date.toLocaleDateString("en-US", { year: "numeric", timeZone });
  return at.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone,
    ...(year(at) === year(new Date(now)) ? {} : { year: "numeric" }),
  });
}

/** "Today at 8:00 PM", "Tomorrow at 9:15 AM" or "Oct 25 at 8:00 PM", for a time that matters exactly. */
export function dayAndTime(value: string, now = Date.now(), timeZone?: string) {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "Unknown";
  // Whole calendar days: a day with a clock change is 23 or 25 hours long.
  const date = (time: Date) => Date.parse(time.toLocaleDateString("en-CA", { timeZone })) / day;
  const names: Record<string, string> = { "-1": "Yesterday", "0": "Today", "1": "Tomorrow" };
  const name = names[date(at) - date(new Date(now))];
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  return `${name ?? shortDate(value, now, timeZone)} at ${time}`;
}

/** The same day and time in the middle of a sentence: "Move to today at 8:00 PM?". */
export const dayAndTimeInSentence = (value: string, now = Date.now(), timeZone?: string) =>
  dayAndTime(value, now, timeZone).replace(/^(Today|Yesterday|Tomorrow)/, (name) =>
    name.toLowerCase(),
  );
