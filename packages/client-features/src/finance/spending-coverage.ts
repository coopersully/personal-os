import type { FinanceSpendingDailyBin, FinanceSpendingDashboard } from "@personal-os/domain";

/** Zero is a total only after the selected period is verified. A real net zero
 * (for example a charge and its refund) is still an observation, not an empty period. */
export function spendingCoverage({
  snapshot,
  source,
  currency,
  accounts,
}: FinanceSpendingDashboard) {
  const gaps = source.historyGaps ?? [];
  const future = snapshot.bins.length > 0 && snapshot.bins.every((bin) => bin.future);
  const complete =
    !future && !gaps.length && snapshot.coverage === "complete" && !currency.unsupported.length;
  // Days nobody checked against a statement are ordinary. Only a known hole is worth a warning.
  const missing = gaps.length > 0 || currency.unsupported.length > 0;
  const recorded = snapshot.netCents !== 0 || !!snapshot.contributions?.length;
  const amountCents = !future && (complete || recorded) ? snapshot.netCents : null;
  const messages = gaps.map((gap) => {
    const label = accounts.find((row) => row.id === gap.accountId)?.label ?? "Bank account";
    const dates = gap.from === gap.through ? gap.from : `${gap.from} through ${gap.through}`;
    return `${label} · ${gap.statementSupported ? "Check statements" : "Contact support to check your history"} for ${dates}.`;
  });
  return {
    amountCents,
    complete,
    missing,
    messages,
    emptyLabel: future
      ? "This period hasn’t started yet."
      : !complete
        ? "Spending history is incomplete."
        : recorded
          ? "No matching groups in this period."
          : "No spending in this period.",
  };
}

export function spendingBinAmount(
  bin: Pick<FinanceSpendingDailyBin, "netCents" | "coverage" | "future" | "drillDown">,
) {
  return bin.future ||
    (bin.coverage !== "complete" && !bin.netCents && !bin.drillDown?.transactionIds.length)
    ? null
    : bin.netCents;
}
