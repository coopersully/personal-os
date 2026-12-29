export type InstantRange = { from: string; to: string };

export type LocalDate = { day: number; month: number; year: number };

export type DateOnlyFormatOptions = Omit<Intl.DateTimeFormatOptions, "timeZone">;

/** Formats an ISO calendar date without allowing the viewer's timezone to move it a day. */
export function formatDateOnly(value: string, options: DateOnlyFormatOptions): string {
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(
    new Date(`${value}T12:00:00Z`),
  );
}

/** Formats an ISO calendar date with an ordinal day, such as "June 6th". */
export function formatDateWithOrdinal(value: string): string {
  const date = new Date(`${value}T12:00:00Z`);
  const day = date.getUTCDate();
  const suffix =
    day % 10 === 1 && day % 100 !== 11
      ? "st"
      : day % 10 === 2 && day % 100 !== 12
        ? "nd"
        : day % 10 === 3 && day % 100 !== 13
          ? "rd"
          : "th";
  return `${formatDateOnly(value, { month: "long" })} ${day}${suffix}`;
}

/** Formats an ISO month (YYYY-MM) for UI copy, such as "June 2026". */
export function formatMonth(value: string): string {
  return formatDateOnly(`${value}-01`, { month: "long", year: "numeric" });
}

/** Moves an ISO month forward or backward while preserving its calendar semantics. */
export function addMonths(value: string, amount: number): string {
  const [yearPart, monthPart] = value.split("-");
  const year = Number(yearPart);
  const month = Number(monthPart);
  const shifted = new Date(Date.UTC(year, month - 1 + amount, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Returns the final ISO calendar date in a YYYY-MM month. */
export function finalDayOfMonth(month: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return date.toISOString().slice(0, 10);
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per zone and shape: making one costs far more than using it. */
function zoneFormatter(
  shape: string,
  timeZone: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${shape}/${timeZone}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
    formatters.set(key, formatter);
  }
  return formatter;
}

export function localDateAt(instant: Date, timeZone: string): LocalDate {
  const parts = zoneFormatter("date", timeZone, "en-CA", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(instant);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { day: Number(value.day), month: Number(value.month), year: Number(value.year) };
}

export function localDayRange(now: Date, timeZone: string): InstantRange {
  const date = localDateAt(now, timeZone);
  return localDateRange(date, addLocalDays(date, 1), timeZone);
}

export function localWeekRange(now: Date, timeZone: string): InstantRange {
  const date = localDateAt(now, timeZone);
  const weekday = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
  const start = addLocalDays(date, -weekday);
  return localDateRange(start, addLocalDays(start, 7), timeZone);
}

export function addLocalDays(date: LocalDate, days: number): LocalDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    day: shifted.getUTCDate(),
    month: shifted.getUTCMonth() + 1,
    year: shifted.getUTCFullYear(),
  };
}

/** Returns the Sunday that begins the local calendar week containing `date`. */
export function startOfLocalWeek(date: LocalDate): LocalDate {
  const weekday = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
  return addLocalDays(date, -weekday);
}

/** Formats a local calendar date for URL and form state without a timezone shift. */
export function localDateToIso(date: LocalDate): string {
  return `${date.year.toString().padStart(4, "0")}-${date.month
    .toString()
    .padStart(2, "0")}-${date.day.toString().padStart(2, "0")}`;
}

/** A real calendar day written as `YYYY-MM-DD`. */
export function isLocalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Parses the ISO calendar-date format emitted by `localDateToIso`. */
export function parseLocalDate(value: string): LocalDate {
  const [year, month, day] = value.split("-").map(Number);
  return { day: day as number, month: month as number, year: year as number };
}

export function sameLocalDate(left: LocalDate, right: LocalDate): boolean {
  return left.day === right.day && left.month === right.month && left.year === right.year;
}

export function localDateRange(from: LocalDate, to: LocalDate, timeZone: string): InstantRange {
  return {
    from: localDateTimeToUtc(from, 0, timeZone).toISOString(),
    to: localDateTimeToUtc(to, 0, timeZone).toISOString(),
  };
}

/** Converts a local wall-clock minute (0–1439) to an instant in the selected IANA timezone. */
export function localDateTimeToUtc(date: LocalDate, minuteOfDay: number, timeZone: string): Date {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  let instant = new Date(Date.UTC(date.year, date.month - 1, date.day, hour, minute));
  const formatter = zoneFormatter("time", timeZone, "en-US", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "2-digit",
    second: "2-digit",
    year: "numeric",
  });
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = formatter.formatToParts(instant);
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const asUtc = Date.UTC(
      Number(value.year),
      Number(value.month) - 1,
      Number(value.day),
      Number(value.hour) % 24,
      Number(value.minute),
      Number(value.second),
    );
    const wanted = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
    instant = new Date(instant.getTime() + wanted - asUtc);
  }
  return instant;
}

