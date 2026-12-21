import {
  addLocalDays,
  createTaskInputSchema,
  createTaskListInputSchema,
  type LocalDate,
  localDateAt,
  localDateToIso,
} from "@personal-os/domain";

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
// Use ordinary capture groups so importing the Tasks module does not require
// named RegExp support in the native JavaScript engine.
const repeat = `daily|weekly|monthly|every\\s+(?:day|week|month|${weekday})`;
const recurrence = new RegExp(`^(?:${repeat})$`, "i");
const duration = "(?:for\\s+)?(\\d{1,4})\\s*(h|hours?|m|min|minutes?)";
const durationToken = new RegExp(`^${duration}$`, "i");
const patterns = [
  'list:(?:"[^"\\n]+"|[^\\s,;.!?"]+)',
  repeat,
  duration,
  `(?:(?:due|by)\\s+)?(?:(?:next\\s+)?(?:${weekday})|today|tomorrow)`,
];
const tokens = new RegExp(`(?:^|[\\s,;])(${patterns.join("|")})(?=$|[\\s,;.!?])`, "gi");

function validated(proposal: TaskCaptureProposal): TaskCaptureProposal | null {
  switch (proposal.field) {
    case "duration":
      return Number.isFinite(proposal.minutes) &&
        createTaskInputSchema.shape.estimateMinutes.safeParse(proposal.minutes).success
        ? proposal
        : null;
    case "list": {
      const name = createTaskListInputSchema.shape.name.safeParse(proposal.name);
      return name.success ? { field: "list", name: name.data } : null;
    }
    case "recurrence": {
      const rule = proposal.rule.trim().toLowerCase().replace(/\s+/g, " ");
      return recurrence.test(rule) ? { field: "recurrence", rule } : null;
    }
    default: {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(proposal.date)) return null;
      const date = new Date(`${proposal.date}T00:00:00Z`);
      return Number.isFinite(date.getTime()) && date.toISOString().startsWith(proposal.date)
        ? proposal
        : null;
    }
  }
}

function interpret(token: string, today: LocalDate | null): TaskCaptureProposal | null {
  if (/^list:/i.test(token))
    return validated({ field: "list", name: token.slice(5).replace(/^"|"$/g, "") });
  if (recurrence.test(token)) return validated({ field: "recurrence", rule: token });
  const estimate = durationToken.exec(token);
  if (estimate)
    return validated({
      field: "duration",
      minutes: Number(estimate[1]) * (estimate[2]?.toLowerCase().startsWith("h") ? 60 : 1),
    });
  if (!today) return null;
  const words = token.toLowerCase().split(/\s+/);
  const day = words.at(-1) ?? "";
  const target = weekdays.indexOf(day);
  let days = day === "tomorrow" ? 1 : 0;
  if (target !== -1) {
    const current = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
    days = (target - current + 7) % 7;
    // "Friday" includes today. "Next Friday" always points into the future.
    if (days === 0 && words.includes("next")) days = 7;
  }
  return {
    field: words[0] === "due" || words[0] === "by" ? "deadline" : "workDay",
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
    const token = match[1];
    if (!token) continue;
    const proposal = interpret(token, today);
    if (!proposal) continue;
    const end = match.index + match[0].length;
    hints.push({ start: end - token.length, end, proposal, reviewed: false });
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
  const correction = proposal && validated(proposal);
  if (proposal && !correction) return draft;
  return {
    title: draft.title,
    hints: correction
      ? draft.hints.map((current) =>
          current === hint ? { ...hint, proposal: correction, reviewed: true } : current,
        )
      : draft.hints.filter((current) => current !== hint),
  };
}
