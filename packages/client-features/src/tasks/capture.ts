import { addLocalDays, type LocalDate, localDateAt, localDateToIso } from "@personal-os/domain";

export type TaskCaptureProposal = Readonly<
  | { field: "workDay" | "deadline"; date: string }
  | { field: "duration"; minutes: number }
  | { field: "list"; name: string }
  | { field: "recurrence"; rule: string }
>;

/** UTF-16 offsets into the unmodified title. End is exclusive. */
export type TaskCaptureHint = Readonly<{
  start: number;
  end: number;
  proposal: TaskCaptureProposal;
  reviewed: boolean;
}>;
export type TaskCapture = Readonly<{ title: string; hints: readonly TaskCaptureHint[] }>;

const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const weekday = weekdays.join("|");
// Match an entire list name or repeat phrase before looking for weekdays inside it.
const patterns = [
  'list:(?:"(?<quoted>[^"\\n]+)"|(?<list>[^\\s,;.!?"]+))',
  `(?<repeat>daily|weekly|monthly|every\\s+(?:day|week|month|${weekday}))`,
  "(?:for\\s+)?(?<amount>\\d{1,4})\\s*(?<unit>h|hours?|m|min|minutes?)",
  `(?<due>(?:due|by)\\s+)?(?:(?<next>next\\s+)?(?<weekday>${weekday})|(?<relative>today|tomorrow))`,
];
const tokens = new RegExp(`(?:^|[\\s,;])(?<token>${patterns.join("|")})(?=$|[\\s,;.!?])`, "gi");

function interpret(
  groups: Record<string, string | undefined>,
  today: LocalDate | null,
): TaskCaptureProposal | null {
  const name = groups.quoted ?? groups.list;
  if (name) return name.trim() ? { field: "list", name: name.trim() } : null;
  if (groups.repeat)
    return { field: "recurrence", rule: groups.repeat.toLowerCase().replace(/\s+/g, " ") };
  if (groups.amount) {
    const minutes = Number(groups.amount) * (/^h/i.test(groups.unit ?? "") ? 60 : 1);
    return minutes >= 5 && minutes <= 1440 ? { field: "duration", minutes } : null;
  }
  if (!today) return null;
  let days = groups.relative?.toLowerCase() === "tomorrow" ? 1 : 0;
  if (groups.weekday) {
    const current = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
    days = (weekdays.indexOf(groups.weekday.toLowerCase()) - current + 7) % 7;
    // "Friday" includes today. "Next Friday" always points into the future.
    if (days === 0 && groups.next) days = 7;
  }
  return {
    field: groups.due ? "deadline" : "workDay",
    date: localDateToIso(addLocalDays(today, days)),
  };
}

/**
 * A plain title is always ready to save. Hints are suggestions for a separate
 * review surface. They confer no list access and never reserve or schedule time.
 */
export function interpretTaskCapture(
  title: string,
  { now, timeZone }: { now: Date; timeZone: string },
): TaskCapture {
  const hints: TaskCaptureHint[] = [];
  let today: LocalDate | null = null;
  try {
    today = localDateAt(now, timeZone);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    // An unavailable planning zone must not prevent title-only capture.
  }
  for (const match of title.matchAll(tokens)) {
    if (!match.groups?.token) continue;
    const proposal = interpret(match.groups, today);
    if (!proposal) continue;
    const end = match.index + match[0].length;
    hints.push({ start: end - match.groups.token.length, end, proposal, reviewed: false });
  }
  return { title, hints };
}

/** Pass the original proposal to accept, a same-field correction to edit, or null to dismiss.
 * An old editor cannot apply its answer to a reparsed title or a replaced hint. */
export function reviewTaskCaptureHint(
  draft: TaskCapture,
  hint: TaskCaptureHint,
  proposal: TaskCaptureProposal | null,
): TaskCapture {
  if (!draft.hints.includes(hint) || (proposal && proposal.field !== hint.proposal.field))
    return draft;
  return {
    title: draft.title,
    hints: proposal
      ? draft.hints.map((current) =>
          current === hint ? { ...hint, proposal, reviewed: true } : current,
        )
      : draft.hints.filter((current) => current !== hint),
  };
}
