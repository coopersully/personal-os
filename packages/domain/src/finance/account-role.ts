import { z } from "zod";
import type { FinanceAccount, FinanceAccountKind } from "../finance.js";

/**
 * What an account is, in the person's words. A vault is a bucket inside another account (SoFi
 * Vaults, Ally buckets); its money is counted once, as part of that account.
 */
export const financeAccountRoleSchema = z.enum([
  "checking",
  "savings",
  "credit_card",
  "retirement",
  "investment",
  "loan",
  "vault",
  "other",
]);
export type FinanceAccountRole = z.infer<typeof financeAccountRoleSchema>;

/** The roles the setup question offers, in the order it offers them. */
export const financeAccountRoleChoices = [
  "checking",
  "savings",
  "credit_card",
  "retirement",
  "investment",
  "loan",
  "vault",
] as const satisfies readonly FinanceAccountRole[];

const roleKinds = {
  checking: "cash",
  savings: "cash",
  vault: "cash",
  credit_card: "debt",
  loan: "debt",
  retirement: "investment",
  investment: "investment",
  other: "other",
} as const satisfies Record<FinanceAccountRole, "cash" | "investment" | "debt" | "other">;

/** The balance-sheet kind a confirmed role implies. */
export function financeAccountRoleKind(role: FinanceAccountRole) {
  return roleKinds[role];
}

/** Short names for the setup question. */
export const financeAccountRoleNames: Record<FinanceAccountRole, string> = {
  checking: "Checking",
  savings: "Savings",
  credit_card: "Credit card",
  retirement: "Retirement",
  investment: "Investing",
  loan: "Loan",
  vault: "A vault inside another account",
  other: "Something else",
};

/** The plain kind shown under an account's name wherever accounts are listed. */
export const financeAccountRoleLabels: Record<FinanceAccountRole, string> = {
  checking: "Bank account · checking",
  savings: "Bank account · savings",
  credit_card: "Credit card",
  retirement: "Retirement account",
  investment: "Investment account",
  loan: "Loan",
  vault: "Vault",
  other: "Other account",
};

const normalized = (value: string | null | undefined) =>
  value?.trim().toLowerCase().replaceAll("_", " ") || null;

const retirementSubtypes = new Set([
  "401a",
  "401k",
  "403b",
  "457b",
  "ira",
  "roth",
  "roth 401k",
  "sep ira",
  "simple ira",
  "pension",
  "retirement",
  "keogh",
  "sarsep",
  "thrift savings plan",
  "rrsp",
  "tfsa",
  "lira",
  "rrif",
]);
const savingsSubtypes = new Set(["savings", "money market", "cd", "hsa"]);

/**
 * nohmi's guess from the provider's type and subtype. Null means it can't tell. A Plaid "cash
 * management" account is a guess of vault only when `suggestFinanceAccountParents` finds its
 * checking; on its own it stays unknown.
 */
export function inferFinanceAccountRole(account: {
  providerType: string | null;
  providerSubtype: string | null;
}): FinanceAccountRole | null {
  const subtype = normalized(account.providerSubtype);
  switch (account.providerType) {
    case "credit":
      return "credit_card";
    case "loan":
      return "loan";
    case "investment":
    case "brokerage":
      return subtype && retirementSubtypes.has(subtype) ? "retirement" : "investment";
    case "depository":
    case null:
      if (subtype === "checking") return "checking";
      if (subtype && savingsSubtypes.has(subtype)) return "savings";
      if (subtype === "credit card") return "credit_card";
      return null;
    default:
      return null;
  }
}

type StructureAccount = {
  id: string;
  providerType: string | null;
  providerSubtype: string | null;
  connectionId: string | null;
  confirmedRole: FinanceAccountRole | null;
  parentAccountId: string | null;
};

export type FinanceAccountStructure = {
  role: FinanceAccountRole | null;
  confirmed: boolean;
  parentAccountId: string | null;
};

/**
 * Each account's role and parent: what the person confirmed, else nohmi's guess. A cash
 * management account is guessed to be a vault inside the only checking account on its bank
 * connection; with no checking, or more than one, nohmi doesn't guess a parent.
 */
