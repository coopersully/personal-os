import { describe, expect, it } from "vitest";
import { misfiledPersonPayments, oneQuestionPerPerson, paymentApp } from "./person-payment.js";

const sent = {
  accountId: "checking",
  amount: 4_000,
  direction: "transfer",
  id: "sent",
  merchant: "Venmo",
  providerDirection: "expense",
  reconciliationStatus: "candidate",
  transactionDate: "2026-03-02",
};
const bank = [
  { id: "checking", institution: "Harbor Bank", name: "Checking" },
  { confirmedRole: "credit_card", id: "card", institution: "Harbor Bank", name: "Card" },
];
const find = (rows: Array<typeof sent>, accounts = bank, today = "2026-04-01") =>
  misfiledPersonPayments(rows, accounts, today).map((row) => row.id);

describe("payments to people", () => {
  it("knows a payment app by its name", () => {
    expect(["Venmo", "Zelle to Riley", "Cash App", "CASHAPP*RILEY"].map(paymentApp)).toEqual([
      "venmo",
      "zelle",
      "cashapp",
      "cashapp",
    ]);
    expect(paymentApp("Harbor Corner")).toBeNull();
  });
  it("finds app payments stored as transfers with no other side", () => {
    expect(find([sent, { ...sent, id: "got", amount: 900, providerDirection: "income" }])).toEqual([
      "sent",
      "got",
    ]);
  });
  it.each([
    ["it already counts", [{ ...sent, direction: "expense" }]],
    ["it is not a payment app", [{ ...sent, merchant: "Harbor Corner" }]],
    ["it was matched", [{ ...sent, reconciliationStatus: "matched" }]],
    ["the bank gave no direction", [{ ...sent, providerDirection: "" }]],
    ["the person decided", [{ ...sent, categoryDecidedAt: new Date() }]],
    ["it is too recent", [{ ...sent, transactionDate: "2026-03-30" }]],
    [
      "another account shows the other side",
      [
        sent,
        {
          ...sent,
          accountId: "savings",
          direction: "income",
          id: "other",
          merchant: "Deposit",
          providerDirection: "income",
          transactionDate: "2026-03-05",
        },
      ],
    ],
  ])("leaves a payment alone when %s", (_, rows) => {
    expect(find(rows as Array<typeof sent>)).toEqual([]);
  });
  it.each(["not_applicable", "matched", "confirmed"])(
    "is not hidden by a same-size row that is already %s",
    (reconciliationStatus) => {
      const purchase = {
        ...sent,
        accountId: "card",
        direction: "expense",
        id: "purchase",
        merchant: "Harbor Corner",
        reconciliationStatus,
      };
      expect(find([{ ...sent, id: "got", providerDirection: "income" }, purchase])).toEqual([
        "got",
      ]);
    },
  );
  it("counts check deposits and credit card charges, but no payment to a card", () => {
    const check = { ...sent, merchant: "Mobile Check Deposit", providerDirection: "income" };
    const charge = { ...sent, accountId: "card", id: "charge", merchant: "Harbor Corner" };
    const paid = { ...charge, amount: 700, id: "paid", providerDirection: "income" };
    expect(find([{ ...check, amount: 900, id: "check" }, charge, paid])).toEqual([
      "check",
      "charge",
    ]);
  });
  it("leaves an app alone when the person connected it as an account", () => {
    expect(find([sent], [...bank, { id: "app", institution: "Venmo", name: "Balance" }])).toEqual(
      [],
    );
  });
  it("asks nothing more about an app while one of its payments is being asked about", () => {
    const rows = ["Venmo", "Harbor Corner"];
    expect(oneQuestionPerPerson(rows, (row) => row, ["VENMO", "Harbor Corner"])).toEqual([
      "Harbor Corner",
    ]);
  });
});
