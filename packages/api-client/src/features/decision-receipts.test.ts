import { expect, it, vi } from "vitest";
import {
  answerFinanceDecisionReply,
  applyFinanceDecision,
  applyScheduleDecision,
  applyTaskSuggestion,
  readFinanceDecisions,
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

it("keeps a stale task when the person says keep as is", async () => {
  const card = { id: "stale", verb: "keep" as const, run: vi.fn().mockResolvedValue("applied") };
  for (const text of ["keep", "keep as is", "keep it as is", "leave it"]) {
    await answerFinanceDecisionReply(text, card, card);
    expect(card.run).toHaveBeenLastCalledWith("accept");
  }
  await answerFinanceDecisionReply("Someday", card, card);
  expect(card.run).toHaveBeenLastCalledWith("decline");
});

it("uses only a matching Tasks receipt as proof after losing an answer", async () => {
  const api = {
    answerTaskSuggestion: vi.fn().mockRejectedValue(Error("Lost response")),
    getTaskSuggestion: vi.fn(),
  };
  const card = { id: "suggestion" };
  for (const [side, status, expected] of [
    ["accept", "accepted", "applied"],
    ["decline", "declined", "applied"],
    ["accept", "declined", "stale"],
    ["decline", "pending", "unconfirmed"],
    ["accept", "stale", "stale"],
  ] as const) {
    api.getTaskSuggestion.mockResolvedValueOnce({ status });
    expect(await applyTaskSuggestion(api, card, side)).toBe(expected);
    expect(api.answerTaskSuggestion).toHaveBeenLastCalledWith(card.id, side);
    expect(api.getTaskSuggestion).toHaveBeenLastCalledWith(card.id);
  }
  api.getTaskSuggestion.mockRejectedValueOnce(Error("offline"));
  expect(await applyTaskSuggestion(api, card, "accept")).toBe("unconfirmed");
});
