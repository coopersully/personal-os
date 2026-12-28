import type { FinanceAccount, FinanceQuestion } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import {
  encodeFinanceAnswer,
  financeAnswerFields,
  financeAnswerLabel,
  financeAnswerOptions,
  financeReimbursementDescription,
} from "./question-fields.js";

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
  it("orders account answer options by natural name with a stable ID tie-break", () => {
    const accounts = [
      { id: "z", name: "Savings 11", institution: "Bank" },
      { id: "b", name: "savings 2", institution: "Bank" },
      { id: "a", name: "Savings 2", institution: "Bank" },
      { id: "c", name: "Savings 2", institution: "Alpine" },
    ] as FinanceAccount[];
    const field = {
      name: "payAccountId",
      type: "string",
      nullable: false,
      required: true,
    } as const;
    expect(financeAnswerOptions(question, field, accounts)?.map((row) => row.value)).toEqual([
      "c",
      "a",
      "b",
      "z",
    ]);
    expect(accounts[0]?.id).toBe("z");
  });
  it.each([
    ["boolean", "false", false],
    ["number", "0", 0],
    ["number", "-.25", -0.25],
    ["number", " +42. ", 42],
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
    ["number", `${"7".repeat(50000)}!`],
    ["number", "2.5.6"],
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
it("restricts reimbursement matching to visible balances and exact cents", () => {
  const claim = "11111111-1111-4111-8111-111111111118";
  const second = "22222222-2222-4222-8222-222222222222";
  const credit: FinanceQuestion = {
    ...question,
    actionKind: "reimbursement",
    expectedAnswer: [{ name: "answer", type: "object", required: true, nullable: false }],
    reimbursement: {
      kind: "credit",
      availableCents: 1000,
      description: "Credit",
      currencyCode: "EUR",
      claims: [claim, second].map((id) => ({
        id,
        description: "Lunch",
        revision: 1,
        remainingCents: 600,
      })),
    },
  };
  const answer = (a: string, b: string) =>
    encodeFinanceAnswer(credit, { decision: "match", [claim]: a, [second]: b });
  expect(answer("6", "4")).toBe(
    JSON.stringify({
      answer: {
        kind: "match",
        matches: [
          { amount: 6, reimbursementId: claim },
          { amount: 4, reimbursementId: second },
        ],
      },
    }),
  );
  expect(answer("6.001", "")).toBeUndefined();
  expect(answer("6.01", "")).toBeUndefined();
  expect(answer("6", "4.01")).toBeUndefined();
  expect(answer("", "")).toBeUndefined();
  expect(
    encodeFinanceAnswer(credit, { decision: "entirely_personal", rationale: "Mine" }),
  ).toBeUndefined();
  expect(encodeFinanceAnswer(credit, { decision: "not_reimbursement" })).toBe(
    '{"answer":{"kind":"not_reimbursement"}}',
  );
  expect(
    encodeFinanceAnswer(
      { ...credit, reimbursement: undefined },
      { answer: '{"kind":"not_reimbursement"}' },
    ),
  ).toBeUndefined();
  const expense: FinanceQuestion = {
    ...credit,
    reimbursement: {
      kind: "expense",
      description: "Lunch",
      availableCents: 1000,
      currencyCode: "EUR",
      claims: [],
    },
  };
  const draft = { decision: "reimbursable", amount: "9.50", rationale: "Shared", payer: "Alex" };
  expect(JSON.parse(encodeFinanceAnswer(expense, draft) ?? "null")).toEqual({
    answer: {
      kind: "reimbursable",
      amount: 9.5,
      dueDate: null,
      payer: "Alex",
      rationale: "Shared",
    },
  });
  expect(encodeFinanceAnswer(expense, { ...draft, amount: "10.01" })).toBeUndefined();
  expect(encodeFinanceAnswer(expense, { ...draft, dueDate: "2026-02-30" })).toBeUndefined();
});

it("reads an amount typed with thousands commas and refuses any other comma", () => {
  const expense: FinanceQuestion = {
    ...question,
    actionKind: "reimbursement",
    expectedAnswer: [{ name: "answer", type: "object", nullable: false, required: true }],
    reimbursement: {
      kind: "expense",
      description: "Flights",
      availableCents: 200000,
      currencyCode: "USD",
      claims: [],
    },
  };
  const owed = (amount: string) =>
    encodeFinanceAnswer(expense, { decision: "reimbursable", amount, rationale: "Shared" });
  expect(JSON.parse(owed("1,234.50") ?? "null")).toMatchObject({ answer: { amount: 1234.5 } });
  expect(encodeFinanceAnswer(ask("number"), { value: "-1,234,567.8" })).toBe(
    JSON.stringify({ value: -1234567.8 }),
  );
  for (const amount of ["12,50", "1,23", "1234,567", ",500", "1,234,5"]) {
    expect(owed(amount), amount).toBeUndefined();
    expect(encodeFinanceAnswer(ask("number"), { value: amount }), amount).toBeUndefined();
  }
});

describe("what a Finance question shows", () => {
  const field = (
    name: string,
    type: FinanceQuestion["expectedAnswer"][number]["type"] = "string",
  ) => ({ name, type, nullable: false, required: true }) as const;
  const context = {
    kind: "credit",
    description: "Transfer from Sam",
    currencyCode: "USD",
    availableCents: 5_000,
    claims: [{ id: "claim", description: "Dinner", remainingCents: 2_500 }],
  } as unknown as NonNullable<FinanceQuestion["reimbursement"]>;
  const reimbursement = (change: object = {}): FinanceQuestion => ({
    ...question,
    actionKind: "reimbursement",
    expectedAnswer: [field("answer", "object")],
    reimbursement: { ...context, ...change } as typeof context,
  });

  it("names each answer in plain words", () => {
    expect(financeAnswerLabel(field("payAccountId"))).toBe("Pay account");
    expect(financeAnswerLabel(field("accountId"))).toBe("Account");
    expect(financeAnswerLabel(field("nextPayDate"))).toBe("Next Pay Date");
    expect(financeAnswerLabel(field("merchantId"))).toBe("Merchant ID");
    const asked = reimbursement();
    expect(
      ["claim", "decision", "amount", "rationale", "payer"].map((name) =>
        financeAnswerLabel(field(name), asked),
      ),
    ).toEqual([
      "Amount for Dinner · USD 25.00 outstanding",
      "Reimbursement",
      "Amount owed (USD)",
      "Reason",
      "Payer",
    ]);
    expect(financeReimbursementDescription(asked)).toBe(
      "Transfer from Sam · USD 50.00 left to match",
    );
    expect(financeReimbursementDescription(reimbursement({ kind: "expense" }))).toBe(
      "Transfer from Sam · USD 50.00",
    );
    expect(financeReimbursementDescription(question)).toBeNull();
  });

  it("offers choices only where a question has them", () => {
    expect(financeAnswerOptions(question, field("keep", "boolean"))).toEqual([
      { label: "Yes", value: "true" },
      { label: "No", value: "false" },
    ]);
    expect(financeAnswerOptions(question, field("amount", "number"))).toBeUndefined();
    expect(financeAnswerOptions(question, field("note"))).toBeUndefined();
    const choices = [{ value: "a_b", label: "First" }];
    expect(
      financeAnswerOptions({ ...question, choices }, { ...field("pick"), choices: ["a_b", "c_d"] }),
    ).toEqual([
      { value: "a_b", label: "First" },
      { value: "c_d", label: "c d" },
    ]);
    expect(
      financeAnswerOptions(
        { ...question, choices, expectedAnswer: [field("pick")] },
        field("pick"),
      ),
    ).toEqual(choices);
  });

  it("shows only the fields of the branch that was chosen", () => {
    const names = (asked: FinanceQuestion, decision?: string) =>
      financeAnswerFields(asked, decision ? { decision } : {}).map((item) => item.name);
    const expense = reimbursement({ kind: "expense" });
    expect(names(expense)).toEqual(["decision"]);
    expect(names(expense, "entirely_personal")).toEqual(["decision", "rationale"]);
    expect(names(expense, "reimbursable")).toEqual([
      "decision",
      "amount",
      "payer",
      "dueDate",
      "rationale",
    ]);
    expect(names(reimbursement(), "match")).toEqual(["decision", "claim"]);
    expect(financeAnswerFields(reimbursement({ claims: [] }), {})[0]?.choices).toEqual([
      "not_reimbursement",
    ]);
    const { reimbursement: _, ...unread } = reimbursement();
    expect(financeAnswerFields(unread, {})).toEqual([]);
    expect(encodeFinanceAnswer(unread, { decision: "match" })).toBeUndefined();
    expect(financeAnswerFields(ask("number"), {})).toHaveLength(1);
  });
});
