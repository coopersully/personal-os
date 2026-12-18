import type { FinanceReviewCase } from "@personal-os/domain";
import { expect, it, vi } from "vitest";
import {
  answerFinanceDecisionReply,
  applyFinanceDecision,
  applyScheduleDecision,
  applyTransactionReview,
  readFinanceDecisions,
  transactionReviewChoice,
} from "./finance-decision.js";

it("checks the authoritative schedule receipt after a lost or contradictory answer", async () => {
  const card = { id: "schedule", workspace: "calendar" as const };
  const api = {
    answerScheduleProposal: vi.fn().mockRejectedValue(Error("Lost response")),
    getScheduleProposal: vi.fn(),
  };
  for (const [choice, status, expected] of [
    ["accept", "accepted", "applied"],
    ["decline", "declined", "applied"],
    ["accept", "pending", "unconfirmed"],
    ["decline", "accepted", "stale"],
    ["accept", "stale", "stale"],
  ] as const) {
    api.getScheduleProposal.mockResolvedValueOnce({ status });
    expect(await applyScheduleDecision(api, card, choice)).toBe(expected);
    expect(api.answerScheduleProposal).toHaveBeenLastCalledWith("calendar", "schedule", choice);
  }
  api.getScheduleProposal.mockRejectedValueOnce(Error("Offline"));
  expect(await applyScheduleDecision(api, card, "decline")).toBe("unconfirmed");
});
it("accepts only an unambiguous reply to the captured scheduling proposal", async () => {
  const current = { id: "v1", verb: "move" as const, run: vi.fn().mockResolvedValue("applied") };
  for (const [words, side] of [
    ["Yeah, move it.", "accept"],
    ["Keep it", "decline"],
  ] as const) {
    expect(await answerFinanceDecisionReply(words, current, current)).toBe("applied");
    expect(current.run).toHaveBeenLastCalledWith(side);
  }
  expect(await answerFinanceDecisionReply("Yes", null, current)).toBe("unmatched");
  expect(await answerFinanceDecisionReply("accept", current, null)).toBe("stale");
  expect(await answerFinanceDecisionReply("schedule it", current, current)).toBe("unmatched");
  expect(current.run).toHaveBeenCalledTimes(2);
});
it("presents only actionable finance proposals with existing categories and verified transaction revisions", async () => {
  const categoryId = "f1000000-0000-4000-8000-0000000001a8";
  const valid = {
    id: "r",
    revision: "2",
    status: "open",
    context: { revision: "3" },
    proposedResolution: { type: "confirm_classification", categoryId },
    resolution: { type: "clarify", clarification: "Monthly plan" },
  };
  const reader = {
    getFinanceInbox: vi.fn(),
    getFinanceCategories: vi.fn().mockResolvedValue([{ id: categoryId, name: "Subscriptions" }]),
  };
  reader.getFinanceInbox.mockResolvedValueOnce({
    outcome: "failed",
    communication: { headline: "Read unavailable" },
  });
  await expect(readFinanceDecisions(reader)).rejects.toThrow("Read unavailable");
  reader.getFinanceInbox.mockResolvedValueOnce({
    data: [
      { ...valid, status: "resolved" },
      { ...valid, revision: "" },
      { ...valid, context: null },
      { ...valid, proposedResolution: null },
      { ...valid, proposedResolution: { type: "dismiss", rationale: "handled" } },
      {
        ...valid,
        proposedResolution: {
          ...valid.proposedResolution,
          categoryId: "f1000000-0000-4000-8000-000000000199",
        },
      },
      valid,
    ],
  });
  const [card] = await readFinanceDecisions(reader);
  expect(card).toMatchObject({ id: "r", category: "Subscriptions", note: "Monthly plan" });
  if (!card) throw Error("Expected actionable proposal.");
  const writer = { answerFinanceReview: vi.fn(), getFinanceReviewHistoryItem: vi.fn() };
  expect(
    await applyFinanceDecision(
      writer,
      { ...card, transaction: { ...card.transaction, revision: undefined } },
      "accept",
    ),
  ).toBe("stale");
  expect(writer.answerFinanceReview).not.toHaveBeenCalled();
  writer.getFinanceReviewHistoryItem.mockResolvedValue({ status: "open", revision: "3" });
  expect(await applyFinanceDecision(writer, card, "accept")).toBe("stale");
  writer.getFinanceReviewHistoryItem.mockRejectedValue(Error("Lost receipt"));
  expect(await applyFinanceDecision(writer, card, "decline")).toBe("unconfirmed");
});

