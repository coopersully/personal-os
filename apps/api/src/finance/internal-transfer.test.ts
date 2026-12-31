import { describe, expect, it } from "vitest";
import { internalTransferPairs } from "./internal-transfer.js";

const sent = {
  accountId: "savings",
  amount: 5_000,
  currencyCode: "USD",
  direction: "expense",
  id: "sent",
  merchant: "To Holiday Vault",
  providerCategory: "TRANSFER_OUT",
  transactionDate: "2026-03-02",
};
const received = {
  ...sent,
  accountId: "vault",
  direction: "income",
  id: "received",
  merchant: "From Savings • 0000",
  providerCategory: "TRANSFER_IN",
  transactionDate: "2026-03-03",
};
const oneBank = () => "bank";

describe("moves between a person's own accounts", () => {
  it("pairs the two sides of one move", () => {
    expect(internalTransferPairs([sent, received], oneBank)).toEqual([
      { sent: "sent", received: "received" },
    ]);
    const roundUp = { merchant: "Roundup *CORNER COFFEE" };
    expect(
      internalTransferPairs(
        [
          { ...sent, ...roundUp },
          { ...received, ...roundUp },
        ],
        oneBank,
      ),
    ).toHaveLength(1);
  });
  it.each([
    ["another person", { merchant: "Payment from Sam" }],
    ["another amount", { amount: 5_001 }],
    ["another week", { transactionDate: "2026-03-09" }],
    ["the same account", { accountId: "savings" }],
    ["a pending side", { pending: true }],
    ["a purchase", { providerCategory: "GENERAL_MERCHANDISE" }],
  ])("leaves %s alone", (_, change) => {
    expect(internalTransferPairs([sent, { ...received, ...change }], oneBank)).toEqual([]);
  });
  it("leaves accounts at different banks and look-alikes alone", () => {
    expect(internalTransferPairs([sent, received], (id) => id)).toEqual([]);
    expect(internalTransferPairs([sent, received], () => null)).toEqual([]);
    expect(internalTransferPairs([sent, received, { ...received, id: "again" }], oneBank)).toEqual(
      [],
    );
    expect(internalTransferPairs([sent, received, { ...sent, id: "again" }], oneBank)).toEqual([]);
  });
});
