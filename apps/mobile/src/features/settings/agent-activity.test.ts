import type { AuditEvent } from "@personal-os/api-client";
import type { AgentOverview, AgentOverviewAgent } from "@personal-os/domain";
import { workspaceAgentKeys } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import {
  agentLine,
  changeLine,
  changesLine,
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

vi.mock("./activity", () => ({
  activityTitle: (action: string) => action.replaceAll(/[._]/g, " "),
}));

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
    expect(changeLine("goal.linked", 1)).toBe("goal linked");
    expect(changeLine("goal.linked", 3)).toBe("goal linked, 3 times");
  });

  it("says what the person did themselves", () => {
    expect(yourLine("task.completed", 2)).toBe("You closed 2 tasks");
    expect(yourLine("calendar_event.created", 1)).toBe("You added an event");
    expect(yourLine("goal.linked", 1)).toBe("You: goal linked");
    expect(yourLine("task.trashed", 1)).toBe("You: 1 task moved to Trash");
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
      ["e", "goal updated", false, "other"],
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
