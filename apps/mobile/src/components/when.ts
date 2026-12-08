/**
 * Times as a person reads them: "5 min ago", "in 3h", "Oct 25", "Today at 8:00 PM". Never a raw
 * locale stamp such as "10/25/2026, 8:00:00 PM", and never a value that needs truncating.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function span(ms: number) {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MINUTE))} min`;
  if (ms < DAY) return `${Math.round(ms / HOUR)}h`;
  return `${Math.round(ms / DAY)}d`;
}

/** "in 3h", "5 min ago", "just now"; a week or more away falls back to the day. */
export function relative(value: string | Date, now: number = Date.now()) {
  const at = typeof value === "string" ? new Date(value) : value;
  const delta = at.getTime() - now;
  if (Number.isNaN(delta)) return "Unknown";
  if (Math.abs(delta) < MINUTE) return "just now";
  if (Math.abs(delta) >= 7 * DAY) return day(at, now);
  return delta > 0 ? `in ${span(delta)}` : `${span(-delta)} ago`;
}

/** "Oct 25", or "Oct 25, 2025" outside the current year. */
export function day(value: string | Date, now: number = Date.now(), timeZone?: string) {
  const at = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(at.getTime())) return "Unknown";
  const year = (date: Date) =>
    date.toLocaleDateString("en-US", { year: "numeric", ...(timeZone ? { timeZone } : {}) });
  return at.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(year(at) === year(new Date(now)) ? {} : { year: "numeric" }),
    ...(timeZone ? { timeZone } : {}),
  });
}

/** "Today at 8:00 PM", "Yesterday at 9:15 AM", "Oct 25 at 8:00 PM". */
export function moment(value: string | Date, now: number = Date.now(), timeZone?: string) {
  const at = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(at.getTime())) return "Unknown";
  const zone = timeZone ? { timeZone } : {};
  const key = (date: Date) => date.toLocaleDateString("en-CA", zone);
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...zone });
  const label =
    key(at) === key(new Date(now))
      ? "Today"
      : key(at) === key(new Date(now - DAY))
        ? "Yesterday"
        : key(at) === key(new Date(now + DAY))
          ? "Tomorrow"
          : day(at, now, timeZone);
  return `${label} at ${time}`;
}

/** A wall-clock "HH:MM" as "8 AM" or "8:30 PM". */
export function clock(value: string) {
  const [hours = 0, minutes = 0] = value.split(":").map(Number);
  const suffix = hours < 12 ? "AM" : "PM";
  const hour = hours % 12 || 12;
  return minutes ? `${hour}:${String(minutes).padStart(2, "0")} ${suffix}` : `${hour} ${suffix}`;
}

/** "ET" for America/New_York; the IANA name only when no short name exists. */
export function zoneName(timeZone: string, at: Date = new Date()) {
  try {
    const short = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value;
    if (!short) return timeZone;
    // "EST"/"EDT" read as one zone across the year.
    return /^[A-Z][SD]T$/.test(short) ? `${short[0]}T` : short;
  } catch {
    return timeZone;
  }
}
