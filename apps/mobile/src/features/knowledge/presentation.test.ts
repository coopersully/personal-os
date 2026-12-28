import { type KnowledgeRecord, knowledgeClaimKey } from "@personal-os/domain";
import { expect, it, vi } from "vitest";
import {
  contentDraft,
  fieldDraft,
  linkedMemoryIds,
  memoryAge,
  memoryClaimFields,
  memoryContent,
  memoryFreshness,
  memoryLabels,
  memoryStatus,
  rebaseClaim,
} from "./presentation";

const id = "7d175d08-e235-49e9-900a-8b103bb68f9c";
const other = "1e8a2c55-7a07-4c63-9d0e-6f1d6d2d0a01";
const claim: KnowledgeRecord["content"] = {
  kind: "fact",
  value: { subject: "owner", predicate: "home", value: { type: "string", value: "Lisbon" } },
};
const record = (overrides: Partial<KnowledgeRecord> = {}): KnowledgeRecord => ({
  id,
  origin: "stated",
  revision: 1,
  status: "active",
  ownerHeld: true,
  agentAccess: "allowed",
  core: false,
  tags: [],
  lastConfirmedAt: null,
  schemaVersion: 1,
  claimKey: null,
  content: claim,
  acceptance: null,
  author: { actorId: id, actorType: "user" },
  requiredReadScopes: [],
  validFrom: null,
  validUntil: null,
  reviewAt: null,
  scope: { workspace: null },
  sensitivity: "standard",
  purposes: [],
  confidence: 1,
  sources: [],
  relatedRecordIds: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  conflictRecordIds: [],
  evidenceAvailable: true,
  supersededBy: null,
  proposalTargetId: null,
  trashedAt: null,
  trashGroupId: null,
  ...overrides,
});
const inference = (proposition: string): KnowledgeRecord["content"] => ({
  kind: "inference",
  value: {
    subject: "owner",
    proposition,
    uncertainty: "Unconfirmed",
    evidenceIds: [other],
    reviewCondition: "Ask",
  },
});

it("an_agent_inference_reads_as_the_claim_it_carries", () => {
  const generated = record({
    origin: "inferred",
    content: inference(JSON.stringify(claim)),
    claimKey: knowledgeClaimKey(null, claim),
  });
  expect(memoryContent(generated)).toEqual(claim);
  // A key that does not match, or text that is not a claim, keeps the inference itself.
  const mismatched = { ...generated, claimKey: "other" };
  expect(memoryContent(mismatched)).toBe(mismatched.content);
  const prose = { ...generated, content: inference("Prefers mornings") };
  expect(memoryContent(prose)).toBe(prose.content);
  expect(memoryContent(record())).toBe(claim);
});

it("labels_origin_sensitivity_and_status_without_scores", () => {
  expect(memoryLabels(record())).toEqual(["Stated"]);
  expect(memoryLabels(record({ origin: "inferred", sensitivity: "sensitive" }))).toEqual([
    "Inferred",
    "Sensitive",
  ]);
  expect(memoryStatus(record())).toBeUndefined();
  expect(memoryStatus(record({ status: "proposed" }))).toBe("Agent’s proposal");
  expect(memoryStatus(record({ status: "superseded" }))).toBe("Replaced");
  expect(memoryStatus(record({ status: "expired" }))).toBe("Expired");
  expect(memoryStatus(record({ trashedAt: "2026-01-02T00:00:00.000Z" }))).toBe("In Trash");
});

it("describes_when_a_memory_was_added_and_confirmed_never_updated", () => {
  const at = (iso: string) => Date.parse(iso);
  const saved = record({ createdAt: "2026-01-01T12:00:00.000Z" });
  expect(memoryFreshness(saved, at("2026-01-01T13:00:00.000Z"))).toBe("Added today");
  expect(memoryFreshness(saved, at("2026-01-02T13:00:00.000Z"))).toBe("Added yesterday");
  expect(memoryFreshness(saved, at("2026-01-05T13:00:00.000Z"))).toBe("Added 4 days ago");
  expect(memoryFreshness(saved, at("2026-02-05T13:00:00.000Z"))).toBe("Added a month ago");
  expect(memoryFreshness(saved, at("2026-05-05T13:00:00.000Z"))).toBe("Added 4 months ago");
  expect(memoryFreshness(saved, at("2027-01-15T13:00:00.000Z"))).toBe("Added a year ago");
  expect(memoryFreshness(saved, at("2029-02-01T13:00:00.000Z"))).toBe("Added 3 years ago");
  // A later confirmation is named as such; createdAt is never presented as an update.
  const confirmed = { ...saved, lastConfirmedAt: "2026-03-01T12:00:00.000Z" };
  expect(memoryFreshness(confirmed, at("2026-03-01T13:00:00.000Z"))).toBe(
    "Added a month ago · Confirmed today",
  );
  const sameTime = { ...saved, lastConfirmedAt: saved.createdAt };
  expect(memoryFreshness(sameTime, at("2026-01-01T13:00:00.000Z"))).toBe("Added today");
  expect(memoryFreshness(confirmed, at("2026-03-01T13:00:00.000Z"))).not.toMatch(/Updated/);
});

