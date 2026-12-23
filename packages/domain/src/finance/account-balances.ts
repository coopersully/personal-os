import { z } from "zod";
import type { FinanceAccount, FinanceAccountSemantics } from "../finance.js";
import {
  classifyFinanceSpendingAccounts,
  financeSpendingAccount,
  isFinanceExportProvider,
} from "./spending-accounts.js";

export const accountBalanceMetricSchema = z.object({
  amount: z.number().finite().nullable(),
  currency: z.string().nullable(),
  issues: z.array(
    z.object({
      reason: z.enum([
        "no_accounts",
        "ownership",
        "duplicate",
        "balance",
        "reconnect",
        "sync",
        "currency",
        "account_type",
      ]),
      accountIds: z.array(z.string()),
    }),
  ),
  /**
   * When `amount` is null only because some accounts can't be read: the total of the others and
   * the accounts it leaves out. Never set when the rest could be double counted or mixed.
   */
  partial: z
    .object({ amount: z.number().finite(), missingAccountIds: z.array(z.string()).min(1) })
    .optional(),
});
export const financeAccountBalancesSchema = z.object({
  cash: accountBalanceMetricSchema,
  investments: accountBalanceMetricSchema,
  debt: accountBalanceMetricSchema,
  otherAssets: accountBalanceMetricSchema,
  netWorth: accountBalanceMetricSchema,
  /** Cash in spending accounts only; `cash` stays the total, reserves included. */
  spendingCash: accountBalanceMetricSchema.optional(),
  /** Savings, money market, CD, HSA and bank vaults. Part of `cash`, never money to spend. */
  reserveCash: accountBalanceMetricSchema.optional(),
  /** Accounts nohmi guessed about when splitting cash. */
  spendingAssumptions: z
    .array(
      z.object({
        accountId: z.string(),
        name: z.string().nullable(),
        assumption: z.enum(["counted_as_spending", "left_out_unknown_type"]),
      }),
    )
    .optional(),
});
export type AccountBalanceMetric = z.infer<typeof accountBalanceMetricSchema>;
export type BalanceReason = AccountBalanceMetric["issues"][number]["reason"];

/** Balances are signed in the provider's convention. Round a person's
 * share once per account, symmetrically for overdrafts and card credits. */
export function financeOwnedBalanceCents(
  balance: number | null,
  shareBps: number | null,
): number | null {
  if (
    balance === null ||
    shareBps === null ||
    !Number.isSafeInteger(balance) ||
    !Number.isInteger(shareBps) ||
    shareBps < 0 ||
    shareBps > 10000
  )
    return null;
  const magnitude = Math.abs(balance);
  const whole = Math.floor(magnitude / 10000) * shareBps;
  return Math.sign(balance) * (whole + Math.round(((magnitude % 10000) * shareBps) / 10000));
}

/** A gap in one account says nothing about the others; any other issue taints the whole sum. */
const singleAccountGaps = new Set<BalanceReason>(["balance", "ownership", "reconnect", "sync"]);

