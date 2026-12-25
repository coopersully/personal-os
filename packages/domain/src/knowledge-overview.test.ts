import type { KnowledgeRecord } from "./knowledge.js";
import { knowledgeCluster, knowledgeStatement } from "./knowledge-overview.js";

type Content = KnowledgeRecord["content"];
const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
const fact = (
  value: string | number | boolean,
  { subject = "owner", predicate = "favorite_drink", type = typeof value as string } = {},
) =>
  ({
    kind: "fact",
    value: {
      subject,
      predicate,
      value: { type: type === "number" ? "integer" : type, value },
    },
  }) as Content;
const relationship: Content = {
  kind: "relationship",
  value: { subjectId: a, objectId: b, relationship: "lives_with", direction: "bidirectional" },
};
const dates = { validFrom: "2026-01-01T00:00:00.000Z", validUntil: "2027-01-01T00:00:00.000Z" };
const routine: Content = {
  kind: "routine",
  value: { subject: "owner", recurrence: "gym on Mondays", classification: "stated", ...dates },
};
const none = { workspace: null };

it("files a memory by tag, then kind, then workspace", () => {
  const cluster = (
    tags: string[],
    content: Content = fact("tea"),
    scope: KnowledgeRecord["scope"] = none,
  ) => knowledgeCluster({ tags, content, scope });
  expect(cluster(["roommates"])).toBe("people");
  expect(cluster(["family-trips"])).toBe("people");
  expect(cluster(["bills"], relationship)).toBe("money");
  expect(cluster(["doctor", "people"])).toBe("health");
  expect(cluster(["home"])).toBe("places");
  expect(cluster(["work"])).toBe("work");
  expect(cluster(["misc"], relationship)).toBe("people");
  expect(cluster([], routine)).toBe("routines");
  expect(cluster([], fact("tea"), { workspace: "finances" })).toBe("money");
  expect(cluster(["personal"])).toBe("you");
});

it("reads every kind of memory as one line", () => {
  expect(knowledgeStatement(fact("I’m allergic to peanuts."))).toBe("I’m allergic to peanuts.");
  for (const subject of ["You", "user", "The user", "me"])
    expect(knowledgeStatement(fact("Trains for a 10K in February", { subject }))).toBe(
      "Trains for a 10K in February",
    );
  expect(knowledgeStatement(fact("Trains for a 10K in February", { subject: "Sam" }))).toBe(
    "Sam: Trains for a 10K in February",
  );
  expect(knowledgeStatement(fact("Sam trains for a 10K", { subject: "Sam" }))).toBe(
    "Sam trains for a 10K",
  );
  expect(knowledgeStatement(fact("tea"))).toBe("Favorite drink: tea");
  expect(knowledgeStatement(fact(3, { predicate: "kids" }))).toBe("Kids: 3");
  expect(knowledgeStatement(fact(true, { predicate: "drinks_coffee" }))).toBe("Drinks coffee");
  expect(knowledgeStatement(fact(false, { predicate: "drinks_coffee" }))).toBe("Drinks coffee: no");
  expect(knowledgeStatement(fact("tea", { subject: "Sam" }))).toBe("Sam: favorite drink: tea");
  expect(
    knowledgeStatement({
      kind: "preference",
      value: { subject: "owner", key: "seat", value: { type: "string", value: "aisle" } },
    }),
  ).toBe("Seat: aisle");
  expect(knowledgeStatement(relationship)).toBe("Lives with");
  expect(knowledgeStatement(relationship, (id) => (id === a ? "Sam" : "Alex"))).toBe(
    "Sam · lives with · Alex",
  );
  expect(knowledgeStatement({ kind: "goal", value: { goalId: a } })).toBe(
    "A goal you set in Tasks",
  );
  expect(knowledgeStatement(routine)).toBe("Gym on Mondays");
  expect(
    knowledgeStatement({
      kind: "constraint",
      value: { subject: "Meetings", condition: "before 10", boundary: "never", ...dates },
    }),
  ).toBe("Meetings: before 10: never");
  expect(
    knowledgeStatement({
      kind: "decision",
      value: { subject: "Gym", option: "keep it", reason: "cheap", evidenceIds: [] },
    }),
  ).toBe("Gym: keep it");
  expect(
    knowledgeStatement({
      kind: "entity_meaning",
      value: { recordId: a, meaning: "the rent payment", purpose: "planning" },
    }),
  ).toBe("The rent payment");
  expect(
    knowledgeStatement({
      kind: "inference",
      value: {
        subject: "owner",
        proposition: "Prefers\nmornings",
        uncertainty: "Two examples",
        reviewCondition: "Next month",
        evidenceIds: [],
      },
    }),
  ).toBe("Prefers mornings");
});
