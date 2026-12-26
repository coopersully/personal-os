function localDayNumber(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "numeric",
    timeZone,
    year: "numeric",
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return (
    Date.UTC(
      Number(values.get("year")),
      Number(values.get("month")) - 1,
      Number(values.get("day")),
    ) / 86_400_000
  );
}

/** A calendar date is not an instant: format in UTC to preserve its written day. */
export function formatCalendarDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Display labels for a date-only value or an instant, compared by calendar day in its zone. */
export function dateDisplayLabels(value: string, timeZone: string, now = new Date()) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/u.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00Z` : value);
  if (!Number.isFinite(date.getTime()) || (dateOnly && date.toISOString().slice(0, 10) !== value))
    return null;
  const day = dateOnly ? date.getTime() / 86_400_000 : localDayNumber(date, timeZone);
  const difference = day - localDayNumber(now, timeZone);
  return {
    absolute: new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: dateOnly ? "UTC" : timeZone,
    }).format(date),
    relative:
      difference === 0
        ? "Today"
        : difference === -1
          ? "Yesterday"
          : difference === 1
            ? "Tomorrow"
            : difference < 0
              ? `${Math.abs(difference)} days ago`
              : `in ${difference} days`,
    nearby: Math.abs(difference) <= 1,
  };
}