/** Qualify each position independently. Never turn unavailable balances into zero or net currencies. */
export function financeAccountBalances(
  accounts: readonly FinanceAccount[],
  semantics: FinanceAccountSemantics,
  siblings: readonly FinanceAccount[] = accounts,
) {
  const included = accounts.filter((account) => account.includeInPlanning);
  const includedIds = new Set(included.map((account) => account.id));
  const duplicates = new Set(
    semantics.possibleDuplicateGroups
      .filter((group) => group.accountIds.filter((id) => includedIds.has(id)).length > 1)
      .flatMap((group) => group.accountIds),
  );
  // Every account is classified so a vault sees its connection's checking even when that
  // checking is left out of planning; only planning accounts land in either list.
  const split = classifyFinanceSpendingAccounts(siblings.map(financeSpendingAccount));
  split.assumptions = split.assumptions.filter((row) => includedIds.has(row.accountId));
  const metric = (
    kind?: FinanceAccount["kind"],
    only?: readonly string[],
  ): AccountBalanceMetric => {
    const selected = included.filter(
      (account) => (!kind || account.kind === kind) && (!only || only.includes(account.id)),
    );
    const issues: AccountBalanceMetric["issues"] = [];
    const add = (reason: BalanceReason, ids: string[]) => {
      if (ids.length) issues.push({ reason, accountIds: ids });
    };
    if (
      !included.length ||
      (only && included.every((account) => isFinanceExportProvider(account.provider)))
    )
      return { amount: null, currency: null, issues: [{ reason: "no_accounts", accountIds: [] }] };
    // With no spending account to read, unknown cash types make the figure unknown, not zero.
    if (only === split.spendingIds && !selected.length)
      add(
        "account_type",
        split.assumptions
          .filter((row) => row.assumption === "left_out_unknown_type")
          .map((row) => row.accountId),
      );
    add(
      "ownership",
      selected
        .filter((a) => a.ownershipType === "unknown" || a.ownershipShare == null)
        .map((a) => a.id),
    );
    add(
      "duplicate",
      selected.filter((a) => duplicates.has(a.id)).map((a) => a.id),
    );
    add(
      "balance",
      selected.filter((a) => a.balance == null || !Number.isFinite(a.balance)).map((a) => a.id),
    );
    add(
      "reconnect",
      selected.filter((a) => a.status === "needs_reauth").map((a) => a.id),
    );
    add(
      "sync",
      selected
        .filter(
          (a) =>
            a.status !== "needs_reauth" &&
            (a.synchronization.state !== "current" ||
              (a.provider === "plaid" && !a.synchronization.lastSuccessAt)),
        )
        .map((a) => a.id),
    );
    const currencies = new Set((selected.length ? selected : included).map((a) => a.currencyCode));
    const currency = currencies.size === 1 ? ([...currencies][0] ?? null) : null;
    if (!currency) issues.push({ reason: "currency", accountIds: selected.map((a) => a.id) });
    // Provider balances use positive liabilities; a negative liability is a credit.
    // Preserve negative assets and overdrafts rather than inflating them with abs().
    let total = 0;
    for (const account of selected) {
      const cents = financeOwnedBalanceCents(
        account.balance === null ? null : Math.round(account.balance * 100),
        account.ownershipShare == null ? null : Math.round(account.ownershipShare * 10000),
      );
      if (cents === null) {
        if (!issues.length) add("balance", [account.id]);
        continue;
      }
      total += !kind && account.kind === "debt" ? -cents : cents;
      if (!Number.isSafeInteger(total)) add("balance", [account.id]);
    }
    if (!issues.length) return { amount: total / 100, currency, issues };
    const missing = new Set(issues.flatMap((issue) => issue.accountIds));
    const readable = selected.filter((account) => !missing.has(account.id));
    if (
      !currency ||
      !missing.size ||
      !readable.length ||
      issues.some((issue) => !singleAccountGaps.has(issue.reason))
    )
      return { amount: null, currency, issues };
    const known = readable.reduce((sum, account) => {
      const cents =
        financeOwnedBalanceCents(
          Math.round((account.balance as number) * 100),
          Math.round((account.ownershipShare as number) * 10000),
        ) ?? Number.NaN;
      return sum + (!kind && account.kind === "debt" ? -cents : cents);
    }, 0);
    return {
      amount: null,
      currency,
      issues,
      ...(Number.isSafeInteger(known)
        ? { partial: { amount: known / 100, missingAccountIds: [...missing] } }
        : {}),
    };
  };
  return {
    cash: metric("cash"),
    investments: metric("investment"),
    debt: metric("debt"),
    otherAssets: metric("other"),
    netWorth: metric(),
    spendingCash: metric("cash", split.spendingIds),
    reserveCash: metric("cash", split.reserveIds),
    spendingAssumptions: split.assumptions,
  };
}
