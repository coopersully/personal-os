import type { AuditEvent } from "@personal-os/api-client";
import type { AgentOverview, AgentOverviewAgent, WorkspaceAgentKey } from "@personal-os/domain";
import { shortDate } from "../../components/when";
import { phrases } from "./activity-phrases";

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

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const tailed = (verb: string, tail?: string) => (tail ? `${verb} ${tail}` : verb);
/** A change this app has no words for yet still says whose it is and where. */
function placeOf(action: string) {
  const area = activityArea(action);
  return area === "other" ? "" : ` in ${areaNames[area]}`;
}

/** "9 charges sorted": what was done, for work an agent did. */
export function changeLine(action: string, count: number) {
  const phrase = phrases[action];
  if (!phrase)
    return `${count === 1 ? "A change" : `${count.toLocaleString()} changes`}${placeOf(action)}`;
  const [one, many, verb, tail] = phrase;
  const thing = many ? `${count.toLocaleString()} ${count === 1 ? one : many}` : capital(one);
  return `${thing} ${tailed(verb, tail)}`;
}

/** Things that happen to the person rather than things they do. */
const notDone = new Set(["ready", "for you", "failed", "expired"]);
/** "You sorted 2 charges", for work the person did themselves. */
export function yourLine(action: string, count: number) {
  const phrase = phrases[action];
  if (!phrase)
    return `You made ${count === 1 ? "a change" : `${count.toLocaleString()} changes`}${placeOf(action)}`;
  const [one, many, verb, tail] = phrase;
  if (notDone.has(verb)) return changeLine(action, count);
  const thing = !many
    ? one
    : count === 1
      ? `${/^[aeiou]/.test(one) ? "an" : "a"} ${one}`
      : `${count.toLocaleString()} ${many}`;
  return `You ${tailed(`${verb} ${thing}`, tail)}`;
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
  return away >= 24 * hourMs ? shortDate(value, now.getTime()) : clockTime(value, now);
}
/** The time alone, for a row whose heading or neighbor already says the day. */
export function clockTime(value: string, now: Date) {
  const at = new Date(value);
  const away = now.getTime() - at.getTime();
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return away < 12 * hourMs ? time.replace(/\s?[AP]M$/, "") : time;
}

/** An hourly agent that has missed its next run by more than this is late, not just slow. */
const lateMs = 90 * 60_000;
export const isLate = (agent: { state: string; nextRunAt: string | null }, now: Date) =>
  agent.state === "on" &&
  !!agent.nextRunAt &&
  now.getTime() - new Date(agent.nextRunAt).getTime() > lateMs;

/** A run that never reported back. The longest first runs take well under this. */
const runLimitMs = 60 * 60_000;
export const runEnded = (run: { startedAt: string; finishedAt: string | null }, now: Date) =>
  !!run.finishedAt || now.getTime() - new Date(run.startedAt).getTime() > runLimitMs;
/** It failed, or it stopped without a word. */
export const runBroke = (run: NonNullable<AgentOverviewAgent["lastRun"]>, now: Date) =>
  run.outcome === "failed" || (!run.finishedAt && runEnded(run, now));

const runsOf = (overview: AgentOverview, agent: WorkspaceAgentKey) =>
  overview.runs.filter((run) => run.agent === agent);

/** nohmi saw the last run fail, or the run said it couldn't finish. */
const lastFailed = (overview: AgentOverview, agent: AgentOverviewAgent, now: Date) =>
  runsOf(overview, agent.agent).at(-1)?.failed || (!!agent.lastRun && runBroke(agent.lastRun, now));

/** One line under an agent's name: trouble first, then what it did. */
export function agentLine(overview: AgentOverview, agent: AgentOverviewAgent, now: Date) {
  if (agent.pending && agent.state === "off")
    return `Waiting for ${surfaceNames[agent.pending.surface]}`;
  if (agent.state === "off") return "Not turned on";
  if (agent.state === "setup") return "Waiting for its first run";
  if (agent.state === "paused") return "Paused";
  const runs = runsOf(overview, agent.agent);
  if (lastFailed(overview, agent, now)) return "The last run didn’t finish";
  if (agent.lastRun && !agent.lastRun.finishedAt) return "Running now";
  if (isLate(agent, now)) return "Hasn’t run on time";
  if (runs.at(-2)?.failed) return "Retried once, fine now";
  return (
    changesLine(agent.changes) ||
    agent.lastRun?.summary ||
    (agent.lastRunAt ? "Nothing needed changing" : "No runs yet")
  );
}

export function nightTitle(overview: AgentOverview, now: Date) {
  const on = overview.agents.filter((agent) => agent.state !== "off");
  if (!on.length) return "Your agents can take it from here";
  const stuck = on.find((agent) => lastFailed(overview, agent, now));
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
  area: UpkeepAgent | "memory" | "other";
  count: number;
  /** The person sorted money by hand, which carries their initial instead of the workspace. */
  byHand: boolean;
};
export function activityArea(name: string): ActivityGroup["area"] {
  if (/^(financ|correct_expected)/.test(name)) return "finances";
  if (/^(mail|email)/.test(name)) return "mail";
  if (/^(task|reminder|active_reminder|habit|goal|motive|week_plan|shared_project)/.test(name))
    return "tasks";
  if (/^knowledge/.test(name)) return "memory";
  return /^calendar/.test(name) ? "calendar" : "other";
}
/** What each area is called in a row. Work outside them says whose it is instead. */
export const areaNames = {
  mail: "Mail",
  tasks: "Tasks",
  calendar: "Calendar",
  finances: "Finances",
  memory: "Memory",
} as const satisfies Record<Exclude<ActivityGroup["area"], "other">, string>;
const handSorted =
  /^finance[.](transaction[._](categorized|classified|reviewed)|review_answer[.]accepted|stated_decision_recorded)$/;
const isYou = (actorType: string) => actorType === "user" || actorType === "human";
const dayKey = (value: string | Date) => new Date(value).toLocaleDateString("en-CA");

export function groupActivity(events: readonly AuditEvent[]): ActivityGroup[] {
  const groups = new Map<string, { event: AuditEvent; count: number }>();
  for (const event of events) {
    const key = [
      dayKey(event.createdAt),
      isYou(event.actorType),
      phrases[event.action]?.join(" ") ?? activityArea(event.action),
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
      title: (you ? yourLine : changeLine)(event.action, count),
      at: event.createdAt,
      you,
      area: activityArea(event.action),
      count,
      byHand: you && handSorted.test(event.action),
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