it("counts_the_days_since_a_memory_on_the_persons_clock", () => {
  vi.stubEnv("TZ", "America/New_York");
  // 9 PM on December 24 in New York, read the next morning and the morning after that.
  const evening = "2026-12-25T02:00:00.000Z";
  expect(memoryAge(evening, Date.parse("2026-12-25T04:30:00.000Z"))).toBe("today");
  expect(memoryAge(evening, Date.parse("2026-12-25T13:00:00.000Z"))).toBe("yesterday");
  expect(memoryAge(evening, Date.parse("2026-12-26T13:00:00.000Z"))).toBe("2 days ago");
  // The day the clocks go forward is only 23 hours long.
  expect(memoryAge("2026-03-08T04:30:00.000Z", Date.parse("2026-03-09T04:30:00.000Z"))).toBe(
    "2 days ago",
  );
  vi.unstubAllEnvs();
});

it("lists_linked_memories_once_and_never_itself", () => {
  const relationship = record({
    content: {
      kind: "relationship",
      value: {
        subjectId: id,
        objectId: other.toUpperCase(),
        relationship: "partner",
        direction: "directed",
      },
    },
    relatedRecordIds: [other],
  });
  expect(linkedMemoryIds(relationship)).toEqual([other]);
  // An agent's inferred relationship names its ends inside the inference it carries.
  const third = "3f4e5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a03";
  const ends: KnowledgeRecord["content"] = {
    kind: "relationship",
    value: { subjectId: other, objectId: third, relationship: "sibling", direction: "directed" },
  };
  const inferred = record({
    origin: "inferred",
    content: inference(JSON.stringify(ends)),
    claimKey: knowledgeClaimKey(null, ends),
  });
  expect(linkedMemoryIds(inferred)).toEqual([other, third]);
});

it("drafts_and_reads_typed_values", () => {
  expect(fieldDraft()).toEqual({ subject: "owner", valueType: "string" });
  const count = contentDraft("fact", {
    subject: "owner",
    predicate: "kids",
    valueType: "integer",
    value: "2",
  });
  expect(count.success && count.data).toMatchObject({
    value: { value: { type: "integer", value: 2 } },
  });
  const flag = contentDraft("preference", {
    subject: "owner",
    key: "dark",
    valueType: "boolean",
    value: "false",
  });
  expect(flag.success && flag.data).toMatchObject({ value: { value: { value: false } } });
  const decision: KnowledgeRecord["content"] = {
    kind: "decision",
    value: { subject: "Car", option: "Sell", reason: "Unused", evidenceIds: [other] },
  };
  const redrafted = contentDraft("decision", fieldDraft(decision), decision);
  expect(redrafted.success && redrafted.data).toEqual(decision);
  expect(memoryClaimFields(decision)).toContainEqual(["Evidence IDs", other]);
  const fresh = contentDraft("decision", fieldDraft(decision));
  expect(fresh.success && fresh.data.kind === "decision" && fresh.data.value.evidenceIds).toEqual(
    [],
  );
});

it("rebases_untouched_fields_and_keeps_the_persons_changes", () => {
  const lisbon = claim;
  const porto: KnowledgeRecord["content"] = {
    kind: "fact",
    value: { subject: "owner", predicate: "home", value: { type: "string", value: "Porto" } },
  };
  // The person touched nothing in the claim: the newer revision's value comes through.
  expect(rebaseClaim(lisbon, porto, { kind: "fact", fields: fieldDraft(lisbon) })).toEqual({
    kind: "fact",
    fields: fieldDraft(porto),
    conflicts: [],
  });
  // The person changed the fact's name, the other revision its value: both survive.
  const mine = { ...fieldDraft(lisbon), predicate: "residence" };
  expect(rebaseClaim(lisbon, porto, { kind: "fact", fields: mine })).toEqual({
    kind: "fact",
    fields: { ...fieldDraft(porto), predicate: "residence" },
    conflicts: [],
  });
  // Both changed the value differently: the person's stays until they choose.
  const madrid = { ...fieldDraft(lisbon), value: "Madrid" };
  expect(rebaseClaim(lisbon, porto, { kind: "fact", fields: madrid })).toEqual({
    kind: "fact",
    fields: madrid,
    conflicts: [
      {
        field: "value",
        label: "Value",
        mine: "Madrid (String)",
        theirs: "Porto (String)",
        fields: { valueType: "string", value: "Porto" },
      },
    ],
  });
  // Both made the same change: nothing to choose.
  const same = { ...fieldDraft(lisbon), value: "Porto" };
  expect(rebaseClaim(lisbon, porto, { kind: "fact", fields: same }).conflicts).toEqual([]);
});

