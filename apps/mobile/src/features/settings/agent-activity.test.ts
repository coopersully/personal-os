import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AuditEvent } from "@personal-os/api-client";
import type { AgentOverview, AgentOverviewAgent } from "@personal-os/domain";
import {
  isRoutineActivity,
  knowledgeLifecycleInputSchema,
  workspaceAgentKeys,
} from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { phrases } from "./activity-phrases";
import {
  agentLine,
  changeLine,
  changesLine,
  clockTime,
  daySection,
  groupActivity,
  nightDetail,
  nightDots,
  nightLabels,
  nightStart,
  nightTitle,
  runTime,
  yourLine,
} from "./agent-activity";

/** Every activity name written in the API's source, with the parts it fills in by hand below. */
function recordedActions() {
  const root = join(process.cwd(), "apps/api/src");
  const names = new Set<string>();
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".ts") || /test|qa-/.test(file)) continue;
    const source = readFileSync(join(root, file), "utf8");
    if (!/auditValues|insert\(auditEvents\)/.test(source)) continue;
    for (const [value = ""] of source.matchAll(
      /\baction:[^;{}]{0,300}?,\n|\baudit\(\s*tx,[^;]{0,60}|agent_account\.\w+/g,
    ))
      for (const [, name = ""] of value.matchAll(/"?\b([a-z][a-z_]*(?:\.[a-z_]+)+)"/g))
        names.add(name);
  }
  return [...names];
}
const filledIn = [
  ...["prepared", "skipped", "resumed"].map((name) => `week_plan.${name}`),
  ...["created", "revised", "cancelled", "expired"].map((name) => `finance.context.${name}`),
  ...["held", "moved", "declined", "reopened"].map((name) => `finance.payday_choice_${name}`),
  ...["completed", "reviewed"].map((name) => `finance.onboarding.${name}`),
  ...["created", "revised", "disabled", "baseline_confirmed", "proposed", "withdrawn"].map(
    (name) => `finances.budget_policy.${name}`,
  ),
  "finances.budget_policy.preview_saved",
  ...["review_batch", "budget_start_preview", "review_batch_undo"].map(
    (name) => `finance_${name}.declined`,
  ),
  ...["provider_removed", "provider_corrected"].map((name) => `finance.reimbursement_bank_${name}`),
  ...[
    "definition_saved",
    "response_saved",
    "completed_by_answers",
    "skip",
    "undo_skip",
    "complete",
  ].map((name) => `ritual.${name}`),
  ...knowledgeLifecycleInputSchema.options.map(({ shape }) => `knowledge.${shape.action.value}`),
  ...["created", "tags.merged", "tags.unmerged"].map((name) => `knowledge.${name}`),
  ...["create", "update", "confirm_progress", "complete", "pause", "resume", "remove"].map(
    (name) => `finance.goal.${name}`,
  ),
  ...["mail", "tasks", "calendar", "coordinator"].flatMap((agent) =>
    ["register", "disconnect", "instructions_loaded", "run_retired"].map(
      (name) => `${agent}.host.${name}`,
    ),
  ),
  ...["claim", "checkpoint", "reply"].map((name) => `texting.agent.${name}`),
  ...["completed", "cancelled"].map((name) => `task.${name}`),
];

const local = (hour: number, minute = 0, day = 14) => new Date(2026, 6, day, hour, minute);
const now = local(8, 10);
const agent = (
  key: AgentOverviewAgent["agent"],
  change: Partial<AgentOverviewAgent> = {},
): AgentOverviewAgent => ({
  agent: key,
  state: "on",
  surface: "claude_code_routine",
  trigger: null,
  lastRunAt: local(8).toISOString(),
  nextRunAt: local(9).toISOString(),
  pending: null,
  lastRun: null,
  steps: [],
  changes: [],
  ...change,
});
const run = (key: AgentOverviewAgent["agent"], hour: number, changes = 0, failed = false) => ({
  id: `${key}-${hour}`,
  agent: key,
  at: local(hour).toISOString(),
  changes,
  failed,
});
const overview = (change: Partial<AgentOverview> = {}): AgentOverview => ({
  since: local(0).toISOString(),
  asOf: local(10).toISOString(),
  agents: workspaceAgentKeys.map((key) => agent(key)),
  runs: [],
  ...change,
});

