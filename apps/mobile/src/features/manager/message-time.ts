import { localDateAt, localDateToIso } from "@personal-os/domain";

type Sent = { direction: string; occurredAt: string };

/**
 * Which messages show their time: the agent's last one before the person answers, and any message
 * followed by a pause of an hour or more. Times on every bubble would be noise.
 */
export function showsTime(messages: readonly Sent[], index: number) {
  const message = messages[index];
  const next = messages[index + 1];
  if (!message || !next) return false;
  return (
    (message.direction !== "inbound" && next.direction === "inbound") ||
    Date.parse(next.occurredAt) - Date.parse(message.occurredAt) >= 3_600_000
  );
}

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
