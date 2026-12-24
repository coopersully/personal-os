import { describe, expect, it } from "vitest";
import { summarizeAgentRuns } from "./agent-overview.js";
import { agentStepTitles } from "./agent-overview-service.js";
import { coordinatorWorkflow } from "./coordinator-instructions.js";
import { managedMailWorkflow } from "./mail-host-instructions.js";

const at = (time: string) => new Date(`2026-07-14T${time}:00.000Z`);

describe("agent runs", () => {
  it("counts each change toward the run it follows and leaves routine work out", () => {
    const { runs, changes } = summarizeAgentRuns({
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
      loads: [],
      maintenance: [],
      activity: [
        { action: "task.completed", at: at("01:00"), connectionAgents: ["finances", "tasks"] },
        { action: "mail.thread.updated", at: at("01:00"), connectionAgents: ["finances", "tasks"] },
      ],
    });
    expect(changes.tasks).toEqual([{ action: "task.completed", count: 1 }]);
    expect(changes.finances).toEqual([{ action: "mail.thread.updated", count: 1 }]);
  });

  it("marks a run failed when its upkeep failed, and shows upkeep nobody loaded for", () => {
    const { runs } = summarizeAgentRuns({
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
