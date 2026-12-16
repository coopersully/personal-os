import { describe, expect, it } from "vitest";
import {
  classifyFinanceSpendingAccounts,
  type FinanceSpendingAccountInput,
  financeSpendingAssumptionText,
} from "./spending-accounts.js";

const synced = (
  id: string,
  providerSubtype: string | null,
  connectionId: string | null = "item-bank",
): FinanceSpendingAccountInput => ({
  id,
  name: id,
  kind: "cash",
  provider: "plaid",
  providerSubtype,
  connectionId,
});

describe("classifyFinanceSpendingAccounts", () => {
  it("keeps imported wallet activity separate from live bank balances", () => {
    expect(
      classifyFinanceSpendingAccounts([
        synced("checking", "checking"),
        { ...synced("wallet", null, null), provider: "venmo" },
        { ...synced("export", "checking", null), provider: "paypal", confirmedRole: "checking" },
        { ...synced("savings", "savings", null), provider: "zelle" },
      ]),
    ).toEqual({ spendingIds: ["checking"], reserveIds: [], assumptions: [] });
  });
  it("counts checking and keeps savings-like accounts as reserves", () => {
    expect(
      classifyFinanceSpendingAccounts([
        synced("checking", "checking"),
        synced("savings", "savings"),
        synced("mm", "money market"),
        synced("cd", "cd"),
        synced("hsa", "hsa"),
      ]),
    ).toEqual({
      spendingIds: ["checking"],
      reserveIds: ["cd", "hsa", "mm", "savings"],
      assumptions: [],
    });
  });

  it("treats vaults on a checking connection as reserves", () => {
    expect(
      classifyFinanceSpendingAccounts([
        synced("checking", "checking"),
        synced("vault-a", "cash management"),
        synced("vault-b", "CASH_MANAGEMENT"),
      ]),
    ).toEqual({ spendingIds: ["checking"], reserveIds: ["vault-a", "vault-b"], assumptions: [] });
  });

  it("counts a lone cash management account and names the guess", () => {
    const result = classifyFinanceSpendingAccounts([
      synced("checking", "checking"),
      synced("broker-cash", "cash management", "item-broker"),
      synced("no-link", "cash management", null),
    ]);
    expect(result.spendingIds).toEqual(["broker-cash", "checking", "no-link"]);
    expect(result.assumptions).toEqual([
      { accountId: "broker-cash", name: "broker-cash", assumption: "counted_as_spending" },
      { accountId: "no-link", name: "no-link", assumption: "counted_as_spending" },
    ]);
  });

  it("leaves synced cash of unknown type out and names it", () => {
    const result = classifyFinanceSpendingAccounts([
      synced("checking", "checking"),
      synced("blank", null),
      synced("prepaid", "prepaid"),
    ]);
    expect(result.spendingIds).toEqual(["checking"]);
    expect(result.reserveIds).toEqual([]);
    expect(result.assumptions.map((row) => [row.accountId, row.assumption])).toEqual([
      ["blank", "left_out_unknown_type"],
      ["prepaid", "left_out_unknown_type"],
    ]);
  });

  it("honors the person's account settings over the default", () => {
    expect(
      classifyFinanceSpendingAccounts([
        { id: "manual", kind: "cash", provider: "manual", providerSubtype: null },
        { ...synced("excluded", "checking"), includeInPlanning: false },
        { ...synced("investment", "checking"), kind: "investment" },
      ]),
    ).toEqual({ spendingIds: ["manual"], reserveIds: [], assumptions: [] });
  });

  it("keeps a vault in reserve when its checking is excluded from planning", () => {
    expect(
      classifyFinanceSpendingAccounts([
        { ...synced("checking", "checking"), includeInPlanning: false },
        synced("vault", "cash management"),
      ]),
    ).toEqual({ spendingIds: [], reserveIds: ["vault"], assumptions: [] });
  });

  it("lets a confirmed role win over the synced subtype and kind", () => {
    expect(
      classifyFinanceSpendingAccounts([
        { ...synced("bills", "savings"), confirmedRole: "checking" },
        { ...synced("pocket", "checking", "item-other"), confirmedRole: "vault" },
        { ...synced("rainy-day", null), confirmedRole: "savings" },
        { ...synced("brokerage", "cash management"), confirmedRole: "investment" },
        { ...synced("other", "checking"), confirmedRole: "other" },
        { ...synced("tagged", null), kind: "other", confirmedRole: "checking" },
      ]),
    ).toEqual({
      spendingIds: ["bills", "tagged"],
      reserveIds: ["pocket", "rainy-day"],
      assumptions: [],
    });
  });

  it("does not let a checking subtype confirmed as something else mark its connection", () => {
    expect(
      classifyFinanceSpendingAccounts([
        { ...synced("not-checking", "checking"), confirmedRole: "other" },
        synced("vault", "cash management"),
      ]),
    ).toEqual({
      spendingIds: ["vault"],
      reserveIds: [],
      assumptions: [{ accountId: "vault", name: "vault", assumption: "counted_as_spending" }],
    });
  });

  it("says each guess in one plain sentence", () => {
    expect(
      financeSpendingAssumptionText({
        accountId: "a",
        name: "Brokerage cash",
        assumption: "counted_as_spending",
      }),
    ).toBe(
      "Brokerage cash counts as money to spend because its connection has no checking account.",
    );
    expect(
      financeSpendingAssumptionText({
        accountId: "b",
        name: null,
        assumption: "left_out_unknown_type",
      }),
    ).toBe("A cash account is left out of money to spend because its account type is unknown.");
  });
});