// Resolve gaps to the first valid wall minute and overlaps to the earlier instant.
// A bounded search around the existing zone converter avoids assumed fixed offsets.
const boundaryCache = new Map<string, string>();
/** Null when a forward jump skips the rest of the requested local date. */
export function scheduledLocalInstant(
  date: LocalDate,
  target: number,
  timeZone: string,
): string | null {
  const dateKey = localDateToIso(date),
    cacheKey = `${timeZone}/${dateKey}/${target}`;
  const cached = boundaryCache.get(cacheKey);
  if (cached) return cached;
  const approximate = localDateTimeToUtc(date, target, timeZone).getTime();
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  let best: number | undefined;
  let bestMinute = Infinity;
  for (let t = approximate - 4 * 3600000; t <= approximate + 4 * 3600000; t += 60000) {
    const parts = Object.fromEntries(formatter.formatToParts(t).map((p) => [p.type, p.value]));
    if (`${parts.year}-${parts.month}-${parts.day}` !== dateKey) continue;
    const wall = Number(parts.hour) * 60 + Number(parts.minute);
    if (wall >= target && wall < bestMinute) {
      best = t;
      bestMinute = wall;
      if (wall === target) break;
    }
  }
  if (best === undefined) return null;
  const value = new Date(best).toISOString();
  if (boundaryCache.size > 2048) boundaryCache.clear();
  boundaryCache.set(cacheKey, value);
  return value;
}

const millisecondsPerDay = 86_400_000;

/** Whole days since 1970 for an ISO calendar date. A timestamp counts as its UTC day. */
export function dayNumber(date: string): number {
  return Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / millisecondsPerDay;
}

/** The ISO calendar date for a day number. */
export function dateFromDayNumber(day: number): string {
  return new Date(day * millisecondsPerDay).toISOString().slice(0, 10);
}

/** Moves an ISO calendar date by whole days, backward when negative. */
export function addDays(date: string, days: number): string {
  return dateFromDayNumber(dayNumber(date) + days);
}

/** Days from one ISO calendar date to another: 0 for the same day, negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** How many days a range covers, counting both ends: 1 when it is a single day. */
export function daysInRange(from: string, through: string): number {
  return daysBetween(from, through) + 1;
}

/** The ISO calendar date where a person is, now or at `instant`. */
export function dateIn(timeZone: string, instant = new Date()): string {
  return localDateToIso(localDateAt(instant, timeZone));
}

const wallTimeCache = new Map<string, readonly string[]>();

/** Exact instants for a wall minute, ordered earliest first; a skipped minute has none. */
export function wallTimeChoices(date: string, time: string, timeZone: string): readonly string[] {
  const key = `${timeZone}/${date}/${time}`;
  const cached = wallTimeCache.get(key);
  if (cached) return cached;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return [];
  const day = parseLocalDate(date);
  if (localDateToIso(addLocalDays(day, 0)) !== date) return [];
  const wanted =
    Date.UTC(day.year, day.month - 1, day.day) +
    (Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * 60_000;
  const formatter = zoneFormatter("wall", timeZone, "en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const wallMinute = (instant: number) => {
    const parts = Object.fromEntries(
      formatter.formatToParts(instant).map((part) => [part.type, part.value]),
    );
    return Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
  };
  const offsets = new Set<number>();
  // Sample both sides of a transition, including half-hour changes and a skipped date.
  for (let hours = -36; hours <= 36; hours += 6) {
    const probe = wanted + hours * 3_600_000;
    offsets.add(wallMinute(probe) - probe);
  }
  const choices = Object.freeze(
    [...offsets]
      .map((offset) => new Date(wanted - offset).toISOString())
      .filter((instant) => {
        return wallMinute(Date.parse(instant)) === wanted;
      })
      .sort(),
  );
  if (wallTimeCache.size >= 128) wallTimeCache.clear();
  wallTimeCache.set(key, choices);
  return choices;
}
/** Both dates and exact local clock readings share this one conversion. */
export function localMinuteChoices(day: LocalDate, minute: number, timeZone: string) {
  const clock = [Math.floor(minute / 60), minute % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return wallTimeChoices(localDateToIso(day), clock, timeZone);
}
