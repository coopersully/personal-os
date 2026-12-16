import type { KnowledgeRecordSnapshot } from "./knowledge.js";
import { knowledgeSummary } from "./knowledge-core.js";

type Content = KnowledgeRecordSnapshot["content"];

describe("knowledge summaries", () => {
  it("draws a direction mark for relationships", () => {
    const relationship = (direction: "directed" | "bidirectional") =>
      ({
        kind: "relationship",
        value: { subjectId: "a", objectId: "b", relationship: "supports", direction },
      }) as Content;
    expect(knowledgeSummary(relationship("directed"))).toEqual({
      title: "supports",
      text: "a → b",
    });
    expect(knowledgeSummary(relationship("bidirectional"))).toEqual({
      title: "supports",
      text: "a ↔ b",
    });
  });

  it("titles standing records by their subject and keeps their reasoning readable", () => {
    expect(
      knowledgeSummary({
        kind: "constraint",
        value: {
          subject: "Meetings",
          condition: "Before noon",
          boundary: "Decline",
          validFrom: "2026-01-01T00:00:00.000Z",
          validUntil: "2027-01-01T00:00:00.000Z",
        },
      }),
    ).toEqual({ title: "Meetings", text: "Before noon · Decline" });
    expect(
      knowledgeSummary({
        kind: "decision",
        value: { subject: "Bank", option: "Credit union", reason: "Lower fees", evidenceIds: [] },
      }),
    ).toEqual({ title: "Bank", text: "Credit union · Lower fees" });
    expect(
      knowledgeSummary({
        kind: "inference",
        value: {
          subject: "Spending",
          proposition: "Dining spend rises on Fridays",
          uncertainty: "Two months of data",
          evidenceIds: [],
          reviewCondition: "After three months",
        },
      }),
    ).toEqual({ title: "Spending", text: "Dining spend rises on Fridays" });
    expect(
      knowledgeSummary({
        kind: "entity_meaning",
        value: {
          recordId: "ddea26a2-ece1-4092-a0f3-02cf3d60bf81",
          meaning: "Rent account",
          purpose: "planning",
        },
      }),
    ).toEqual({ title: "Record meaning", text: "Rent account" });
  });
});
