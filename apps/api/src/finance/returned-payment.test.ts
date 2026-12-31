import { describe, expect, it } from "vitest";
import { returnedPaymentPairs } from "./returned-payment.js";

const payment = {
  accountId: "checking",
  amount: 50_000,
  currencyCode: "USD",
  direction: "transfer",
  id: "payment",
  merchant: "Harbor Corner",
  providerCategory: "TRANSFER_OUT",
  providerDirection: "expense",
  transactionDate: "2026-03-02",
};
const returned = {
  ...payment,
  id: "returned",
  merchant: "Returned Outgoing Wire",
  providerCategory: "TRANSFER_IN",
  providerDirection: "income",
  transactionDate: "2026-03-05",
};

describe("returned payments", () => {
  it("pairs a returned wire with the one payment it brought back", () => {
    expect(returnedPaymentPairs([payment, returned])).toEqual([
      { payment: "payment", returned: "returned" },
    ]);
    expect(
      returnedPaymentPairs([
        { ...payment, direction: "expense", providerDirection: null },
        { ...returned, merchant: "Bank", rawMerchant: "ACH RETURN" },
      ]),
    ).toHaveLength(1);
  });
  it("pairs look-alike payments in order when the bank returned every one", () => {
    const again = { ...payment, id: "payment-2" };
    const back = { ...returned, id: "returned-2", merchant: "Bill payment reversal" };
    expect(returnedPaymentPairs([again, back, payment, returned])).toEqual([
      { payment: "payment", returned: "returned" },
      { payment: "payment-2", returned: "returned-2" },
    ]);
  });
  it("finds a rent payment the bank took two weeks to return", () => {
    expect(
      returnedPaymentPairs([
        { ...payment, providerCategory: "RENT_AND_UTILITIES" },
        { ...returned, merchant: "Bill payment reversal", transactionDate: "2026-03-17" },
      ]),
    ).toHaveLength(1);
  });
  it.each([
    ["the credit does not say it is a return", [payment, { ...returned, merchant: "Wire in" }]],
    ["another account sent it", [{ ...payment, accountId: "savings" }, returned]],
    ["the amount differs", [{ ...payment, amount: 49_000 }, returned]],
    ["the currency differs", [{ ...payment, currencyCode: "EUR" }, returned]],
    ["the payment came later", [{ ...payment, transactionDate: "2026-03-06" }, returned]],
    ["the payment is too old", [{ ...payment, transactionDate: "2026-02-01" }, returned]],
    ["the payment was a purchase", [{ ...payment, providerCategory: "TRAVEL" }, returned]],
    ["the credit is pending", [payment, { ...returned, pending: true }]],
    ["two payments fit", [payment, { ...payment, id: "other" }, returned]],
    ["two returns fit", [payment, returned, { ...returned, id: "other" }]],
  ])("leaves the question open when %s", (_, rows) => {
    expect(returnedPaymentPairs(rows)).toEqual([]);
  });
});