const reads = () => ({ getFinanceReviewHistoryItem: vi.fn(), getFinanceTransaction: vi.fn() });
const source = {
  id: "t",
  amount: 12,
  categoryId: "c",
  category: "Lunch",
  updatedAt: "v3",
  editRevision: "e".repeat(64),
};
const review = {
  id: "r",
  status: "open",
  reason: "unknown_merchant",
  transaction: source,
} as FinanceReviewCase;
const allocation = { state: "active", treatment: "personal", amount: 12, categoryId: "c" };
it.each([
  [[allocation], false],
  [[allocation, { ...allocation, state: "invalidated" }], false],
  [
    [
      { ...allocation, amount: 5 },
      { ...allocation, amount: 7 },
    ],
    true,
  ],
  [[{ ...allocation, treatment: "reimbursable" }], true],
  [[{ ...allocation, categoryId: "other" }], true],
  [[{ ...allocation, amount: 10 }], true],
] as const)(
  "protects nontrivial allocations across quick decision surfaces %j",
  async (allocations, protectedBreakdown) => {
    const row = {
      ...review,
      transaction: { ...source, allocations: [...allocations] },
    } as FinanceReviewCase;
    const api = {
      ...reads(),
      resolveFinanceReview: vi.fn().mockResolvedValue({ applied: true, transaction: source }),
    };
    expect(transactionReviewChoice(row).protectedBreakdown).toBe(protectedBreakdown);
    if (protectedBreakdown) {
      await expect(applyTransactionReview(api, row)).rejects.toThrow("Refresh");
      await expect(applyTransactionReview(api, row, { categoryId: "other" })).rejects.toThrow(
        "Refresh",
      );
      expect(api.resolveFinanceReview).not.toHaveBeenCalled();
    } else {
      await expect(applyTransactionReview(api, row)).resolves.toEqual(source);
      expect(api.resolveFinanceReview).toHaveBeenCalledExactlyOnceWith(
        "r",
        expect.objectContaining({
          action: "approve",
          expectedEditRevision: "e".repeat(64),
          expectedTransactionUpdatedAt: "v3",
        }),
      );
    }
  },
);

it("refuses uncertain transfer corrections, retired reviews and empty categories before sending", async () => {
  const api = { ...reads(), resolveFinanceReview: vi.fn() };
  await expect(
    applyTransactionReview(api, { ...review, reason: "possible_transfer" }, { categoryId: "c" }),
  ).rejects.toThrow("Refresh");
  await expect(applyTransactionReview(api, { ...review, status: "resolved" })).rejects.toThrow(
    "Refresh",
  );
  await expect(applyTransactionReview(api, review, { categoryId: "" })).rejects.toThrow("Refresh");
  await expect(
    applyTransactionReview(api, {
      ...review,
      transaction: { ...review.transaction, categoryId: null },
      suggestedCategory: null,
    }),
  ).rejects.toThrow("Refresh");
  expect(api.resolveFinanceReview).not.toHaveBeenCalled();
});

it.each([
  { deferred: true },
  { applied: false, transaction: source },
  { applied: true, transaction: { ...source, id: "another" } },
  { applied: true, transaction: { ...source, categoryId: "wrong" } },
])("rejects a transaction receipt that does not confirm this approval %j", async (receipt) => {
  const api = { ...reads(), resolveFinanceReview: vi.fn().mockResolvedValue(receipt) };
  await expect(applyTransactionReview(api, review)).rejects.toThrow("confirm");
  expect(api.resolveFinanceReview).toHaveBeenCalledOnce();
});

it.each([
  "amount_changed",
  "one_time",
  "possible_duplicate",
  "possible_reimbursement",
  "refund_or_reversal",
] as const)("does not classify a %s review", async (reason) => {
  const api = { ...reads(), resolveFinanceReview: vi.fn() };
  const other = { ...review, reason };
  expect(transactionReviewChoice(other)).toMatchObject({ requiresContext: true, category: null });
  await expect(applyTransactionReview(api, other)).rejects.toThrow("Refresh");
  await expect(applyTransactionReview(api, other, { categoryId: "other" })).rejects.toThrow(
    "Refresh",
  );
  expect(api.resolveFinanceReview).not.toHaveBeenCalled();
});
const resolved = { id: "r", transactionId: "t", status: "resolved" };
const updated = { ...source, updatedAt: "v4", categoryId: "other" };
function lostResponse(history: object, saved: object) {
  return {
    resolveFinanceReview: vi.fn().mockRejectedValue(Error("lost")),
    getFinanceReviewHistoryItem: vi.fn().mockResolvedValue(history),
    getFinanceTransaction: vi.fn().mockResolvedValue({ outcome: "completed", data: saved }),
  };
}
it("confirms a lost receipt only against the resolved review and changed transaction", async () => {
  const api = lostResponse(resolved, updated);
  await expect(applyTransactionReview(api, review, { categoryId: "other" })).resolves.toEqual(
    updated,
  );
  expect(api.resolveFinanceReview).toHaveBeenCalledOnce();
  expect(api.getFinanceReviewHistoryItem).toHaveBeenCalledWith("r");
  expect(api.getFinanceTransaction).toHaveBeenCalledWith("t");
});
it.each([
  [{ ...resolved, id: "wrong" }, updated],
  [{ ...resolved, transactionId: "wrong" }, updated],
  [{ ...resolved, archived: true }, updated],
  [{ ...resolved, status: "open" }, updated],
  [resolved, { ...updated, updatedAt: source.updatedAt }],
  [resolved, { ...updated, id: "wrong" }],
  [resolved, { ...updated, categoryId: "wrong" }],
  [resolved, { ...updated, direction: "transfer" }],
] as const)(
  "leaves an ambiguous write unconfirmed without retrying %j %j",
  async (history, saved) => {
    const api = lostResponse(history, saved);
    await expect(applyTransactionReview(api, review, { categoryId: "other" })).rejects.toThrow(
      "confirm",
    );
    expect(api.resolveFinanceReview).toHaveBeenCalledOnce();
  },
);
it("does not treat unavailable history as a receipt", async () => {
  const api = lostResponse(resolved, updated);
  api.getFinanceReviewHistoryItem.mockRejectedValue(Error("offline"));
  await expect(applyTransactionReview(api, review)).rejects.toThrow("confirm");
  expect(api.getFinanceTransaction).not.toHaveBeenCalled();
});
