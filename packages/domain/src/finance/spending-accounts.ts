import type { FinanceAccountRole } from "./account-role.js";

/** Wallet exports are owner-maintained records, never live bank connections. */
export function isFinanceExportProvider(
  provider: string,
): provider is "paypal" | "venmo" | "zelle" {
  return provider === "paypal" || provider === "venmo" || provider === "zelle";
}

/**
 * Which cash accounts hold money to spend. One rule for every money-to-spend figure: safe to
 * spend, budget funding, position spendable and the spending side of cash balances. Totals such
 * as cash and net worth still include reserves; only money-to-spend figures use this split.
 *
 * - Checking is spending money.
 * - Savings, money market, CD and HSA are reserves.
 * - Cash management (Plaid's subtype for bank vaults, and for brokerage cash accounts) is a
 *   reserve when its connection also has checking; alone, it is counted and named.
 * - A synced cash account of unknown type is left out and named; it never silently counts.
 * - A manual cash account counts as the person entered it.
 * - An export has transaction evidence only and cannot establish available cash.
 * - A role the person confirmed wins over the synced type: checking is spending money, savings
 *   and vaults are reserves, and any other confirmed role is neither.
 * - Accounts left out of planning, and accounts whose kind is not cash, are not placed in either
 *   list. A checking account left out of planning still marks its connection as having
 *   checking, so its vault stays a reserve.
 */
export type FinanceSpendingAccountInput = {
  id: string;
  name?: string | null;
  kind: string;
  /** Bank connection, manually tracked account or imported wallet. */
  provider: string;
  providerSubtype?: string | null;
  /** The bank connection the account arrived through; vaults share their checking's. */
  connectionId?: string | null;
  includeInPlanning?: boolean;
  /** What the person said the account is; overrides the provider subtype and kind. */
  confirmedRole?: FinanceAccountRole | null | undefined;
};

export type FinanceSpendingAccountAssumption = {
  accountId: string;
  name: string | null;
  assumption: "counted_as_spending" | "left_out_unknown_type";
};

export type FinanceSpendingAccounts = {
  /** Accounts whose balance is money to spend, sorted. */
  spendingIds: string[];
  /** Savings-like accounts and vaults: still cash and net worth, never money to spend. Sorted. */
  reserveIds: string[];
  /** Guesses a person can see and correct, in input order. */
  assumptions: FinanceSpendingAccountAssumption[];
};

const reserveSubtypes = new Set(["savings", "money market", "cd", "hsa"]);

/** Provider subtypes arrive as "cash management"; tolerate "CASH_MANAGEMENT" too. */
export function normalizeFinanceProviderSubtype(value: string | null | undefined) {
  return value?.trim().toLowerCase().replaceAll("_", " ") || null;
}

/** Keep the role and the connection on every projection, including filtered lists. */
export function financeSpendingAccount(
  account: FinanceSpendingAccountInput & {
    providerConnectionId?: string | null | undefined;
    providerItemRecordId?: string | null;
    providerItemId?: string | null;
  },
): FinanceSpendingAccountInput {
  return {
    id: account.id,
    name: account.name ?? null,
    kind: account.kind,
    provider: account.provider,
    providerSubtype: account.providerSubtype ?? null,
    includeInPlanning: account.includeInPlanning ?? true,
    confirmedRole: account.confirmedRole ?? null,
    connectionId:
      account.connectionId ??
      account.providerConnectionId ??
      account.providerItemRecordId ??
      account.providerItemId ??
      null,
  };
}

export function classifyFinanceSpendingAccounts(
  accounts: readonly FinanceSpendingAccountInput[],
): FinanceSpendingAccounts {
  const allCash = accounts
    .filter(
      (account) =>
        !isFinanceExportProvider(account.provider) &&
        (account.confirmedRole || account.kind === "cash"),
    )
    .map((account) => ({
      account,
      subtype: normalizeFinanceProviderSubtype(account.providerSubtype),
    }));
  const isChecking = (row: (typeof allCash)[number]) =>
    row.account.confirmedRole
      ? row.account.confirmedRole === "checking"
      : row.subtype === "checking";
  // Whether a connection has checking is a fact about the bank, not about planning choices.
  const checkingConnections = new Set(
    allCash
      .filter(
        (row) => isChecking(row) && row.account.provider !== "manual" && row.account.connectionId,
      )
      .map((row) => row.account.connectionId),
  );
  const cash = allCash.filter((row) => row.account.includeInPlanning !== false);
  const spendingIds: string[] = [];
  const reserveIds: string[] = [];
  const assumptions: FinanceSpendingAccountAssumption[] = [];
  for (const { account, subtype } of cash) {
    const name = account.name ?? null;
    if (account.confirmedRole) {
      if (account.confirmedRole === "checking") spendingIds.push(account.id);
      else if (account.confirmedRole === "savings" || account.confirmedRole === "vault")
        reserveIds.push(account.id);
    } else if (subtype === "checking" || (account.provider === "manual" && subtype === null))
      spendingIds.push(account.id);
    else if (subtype !== null && reserveSubtypes.has(subtype)) reserveIds.push(account.id);
    else if (subtype === "cash management") {
      if (account.connectionId && checkingConnections.has(account.connectionId))
        reserveIds.push(account.id);
      else {
        spendingIds.push(account.id);
        assumptions.push({ accountId: account.id, name, assumption: "counted_as_spending" });
      }
    } else assumptions.push({ accountId: account.id, name, assumption: "left_out_unknown_type" });
  }
  return { spendingIds: spendingIds.sort(), reserveIds: reserveIds.sort(), assumptions };
}

/** One plain sentence per assumption, for surfaces that carry assumptions as text. */
export function financeSpendingAssumptionText(row: FinanceSpendingAccountAssumption) {
  const name = row.name ?? "A cash account";
  return row.assumption === "counted_as_spending"
    ? `${name} counts as money to spend because its connection has no checking account.`
    : `${name} is left out of money to spend because its account type is unknown.`;
}