describe("what changed, in words", () => {
  it("counts things and names what happened to them", () => {
    expect(changeLine("finance.transaction_categorized", 9)).toBe("9 charges sorted");
    expect(changeLine("task.completed", 1)).toBe("1 task closed");
    expect(changeLine("task.trashed", 2)).toBe("2 tasks moved to Trash");
    expect(changeLine("finance.budget_updated", 3)).toBe("Your budget changed");
  });

  it("says what the person did themselves", () => {
    expect(yourLine("task.completed", 2)).toBe("You closed 2 tasks");
    expect(yourLine("calendar_event.created", 1)).toBe("You added an event");
    expect(yourLine("finance.account_updated", 1)).toBe("You updated an account");
    expect(yourLine("finance.goal.updated", 1)).toBe("You changed a savings goal");
    expect(yourLine("task.trashed", 1)).toBe("You moved a task to Trash");
    expect(yourLine("finance.budget_updated", 2)).toBe("You changed your budget");
    expect(yourLine("mail_question.created", 1)).toBe("1 mail question ready");
  });

  it("has words for everything the API records, or folds it away as routine", () => {
    const recorded = recordedActions();
    expect(recorded.length).toBeGreaterThan(200);
    const actions = new Set([...recorded, ...filledIn]);
    expect([...actions].filter((name) => !phrases[name] && !isRoutineActivity(name))).toEqual([]);
    // Nothing the person reads shows a code name.
    for (const name of actions)
      for (const line of [changeLine(name, 1), yourLine(name, 2)])
        expect(line).not.toMatch(/[_.:]|undefined|null/);
  });

  it("still reads naturally for a change it has no words for", () => {
    expect(yourLine("finance.spaceship_docked", 1)).toBe("You made a change in Finances");
    expect(yourLine("spaceship.docked", 2)).toBe("You made 2 changes");
    expect(changeLine("mail.spaceship_docked", 3)).toBe("3 changes in Mail");
    expect(changeLine("spaceship.docked", 1)).toBe("A change");
  });

  it("adds up actions that read the same and keeps the two biggest", () => {
    expect(
      changesLine([
        { action: "mail.thread.updated", count: 20 },
        { action: "mail_disposition.set", count: 3 },
        { action: "mail_obligation.created", count: 2 },
        { action: "mail.sent", count: 1 },
      ]),
    ).toBe("23 emails sorted, 2 emails for you");
  });
});

