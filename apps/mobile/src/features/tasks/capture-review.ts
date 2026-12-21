import {
  interpretTaskCapture,
  type TaskCaptureHint,
  type TaskCaptureProposal,
} from "@personal-os/client-features/tasks";
import { localDateTimeToUtc, type TaskList } from "@personal-os/domain";

/** A deadline given only as a day ends that day, so it is never late before it is over. */
const DEADLINE_MINUTE = 23 * 60 + 59;

export type CaptureFieldChange =
  | { field: "dueAt"; value: string }
  | { field: "workDay"; value: string }
  | { field: "estimate"; value: string }
  | { field: "listId"; value: string };

export type CaptureSuggestion = {
  /** Stable while the title keeps the same words, so a dismissal survives other edits. */
  key: string;
  label: string;
  change: CaptureFieldChange;
  hint: TaskCaptureHint;
};

type ListChoice = Pick<TaskList, "id" | "name" | "availability" | "deletedAt">;

function day(date: string, timeZone: string, withWeekday = true) {
  const [year, month, dayOfMonth] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    ...(withWeekday ? { weekday: "short" } : {}),
    month: "short",
    day: "numeric",
  }).format(
    localDateTimeToUtc(
      { year: year as number, month: month as number, day: dayOfMonth as number },
      12 * 60,
      timeZone,
    ),
  );
}

function change(
  proposal: TaskCaptureProposal,
  timeZone: string,
  lists: readonly ListChoice[],
): { label: string; change: CaptureFieldChange } | null {
  switch (proposal.field) {
    case "deadline": {
      const [year, month, dayOfMonth] = proposal.date.split("-").map(Number);
      const dueAt = localDateTimeToUtc(
        { year: year as number, month: month as number, day: dayOfMonth as number },
        DEADLINE_MINUTE,
        timeZone,
      );
      return {
        label: `Due ${day(proposal.date, timeZone)}`,
        change: { field: "dueAt", value: dueAt.toISOString() },
      };
    }
    case "workDay":
      return {
        label: `Work on it ${day(proposal.date, timeZone)}`,
        change: { field: "workDay", value: proposal.date },
      };
    case "duration": {
      const hours = proposal.minutes / 60;
      return {
        label: `Takes ${Number.isInteger(hours) ? `${hours} hr` : `${proposal.minutes} min`}`,
        change: { field: "estimate", value: String(proposal.minutes) },
      };
    }
    case "list": {
      // Only a List the person can already use. A typed name never creates or reveals one.
      const name = proposal.name.toLocaleLowerCase();
      const list = lists.find(
        (row) =>
          row.availability === "active" && !row.deletedAt && row.name.toLocaleLowerCase() === name,
      );
      return list
        ? { label: `In ${list.name}`, change: { field: "listId", value: list.id } }
        : null;
    }
    // Repeating Tasks have no storage yet; a rule we cannot keep is not offered.
    case "recurrence":
      return null;
  }
}

/** Suggestions for a new Task's title. The title saves as typed unless one is used. */
export function captureSuggestions(
  title: string,
  {
    now,
    timeZone,
    lists,
    dismissed,
  }: { now: Date; timeZone: string; lists: readonly ListChoice[]; dismissed: ReadonlySet<string> },
): CaptureSuggestion[] {
  const capture = interpretTaskCapture(title, { now, timeZone });
  const suggestions: CaptureSuggestion[] = [];
  for (const hint of capture.hints) {
    const key = `${hint.proposal.field}:${title.slice(hint.start, hint.end).toLocaleLowerCase()}`;
    if (dismissed.has(key)) continue;
    const described = change(hint.proposal, timeZone, lists);
    if (described) suggestions.push({ key, hint, ...described });
  }
  return suggestions;
}

/** Remove the words a used suggestion came from. An all-hint title stays as typed. */
export function titleWithoutHint(title: string, hint: TaskCaptureHint) {
  const next = `${title.slice(0, hint.start)} ${title.slice(hint.end)}`
    .replace(/\s+([,;.!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "");
  return next || title;
}