it("rebases_a_change_of_kind_as_one_claim", () => {
  const goal: KnowledgeRecord["content"] = { kind: "goal", value: { goalId: other } };
  const untouched = { kind: "fact" as const, fields: fieldDraft(claim) };
  expect(rebaseClaim(claim, goal, untouched)).toEqual({
    kind: "goal",
    fields: fieldDraft(goal),
    conflicts: [],
  });
  const changed = {
    kind: "preference" as const,
    fields: { subject: "owner", key: "tone", valueType: "string", value: "warm" },
  };
  expect(rebaseClaim(claim, claim, changed)).toEqual({ ...changed, conflicts: [] });
  expect(rebaseClaim(claim, goal, changed)).toEqual({
    ...changed,
    // Each side reads as the memory it would save, never a bare "Your edit".
    conflicts: [
      {
        field: "claim",
        label: "Memory",
        mine: expect.stringContaining("Tone"),
        theirs: expect.any(String),
      },
    ],
  });
});

it("rebases_a_typed_value_and_its_type_as_one_field", () => {
  const typed = (type: string, value: string | number | boolean): KnowledgeRecord["content"] =>
    ({
      kind: "fact",
      value: { subject: "owner", predicate: "home", value: { type, value } },
    }) as KnowledgeRecord["content"];
  // The other client turned "yes" into a boolean; the person typed "no". Neither half of the
  // pair may come from the other side, or "no" would read as the boolean true.
  const mine = { ...fieldDraft(typed("string", "yes")), value: "no" };
  const boolean = rebaseClaim(typed("string", "yes"), typed("boolean", true), {
    kind: "fact",
    fields: mine,
  });
  expect(boolean.fields).toEqual(mine);
  expect(boolean.conflicts).toEqual([
    {
      field: "value",
      label: "Value",
      mine: "no (String)",
      theirs: "true (Boolean)",
      fields: { valueType: "boolean", value: "true" },
    },
  ]);
  // The other client changed only the type; the person changed only the value.
  const six = { ...fieldDraft(typed("integer", 5)), value: "6" };
  const retyped = rebaseClaim(typed("integer", 5), typed("string", "5"), {
    kind: "fact",
    fields: six,
  });
  expect(retyped.fields).toEqual(six);
  expect(retyped.conflicts).toMatchObject([{ field: "value", mine: "6 (Integer)" }]);
  // An untouched pair still takes the newer revision whole.
  const untouched = rebaseClaim(typed("string", "yes"), typed("boolean", true), {
    kind: "fact",
    fields: fieldDraft(typed("string", "yes")),
  });
  expect(untouched).toEqual({
    kind: "fact",
    fields: fieldDraft(typed("boolean", true)),
    conflicts: [],
  });
});

it("reads missing draft fields as empty and an incomplete edit as incomplete", () => {
  const goal: KnowledgeRecord["content"] = { kind: "goal", value: { goalId: other } };
  // A draft with no value type is a string; with nothing typed it can't be saved.
  expect(contentDraft("fact", {}).success).toBe(false);
  expect(contentDraft("fact", { subject: "owner", predicate: "home", value: "x" }).success).toBe(
    true,
  );
  const incomplete = { kind: "preference" as const, fields: {} };
  expect(rebaseClaim(claim, goal, incomplete).conflicts[0]?.mine).toBe(
    "Your edit (incomplete preference)",
  );
  // The person cleared the value and its type while the other side changed them: both read plainly.
  const porto: KnowledgeRecord["content"] = {
    kind: "fact",
    value: { subject: "owner", predicate: "home", value: { type: "string", value: "Porto" } },
  };
  const { value: _value, valueType: _type, ...rest } = fieldDraft(claim);
  expect(rebaseClaim(claim, porto, { kind: "fact", fields: rest }).conflicts[0]?.mine).toBe(
    " (String)",
  );
});

it("rebases_a_named_field_both_sides_changed_as_its_own_choice", () => {
  const lisbon = claim;
  const renamed: KnowledgeRecord["content"] = {
    kind: "fact",
    value: { ...lisbon.value, predicate: "residence" },
  } as KnowledgeRecord["content"];
  const mine = { ...fieldDraft(lisbon), predicate: "birthplace" };
  expect(rebaseClaim(lisbon, renamed, { kind: "fact", fields: mine }).conflicts).toEqual([
    {
      field: "predicate",
      label: "Fact",
      mine: "birthplace",
      theirs: "residence",
      fields: { predicate: "residence" },
    },
  ]);
  // A field missing from the person's draft reads as empty, never as undefined.
  const { predicate: _dropped, ...partial } = mine;
  const cleared = rebaseClaim(lisbon, renamed, { kind: "fact", fields: partial });
  expect(cleared.conflicts).toEqual([
    {
      field: "predicate",
      label: "Fact",
      mine: "",
      theirs: "residence",
      fields: { predicate: "residence" },
    },
  ]);
});
