import { createAccessTokenInputSchema } from "./auth.js";
import {
  classifyInboundText,
  financeTextReplyStatusSchema,
  formatMailConversation,
  nextAgentCheckLabel,
  normalizeReplyCommand,
  normalizeTextingPhoneNumber,
  parseTextReply,
  sendTextMessageInputSchema,
  splitDecisionReply,
  startTextingVerificationInputSchema,
  textConversationQuerySchema,
  textingConsentVersion,
} from "./texting.js";

describe("inbound SMS routing", () => {
  const free = {
    id: "question",
    itemNumber: 1,
    answerMode: "free_text",
    answerVocabulary: null,
  } as const;
  const choice = { ...free, answerMode: "choices", answerVocabulary: ["yes", "no"] } as const;
  it("separates new requests from answers without relying on enrollment", () => {
    for (const body of [
      "Schedule lunch tomorrow",
      "Move my errand and check the bill",
      "Finance: a new note",
    ])
      expect(classifyInboundText(body, [free])).toEqual({ state: "request" });
    expect(classifyInboundText("Yes, do that", [])).toEqual({ state: "request" });
    expect(classifyInboundText("1: Sam", [free])).toEqual({
      state: "matched",
      choices: [{ bindingId: free.id, answer: "Sam" }],
    });
    expect(classifyInboundText("yes", [choice])).toMatchObject({ state: "matched" });
  });
  it("keeps ambiguous or malformed replies away from both execution paths", () => {
    const batch = [choice, { ...choice, id: "other", itemNumber: 2 }];
    for (const body of ["yes", "1 yes, 1 no", "3 yes", "approve", "1. approve", "1) yes", "1, 2"])
      expect(classifyInboundText(body, batch)).toMatchObject({ state: "unavailable" });
    for (const body of [
      "1:15 lunch",
      "approve",
      "yes schedule lunch",
      "Yes, schedule lunch tomorrow",
    ])
      expect(classifyInboundText(body, [free])).toMatchObject({ state: "unavailable" });
    expect(classifyInboundText("1: yes", [])).toMatchObject({ state: "unavailable" });
    expect(classifyInboundText("2 no", batch)).toEqual({
      state: "matched",
      choices: [{ bindingId: "other", answer: "no" }],
    });
  });
});

it("keeps exact Finance SMS reply status finite and free of private evidence", () => {
  const safe = {
    inboundMessageId: "11111111-1111-4111-8111-111111111111",
    state: "attached",
    reasonCode: null,
    children: [{ itemNumber: 1, state: "accepted", reasonCode: null, terminal: true }],
    reviewHref: "/settings?section=reviews",
  };
  expect(financeTextReplyStatusSchema.parse(safe)).toEqual(safe);
  expect(
    financeTextReplyStatusSchema.parse({
      ...safe,
      children: [
        { itemNumber: 1, state: "blocked", reasonCode: "answer_not_applied", terminal: true },
      ],
    }).children[0]?.reasonCode,
  ).toBe("answer_not_applied");
  expect(() =>
    financeTextReplyStatusSchema.parse({
      ...safe,
      children: [{ itemNumber: 1, state: "blocked", reasonCode: "stale_revision", terminal: true }],
    }),
  ).toThrow();
  for (const secret of [
    "canonicalAnswer",
    "operationId",
    "bindingId",
    "providerMessageSid",
    "phoneNumber",
    "sourceHash",
    "rawOutcome",
  ]) {
    expect(() => financeTextReplyStatusSchema.parse({ ...safe, [secret]: "private" })).toThrow();
    expect(() =>
      financeTextReplyStatusSchema.parse({
        ...safe,
        children: [{ ...safe.children[0], [secret]: "private" }],
      }),
    ).toThrow();
  }
  expect(() =>
    financeTextReplyStatusSchema.parse({ ...safe, children: Array(4).fill(safe.children[0]) }),
  ).toThrow();
  expect(() =>
    financeTextReplyStatusSchema.parse({
      ...safe,
      children: [{ ...safe.children[0], itemNumber: 4 }],
    }),
  ).toThrow();
  expect(() =>
    financeTextReplyStatusSchema.parse({
      ...safe,
      children: [{ ...safe.children[0], terminal: false }],
    }),
  ).toThrow();
  expect(() =>
    financeTextReplyStatusSchema.parse({ ...safe, reviewHref: "/finances/review?id=private" }),
  ).toThrow();
});

