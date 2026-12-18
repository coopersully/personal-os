import type { KnowledgeRecordSnapshot } from "./knowledge.js";
import { knowledgeClaimKey, knowledgeClaimValue } from "./knowledge-lifecycle.js";

const id = "ddea26a2-ece1-4092-a0f3-02cf3d60bf81";
const otherId = "dcd0b001-42da-494d-9c6f-d3bb85e27bc7";

describe("knowledge claim identity", () => {
  const structuralClaims = (
    subject: string,
    object: string,
  ): KnowledgeRecordSnapshot["content"][] => [
    { kind: "goal", value: { goalId: subject } },
    {
      kind: "entity_meaning",
      value: { recordId: subject, meaning: "Example", purpose: "planning" },
    },
    {
      kind: "relationship",
      value: {
        subjectId: subject,
        objectId: object,
        relationship: "supports",
        direction: "directed",
      },
    },
  ];

  it("uses the same canonical structural key and value for both UUID casings", () => {
    const canonical = (content: KnowledgeRecordSnapshot["content"]) => [
      knowledgeClaimKey(null, content),
      knowledgeClaimValue(content),
    ];
    expect(structuralClaims(id, otherId).map(canonical)).toEqual(
      structuralClaims(id.toUpperCase(), otherId.toUpperCase()).map(canonical),
    );
    expect(structuralClaims(id, otherId).map(canonical)).not.toEqual(
      structuralClaims(otherId, id).map(canonical),
    );
  });
});

describe("knowledge claim identity for standing records", () => {
  const constraint: KnowledgeRecordSnapshot["content"] = {
    kind: "constraint",
    value: {
      subject: "  Weekday  Meetings ",
      condition: "Before NOON",
      boundary: "Decline",
      validFrom: "2026-01-01T00:00:00.000Z",
      validUntil: "2027-01-01T00:00:00.000Z",
    },
  };
  const routine: KnowledgeRecordSnapshot["content"] = {
    kind: "routine",
    value: {
      subject: "Gym",
      recurrence: "Every Monday",
      classification: "observed",
      validFrom: "2026-01-01T00:00:00.000Z",
      validUntil: "2027-01-01T00:00:00.000Z",
    },
  };
  const decision: KnowledgeRecordSnapshot["content"] = {
    kind: "decision",
    value: { subject: "Bank", option: "Credit union", reason: "Lower fees", evidenceIds: [] },
  };
  const inference: KnowledgeRecordSnapshot["content"] = {
    kind: "inference",
    value: {
      subject: "Spending",
      proposition: "Dining spend rises on Fridays",
      uncertainty: "Two months of data",
      evidenceIds: [],
      reviewCondition: "After three months",
    },
  };

  it("keys constraints, routines and decisions by normalized subject and never keys inferences", () => {
    expect(knowledgeClaimKey("finances", constraint)).toBe(
      JSON.stringify(["finances", "constraint", "weekday meetings", "before noon"]),
    );
    expect(knowledgeClaimKey(null, routine)).toBe(
      JSON.stringify([null, "routine", "gym", "every monday"]),
    );
    expect(knowledgeClaimKey(null, decision)).toBe(JSON.stringify([null, "decision", "bank"]));
    expect(knowledgeClaimKey(null, inference)).toBeNull();
  });

  it("compares the claim that each standing record asserts", () => {
    expect(knowledgeClaimValue(constraint)).toBe("Decline");
    expect(knowledgeClaimValue(routine)).toBe("observed");
    expect(knowledgeClaimValue(decision)).toBe("Credit union");
    expect(knowledgeClaimValue(inference)).toBeNull();
  });
});
