import { describe, expect, it } from "vitest";
import {
  financeAccountRoleEdit,
  financeAccountRoleKind,
  financeAccountRoleSchema,
  inferFinanceAccountRole,
  suggestFinanceAccountStructure,
} from "./account-role.js";

const account = (
  id: string,
  providerType: string | null,
  providerSubtype: string | null,
  connectionId: string | null = "bank",
) => ({
  id,
  providerType,
  providerSubtype,
  connectionId,
  confirmedRole: null,
  parentAccountId: null,
});

describe("inferFinanceAccountRole", () => {
  it("reads the provider type and subtype, and says nothing when it can't tell", () => {
    expect(inferFinanceAccountRole(account("a", "depository", "checking"))).toBe("checking");
    for (const subtype of ["savings", "Money_Market", "cd", "hsa"])
      expect(inferFinanceAccountRole(account("a", "depository", subtype))).toBe("savings");
    expect(inferFinanceAccountRole(account("a", "credit", "credit card"))).toBe("credit_card");
    expect(inferFinanceAccountRole(account("a", null, "credit card"))).toBe("credit_card");
    expect(inferFinanceAccountRole(account("a", "loan", "mortgage"))).toBe("loan");
    expect(inferFinanceAccountRole(account("a", "investment", "401k"))).toBe("retirement");
    expect(inferFinanceAccountRole(account("a", "investment", "roth"))).toBe("retirement");
    expect(inferFinanceAccountRole(account("a", "brokerage", "brokerage"))).toBe("investment");
    expect(inferFinanceAccountRole(account("a", "investment", null))).toBe("investment");
    expect(inferFinanceAccountRole(account("a", "depository", "cash management"))).toBeNull();
    expect(inferFinanceAccountRole(account("a", "depository", null))).toBeNull();
    expect(inferFinanceAccountRole(account("a", "other", "checking"))).toBeNull();
  });

  it("maps every role to a balance-sheet kind", () => {
    expect(financeAccountRoleSchema.options.map(financeAccountRoleKind)).toEqual([
      "cash",
      "cash",
      "debt",
      "investment",
      "investment",
      "debt",
      "cash",
      "other",
    ]);
  });
});

describe("suggestFinanceAccountStructure", () => {
  it("guesses a vault inside the only checking on its connection", () => {
    const structure = suggestFinanceAccountStructure([
      account("checking", "depository", "checking"),
      account("vault", "depository", "cash_management"),
      account("alone", "depository", "cash management", "broker"),
      account("loose", "depository", "cash management", null),
    ]);
    expect(structure.get("checking")).toEqual({
      role: "checking",
      confirmed: false,
      parentAccountId: null,
    });
    expect(structure.get("vault")).toEqual({
      role: "vault",
      confirmed: false,
      parentAccountId: "checking",
    });
    expect(structure.get("alone")?.role).toBeNull();
    expect(structure.get("loose")?.role).toBeNull();
  });

  it("doesn't guess a parent when a connection has two checking accounts", () => {
    const structure = suggestFinanceAccountStructure([
      account("one", "depository", "checking"),
      account("two", "depository", "checking"),
      account("vault", "depository", "cash management"),
    ]);
    expect(structure.get("vault")).toEqual({ role: null, confirmed: false, parentAccountId: null });
  });

  it("keeps what the person confirmed, including a parent only for a vault", () => {
    const structure = suggestFinanceAccountStructure([
      account("checking", "depository", "checking"),
      {
        ...account("vault", "depository", "savings"),
        confirmedRole: "vault",
        parentAccountId: "checking",
      },
      {
        ...account("card", "depository", "checking"),
        confirmedRole: "credit_card",
        parentAccountId: "x",
      },
      {
        ...account("confirmed-checking", "depository", "cash management"),
        confirmedRole: "checking",
      },
    ]);
    expect(structure.get("vault")).toEqual({
      role: "vault",
      confirmed: true,
      parentAccountId: "checking",
    });
    expect(structure.get("card")).toEqual({
      role: "credit_card",
      confirmed: true,
      parentAccountId: null,
    });
    expect(structure.get("confirmed-checking")?.role).toBe("checking");
  });
});

