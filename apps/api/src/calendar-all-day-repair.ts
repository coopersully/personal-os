import { normalizeProviderAllDayRange } from "@personal-os/domain";

/** Providers whose stored all-day rows can carry a legacy, timezone-shifted range. */
export const repairableAllDayProviders = ["google", "icloud"] as const;

/** The provider DATE pair kept in a mirror's raw payload, if it has one. */
function providerDates(provider: string, raw: Record<string, unknown>) {
  if (provider === "google") {
    const { start, end } = raw;
    if (
      start &&
      typeof start === "object" &&
      "date" in start &&
      typeof start.date === "string" &&
      end &&
      typeof end === "object" &&
      "date" in end &&
      typeof end.date === "string"
    )
      return { start: start.date, end: end.date };
    return null;
  }
  if (provider === "icloud" && typeof raw.data === "string") {
    // An older normalizer could turn a floating DATE into the prior UTC day east of UTC.
    // The stored iCalendar document still holds the provider's own DATE values.
    const date = (name: string) => {
      const match = new RegExp(
        `^${name}[^:\\r\\n]*VALUE=DATE[^:\\r\\n]*:(\\d{4})(\\d{2})(\\d{2})\\s*$`,
        "m",
      ).exec(raw.data as string);
      return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
    };
    const start = date("DTSTART");
    const end = date("DTEND");
    return start && end ? { start, end } : null;
  }
  return null;
}

/** Read repair for legacy provider mirrors; normal provider synchronization persists the same range. */
export function repairCalendarAllDayRange(row: {
  allDay: boolean;
  provider: string;
  startsAt: Date;
  endsAt: Date;
  raw?: Record<string, unknown> | null;
}): { startsAt: Date; endsAt: Date } {
  const original = { startsAt: row.startsAt, endsAt: row.endsAt };
  if (!row.allDay || !row.raw) return original;
  const dates = providerDates(row.provider, row.raw);
  if (!dates) return original;
  try {
    const range = normalizeProviderAllDayRange(dates.start, dates.end);
    // Only correct timezone-sized drift. A stale raw snapshot must not undo a reschedule.
    return Math.abs(range.startsAt.getTime() - row.startsAt.getTime()) < 86400000 &&
      Math.abs(range.endsAt.getTime() - row.endsAt.getTime()) < 86400000
      ? range
      : original;
  } catch {
    return original;
  }
}
