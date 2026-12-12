import {
  type FinanceAccount,
  type FinanceAccountStructure,
  financeAccountRoleLabels,
  suggestFinanceAccountStructure,
} from "@personal-os/domain";

/** Each account's role and parent: what the person confirmed, else nohmi's guess. */
export function accountStructure(accounts: readonly FinanceAccount[]) {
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

const kindFallback = {
  cash: "Bank account",
  investment: "Investment account",
  debt: "Loan or card",
  other: "Other account",
} as const;

/** The plain kind shown under an account's name: what it is, never a guess dressed as fact. */
export function accountKindLabel(
  account: Pick<FinanceAccount, "kind">,
  structure: FinanceAccountStructure | undefined,
) {
  return structure?.role ? financeAccountRoleLabels[structure.role] : kindFallback[account.kind];
}

/** Accounts in reading order: each account, then the vaults inside it. */
export function accountsInOrder(
  accounts: readonly FinanceAccount[],
  structure: Map<string, FinanceAccountStructure>,
) {
  const ids = new Set(accounts.map((account) => account.id));
  const parentOf = (account: FinanceAccount) => {
    const parent = structure.get(account.id)?.parentAccountId ?? null;
    return parent && ids.has(parent) ? parent : null;
  };
  const out: { account: FinanceAccount; parent: FinanceAccount | null }[] = [];
  for (const account of accounts) {
    if (parentOf(account)) continue;
    out.push({ account, parent: null });
    for (const child of accounts)
      if (parentOf(child) === account.id) out.push({ account: child, parent: account });
  }
  return out;
}
