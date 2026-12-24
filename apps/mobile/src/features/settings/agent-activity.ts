import type { AuditEvent } from "@personal-os/api-client";
import type { AgentOverview, AgentOverviewAgent, WorkspaceAgentKey } from "@personal-os/domain";
import { shortDate } from "../../components/when";
import { activityTitle } from "./activity";

export const agentNames: Record<WorkspaceAgentKey, string> = {
  finances: "Finances",
  mail: "Mail",
  tasks: "Tasks",
  calendar: "Calendar",
  coordinator: "Coordinator",
};
/** The order the night is drawn and listed in. */
export const upkeepAgents = ["mail", "tasks", "calendar", "finances"] as const;
export type UpkeepAgent = (typeof upkeepAgents)[number];
export const surfaceNames = { claude_code_routine: "Claude", codex_desktop: "Codex" } as const;

/** What was done, as a counted thing: one, several, and what happened to it. */
const phrases: Record<string, readonly [string, string, string]> = {
  "finance.transaction_categorized": ["charge", "charges", "sorted"],
  "finance.transaction.classified": ["charge", "charges", "sorted"],
  "finance.transaction_reviewed": ["charge", "charges", "checked"],
  "finance.transaction_enriched": ["charge", "charges", "cleaned up"],
  "finance.transaction_created": ["charge", "charges", "added"],
  "finance.review_question.created": ["money question", "money questions", "ready"],
  "finance.contextual_question.created": ["money question", "money questions", "ready"],
  "finance.question_answered": ["money question", "money questions", "answered"],
  "finance.review_answer.accepted": ["money question", "money questions", "answered"],
  "finance.rule_saved": ["money rule", "money rules", "saved"],
  "finance.recurring_updated": ["bill", "bills", "updated"],
  "finance.merchant_renamed": ["merchant", "merchants", "renamed"],
  "finance.account_updated": ["account", "accounts", "updated"],
  "mail.thread.updated": ["email", "emails", "sorted"],
  "mail_disposition.set": ["email", "emails", "sorted"],
  "mail.rule.durable_applied": ["email", "emails", "filed"],
  "mail_obligation.created": ["email", "emails", "for you"],
  "mail_question.created": ["mail question", "mail questions", "ready"],
  "mail.sent": ["email", "emails", "sent"],
  "task.created": ["task", "tasks", "added"],
  "task.updated": ["task", "tasks", "updated"],
  "task.completed": ["task", "tasks", "closed"],
  "task.trashed": ["task", "tasks", "moved to Trash"],
  "task.moved": ["task", "tasks", "moved"],
  "calendar_event.created": ["event", "events", "added"],
  "calendar_event.updated": ["event", "events", "updated"],
  "calendar_event.deleted": ["event", "events", "removed"],
  "calendar_event.blocked": ["event", "events", "blocked off"],
  "reminder.created": ["reminder", "reminders", "added"],
  "reminder.updated": ["reminder", "reminders", "updated"],
};

/** "9 charges sorted", or the action in plain words when it has no phrase of its own. */
export function changeLine(action: string, count: number, entityType?: string) {
  const phrase = phrases[action];
  if (phrase) return `${count.toLocaleString()} ${phrase[count === 1 ? 0 : 1]} ${phrase[2]}`;
  const title = activityTitle(action, entityType);
  return count === 1 ? title : `${title}, ${count.toLocaleString()} times`;
}

/** "You sorted 2 charges", for work the person did themselves. */
export function yourLine(action: string, count: number, entityType?: string) {
  const [one, many, verb] = phrases[action] ?? [];
  if (!one || !verb || !/^(\w+ed|sent)$/.test(verb))
    return `You: ${changeLine(action, count, entityType)}`;
  const thing = count === 1 ? `${/^[aeiou]/.test(one) ? "an" : "a"} ${one}` : `${count} ${many}`;
  return `You ${verb} ${thing}`;
}

/** The two biggest things an agent did. Actions that read the same count together. */
export function changesLine(changes: AgentOverviewAgent["changes"]) {
  const merged = new Map<string, { action: string; count: number }>();
  for (const { action, count } of changes) {
    const key = phrases[action]?.join(" ") ?? action;
    merged.set(key, { action, count: (merged.get(key)?.count ?? 0) + count });
  }
  return [...merged.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 2)
    .map(({ action, count }, index) => {
      const line = changeLine(action, count);
      return index ? line.charAt(0).toLowerCase() + line.slice(1) : line;
    })
    .join(", ");
}

const hourMs = 60 * 60_000;
/** Before dawn, "tonight" still means the evening it began in. */
export function nightStart(now: Date) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (now.getHours() < 4) start.setHours(-6);
  return start;
}
const hourLabel = (at: Date) =>
  at.getHours() === 0 ? "Midnight" : at.toLocaleTimeString("en-US", { hour: "numeric" });

/** "7:02" within half a day, when it can only mean one time; the date once it is older. */
export function runTime(value: string, now: Date) {
  const at = new Date(value);
  const away = now.getTime() - at.getTime();
  if (away >= 24 * hourMs) return shortDate(value, now.getTime());
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return away < 12 * hourMs ? time.replace(/\s?[AP]M$/, "") : time;
}

/** An hourly agent that has missed its next run by more than this is late, not just slow. */
const lateMs = 90 * 60_000;
export const isLate = (agent: AgentOverviewAgent, now: Date) =>
  agent.state === "on" &&
  !!agent.nextRunAt &&
  now.getTime() - new Date(agent.nextRunAt).getTime() > lateMs;