describe("the night", () => {
  it("starts at midnight, or the evening before while it is still dark", () => {
    expect(nightStart(now)).toEqual(local(0));
    expect(nightStart(local(2))).toEqual(local(18, 0, 13));
  });

  it("titles the page by what matters most", () => {
    const runs = [run("mail", 1), run("mail", 2)];
    expect(nightTitle(overview({ runs }), now)).toBe("Agents kept up all night");
    expect(nightTitle(overview({ runs }), local(15))).toBe("Finances is running late");
    expect(nightTitle(overview(), now)).toBe("Quiet so far");
    expect(nightTitle(overview({ runs: [run("tasks", 3, 0, true)] }), now)).toBe(
      "Tasks didn’t finish its last run",
    );
    expect(
      nightTitle(overview({ runs, agents: [agent("mail", { nextRunAt: null })] }), local(15)),
    ).toBe("Agents kept up all day");
    expect(nightTitle(overview({ agents: [agent("mail", { state: "off" })] }), now)).toBe(
      "Your agents can take it from here",
    );
  });

  it("sums runs, changes and questions", () => {
    const busy = overview({
      runs: [run("mail", 1)],
      agents: [agent("mail", { changes: [{ action: "mail.thread.updated", count: 1_031 }] })],
    });
    expect(nightDetail(busy, 1)).toBe("1 run, 1,031 changes, 1 question for you");
    expect(nightDetail(busy, 0)).toBe("1 run, 1,031 changes");
    expect(nightDetail(overview({ agents: [agent("mail", { state: "off" })] }), 0)).toContain(
      "Connect Claude or Codex",
    );
  });

  it("puts each run at its own time and size, with labels that fit", () => {
    const dots = nightDots(
      overview({ runs: [run("mail", 0, 40), run("mail", 5), run("mail", 10, 0, true)] }),
    );
    expect(dots.map(({ x, r, failed }) => [x, r, failed])).toEqual([
      [102, 8, false],
      [232, 4.5, false],
      [362, 4.5, true],
    ]);
    expect(nightLabels(overview())).toEqual({
      start: "Midnight",
      end: "Now",
      middle: { x: 232, text: "5 AM" },
    });
    expect(nightLabels(overview({ asOf: local(2).toISOString() })).middle).toBeNull();
  });

  it("says one thing about each agent, trouble first", () => {
    const line = (change: Partial<AgentOverviewAgent>, runs = [run("mail", 7)]) =>
      agentLine(overview({ runs }), agent("mail", change), now);
    expect(line({ state: "off" })).toBe("Not turned on");
    expect(line({ state: "setup" })).toBe("Waiting for its first run");
    expect(line({ state: "paused" })).toBe("Paused");
    expect(line({}, [run("mail", 7, 0, true)])).toBe("The last run didn’t finish");
    expect(line({ nextRunAt: local(5).toISOString() })).toBe("Hasn’t run on time");
    expect(line({}, [run("mail", 6, 0, true), run("mail", 7)])).toBe("Retried once, fine now");
    expect(line({})).toBe("Nothing needed changing");
    expect(line({ lastRunAt: null })).toBe("No runs yet");
  });

  it("shows a bare time while it can only mean one, then the time of day, then the date", () => {
    expect(runTime(local(7, 2).toISOString(), now)).toBe("7:02");
    expect(runTime(local(7, 2).toISOString(), local(21))).toBe("7:02 AM");
    expect(runTime(local(7, 2, 10).toISOString(), now)).toBe("Jul 10");
    // Under a heading that says the day, an older row keeps its time.
    expect(clockTime(local(7, 2, 10).toISOString(), now)).toBe("7:02 AM");
    expect(clockTime(local(7, 2).toISOString(), now)).toBe("7:02");
  });
});

describe("activity rows", () => {
  const event = (id: string, action: string, at: Date, actorType = "agent") =>
    ({ id, action, actorType, createdAt: at.toISOString(), entityType: "record" }) as AuditEvent;

  it("folds the same work on the same day into one counted row", () => {
    const groups = groupActivity([
      event("a", "finance.transaction_categorized", local(8, 4)),
      event("b", "finance.transaction_categorized", local(8, 3)),
      event("c", "finance.transaction_categorized", local(8, 2), "user"),
      event("d", "finance.transaction_categorized", local(8, 2, 13)),
      event("e", "goal.updated", local(8, 1)),
    ]);
    expect(groups.map(({ id, title, you, area }) => [id, title, you, area])).toEqual([
      ["a", "2 charges sorted", false, "finances"],
      ["c", "You sorted a charge", true, "finances"],
      ["d", "1 charge sorted", false, "finances"],
      ["e", "1 goal changed", false, "tasks"],
    ]);
  });

  it("names days the way a person would", () => {
    expect(daySection(local(7).toISOString(), now)).toBe("This morning");
    expect(daySection(local(7).toISOString(), local(15))).toBe("Today");
    expect(daySection(local(7, 0, 13).toISOString(), now)).toBe("Yesterday");
    expect(daySection(local(7, 0, 11).toISOString(), now)).toBe("Saturday");
    expect(daySection(local(7, 0, 2).toISOString(), now)).toBe("July 2");
  });
});
