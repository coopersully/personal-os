import { describe, expect, it } from "vitest";
import { isCreditCardPaymentMovement } from "./card-payment.js";
import { normalizedMerchant, titleCaseMerchant } from "./merchant-identity.js";
import {
  budgetImpact,
  budgetPaceDates,
  categorization,
  categoryGroup,
  categorySlug,
  dateAfter,
  daysInCalendarMonth,
  decodeCandidateItemCursor,
  decodeTransactionCursor,
  encodeCandidateItemCursor,
  encodeTransactionCursor,
  financeCandidateRevision,
  financeCsvImportErrorMessage,
  formatCurrency,
  isCardPayment,
  isProviderTransfer,
  isRefundOrReversal,
  isSoFiVaultTransfer,
  legacyCategorySlug,
  nextMonth,
  normalizeCandidateDraft,
  providerConfidence,
  providerNeedsReview,
} from "./service/support.js";

describe("Finance service deterministic helpers", () => {
  it("creates collision-safe legacy category slugs", () => {
    expect(legacyCategorySlug("user", "  CVS / Pharmacy  ")).toMatch(/^cvs-pharmacy-[a-f0-9]{12}$/);
    expect(legacyCategorySlug("user", "!!!")).toMatch(/^legacy-category-[a-f0-9]{12}$/);
    expect(legacyCategorySlug("user", "CVS", 1)).not.toBe(legacyCategorySlug("user", "CVS"));
    expect(legacyCategorySlug("other-user", "CVS")).not.toBe(legacyCategorySlug("user", "CVS"));
  });

  it("normalizes category and merchant display helpers", () => {
    expect(categoryGroup("Income")).toBe("Financial");
    expect(categoryGroup("Housing")).toBe("Essential");
    expect(categoryGroup("Dining")).toBe("Spending");
    expect(categorySlug("Bills & Utilities")).toBe("bills-and-utilities");
    expect(titleCaseMerchant("ACME LLC USA")).toBe("Acme LLC USA");
    expect(normalizedMerchant("ACME*1234 #10")).toBe("acme");
    expect(formatCurrency(12345)).toBe("$123.45");
    expect(categorySlug("  Already---clean  ")).toBe("already-clean");
    expect(categoryGroup("Entertainment")).toBe("Spending");
  });

  it("round-trips candidate cursors and rejects malformed positions", () => {
    expect(decodeCandidateItemCursor(encodeCandidateItemCursor(0))).toBe(0);
    expect(decodeCandidateItemCursor(encodeCandidateItemCursor(42))).toBe(42);
    for (const cursor of [
      "",
      "not-base64",
      Buffer.from("{}").toString("base64url"),
      Buffer.from('{"ordinal":-1}').toString("base64url"),
      Buffer.from('{"ordinal":1.5}').toString("base64url"),
    ]) {
      expect(() => decodeCandidateItemCursor(cursor)).toThrow(
        "maintenance candidate cursor is invalid",
      );
    }
  });

  it("changes a candidate revision when any public draft identity changes", () => {
    const baseline: Array<{
      actionKind: string;
      disposition: string;
      expectedRevision: string | null;
      fingerprint: string;
    }> = [
      {
        actionKind: "categorization",
        disposition: "prepared",
        expectedRevision: null,
        fingerprint: "a",
      },
      { actionKind: "question", disposition: "question", expectedRevision: "v1", fingerprint: "b" },
    ];
    const [first, second] = baseline;
    if (!first || !second) throw new Error("Expected candidate revision fixture entries.");
    expect(financeCandidateRevision(baseline)).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(financeCandidateRevision([...baseline].reverse())).not.toBe(
      financeCandidateRevision(baseline),
    );
    expect(financeCandidateRevision([{ ...first, fingerprint: "changed" }, second])).not.toBe(
      financeCandidateRevision(baseline),
    );
    expect(financeCandidateRevision([{ ...first, expectedRevision: "v2" }, second])).not.toBe(
      financeCandidateRevision(baseline),
    );
  });

  it("normalizes prepared candidate identity while leaving questions unchanged", () => {
    const base = {
      assumptions: [],
      evidence: { confidence: 0.9, rationale: "Known merchant history." },
      expectedRevision: null,
      fingerprint: `sha256:${"a".repeat(64)}`,
      safeChanges: [],
      sourceRefs: [],
    };
    const prepared = normalizeCandidateDraft({
      ...base,
      actionKind: "categorization",
      disposition: "prepared",
      privatePayload: {
        actionKind: "categorization",
        input: {
          decisions: [
            {
              categoryId: "11111111-1111-4111-8111-111111111111",
              confidence: 0.9,
              expectedTransactionUpdatedAt: "2026-08-20T12:00:00.000Z",
              learnMerchant: "never",
              rationale: "Known merchant history.",
              transactionId: "22222222-2222-4222-8222-222222222222",
            },
          ],
        },
      },
    });
    expect(prepared.fingerprint).not.toBe(base.fingerprint);

    const question = {
      ...base,
      actionKind: "question" as const,
      disposition: "question" as const,
      privatePayload: {
        asOf: "2026-08-20T12:00:00.000Z",
        choices: [],
        expectedAnswer: [],
        prompt: "What does this transaction represent?",
        transactionId: "22222222-2222-4222-8222-222222222222",
        underlyingAction: "categorization" as const,
        why: "The merchant evidence is ambiguous.",
      },
    };
    expect(normalizeCandidateDraft(question)).toEqual(question);
  });

  it("keeps CSV import failures useful without assuming thrown values are Error objects", () => {
    expect(financeCsvImportErrorMessage(new Error("Invalid header."))).toBe("Invalid header.");
    expect(financeCsvImportErrorMessage("invalid header")).toBe("The CSV could not be imported.");
  });

  it("handles paced calendar ranges and provider categorization signals", () => {
    expect(nextMonth("2026-12")).toBe("2027-01");
    expect(nextMonth("2026-01")).toBe("2026-02");
    expect(nextMonth("2026")).toBe("2026-01");
    expect(nextMonth("")).toBe("1900-01");
    expect(dateAfter("2026-08-19", 1.6)).toBe("2026-08-21");
    expect(daysInCalendarMonth("2028-02")).toBe(29);
    expect(daysInCalendarMonth("2026-02")).toBe(28);
    expect(daysInCalendarMonth("2026")).toBe(31);
    expect(daysInCalendarMonth("")).toBe(31);
    expect(budgetPaceDates("week", "2026-08-19")).toHaveLength(7);
    // 2026-08-19 is a Wednesday; a week starts on the person's check-in day.
    expect(budgetPaceDates("week", "2026-08-19")[0]).toBe("2026-08-16");
    expect(budgetPaceDates("week", "2026-08-19", 1)[0]).toBe("2026-08-17");
    expect(budgetPaceDates("week", "2026-08-19", 3)).toEqual([
      "2026-08-19",
      "2026-08-20",
      "2026-08-21",
      "2026-08-22",
      "2026-08-23",
      "2026-08-24",
      "2026-08-25",
    ]);
    expect(budgetPaceDates("week", "2026-08-19", 4)[0]).toBe("2026-08-13");
    expect(budgetPaceDates("month", "2026-02-11")).toHaveLength(28);
    expect(budgetPaceDates("year", "2026-08-19")).toHaveLength(365);
    expect(categorization("Trader Joe's")).toEqual({
      category: "Groceries",
      confidence: 9_000,
      needsReview: false,
    });
    expect(categorization("LEE TACHMAN RENT", "Custom")).toEqual({
      category: "Custom",
      confidence: 10_000,
      needsReview: false,
    });
    expect(categorization("Unknown", "Custom")).toEqual({
      category: "Custom",
      confidence: 10_000,
      needsReview: false,
    });
    expect(categorization("Unknown")).toEqual({
      category: null,
      confidence: null,
      needsReview: true,
    });
    expect(categorization("LEE TACHMAN").category).toBeNull();
    expect(normalizedMerchant("お店")).not.toEqual(normalizedMerchant("ほか"));
    expect(normalizedMerchant("12345")).toBe("12345");
    expect(normalizedMerchant("***")).toBe("");
    expect(isSoFiVaultTransfer("SOFI transfer to vault")).toBe(true);
    expect(isSoFiVaultTransfer("SOFI purchase")).toBe(false);
    expect(isSoFiVaultTransfer("FROM VAULT")).toBe(true);
    expect(isProviderTransfer("TRANSFER_IN")).toBe(true);
    expect(isProviderTransfer("TRANSFER_OUT")).toBe(true);
    expect(isProviderTransfer(null)).toBe(false);
    expect(isCardPayment("CARD PAYMENT")).toBe(true);
    expect(isCardPayment("Groceries")).toBe(false);
    expect(providerConfidence("VERY_HIGH")).toBe(0.985);
    expect(providerConfidence("HIGH")).toBe(0.9);
    expect(providerConfidence("MEDIUM")).toBe(0.75);
    expect(providerConfidence("LOW")).toBe(0.5);
    expect(providerConfidence("UNKNOWN")).toBeNull();
    expect(providerNeedsReview("VERY_HIGH")).toBe(false);
    expect(providerNeedsReview("HIGH")).toBe(false);
    expect(providerNeedsReview("MEDIUM")).toBe(true);
    expect(providerNeedsReview("LOW")).toBe(true);
    expect(providerNeedsReview("UNKNOWN")).toBe(true);
    expect(providerNeedsReview(undefined as never)).toBe(true);
  });

  it("round-trips and rejects transaction cursors", () => {
    const row = {
      amount: 1234,
      id: "transaction",
      merchant: "Cafe",
      transactionDate: "2026-08-19",
    } as never;
    for (const [sortBy, direction] of [
      ["amount", "asc"],
      ["merchant", "desc"],
      ["date", "asc"],
    ] as const) {
      expect(decodeTransactionCursor(encodeTransactionCursor(row, sortBy, direction))).toEqual(
        expect.objectContaining({ direction, id: "transaction", sortBy }),
      );
    }
    for (const cursor of [
      "",
      Buffer.from("{}").toString("base64url"),
      Buffer.from('{"sortBy":"date","direction":"ascending","id":"x","value":1}').toString(
        "base64url",
      ),
      Buffer.from('{"sortBy":"date","direction":"asc","id":1,"value":1}').toString("base64url"),
      Buffer.from('{"sortBy":"date","direction":"asc","id":"x","value":null}').toString(
        "base64url",
      ),
    ]) {
      expect(() => decodeTransactionCursor(cursor)).toThrow("transaction cursor is invalid");
    }
  });

  it("classifies pending, expense, transfer, and refund budget effects", () => {
    const row = (direction: "expense" | "income", category: string | null, pending = false) =>
      ({ amount: 2500, category, direction, pending }) as never;
    expect(isRefundOrReversal(row("income", "Dining"))).toBe(true);
    expect(isRefundOrReversal(row("income", "INCOME"))).toBe(false);
    expect(isRefundOrReversal(row("income", "Income"))).toBe(false);
    expect(isRefundOrReversal(row("income", null))).toBe(true);
    expect(isRefundOrReversal(row("income", "OTHER"))).toBe(false);
    expect(isRefundOrReversal(row("income", "Transfers"))).toBe(false);
    expect(isRefundOrReversal(row("expense", "Dining"))).toBe(false);
    expect(budgetImpact(row("expense", "Dining", true))).toBe(0);
    expect(budgetImpact(row("expense", "Dining", true), true)).toBe(2500);
    expect(budgetImpact(row("income", "Dining"))).toBe(-2500);
    expect(budgetImpact(row("income", "INCOME"))).toBe(0);
    expect(budgetImpact(row("income", "Income"))).toBe(0);
    expect(budgetImpact(row("income", "Transfers"))).toBe(0);
    expect(budgetImpact(row("expense", "Dining"))).toBe(2500);
  });

  it("excludes a linked card's payment legs unless a decision names a real purchase", () => {
    const cardPayment = "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT";
    const row = (
      direction: "expense" | "income",
      providerCategoryDetailed: string | null,
      categorySource: string | null = "provider",
      category = "LOAN_PAYMENTS",
    ) =>
      ({
        amount: 302_060,
        category,
        categorySource,
        direction,
        pending: false,
        providerCategoryDetailed,
      }) as never;
    expect(budgetImpact(row("expense", cardPayment), false, true)).toBe(0);
    expect(budgetImpact(row("income", cardPayment), false, true)).toBe(0);
    // Without a linked card the purchases are unseen, so the payment still counts.
    expect(budgetImpact(row("expense", cardPayment))).toBe(302_060);
    expect(budgetImpact(row("expense", cardPayment), false, false)).toBe(302_060);
    expect(budgetImpact(row("expense", "LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT"), false, true)).toBe(
      302_060,
    );
    expect(budgetImpact(row("expense", null), false, true)).toBe(302_060);
    for (const source of ["user", "agent", "rule"]) {
      // A decision that names a purchase overrides the provider label.
      expect(budgetImpact(row("expense", cardPayment, source, "Therapy"), false, true)).toBe(
        302_060,
      );
      // Confirming the payment or calling it a transfer keeps it out of spending.
      expect(budgetImpact(row("expense", cardPayment, source), false, true)).toBe(0);
      expect(budgetImpact(row("expense", cardPayment, source, "Transfers"), false, true)).toBe(0);
    }
    // Clearing the category names no purchase, so the payment stays excluded.
    expect(
      isCreditCardPaymentMovement(
        { category: null, categorySource: "user", providerCategoryDetailed: cardPayment },
        true,
      ),
    ).toBe(true);
    expect(isCreditCardPaymentMovement(row("expense", cardPayment), true)).toBe(true);
    expect(isCreditCardPaymentMovement(row("expense", cardPayment), false)).toBe(false);
  });
});

it.each([
  ["Uber Eats", "Dining"],
  ["UBER *EATS", "Dining"],
  ["UberEats", "Dining"],
  ["Uber Trip", "Auto & Transport"],
  ["Rent", "Housing"],
  ["Apartment rent payment", "Housing"],
  // A word that only contains "rent" is not housing.
  ["Brentwood Hardware", null],
  ["Current Records", null],
])("files %s under %s without a learned rule", (merchant, category) => {
  expect(categorization(merchant).category).toBe(category);
});
