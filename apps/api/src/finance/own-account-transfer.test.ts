import { expect, it } from "vitest";
import {
  isMoneyPutAway,
  ownTransferDestination,
  transferDestinationMask,
} from "./own-account-transfer.js";
import { recognizeFinanceActivity } from "./recognition.js";

const savings = {
  id: "savings",
  currencyCode: "USD",
  includeInPlanning: true,
  kind: "cash" as const,
  ownershipShareBps: 10_000,
  ownershipType: "individual" as const,
  providerAccountMask: "7730",
  providerItemRecordId: "bank",
};
const brokerage = {
  ...savings,
  id: "brokerage",
  kind: "investment" as const,
  providerAccountMask: "4821",
};
const move = {
  category: "Transfers",
  categorySource: "provider",
  merchant: "Withdrawal to Brokerage - 4821",
  providerCategory: "TRANSFER_OUT",
};
const find = (
  row: Partial<Record<keyof typeof move, string | null>> = {},
  accounts: object[] = [savings, brokerage],
) => ownTransferDestination({ ...move, ...row }, savings, accounts as (typeof savings)[]);

it("reads the account a bank names as the destination", () => {
  expect(transferDestinationMask(move)).toBe("4821");
  expect(transferDestinationMask({ ...move, merchant: "To Savings • 7730" })).toBe("7730");
  for (const merchant of [
    "Example Bank",
    "Withdrawal from Brokerage - 4821",
    "To Store 4821",
    null,
  ])
    expect(transferDestinationMask({ ...move, merchant })).toBeNull();
  expect(find()?.id).toBe("brokerage");
});

it("keeps counting a payment the evidence does not tie to an own account", () => {
  expect(find({ providerCategory: "GENERAL_SERVICES" })).toBeNull();
  // The person said it was a purchase.
  expect(find({ category: "Gifts", categorySource: "user" })).toBeNull();
  expect(find({ merchant: "Transfer to J Smith - 9999" })).toBeNull();
  for (const change of [
    { providerItemRecordId: "another-bank" },
    { includeInPlanning: false },
    { kind: "debt" },
    { ownershipType: "unknown" },
    { ownershipShareBps: 5_000 },
  ])
    expect(find({}, [savings, { ...brokerage, ...change }])).toBeNull();
  // Two accounts sharing the digits prove neither.
  expect(find({}, [savings, brokerage, { ...brokerage, id: "other" }])).toBeNull();
  expect(ownTransferDestination(move, undefined, [brokerage])).toBeNull();
});

it("leaves a one-sided move to an own brokerage out of spending and counts it as invested", () => {
  const recognize = (merchant: string, pending = false) =>
    recognizeFinanceActivity({
      accounts: [savings, brokerage],
      allocations: [],
      matches: [],
      relationships: [],
      reimbursements: [],
      userId: "owner",
      transactions: [
        {
          ...move,
          merchant,
          pending,
          accountId: "savings",
          amount: 500_000,
          currencyCode: "USD",
          direction: "expense",
          id: "move",
          pendingTransactionId: null,
          providerDirection: "expense",
          providerTransactionId: "move",
          reconciliationStatus: "candidate",
          transactionDate: "2026-12-06",
          transferGroupId: null,
          userId: "owner",
        },
      ],
    });
  expect(recognize(move.merchant)).toMatchObject({
    postedSpendCents: 0,
    grossPostedExpenseCents: 0,
    investmentContributionsCents: 500_000,
    qualifications: [],
  });
  expect(recognize(move.merchant, true)).toMatchObject({
    pendingExposureCents: 0,
    investmentContributionsCents: 0,
  });
  expect(recognize("Withdrawal to Someone - 4444").postedSpendCents).toBe(500_000);
});

it("counts an automatic investment as money kept, whoever holds it", () => {
  const auto = {
    accountId: "savings",
    amount: 10_000,
    category: "TRANSFER_OUT",
    categorySource: "provider",
    currencyCode: "USD",
    direction: "expense" as const,
    id: "auto",
    merchant: "Automatic investment",
    pending: false,
    pendingTransactionId: null,
    providerCategory: "TRANSFER_OUT",
    providerCategoryDetailed: "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS",
    providerDirection: "expense" as const,
    providerTransactionId: "auto",
    reconciliationStatus: "candidate" as const,
    transactionDate: "2026-12-06",
    transferGroupId: null,
    userId: "owner",
  };
  const recognize = (change: object) =>
    recognizeFinanceActivity({
      accounts: [savings],
      allocations: [],
      matches: [],
      relationships: [],
      reimbursements: [],
      userId: "owner",
      transactions: [{ ...auto, ...change }],
    });
  expect(recognize({})).toMatchObject({
    postedSpendCents: 0,
    investmentContributionsCents: 10_000,
  });
  expect(recognize({ providerCategoryDetailed: "TRANSFER_OUT_SAVINGS" })).toMatchObject({
    postedSpendCents: 0,
    investmentContributionsCents: 0,
  });
  // The person knows better than the bank's label.
  expect(recognize({ category: "Gifts", categorySource: "user" }).postedSpendCents).toBe(10_000);
  expect(
    recognize({ providerCategoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }).postedSpendCents,
  ).toBe(10_000);
  // Filing it under Investments or Savings agrees with the bank, whatever kind of transfer it saw.
  for (const providerCategoryDetailed of [
    auto.providerCategoryDetailed,
    "TRANSFER_OUT_ACCOUNT_TRANSFER",
  ])
    for (const category of ["Investments", "Savings"])
      expect(
        recognize({ providerCategoryDetailed, category, categorySource: "agent" }).postedSpendCents,
      ).toBe(0);
  // A purchase filed there is still a purchase, and a guess decides nothing.
  const filed = { ...auto, providerCategoryDetailed: null, category: "Investments" };
  expect(
    isMoneyPutAway(
      { ...filed, categorySource: "user", providerCategory: "GENERAL_SERVICES" },
      savings,
    ),
  ).toBe(false);
  expect(isMoneyPutAway(filed, savings)).toBe(false);
  expect(isMoneyPutAway(auto, { kind: "debt" })).toBe(false);
});