it.each([undefined, "2026-09-12"])(
  "rejects enrollment with missing or stale consent version %s",
  (consentVersion) => {
    expect(
      startTextingVerificationInputSchema.safeParse({
        consentAccepted: true,
        consentVersion,
        country: "US",
        phoneNumber: "+12125550123",
      }).success,
    ).toBe(false);
  },
);

it("retains the consent version acknowledged by the enrollment screen", () => {
  expect(
    startTextingVerificationInputSchema.parse({
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550123",
    }).consentVersion,
  ).toBe(textingConsentVersion);
});

describe("texting contracts", () => {
  it("normalizes US and Canadian NANP numbers", () => {
    expect(normalizeTextingPhoneNumber({ country: "US", phoneNumber: "(212) 555-0123" })).toEqual({
      country: "US",
      e164: "+12125550123",
      lastFour: "0123",
    });
    expect(normalizeTextingPhoneNumber({ country: "CA", phoneNumber: "+1 416 555 0123" })).toEqual({
      country: "CA",
      e164: "+14165550123",
      lastFour: "0123",
    });
    expect(() =>
      normalizeTextingPhoneNumber({ country: "US", phoneNumber: "+44 20 7183 8750" }),
    ).toThrow("US or Canadian");
  });

  it("requires read scope with texting write scope", () => {
    expect(() =>
      createAccessTokenInputSchema.parse({ name: "SMS agent", scopes: ["texting:write"] }),
    ).toThrow("texting:read");
  });

  it("bounds conversation and send inputs", () => {
    expect(textConversationQuerySchema.parse({})).toEqual({ limit: 100 });
    expect(textConversationQuerySchema.parse({ aroundCursor: "anchor", limit: 50 })).toEqual({
      aroundCursor: "anchor",
      limit: 50,
    });
    expect(() =>
      textConversationQuerySchema.parse({ aroundCursor: "anchor", afterCursor: "a" }),
    ).toThrow();
    expect(() =>
      textConversationQuerySchema.parse({ aroundCursor: "anchor", beforeCursor: "b" }),
    ).toThrow();
    expect(() =>
      textConversationQuerySchema.parse({ aroundCursor: "anchor", limit: 101 }),
    ).toThrow();
    expect(() =>
      textConversationQuerySchema.parse({ afterCursor: "a", beforeCursor: "b" }),
    ).toThrow();
    expect(
      sendTextMessageInputSchema.parse({ body: "Done.", conversationReceipt: "receipt" }),
    ).toMatchObject({ body: "Done.", contentKind: "concise" });
    expect(() =>
      sendTextMessageInputSchema.parse({
        body: "Done.",
        conversationReceipt: "receipt",
        seriesTotal: 4,
      }),
    ).toThrow();
  });

  it("parses exact free-text answers without changing internal whitespace or punctuation", () => {
    const free = {
      id: "a",
      itemNumber: 1,
      answerMode: "free_text" as const,
      answerVocabulary: null,
    };
    expect(parseTextReply("  Dinner with Sam; reimbursable,\n50%  ", [free])).toEqual({
      state: "matched",
      choices: [{ bindingId: "a", answer: "Dinner with Sam; reimbursable,\n50%" }],
    });
    expect(parseTextReply("1:15 lunch", [free])).toEqual({
      state: "matched",
      choices: [{ bindingId: "a", answer: "1:15 lunch" }],
    });
    expect(parseTextReply("1:1 with Sam", [free])).toEqual({
      state: "matched",
      choices: [{ bindingId: "a", answer: "1:1 with Sam" }],
    });
    expect(
      parseTextReply("1: Dinner, team\n---\n2: Taxi; client", [
        free,
        { ...free, id: "b", itemNumber: 2 },
      ]),
    ).toEqual({
      state: "matched",
      choices: [
        { bindingId: "a", answer: "Dinner, team" },
        { bindingId: "b", answer: "Taxi; client" },
      ],
    });
    expect(
      parseTextReply("1: Dinner\n---\n1: Taxi", [free, { ...free, id: "b", itemNumber: 2 }]),
    ).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
    expect(parseTextReply("Dinner", [free, { ...free, id: "b", itemNumber: 2 }])).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
    expect(
      parseTextReply("1: Dinner\n---\nother text", [free, { ...free, id: "b", itemNumber: 2 }]),
    ).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
    expect(
      parseTextReply("1: Dinner; 2: Taxi", [free, { ...free, id: "b", itemNumber: 2 }]),
    ).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
    expect(
      parseTextReply("1:15 lunch\n---\n2: Taxi", [free, { ...free, id: "b", itemNumber: 2 }]),
    ).toEqual({ state: "unavailable", reason: "ambiguous" });
    expect(parseTextReply("  ", [free])).toEqual({ state: "unavailable", reason: "unsupported" });
    expect(parseTextReply("x".repeat(10_001), [free])).toEqual({
      state: "unavailable",
      reason: "unsupported",
    });
  });

  it("requires explicit distinct numbers and vocabulary for multiple choices", () => {
    const choices = [
      { id: "a", itemNumber: 1, answerMode: "choices" as const, answerVocabulary: ["yes", "no"] },
      { id: "b", itemNumber: 2, answerMode: "choices" as const, answerVocabulary: ["yes", "no"] },
    ];
    expect(parseTextReply("1 yes, 2 no", choices)).toEqual({
      state: "matched",
      choices: [
        { bindingId: "a", answer: "yes" },
        { bindingId: "b", answer: "no" },
      ],
    });
    expect(parseTextReply(" 1: yes  ;  2 no ", choices)).toEqual({
      state: "matched",
      choices: [
        { bindingId: "a", answer: "yes" },
        { bindingId: "b", answer: "no" },
      ],
    });
    expect(parseTextReply("yes", choices)).toEqual({ state: "unavailable", reason: "ambiguous" });
    expect(parseTextReply("1 yes, 1 no", choices)).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
    expect(parseTextReply("3 yes", choices)).toEqual({ state: "unavailable", reason: "ambiguous" });
    const remaining = choices[1];
    if (!remaining) throw new Error("Missing second choice fixture");
    expect(parseTextReply("2: yes", [remaining])).toEqual({
      state: "matched",
      choices: [{ bindingId: "b", answer: "yes" }],
    });
    expect(parseTextReply("1: yes", [remaining])).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
  });

  it("accepts numeric choice answers without treating single free-text times as selectors", () => {
    const free = {
      id: "a",
      itemNumber: 1,
      answerMode: "free_text" as const,
      answerVocabulary: null,
    };
    const numeric = {
      id: "b",
      itemNumber: 2,
      answerMode: "choices" as const,
      answerVocabulary: ["1", "2"],
    };
    expect(parseTextReply("1:1", [{ ...numeric, itemNumber: 1 }])).toEqual({
      state: "matched",
      choices: [{ bindingId: "b", answer: "1" }],
    });
    expect(parseTextReply("2:1", [free, numeric])).toEqual({
      state: "matched",
      choices: [{ bindingId: "b", answer: "1" }],
    });
    expect(parseTextReply("2:1", [numeric])).toEqual({
      state: "matched",
      choices: [{ bindingId: "b", answer: "1" }],
    });
    expect(parseTextReply("1:15 lunch", [free])).toEqual({
      state: "matched",
      choices: [{ bindingId: "a", answer: "1:15 lunch" }],
    });
    expect(parseTextReply("1:15 lunch", [free, numeric])).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
  });

  it("preserves exact single-choice vocabulary when it resembles a selector", () => {
    const choice = {
      id: "a",
      itemNumber: 1,
      answerMode: "choices" as const,
      answerVocabulary: ["1:1"],
    };
    expect(parseTextReply("1:1", [choice])).toEqual({
      state: "matched",
      choices: [{ bindingId: "a", answer: "1:1" }],
    });
    expect(
      parseTextReply("2 pm", [{ ...choice, itemNumber: 2, answerVocabulary: ["2 pm"] }]),
    ).toEqual({
      state: "matched",
      choices: [{ bindingId: "a", answer: "2 pm" }],
    });
    expect(parseTextReply("1 day", [{ ...choice, answerVocabulary: ["1 day"] }])).toEqual({
      state: "matched",
      choices: [{ bindingId: "a", answer: "1 day" }],
    });
    expect(parseTextReply("1:1", [{ ...choice, answerVocabulary: ["1:1", "1"] }])).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
    expect(
      parseTextReply("2 pm", [{ ...choice, itemNumber: 2, answerVocabulary: ["2 pm", "pm"] }]),
    ).toEqual({ state: "unavailable", reason: "ambiguous" });
    expect(parseTextReply("1 day", [{ ...choice, answerVocabulary: ["1 day", "day"] }])).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
  });

  it("rejects an overlong choice reply without stalling on separator-free whitespace", () => {
    const choices = [
      { id: "a", itemNumber: 1, answerMode: "choices" as const, answerVocabulary: ["yes"] },
      { id: "b", itemNumber: 2, answerMode: "choices" as const, answerVocabulary: ["no"] },
    ];
    expect(parseTextReply(`1 yes${" ".repeat(50_000)}x`, choices)).toEqual({
      state: "unavailable",
      reason: "unsupported",
    });
  }, 2_000);

  it("handles long whitespace after a numeric prefix without backtracking", () => {
    const answer = `0 ${"\t".repeat(9_000)}x`;
    expect(
      parseTextReply(answer, [
        { id: "a", itemNumber: 1, answerMode: "choices", answerVocabulary: [answer] },
      ]),
    ).toEqual({ state: "matched", choices: [{ bindingId: "a", answer }] });
    const selected = `1 ${"\t".repeat(9_000)}x`;
    expect(
      parseTextReply(selected, [
        { id: "a", itemNumber: 1, answerMode: "choices", answerVocabulary: [selected, "x"] },
      ]),
    ).toEqual({ state: "unavailable", reason: "ambiguous" });
  }, 2_000);
});