export function suggestFinanceAccountStructure(
  accounts: readonly StructureAccount[],
): Map<string, FinanceAccountStructure> {
  const checking = new Map<string, string[]>();
  for (const account of accounts) {
    const role = account.confirmedRole ?? inferFinanceAccountRole(account);
    if (role !== "checking" || !account.connectionId) continue;
    checking.set(account.connectionId, [...(checking.get(account.connectionId) ?? []), account.id]);
  }
  const out = new Map<string, FinanceAccountStructure>();
  for (const account of accounts) {
    if (account.confirmedRole) {
      out.set(account.id, {
        role: account.confirmedRole,
        confirmed: true,
        parentAccountId: account.confirmedRole === "vault" ? account.parentAccountId : null,
      });
      continue;
    }
    const inferred = inferFinanceAccountRole(account);
    const siblings = account.connectionId ? (checking.get(account.connectionId) ?? []) : [];
    const vault =
      inferred === null &&
      normalized(account.providerSubtype) === "cash management" &&
      siblings.length === 1;
    out.set(account.id, {
      role: vault ? "vault" : inferred,
      confirmed: false,
      parentAccountId: vault ? (siblings[0] ?? null) : null,
    });
  }
  return out;
}

type StructureSource = Pick<
  FinanceAccount,
  | "id"
  | "providerType"
  | "providerSubtype"
  | "providerConnectionId"
  | "confirmedRole"
  | "parentAccountId"
>;
type RoleEditSource = StructureSource &
  Pick<FinanceAccount, "name" | "institution" | "accountMask" | "kind" | "purposeCategoryId">;

/** Use identical provider grouping for setup, lists and both account editors. */
export function financeAccountStructures(accounts: readonly StructureSource[]) {
  return suggestFinanceAccountStructure(
    accounts.map((account) => ({
      id: account.id,
      providerType: account.providerType,
      providerSubtype: account.providerSubtype,
      connectionId: account.providerConnectionId ?? null,
      confirmedRole: account.confirmedRole ?? null,
      parentAccountId: account.parentAccountId ?? null,
    })),
  );
}

export const financeAccountRoleOptions = financeAccountRoleSchema.options.map((value) => ({
  value,
  label: financeAccountRoleNames[value],
}));

/** Bind kind to any explicit role. A vault can only point to a different cash account. */
export function financeAccountRoleEdit(
  account: RoleEditSource,
  accounts: readonly RoleEditSource[],
  draft: {
    role: FinanceAccountRole | null;
    kind: FinanceAccountKind;
    parentAccountId: string | null;
  },
) {
  const role = draft.role ?? account.confirmedRole ?? null;
  const kind = role ? financeAccountRoleKind(role) : draft.kind;
  const parent = role === "vault" ? draft.parentAccountId : null;
  const roleChanged = role !== (account.confirmedRole ?? null);
  const changes = {
    ...(roleChanged ? { role } : {}),
    ...(roleChanged || kind !== account.kind ? { kind } : {}),
    ...(parent !== (account.parentAccountId ?? null) ? { parentAccountId: parent } : {}),
    ...(roleChanged && role !== "credit_card" && account.purposeCategoryId
      ? { purposeCategoryId: null }
      : {}),
  };
  const parents: { label: string; value: string }[] = [];
  let problem: string | null = null;
  let selectedParent: string | null = null;
  if (role === "vault") {
    const structures = financeAccountStructures(accounts);
    for (const other of accounts) {
      if (
        other.id === account.id ||
        other.kind !== "cash" ||
        structures.get(other.id)?.role === "vault"
      )
        continue;
      parents.push({
        label: [other.name, other.institution, other.accountMask ? `••${other.accountMask}` : null]
          .filter(Boolean)
          .join(" · "),
        value: other.id,
      });
    }
    const order = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
    parents.sort((a, b) => order.compare(a.label, b.label) || a.value.localeCompare(b.value));
    selectedParent = parents.find((option) => option.value === parent)?.value ?? null;
    if (!selectedParent)
      problem = parents.length
        ? "Choose the cash account that holds this vault."
        : "Add another cash account before assigning a vault.";
  }
  if (
    (role === "vault" || kind !== "cash") &&
    accounts.some((other) => other.parentAccountId === account.id)
  )
    problem = "Move the vaults inside this account before changing its type.";
  return { changes, parents, problem, selectedParent };
}
