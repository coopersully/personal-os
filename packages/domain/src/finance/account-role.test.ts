import { describe, expect, it } from "vitest";
import {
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
