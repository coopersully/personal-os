import { normalizeProviderAllDayRange } from "@personal-os/domain";

/** Read repair for legacy Google mirrors; normal provider synchronization persists the same range. */
export function repairCalendarAllDayRange(row: {
  allDay: boolean;
  provider: string;
  startsAt: Date;
  endsAt: Date;
  raw?: Record<string, unknown> | null;
}): { startsAt: Date; endsAt: Date } {
  const original = { startsAt: row.startsAt, endsAt: row.endsAt };
  if (!row.allDay || row.provider !== "google" || !row.raw) return original;
  const start = row.raw.start;
  const end = row.raw.end;
  if (
    !start ||
    typeof start !== "object" ||
    !("date" in start) ||
    typeof start.date !== "string" ||
    !end ||
    typeof end !== "object" ||
    !("date" in end) ||
    typeof end.date !== "string"
  )
    return original;
  try {
    const range = normalizeProviderAllDayRange(start.date, end.date);
    // Only correct timezone-sized drift. A stale raw snapshot must not undo a reschedule.
    return Math.abs(range.startsAt.getTime() - row.startsAt.getTime()) < 86400000 &&
      Math.abs(range.endsAt.getTime() - row.endsAt.getTime()) < 86400000
      ? range
      : original;
  } catch {
    return original;
  }
}
