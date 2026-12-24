import { addLocalDays, localDateAt, localDateToIso, parseLocalDate } from "@personal-os/domain";
import { type EventDraft, withEnd, withStart } from "./event-draft";
import { formatDay } from "./logic";

export type TitleSuggestion = {
  title: string;
  startDate: string;
  /** Wall-clock "HH:MM"; absent when the words name only a day. */
  startTime?: string;
  endTime?: string;
  label: string;
};

const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const day =
  "(?<day>today|tonight|tomorrow|tmrw|sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)";
const time =
  "(?:(?<word>noon|midday|midnight)|(?<hour>\\d{1,2})(?::(?<minute>\\d{2}))?\\s*(?<period>am|pm)?(?:\\s*(?:–|-|to)\\s*(?<endHour>\\d{1,2})(?::(?<endMinute>\\d{2}))?\\s*(?<endPeriod>am|pm)?)?)";
/** The day and time must close the title, in either order: "Dentist Tue 2–3 pm", "Lunch at noon tomorrow". */
const patterns = [
  new RegExp(`^(?<title>.+?)\\s+(?:on\\s+)?${day},?\\s+(?:at\\s+|from\\s+)?${time}$`, "i"),
  new RegExp(`^(?<title>.+?)\\s+(?:at\\s+|from\\s+)?${time}\\s+(?:on\\s+)?${day}$`, "i"),
  new RegExp(`^(?<title>.+?)\\s+(?:on\\s+)?${day}$`, "i"),
  new RegExp(`^(?<title>.+?)\\s+(?<at>at\\s+|from\\s+)?${time}$`, "i"),
];

function minutes(hour: string, minute: string | undefined, period: string | undefined) {
  const h = Number(hour);
  const m = Number(minute ?? 0);
  if (m > 59) return null;
  if (period)
    return h >= 1 && h <= 12 ? (h % 12) * 60 + (period.toLowerCase() === "pm" ? 720 : 0) + m : null;
  return h <= 23 ? h * 60 + m : null;
}

/** The start and end minutes the words name; null when they are not a time. */
function clock(groups: Record<string, string | undefined>) {
  const { word, hour, minute, endHour, endMinute } = groups;
  if (word) return { start: word.toLowerCase() === "midnight" ? 0 : 720, end: undefined };
  if (!hour) return null;
  const period = groups.period ?? groups.endPeriod;
  // "Meet room 4" and "Chapter 12-14" are not times; am, pm or minutes say that one is meant.
  if (!period && minute === undefined) return null;
  const start = minutes(hour, minute, period);
  if (start === null) return null;
  if (!endHour) return { start, end: undefined };
  const end = minutes(endHour, endMinute, groups.endPeriod ?? groups.period);
  if (end === null) return null;
  // "11–1 pm" starts in the morning.
  if (end <= start && !groups.period && groups.endPeriod?.toLowerCase() === "pm" && start >= 720)
    return start - 720 < end ? { start: start - 720, end } : null;
  return end > start ? { start, end } : null;
}

const wall = (value: number) =>
  `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;

function clockLabel(value: string) {
  const [hour = 0, minute = 0] = value.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

/**
 * A day and time found at the end of a typed title, offered as one tap. It is never applied on its
 * own, and words it does not understand simply stay in the title. A time without a day keeps the
 * day the form already shows.
 */
export function titleSuggestion(
  text: string,
  draft: Pick<EventDraft, "startDate">,
  now: Date,
  timeZone: string,
): TitleSuggestion | null {
  const typed = text.trim().replace(/\s+/g, " ");
  for (const pattern of patterns) {
    const groups = pattern.exec(typed)?.groups;
    if (!groups?.title) continue;
    const named = groups.day?.toLowerCase();
    const span = clock(groups);
    if (groups.hour && !span) continue;
    if (!named && !span) continue;
    // "Next Tuesday" means different days to different people, so it is left to the date picker.
    if (named && /\b(?:next|last|every|each)$/i.test(groups.title)) return null;
    const today = localDateAt(now, timeZone);
    let date = draft.startDate;
    if (named === "today" || named === "tonight") date = localDateToIso(today);
    else if (named === "tomorrow" || named === "tmrw")
      date = localDateToIso(addLocalDays(today, 1));
    else if (named) {
      const current = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
      const ahead = (weekdays.indexOf(named.slice(0, 3)) - current + 7) % 7;
      // Naming today's own weekday means the next one.
      date = localDateToIso(addLocalDays(today, ahead || 7));
    }
    const startTime = span ? wall(span.start) : undefined;
    const endTime = span?.end === undefined ? undefined : wall(span.end);
    return {
      title: groups.title.replace(/[\s,–-]+$/, ""),
      startDate: date,
      ...(startTime && { startTime }),
      ...(endTime && { endTime }),
      label: [
        formatDay(parseLocalDate(date), "short"),
        startTime &&
          (endTime
            ? `${clockLabel(startTime)} – ${clockLabel(endTime)}`
            : `${clockLabel(startTime)}`),
      ]
        .filter(Boolean)
        .join(" · "),
    };
  }
  return null;
}

/** The draft with a suggestion applied; without an end, the event keeps its length. */
export function withSuggestion(
  draft: EventDraft,
  { title, startDate, startTime, endTime }: TitleSuggestion,
  timeZone: string,
): EventDraft {
  const { startInstant: _start, endInstant: _end, ...rest } = draft;
  const timed = startTime ? { ...rest, allDay: false } : rest;
  const moved = withStart(
    { ...timed, title },
    { startDate, ...(startTime && { startTime }) },
    timeZone,
  );
  return endTime ? withEnd(moved, { endDate: startDate, endTime }) : moved;
}