it("separates a linked reply and shows only a future check time", () => {
  expect(splitDecisionReply("Decision: Turn on newsletters? [mail:fixture:1]\n\nYes")).toEqual({
    reference: "Turn on newsletters?",
    body: "Yes",
  });
  expect(splitDecisionReply("Decision: wait")).toEqual({ reference: null, body: "Decision: wait" });
  const at = "2026-11-30T15:00:00Z";
  expect(nextAgentCheckLabel(at, "America/New_York", Date.parse(at) - 1000)).toContain("10:00");
  expect(nextAgentCheckLabel(at, "America/New_York", Date.parse(at))).toBeNull();
  expect(nextAgentCheckLabel(null, "UTC")).toBeNull();
});

it("normalizes terminal punctuation without changing the meaning of a longer reply", () => {
  expect(normalizeReplyCommand("  YES!.  ")).toBe("yes");
  expect(normalizeReplyCommand("Yes! If the time works.")).toBe("yes! if the time works");
  expect(normalizeReplyCommand("Move it?")).toBe("move it?");
  expect(normalizeReplyCommand("...")).toBe("");
});

it("refuses replies it cannot tie to exactly one answer", () => {
  const choice = (itemNumber: number, words: string[] | null = ["Yes", "No"]) => ({
    id: `b${itemNumber}`,
    itemNumber,
    answerMode: "choices" as const,
    answerVocabulary: words,
  });
  expect(parseTextReply("yes", [])).toEqual({ state: "unavailable", reason: "unsupported" });
  expect(parseTextReply("yes", [choice(1, ["yes", "YES"])])).toEqual({
    state: "unavailable",
    reason: "ambiguous",
  });
  expect(parseTextReply("maybe", [choice(1, null)])).toEqual({
    state: "unavailable",
    reason: "unsupported",
  });
  const long = "y".repeat(10_001);
  expect(parseTextReply(long, [choice(1, [long])])).toEqual({
    state: "unavailable",
    reason: "unsupported",
  });
  expect(parseTextReply("1 Yes, 1 No", [choice(1), choice(2)])).toEqual({
    state: "unavailable",
    reason: "ambiguous",
  });
  expect(formatMailConversation({ id: "x", subject: "   " }, "")).toBe(
    "Mail conversation: No subject [mail-thread:x]",
  );
});
