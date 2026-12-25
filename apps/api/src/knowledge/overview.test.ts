import { type KnowledgeRecord, knowledgeOverviewSchema } from "@personal-os/domain";
import { summarizeKnowledge } from "./overview.js";

const at = new Date("2026-11-15T12:00:00.000Z");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function record(n: number, overrides: Partial<KnowledgeRecord> = {}): KnowledgeRecord {
  return {
    id: uuid(n),
    origin: "stated",
    revision: 1,
    status: "active",
    ownerHeld: true,
    agentAccess: "allowed",
    core: false,
    tags: ["personal"],
    lastConfirmedAt: null,
    schemaVersion: 1,
    claimKey: null,
    content: sentence("Likes window seats on flights"),
    acceptance: null,
    author: { actorId: uuid(900), actorType: "user" },
    requiredReadScopes: [],
    validFrom: null,
    validUntil: null,
    reviewAt: null,
    scope: { workspace: null },
    sensitivity: "standard",
    purposes: [],
    confidence: 0.8,
    sources: [],
    relatedRecordIds: [],
    createdAt: "2026-10-01T12:00:00.000Z",
    conflictRecordIds: [],
    evidenceAvailable: true,
    supersededBy: null,
    proposalTargetId: null,
    trashedAt: null,
    trashGroupId: null,
    ...overrides,
  };
}
function sentence(value: string): KnowledgeRecord["content"] {
  return {
    kind: "fact",
    value: { subject: "owner", predicate: "note", value: { type: "string", value } },
  };
}
const inferred = (proposition: string): Partial<KnowledgeRecord> => ({
  origin: "inferred",
  ownerHeld: false,
  content: {
    kind: "inference",
    value: {
      subject: "owner",
      proposition,
      uncertainty: "One example",
      reviewCondition: "Later",
      evidenceIds: [],
    },
  },
});

it("counts, clusters and lists only what nohmi knows now", () => {
  const overview = summarizeKnowledge(
    [
      record(1, { tags: ["roommate"] }),
      record(2, { createdAt: "2026-11-12T12:00:00.000Z", sensitivity: "sensitive" }),
      record(3, { status: "superseded" }),
      record(4, { validUntil: "2026-11-01T00:00:00.000Z" }),
    ],
    (id) => (id === uuid(1) ? 4 : 0),
    at,
  );
  expect(knowledgeOverviewSchema.parse(overview)).toMatchObject({
    total: 2,
    newThisWeek: 1,
    sensitive: 1,
    clusters: [
      { id: "people", count: 1 },
      { id: "you", count: 1 },
    ],
    questions: [],
    questionCount: 0,
  });
  expect(overview.memories.map(({ id, uses, sensitive }) => [id, uses, sensitive])).toEqual([
    [uuid(2), 0, true],
    [uuid(1), 4, false],
  ]);
});

it("asks about conflicts first, then guesses nobody confirmed", () => {
  const mine = record(1, { content: sentence("Rent is due on the first") });
  const claim = JSON.stringify(sentence("Sam is your roommate now"));
  const overview = summarizeKnowledge(
    [
      record(2, { ...inferred(claim), claimKey: "claim" }),
      record(3, {
        status: "proposed",
        proposalTargetId: mine.id,
        content: sentence("Rent is due on the fifth"),
      }),
      mine,
      record(4, { status: "proposed", proposalTargetId: null }),
      record(5, { status: "disputed" }),
      record(6, { ...inferred("Prefers mornings"), ownerHeld: true }),
      // Text that only looks like a claim stays as it was written.
      record(7, { ...inferred("Prefers mornings"), claimKey: "claim" }),
      record(8, { ...inferred('{"kind":"other"}'), claimKey: "claim" }),
    ],
    () => 0,
    at,
  );
  expect(overview.questionCount).toBe(4);
  expect(
    overview.questions.map(({ record: { id }, statement, targetStatement }) => [
      id,
      statement,
      targetStatement,
    ]),
  ).toEqual([
    [uuid(3), "Rent is due on the fifth", "Rent is due on the first"],
    [uuid(2), "Sam is your roommate now", null],
    [uuid(7), "Prefers mornings", null],
    [uuid(8), '{"kind":"other"}', null],
  ]);
});

it("names the ends of a relationship and keeps long memories short", () => {
  const overview = summarizeKnowledge(
    [
      record(1, { content: sentence("x".repeat(300)) }),
      record(2, { content: sentence("Sam from the old office") }),
      record(3, {
        content: {
          kind: "relationship",
          value: {
            subjectId: uuid(2),
            objectId: uuid(2),
            relationship: "is",
            direction: "directed",
          },
        },
      }),
      record(4, {
        content: {
          kind: "relationship",
          value: {
            subjectId: uuid(99),
            objectId: uuid(2),
            relationship: "knows",
            direction: "directed",
          },
        },
      }),
    ],
    () => 0,
    at,
  );
  const statements = overview.memories.map(({ statement }) => statement);
  expect(Array.from(statements[0] ?? "")).toHaveLength(240);
  expect(statements[0]).toMatch(/…$/);
  expect(statements.slice(2)).toEqual([
    "Sam from the old office · is · Sam from the old office",
    "Knows",
  ]);
});