const runsOf = (overview: AgentOverview, agent: WorkspaceAgentKey) =>
  overview.runs.filter((run) => run.agent === agent);

/** One line under an agent's name: trouble first, then what it did. */
export function agentLine(overview: AgentOverview, agent: AgentOverviewAgent, now: Date) {
  if (agent.state === "off") return "Not turned on";
  if (agent.state === "setup") return "Waiting for its first run";
  if (agent.state === "paused") return "Paused";
  const runs = runsOf(overview, agent.agent);
  if (runs.at(-1)?.failed) return "The last run didn’t finish";
  if (isLate(agent, now)) return "Hasn’t run on time";
  if (runs.at(-2)?.failed) return "Retried once, fine now";
  return (
    changesLine(agent.changes) || (agent.lastRunAt ? "Nothing needed changing" : "No runs yet")
  );
}

export function nightTitle(overview: AgentOverview, now: Date) {
  const on = overview.agents.filter((agent) => agent.state !== "off");
  if (!on.length) return "Your agents can take it from here";
  const stuck = on.find((agent) => runsOf(overview, agent.agent).at(-1)?.failed);
  if (stuck) return `${agentNames[stuck.agent]} didn’t finish its last run`;
  const late = on.find((agent) => isLate(agent, now));
  if (late) return `${agentNames[late.agent]} is running late`;
  if (!overview.runs.length) return "Quiet so far";
  return now.getHours() < 12 ? "Agents kept up all night" : "Agents kept up all day";
}

const counted = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

export function nightDetail(overview: AgentOverview, questions: number | undefined) {
  if (overview.agents.every((agent) => agent.state === "off"))
    return "Connect Claude or Codex and each workspace looks after itself.";
  const changes = overview.agents.reduce(
    (sum, agent) => sum + agent.changes.reduce((part, change) => part + change.count, 0),
    0,
  );
  return [
    counted(overview.runs.length, "run"),
    counted(changes, "change"),
    ...(questions ? [`${counted(questions, "question")} for you`] : []),
  ].join(", ");
}

/** The drawing runs from `left` to `right` on the 390-point canvas. */
export const nightSpan = { left: 102, right: 362 };
export function nightDots(overview: AgentOverview) {
  const start = new Date(overview.since).getTime();
  const length = Math.max(1, new Date(overview.asOf).getTime() - start);
  const { left, right } = nightSpan;
  return overview.runs.map((run) => ({
    id: run.id,
    agent: run.agent,
    failed: run.failed,
    x:
      left +
      Math.min(1, Math.max(0, (new Date(run.at).getTime() - start) / length)) * (right - left),
    // A quiet run is a small dot; ten changes or more is as big as it gets.
    r: 4.5 + Math.min(run.changes, 10) * 0.35,
  }));
}

/** Where the night began and the whole hour nearest its middle. */
export function nightLabels(overview: AgentOverview) {
  const start = new Date(overview.since);
  const end = new Date(overview.asOf);
  const length = end.getTime() - start.getTime();
  const middle = new Date(start.getTime() + length / 2);
  middle.setMinutes(middle.getMinutes() < 30 ? 0 : 60, 0, 0);
  const { left, right } = nightSpan;
  const at = left + ((middle.getTime() - start.getTime()) / Math.max(1, length)) * (right - left);
  return {
    start: hourLabel(start),
    end: "Now",
    // Early in the night the labels would run into each other.
    middle: length >= 4 * hourMs ? { x: at, text: hourLabel(middle) } : null,
  };
}

/** The same thing done by the same side, the person or an agent, on one day is one row. */
export type ActivityGroup = {
  id: string;
  title: string;
  at: string;
  you: boolean;
  area: UpkeepAgent | "other";
  count: number;
};
export function activityArea(name: string): ActivityGroup["area"] {
  if (/^financ/.test(name)) return "finances";
  if (/^(mail|email)/.test(name)) return "mail";
  if (/^(task|reminder)/.test(name)) return "tasks";
  return /^calendar/.test(name) ? "calendar" : "other";
}
const isYou = (actorType: string) => actorType === "user" || actorType === "human";
const dayKey = (value: string | Date) => new Date(value).toLocaleDateString("en-CA");

export function groupActivity(events: readonly AuditEvent[]): ActivityGroup[] {
  const groups = new Map<string, { event: AuditEvent; count: number }>();
  for (const event of events) {
    const key = [
      dayKey(event.createdAt),
      isYou(event.actorType),
      phrases[event.action]?.join(" ") ?? `${event.action} ${event.entityType}`,
    ].join("|");
    const group = groups.get(key);
    // Newest first, so the first of each kind carries the latest time.
    if (group) group.count += 1;
    else groups.set(key, { event, count: 1 });
  }
  return [...groups.values()].map(({ event, count }) => {
    const you = isYou(event.actorType);
    return {
      id: event.id,
      title: (you ? yourLine : changeLine)(event.action, count, event.entityType),
      at: event.createdAt,
      you,
      area: activityArea(event.action),
      count,
    };
  });
}

/** "This morning" or "Today", "Yesterday", a weekday, then a date. */
export function daySection(value: string, now: Date) {
  const key = dayKey(value);
  if (key === dayKey(now)) return now.getHours() < 12 ? "This morning" : "Today";
  const back = new Date(now);
  back.setDate(back.getDate() - 1);
  if (key === dayKey(back)) return "Yesterday";
  back.setDate(back.getDate() - 5);
  return new Date(value).toLocaleDateString(
    "en-US",
    key >= dayKey(back) ? { weekday: "long" } : { month: "long", day: "numeric" },
  );
}
