import { describe, expect, it } from "vitest";
import type { ProjectionInput } from "../review-projections/contract.js";
import { projectFinanceWork } from "./work-item-projection.js";

type Results = ProjectionInput["results"];
type ActionRow = NonNullable<Results["financeActions"]>[number];
type ReviewRow = NonNullable<Results["financeReviews"]>[number];

const updatedAt = new Date("2026-11-02T12:00:00.000Z");
const action = (id: string, changes: Partial<ActionRow>) =>
  ({
    id,
    actionKind: "question",
    privatePayload: {},
    safeChanges: [],
    updatedAt,
    ...changes,
  }) as ActionRow;
const review = (changes: Partial<ReviewRow>) =>
  ({
    id: "review-1",
    economicEventId: "event-1",
    evidence: {},
    rationale: "The merchant changed its billing name.",
    reason: "legacy_reason",
    reasonCode: "merchant_identity",
    resolution: null,
    transaction: null,
    updatedAt,
    ...changes,
  }) as ReviewRow;

describe("Finance review work projection", () => {
  it("projects action reviews when no review cases or guidance sources were read", () => {
    const items = projectFinanceWork({
      includePreview: true,
      results: {
        financeActions: [
          action("question-1", {
            privatePayload: { question: "Was this shared?", rationale: "Ambiguous split." },
          }),
          action("approval-1", {
            actionKind: "categorize",
            privatePayload: { rationale: "Matches the grocery rule." },
            safeChanges: [{ summary: 42 }, { summary: "Move Market to Groceries" }],
          }),
        ],
      },
    });

    expect(items.map((item) => item.id)).toEqual([
      "finance-action:question-1",
      "finance-action:approval-1",
    ]);
    expect(items[0]).toMatchObject({
      action: { to: "/finances/review?question=question-1" },
      title: "Answer a Finance question",
      preview: [
        { label: "Reason", value: "Ambiguous split." },
        { label: "Change type", value: "Question" },
      ],
    });
    expect(items[1]?.preview).toEqual([
      { label: "Proposed change", value: "Move Market to Groceries" },
      { label: "Reason", value: "Matches the grocery rule." },
      { label: "Change type", value: "Categorize" },
    ]);
  });

  it("leaves out a question only an agent can answer", () => {
    const question = (name: string, type: string) => ({
      question: {
        actionKind: "transaction",
        expectedAnswer: [{ name, type, required: true }],
        prompt: "What was this for?",
      },
    });
    const items = projectFinanceWork({
      includePreview: false,
      results: {
        financeActions: [
          action("agent", { privatePayload: question("id", "string") }),
          action("person", { privatePayload: question("answer", "string") }),
        ],
      },
    });
    expect(items.map((item) => item.id)).toEqual(["finance-action:person"]);
  });

  it("omits the transaction line when a review case has no linked transaction", () => {
    const [item] = projectFinanceWork({
      includePreview: true,
      results: { financeReviews: [review({})] },
    });

    expect(item).toMatchObject({
      action: { to: "/finances/review?item=review-1" },
      summary: "nohmi needs your answer before it can sort this charge.",
    });
    expect(item?.preview?.map((row) => row.label)).toEqual(["Decision", "Why it needs review"]);
  });
});
