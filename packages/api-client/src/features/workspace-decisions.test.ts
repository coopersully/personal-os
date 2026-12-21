import { managedMailDecisionSchema, type ScheduleProposal } from "@personal-os/domain";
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

it("keeps a prepared reply out of the choice count until the owner reverses it", () => {
  const request = managedMailDecisionSchema.parse({
    threadId: crypto.randomUUID(),
    sourceMessageId: crypto.randomUUID(),
    sourceSender: "jo@example.test",
    sourceThreadRevision: "2026-12-18T08:00:00Z",
    obligationKey: "lease",
    version: 1,
    state: "open",
    snoozedUntil: null,
    title: "Draft a reply?",
    evidence: "Jo asked",
    summary: "Lease",
    category: "reply",
    deadlineAt: "2026-12-18T09:00:00Z",
    recipients: ["jo@example.test"],
    candidates: [
      { id: "accept", label: "Accept", segments: [{ kind: "text", value: "I agree." }] },
    ],
  });
  const prepared = managedMailDecisionSchema.parse({
    ...request,
    version: 2,
    candidates: [
      ...request.candidates,
      {
        id: "write_my_own",
        label: "Write my own",
        segments: [{ kind: "freeform", value: "I agree." }],
      },
    ],
  });
  expect(composeWorkspaceDecisions({ managed: [request] })).toHaveLength(1);
  expect(composeWorkspaceDecisions({ managed: [prepared] })).toEqual([]);
  expect(composeWorkspaceDecisions({ managed: [{ ...request, version: 3 }] })).toEqual([
    expect.objectContaining({ id: request.threadId, revision: "3" }),
  ]);
});
