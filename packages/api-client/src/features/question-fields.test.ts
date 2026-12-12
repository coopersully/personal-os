import type { FinanceQuestion } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { encodeFinanceAnswer, financeAnswerOptions } from "./question-fields.js";

const question: FinanceQuestion = {
  actionKind: "profile",
  sourceRefs: [],
  choices: [],
  id: "11111111-1111-4111-8111-111111111111",
  revision: "f".repeat(64),
  why: "Check your plan.",
  prompt: "Confirm",
  expectedAnswer: [],
};
const ask = (type: FinanceQuestion["expectedAnswer"][number]["type"]): FinanceQuestion => ({
  ...question,
  expectedAnswer: [{ name: "value", type, nullable: false, required: true }],
});
describe("Finance answer encoding", () => {
  it.each([
    ["boolean", "false", false],
    ["number", "0", 0],
    ["string_array", "A, B", ["A", "B"]],
    ["object_array", '[{"a":1}]', [{ a: 1 }]],
    ["object", '{"notes":"ok"}', { notes: "ok" }],
  ] as const)("encodes a typed %s", (type, raw, expected) => {
    expect(encodeFinanceAnswer(ask(type), { value: raw, old: "ignored" })).toEqual(
      JSON.stringify({ value: expected }),
    );
  });
  it.each([
    ["object", "[]"],
    ["number", "1e3000"],
    ["string", ""],
    ["string_array", "A,"],
    ["object_array", "[null]"],
    ["boolean", "not true"],
    ["string", null],
  ] as const)("rejects invalid %s", (type, value) => {
    expect(encodeFinanceAnswer(ask(type), { value })).toBeUndefined();
  });
  it("supports explicit null and rejects changed choices, terminal questions, missing revisions and oversized drafts", () => {
    const q = ask("string");
    q.expectedAnswer[0] = {
      name: "value",
      type: "string",
      required: true,
      nullable: true,
      choices: ["yes"],
    };
    expect(encodeFinanceAnswer(q, { value: null })).toBe('{"value":null}');
    expect(encodeFinanceAnswer(q, { value: "no" })).toBeUndefined();
    expect(encodeFinanceAnswer({ ...q, resolution: "answered" }, { value: "yes" })).toBeUndefined();
    expect(encodeFinanceAnswer({ ...q, revision: undefined }, { value: "yes" })).toBeUndefined();
    expect(encodeFinanceAnswer(ask("string"), { value: "x".repeat(4000) })).toBeUndefined();
    expect(financeAnswerOptions(q, q.expectedAnswer[0])).toEqual([{ label: "yes", value: "yes" }]);
  });
});
