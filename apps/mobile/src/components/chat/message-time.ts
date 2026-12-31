import { localDateAt, localDateToIso } from "@personal-os/domain";

/** "7:02 AM" today, "Mon 7:02 AM" this week and "Dec 3, 7:02 AM" before that. */
export function messageTime(at: string, timeZone: string, now = new Date()) {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(undefined, { ...options, timeZone }).format(new Date(at));
  const day = (instant: Date) => localDateToIso(localDateAt(instant, timeZone));
  const time = format({ hour: "numeric", minute: "2-digit" });
  const days = Math.round((Date.parse(day(now)) - Date.parse(day(new Date(at)))) / 86_400_000);
  if (days <= 0) return time;
  return days < 7
    ? `${format({ weekday: "short" })} ${time}`
    : `${format({ month: "short", day: "numeric" })}, ${time}`;
}
