import { workspaceAgentKeys } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { summarizeAgentRuns, visibleAgents } from "./agent-overview.js";
import { agentStepTitles } from "./agent-overview-service.js";
import { coordinatorWorkflow } from "./coordinator-instructions.js";
import { managedMailWorkflow } from "./mail-host-instructions.js";

const at = (time: string) => new Date(`2026-07-14T${time}:00.000Z`);

describe("agent runs", () => {
  it("counts each change toward the run it follows and leaves routine work out", () => {
    const { runs, changes } = summarizeAgentRuns({
      visible: workspaceAgentKeys,
      loads: [
        { id: "mail-2", agent: "mail", at: at("02:00") },
        { id: "mail-1", agent: "mail", at: at("01:00") },
      ],
      maintenance: [],
      activity: [
        { action: "mail.thread.updated", at: at("00:30"), connectionAgents: ["mail"] },
        { action: "mail.thread.updated", at: at("01:05"), connectionAgents: ["mail"] },
        { action: "mail.thread.updated", at: at("02:05"), connectionAgents: null },
        { action: "mail.decision.saved", at: at("02:06"), connectionAgents: ["mail"] },
        { action: "mail.synced", at: at("02:07"), connectionAgents: ["mail"] },
        { action: "task.created", at: at("02:08"), connectionAgents: [] },
        { action: "goal.created", at: at("02:09"), connectionAgents: null },
      ],
    });
    expect(runs.map(({ id, changes }) => [id, changes])).toEqual([
      ["mail-1", 1],
      ["mail-2", 2],
    ]);
    expect(changes.mail).toEqual([
      { action: "mail.thread.updated", count: 3 },
      { action: "mail.decision.saved", count: 1 },
    ]);
    expect(changes.tasks).toEqual([]);
  });

  it("uses what changed to tell apart agents sharing one connection", () => {
    const { changes } = summarizeAgentRuns({
      visible: workspaceAgentKeys,
      loads: [],
      maintenance: [],
      activity: [
        { action: "task.completed", at: at("01:00"), connectionAgents: ["finances", "tasks"] },
        { action: "mail.thread.updated", at: at("01:00"), connectionAgents: ["finances", "tasks"] },
      ],
    });
    expect(changes.tasks).toEqual([{ action: "task.completed", count: 1 }]);
    // Neither of them owns Mail, so neither is credited.
    expect(changes.finances).toEqual([]);
  });

  it("tells an account with one workspace nothing about the others", () => {
    const visible = visibleAgents(["finances"]);
    expect(visible).toEqual(["finances"]);
    expect(visibleAgents(["finances", "mail", "tasks", "calendar"])).toEqual(workspaceAgentKeys);
    const { runs, changes } = summarizeAgentRuns({
      visible,
      loads: [
        { id: "money", agent: "finances", at: at("01:00") },
        { id: "mail", agent: "mail", at: at("01:00") },
      ],
      maintenance: [{ id: "tasks", agent: "tasks", at: at("02:00"), failed: true }],
      activity: [
        { action: "finance.transaction_reviewed", at: at("01:01"), connectionAgents: ["finances"] },
        // Even its own agent's work somewhere else stays out.
        { action: "task.created", at: at("01:02"), connectionAgents: ["finances"] },
        { action: "mail.thread.updated", at: at("01:03"), connectionAgents: ["mail"] },
      ],
    });
    expect(runs).toMatchObject([{ id: "money", changes: 1 }]);
    expect(changes).toMatchObject({
      finances: [{ action: "finance.transaction_reviewed", count: 1 }],
      mail: [],
      tasks: [],
    });
  });

  it("marks a run failed when its upkeep failed, and shows upkeep nobody loaded for", () => {
    const { runs } = summarizeAgentRuns({
      visible: workspaceAgentKeys,
      loads: [{ id: "load", agent: "finances", at: at("01:00") }],
      maintenance: [
        { id: "inside", agent: "finances", at: at("01:10"), failed: true },
        { id: "alone", agent: "finances", at: at("04:00"), failed: false },
      ],
      activity: [],
    });
    expect(runs.map(({ id, failed }) => [id, failed])).toEqual([
      ["load", true],
      ["alone", false],
    ]);
  });
});

it("names every step of the instructions that carry no titles of their own", () => {
  expect(agentStepTitles.mail).toHaveLength(managedMailWorkflow.split("\n\n").length);
  expect(agentStepTitles.coordinator).toHaveLength(coordinatorWorkflow.split("\n\n").length);
});
