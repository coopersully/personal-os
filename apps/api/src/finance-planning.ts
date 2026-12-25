import type {
  financeAccounts,
  financeProfiles,
  financeProfileVersions,
  financeTransactions,
} from "@personal-os/database";
import { financeOwnedBalanceCents } from "@personal-os/domain";
import { financeProviderDuplicateGroups } from "./finance/account-duplicate-service.js";

export function isIncomeCategory(category: string | null) {
  return category?.toUpperCase() === "INCOME";
}

/** Posted rows on the USD accounts the person plans with, each with its account. */
function plannedRows(
  accounts: (typeof financeAccounts.$inferSelect)[],
  rows: (typeof financeTransactions.$inferSelect)[],
  direction: "expense" | "income",
) {
  const included = accounts.filter((row) => row.includeInPlanning);
  const duplicates = new Set(financeProviderDuplicateGroups(included).flat());
  const byId = new Map(included.map((account) => [account.id, account]));
  return rows.flatMap((row) => {
    const account = byId.get(row.accountId);
    if (
      !account ||
      duplicates.has(account.id) ||
      account.currencyCode !== "USD" ||
      (row.currencyCode ?? account.currencyCode) !== "USD" ||
      !["connected", "manual"].includes(account.status) ||
      account.userId !== row.userId ||
      row.pending ||
      row.direction !== direction
    )
      return [];
    return [{ account, row }];
  });
}

/** Observations describe the ledger, never a promise that a bonus will repeat. */
export function observedNetDeposits(
  accounts: (typeof financeAccounts.$inferSelect)[],
  rows: (typeof financeTransactions.$inferSelect)[],
  matched: Map<string, number>,
) {
  return plannedRows(accounts, rows, "income").flatMap(({ account, row }) => {
    if (
      row.transferGroupId ||
      row.reconciliationStatus !== "not_applicable" ||
      !isIncomeCategory(row.category)
    )
      return [];
    const amount = financeOwnedBalanceCents(
      Math.max(0, row.amount - (matched.get(row.id) ?? 0)),
      account.ownershipShareBps,
    );
    return amount ? [{ ...row, amount }] : [];
  });
}

/**
 * What the person bought on the accounts `observedNetDeposits` reads, before refunds.
 * `moved` holds the rows that buy nothing: card payments, transfers and duplicates.
 */
export function observedPurchaseCents(
  accounts: (typeof financeAccounts.$inferSelect)[],
  rows: (typeof financeTransactions.$inferSelect)[],
  moved: ReadonlySet<string>,
) {
  return plannedRows(accounts, rows, "expense").reduce(
    (sum, { account, row }) =>
      moved.has(row.id)
        ? sum
        : sum + (financeOwnedBalanceCents(row.amount, account.ownershipShareBps) ?? 0),
    0,
  );
}

export function profileMonthlyNet(
  canonical:
    | Pick<typeof financeProfileVersions.$inferSelect, "expectedMonthlyTakeHome">
    | undefined,
  legacy: Pick<typeof financeProfiles.$inferSelect, "expectedNetPay" | "payFrequency"> | undefined,
) {
  if (canonical)
    return canonical.expectedMonthlyTakeHome === null
      ? null
      : canonical.expectedMonthlyTakeHome / 100;
  return monthlyExpectedNetPay(
    legacy?.expectedNetPay == null ? null : legacy.expectedNetPay / 100,
    legacy?.payFrequency,
  );
}

export function monthlyAmount(amount: number, cadence: string): number | null {
  switch (cadence) {
    case "weekly":
      return (amount * 52) / 12;
    case "biweekly":
      return (amount * 26) / 12;
    case "semimonthly":
      return amount * 2;
    case "monthly":
      return amount;
    case "quarterly":
      return amount / 3;
    case "yearly":
      return amount / 12;
    // An irregular obligation has no dependable cadence. Reserve its full stated amount for each
    // planning month instead of silently treating it as no obligation.
    case "irregular":
      return amount;
    default:
      return null;
  }
}

export function monthlyExpectedNetPay(
  amount: number | null | undefined,
  frequency: string | null | undefined,
) {
  if (amount == null) return null;
  switch (frequency) {
    case "weekly":
      return (amount * 52) / 12;
    case "biweekly":
      return (amount * 26) / 12;
    case "semimonthly":
      return amount * 2;
    case "monthly":
      return amount;
    case "annual":
    case "yearly":
      return amount / 12;
    case "irregular":
      return null;
    default:
      return null;
  }
}

type ReliableMonthlyIncomeInput = {
  expectedNetPay: number | null | undefined;
  expectedNetPayFrequency?: string | null;
  grossAnnualIncome: number | null | undefined;
  observedMonthlyIncome: number | null;
  observedIncomeWindow?: { complete: boolean; days: number } | null;
};

export function reliableMonthlyIncome(input: ReliableMonthlyIncomeInput) {
  const observedMonthlyIncome = input.observedIncomeWindow?.complete
    ? input.observedMonthlyIncome
    : null;
  return (
    observedMonthlyIncome ??
    monthlyExpectedNetPay(input.expectedNetPay, input.expectedNetPayFrequency)
  );
}

export function reliableMonthlyCapacity(
  input: ReliableMonthlyIncomeInput & {
    recurring: Array<{ amount: number; cadence: string }>;
  },
) {
  const income = reliableMonthlyIncome(input);
  const obligations = input.recurring.reduce(
    (sum, item) => sum + (monthlyAmount(item.amount, item.cadence) ?? 0),
    0,
  );
  return income === null ? null : income - obligations;
}
