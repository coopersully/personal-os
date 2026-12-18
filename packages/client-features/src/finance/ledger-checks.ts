import type { FinanceAccount, FinanceLedgerHealth } from "@personal-os/domain";

type AccountLabel = Pick<FinanceAccount, "id" | "name" | "currencyCode"> &
  Partial<Pick<FinanceAccount, "institution" | "accountMask">>;

/** Present server evidence without recomputing reconciliation or scoring forecasts on a client. */
export function financeLedgerEvidence(
  health: FinanceLedgerHealth,
  accounts: readonly AccountLabel[],
) {
  const balances = health.balanceReconciliation;
  const coverage = balances?.some((row) => row.state === "broken")
    ? "broken"
    : balances?.length && balances.every((row) => row.state === "reconciled")
      ? "reconciled"
      : "incomplete";
  const rows = (balances ?? []).map((row) => {
    const account = accounts.find((account) => account.id === row.accountId);
    const title = account
      ? [
          account.name,
          account.institution,
          account.accountMask ? `••${account.accountMask}` : `Account ${account.id}`,
        ]
          .filter(Boolean)
          .join(" · ")
      : `Account ${row.accountId}`;
    if (row.state === "unverifiable") {
      const reasons: Record<string, { status: string; description: string }> = {
        too_few_snapshots: {
          status: "Insufficient settled history",
          description:
            "Two settled bank balance observations are needed. No mismatch is confirmed.",
        },
        balance_unknown: {
          status: "Evidence incomplete",
          description: "A bank balance is missing.",
        },
        currency_changed: {
          status: "Evidence incomplete",
          description: "The evidence does not share one known currency.",
        },
        direction_unknown: {
          status: "Evidence incomplete",
          description: "A posting's effect on the balance is unknown.",
        },
        unsupported_kind: {
          status: "Not supported",
          description: "This account kind cannot be checked using posted transactions alone.",
        },
      };
      const reason = Object.hasOwn(reasons, row.reason) ? reasons[row.reason] : undefined;
      return {
        accountId: row.accountId,
        state: row.state,
        title,
        ...(reason ?? {
          status: "Evidence unavailable",
          description: "The account balance could not be verified.",
        }),
      };
    }
    const window = `Settled evidence: ${row.from} through ${row.through}.`;
    if (row.state === "reconciled")
      return {
        accountId: row.accountId,
        state: row.state,
        title,
        status: "Reconciled",
        description: `${window} Posted movements explain the bank's balance change within 0.01 in the account currency.`,
      };
    // Reconciliation is account-local. Never add gaps across currencies or assume USD.
    const gap = `${row.gapCents > 0 ? "+" : ""}${(row.gapCents / 100).toFixed(2)} ${account?.currencyCode ?? "(currency unknown)"}`;
    return {
      accountId: row.accountId,
      state: row.state,
      title,
      status: "Balance mismatch",
      description: `${window} Unexplained balance change: ${gap}. This is the bank's balance change less posted movements, not a new transaction.`,
    };
  });
  const score = health.forecastAccuracy;
  return {
    coverage,
    balances: {
      rows,
      message: !balances
        ? "Balance reconciliation is unavailable from this server. No verified result is shown."
        : !balances.length
          ? "No account balance evidence is available to check."
          : null,
    },
    forecast: {
      counts: score
        ? [
            { title: "Hits", value: String(score.hits) },
            { title: "Misses", value: String(score.scored - score.hits) },
            { title: "Unmeasured periods", value: String(score.unmeasured) },
            { title: "Pending periods", value: String(score.pending) },
          ]
        : [],
      description: !score
        ? "Forecast accuracy is unavailable from this server. No measured result is shown."
        : `${score.scored > 0 && score.hitRate !== null ? `${Math.round(score.hitRate * 100)}% of ${score.scored} measured periods were hits.` : "No measured periods yet."} Unmeasured periods lack complete independent bank balance evidence, including legacy manual accounts without it; they are not misses. Pending periods are awaiting a score.`,
    },
  };
}