describe("financeAccountRoleEdit", () => {
  const checking = {
    id: "account",
    name: "Checking",
    institution: "Bank",
    providerType: "depository",
    providerSubtype: "checking",
    providerConnectionId: "bank",
    confirmedRole: "checking",
    kind: "cash",
    parentAccountId: null,
  } as const;
  const draft = { kind: "cash", role: "checking", parentAccountId: null } as const;

  it("clears obsolete parent and purpose fields while keeping unrelated edits unchanged", () => {
    const vault = {
      ...checking,
      id: "child",
      confirmedRole: "vault",
      parentAccountId: "account",
    } as const;
    expect(financeAccountRoleEdit(vault, [checking, vault], draft).changes).toEqual({
      role: "checking",
      kind: "cash",
      parentAccountId: null,
    });
    const card = {
      ...checking,
      confirmedRole: "credit_card",
      kind: "debt",
      purposeCategoryId: "fuel",
    } as const;
    expect(financeAccountRoleEdit(card, [card], { ...draft, role: "loan" }).changes).toEqual({
      role: "loan",
      kind: "debt",
      purposeCategoryId: null,
    });
    expect(financeAccountRoleEdit(checking, [checking], draft).changes).toEqual({});
  });

  it("avoids a nested vault when a change leaves one checking account on a connection", () => {
    const sibling = { ...checking, id: "sibling" };
    const holder = {
      ...checking,
      id: "holder",
      confirmedRole: null,
      providerSubtype: "cash management",
    };
    const accounts = [checking, sibling, holder];
    const selection = financeAccountRoleEdit(checking, accounts, {
      ...draft,
      role: "vault",
      parentAccountId: holder.id,
    });
    expect(selection.parents.map(({ value }) => value)).toEqual([sibling.id]);
    expect(selection.selectedParent).toBeNull();
    const child = {
      ...checking,
      id: "child",
      confirmedRole: "vault",
      parentAccountId: holder.id,
    } as const;
    expect(
      financeAccountRoleEdit(checking, [...accounts, child], { ...draft, role: "savings" }).problem,
    ).toMatch(/vault/i);
    // Moving the would-be parent out of the inferred group makes the change safe.
    expect(
      financeAccountRoleEdit(
        checking,
        [checking, sibling, { ...holder, confirmedRole: "savings" }, child],
        { ...draft, role: "savings" },
      ).problem,
    ).toBeNull();
  });

  it("excludes inferred vaults, sorts holding accounts naturally, and requires a fresh valid selection", () => {
    const vault = {
      ...checking,
      id: "old",
      confirmedRole: null,
      providerSubtype: "cash management",
    };
    const child = { ...checking, id: "child", confirmedRole: "savings" } as const;
    const choices = [
      { ...checking, id: "10", name: "Account 10", confirmedRole: "savings" } as const,
      child,
      checking,
      vault,
      { ...checking, id: "2", name: "Account 2", confirmedRole: "savings" } as const,
    ];
    const selection = financeAccountRoleEdit(child, choices, {
      ...draft,
      role: "vault",
      parentAccountId: "old",
    });
    expect(selection.parents.map((option) => option.value)).toEqual(["2", "10", "account"]);
    expect(selection.selectedParent).toBeNull();
    expect(selection.problem).toMatch(/Choose the cash account/);
    expect(financeAccountRoleEdit(child, [child], { ...draft, role: "vault" }).problem).toMatch(
      /Add another cash account/,
    );
    const nested = { ...child, confirmedRole: "vault", parentAccountId: "account" } as const;
    expect(
      financeAccountRoleEdit(checking, [checking, nested], { ...draft, role: "loan" }).problem,
    ).toMatch(/Move the vaults/);
  });
});
