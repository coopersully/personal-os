import { icalendarAllDayDates } from "@personal-os/connectors";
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
  // An older normalizer could turn a floating DATE into the prior UTC day east of UTC. The
  // stored iCalendar document still holds the provider's own DATE values.
  if (provider === "icloud" && typeof raw.data === "string") return icalendarAllDayDates(raw.data);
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
