import type { ScheduleProposal } from "@personal-os/domain";
import { expect, it } from "vitest";
import { composeWorkspaceDecisions } from "./workspace-decisions.js";

it("shows a reopened choice despite a deferral for its prior revision", () => {
  const schedule: ScheduleProposal = {
    id: crypto.randomUUID(),
    workspace: "calendar",
    sourceId: crypto.randomUUID(),
    expectedSourceRevision: "2026-12-18T13:10:00Z",
    scheduledAt: "2026-12-18T15:00:00Z",
    reason: "A flight overlaps the original block",
    title: "Move report prep?",
    previousAt: "2026-12-18T14:00:00Z",
    endsAt: "2026-12-18T15:30:00Z",
    timezone: "UTC",
    status: "pending",
  };
  const first = { id: schedule.id, workspace: schedule.workspace, revision: "1" };
  const reopened = { ...schedule, decisionRevision: "3" };
  expect(composeWorkspaceDecisions({ calendar: [schedule], deferred: [first] })).toEqual([]);
  expect(composeWorkspaceDecisions({ calendar: [reopened], deferred: [first] })).toEqual([
    { ...first, revision: "3", schedule: reopened },
  ]);
  expect(
    composeWorkspaceDecisions({
      calendar: [reopened],
      deferred: [{ ...first, revision: "3" }],
    }),
  ).toEqual([]);
});
