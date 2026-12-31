import {
  FINANCE_BATCH_LIMIT,
  groupFinanceDecisions,
  managedMailDecisionSchema,
  type ScheduleProposal,
} from "@personal-os/domain";
import { expect, it } from "vitest";
import type { FinanceDecision } from "./finance-decision.js";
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

const now = new Date("2026-12-18T13:10:00Z");
function finance(
  id: string,
  tx: Partial<FinanceDecision["transaction"]> = {},
  patch: Partial<FinanceDecision> = {},
): FinanceDecision {
  return {
    id,
    revision: "1",
    category: "Travel",
    proposal: { type: "confirm_classification", categoryId: "travel" },
    transaction: {
      revision: "1",
      accountId: "card",
      accountName: "Card",
      institution: "Bank",
      merchant: "Air Co",
      date: "2026-12-17",
      amount: 40,
      currencyCode: "USD",
      direction: "expense",
      pending: false,
      ...tx,
    },
    ...patch,
  };
}

it("puts the choice that closes first at the front and leaves the rest in one fixed order", () => {
  const schedule = (id: string, scheduledAt: string, previousAt: string | null = null) =>
    ({ id, workspace: "calendar", scheduledAt, previousAt }) as ScheduleProposal;
  const rows = composeWorkspaceDecisions(
    {
      finance: [finance("purchase")],
      calendar: [
        schedule("next-week", "2026-12-24T15:00:00Z"),
        schedule("tonight", "2026-12-18T23:00:00Z"),
        schedule("clash", "2026-12-18T20:00:00Z", "2026-12-18T13:30:00Z"),
      ],
    },
    now,
  );
  expect(rows.map(({ id }) => id)).toEqual(["clash", "tonight", "purchase", "next-week"]);
});

it("batches only purchases that one answer can settle", () => {
  const ids = (rows: FinanceDecision[]) =>
    groupFinanceDecisions(rows).map((group) => group.map(({ id }) => id));
  expect(
    ids([
      finance("a"),
      finance("refund", { direction: "income" }),
      finance("b", { merchant: " AIR CO " }),
      finance("noted", {}, { note: "Work trip" }),
      finance("pending", { pending: true }),
      finance("other-card", { accountId: "debit" }),
      finance("other-currency", { currencyCode: "EUR" }),
      finance(
        "other-category",
        {},
        {
          proposal: { type: "confirm_classification", categoryId: "gifts" },
        },
      ),
      finance("c"),
    ]),
  ).toEqual([
    ["a", "b", "c"],
    ["refund"],
    ["noted"],
    ["pending"],
    ["other-card"],
    ["other-currency"],
    ["other-category"],
  ]);
  const many = Array.from({ length: FINANCE_BATCH_LIMIT + 2 }, (_, index) => finance(`${index}`));
  expect(ids(many).map((group) => group.length)).toEqual([FINANCE_BATCH_LIMIT, 2]);
});
