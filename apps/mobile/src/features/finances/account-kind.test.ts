import type { FinanceAccount } from "@personal-os/domain";
import { expect, it } from "vitest";
import { accountKindLabel, accountStructure, accountsInOrder } from "./account-kind";

const account = (id: string, values: Partial<FinanceAccount> = {}) =>
  ({
    id,
    name: id,
    kind: "cash",
    providerType: "depository",
    providerSubtype: "checking",
    providerConnectionId: "bank",
    confirmedRole: null,
    parentAccountId: null,
    ...values,
  }) as FinanceAccount;

it("alphabetizes accounts and keeps their alphabetized vaults beneath them", () => {
  const accounts = [
    account("vault", { providerSubtype: "cash management" }),
    account("card", {
      name: "card",
      kind: "debt",
      providerType: "credit",
      providerConnectionId: "cards",
    }),
    account("checking", { name: "Checking" }),
    account("kept", { confirmedRole: "vault", parentAccountId: "checking" }),
  ];
  const structure = accountStructure(accounts);
  expect(
    accountsInOrder(accounts, structure).map(({ account, parent }) => [account.id, parent?.id]),
  ).toEqual([
    ["card", undefined],
    ["checking", undefined],
    ["kept", "checking"],
    ["vault", "checking"],
  ]);
});

it("labels the kind plainly and never claims a kind it can't tell", () => {
  const unknown = account("x", { providerSubtype: null });
  expect(accountKindLabel(unknown, accountStructure([unknown]).get("x"))).toBe("Bank account");
  const card = account("c", { kind: "debt", providerType: "credit" });
  expect(accountKindLabel(card, accountStructure([card]).get("c"))).toBe("Credit card");
  expect(accountKindLabel({ kind: "debt" }, undefined)).toBe("Loan or card");
});
