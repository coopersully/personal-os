import type { TaskList } from "@personal-os/domain";
import {
  addLocalDays,
  dateIn,
  localClockAt,
  localDateAt,
  localMinuteChoices,
  parseLocalDate,
} from "@personal-os/domain";
import { type CaptureSuggestion, captureSuggestions } from "./capture-review";

export type ClockHint = { start: number; end: number; minute: number };
const clockPattern =
  /(^|[\s,;])((?:at\s+)?(?:(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\.?|([01]?\d|2[0-3]):([0-5]\d)|(noon)))(?=$|[\s,;.!?])/i;

/** A time of day in a title: "2pm", "at 9:30 am", "14:30" or "noon". A bare "at 5" is a guess. */
export function clockHint(title: string): ClockHint | null {
  const match = clockPattern.exec(title);
  if (!match?.[2]) return null;
  const start = match.index + (match[1]?.length ?? 0);
  const [, , , hour, minutes, half, fullHour, fullMinutes, noon] = match;
  const minute = noon
    ? 720
    : hour
      ? ((Number(hour) % 12) + (half?.toLowerCase() === "p" ? 12 : 0)) * 60 + Number(minutes ?? 0)
      : Number(fullHour) * 60 + Number(fullMinutes);
  return { start, end: start + match[2].length, minute };
}

export type QuickTask = {
  /** The title without the words that became a day, a time, a length or a list. */
  title: string;
  workDay?: string;
  dueAt?: string;
  skippedTime?: boolean;
  estimateMinutes?: number;
  listId?: string;
  /** What to pass back in `ignored` when the person says a word was only a word. */
  keys: { day?: string; time?: string; deadline?: string; length?: string; list?: string };
};

const clockKey = "clock";
/** "dentist friday 2pm" as a task called "dentist", on Friday, with a reminder at 2:00 PM. */
export function readQuickTask(
  typed: string,
  context: {
    now: Date;
    timeZone: string;
    lists: readonly Pick<TaskList, "id" | "name" | "availability" | "deletedAt">[];
    ignored: ReadonlySet<string>;
    /** The day chosen by hand. A time without a deadline moves with it. */
    day?: string | null | undefined;
  },
): QuickTask {
  const { now, timeZone, ignored } = context;
  const found: Partial<Record<CaptureSuggestion["change"]["field"], CaptureSuggestion>> = {};
  // The first of each kind wins; a second one stays in the title.
  for (const hint of captureSuggestions(typed, { ...context, dismissed: ignored }))
    found[hint.change.field] ??= hint;
  const clock = ignored.has(clockKey) ? null : clockHint(typed);
  const today = dateIn(timeZone, now);
  const deadline = found.dueAt?.change.value;
  let workDay = found.workDay?.change.value;
  let dueAt = deadline;
  if (clock) {
    // A work day schedules the work, independently of an explicit due date.
    const day = deadline ? dateIn(timeZone, new Date(deadline)) : (context.day ?? workDay);
    const choices = localMinuteChoices(parseLocalDate(day ?? today), clock.minute, timeZone);
    // A named day uses the first occurrence. For a clock alone, take the next occurrence,
    // even if that means the second instance of a repeated time later today.
    dueAt = day ? choices[0] : choices.find((stamp) => Date.parse(stamp) > now.getTime());
    if (
      !day &&
      !dueAt &&
      (choices.length || (localClockAt(now, timeZone)?.minute ?? -1) >= clock.minute)
    ) {
      const tomorrow = addLocalDays(localDateAt(now, timeZone), 1);
      dueAt = localMinuteChoices(tomorrow, clock.minute, timeZone)[0];
    }
    if (!deadline && dueAt) workDay ??= dateIn(timeZone, new Date(dueAt));
  }
  const spans = [...Object.values(found).map(({ hint }) => hint), ...(clock ? [clock] : [])].sort(
    (a, b) => b.start - a.start,
  );
  const rest = spans
    .reduce((text, { start, end }) => `${text.slice(0, start)} ${text.slice(end)}`, typed)
    .replace(/\s+([,;.!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "");
  return {
    // Only a day and a time is still something to call it.
    title: rest || typed.trim(),
    workDay,
    dueAt,
    ...(clock && !dueAt ? { skippedTime: true } : {}),
    estimateMinutes: found.estimate && Number(found.estimate.change.value),
    listId: found.listId?.change.value,
    keys: {
      day: found.workDay?.key,
      time: clock ? clockKey : undefined,
      deadline: found.dueAt?.key,
      length: found.estimate?.key,
      list: found.listId?.key,
    },
  };
}
