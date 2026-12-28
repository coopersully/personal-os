import type { financeIncomeStreams } from "@personal-os/database";
import { type ConfirmFinanceSetupDraftInput, splitPayComponents } from "@personal-os/domain";
import { AppError } from "../errors.js";

/** Two calendar paydays correct pay that was read as every two weeks. */
export function correctedPayCadence(
  row: Pick<typeof financeIncomeStreams.$inferSelect, "cadence">,
  decision: ConfirmFinanceSetupDraftInput["pay"][number] | undefined,
) {
  return decision?.semimonthlyDays && row.cadence === "biweekly" ? "semimonthly" : row.cadence;
}

/** Each processor or pay leg has at most one predecessor. Recompute descendants
 * on correction so no job inherits a stale identity from an earlier answer. */
export function resolvePayrollLinks(
  streams: (typeof financeIncomeStreams.$inferSelect)[],
  input: Pick<ConfirmFinanceSetupDraftInput, "pay" | "payReview">,
  asOf: string,
) {
  const change = input.payReview?.transition;
  const unlink = input.payReview?.unlinkId;
  const decisions = new Map(input.pay.map((row) => [row.id, row]));
  if (unlink && !streams.some((row) => row.id === unlink && row.payrollTransition))
    throw new AppError("conflict", "This pay link changed. Reload your pay.");
  const rows = streams.map((row) => ({
    id: row.id,
    accountId: row.accountId,
    cadence: correctedPayCadence(row, decisions.get(row.id)),
    date: decisions.get(row.id)?.nextDate ?? row.nextExpectedDate,
    active: decisions.get(row.id)?.keep ?? row.status === "active",
    transition:
      row.id === unlink
        ? null
        : row.id === change?.currentId
          ? { ...change, effectiveDate: change.effectiveDate ?? asOf }
          : row.payrollTransition,
  }));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const jobs = new Map<string, string>();
  const invalid = (message: string): never => {
    throw new AppError("invalid_request", message);
  };
  for (const row of rows) {
    let current = row;
    const seen = new Set<string>();
    let job: string | undefined;
    while (current.transition) {
      const link = current.transition;
      const prior = byId.get(link.previousId);
      if (!prior || seen.has(current.id) || link.currentId !== current.id)
        return invalid("Choose pay sources that do not point back to one another.");
      seen.add(current.id);
      if (
        link.effectiveDate &&
        (link.effectiveDate > asOf ||
          (prior.transition?.effectiveDate && prior.transition.effectiveDate > link.effectiveDate))
      )
        return invalid("Check the order of the effective dates for these pay changes.");
      if (link.kind === "job_change" || link.kind === "concurrent") job ??= current.id;
      current = prior;
    }
    jobs.set(row.id, job ?? current.id);
  }
  const activeJobs = new Map<string, string>();
  const checked = new Set<string>();
  for (const row of rows) {
    if (!row.active || checked.has(row.id)) continue;
    const job = jobs.get(row.id) ?? row.id;
    if (activeJobs.has(job))
      return invalid(
        "A former payroll source is still selected. Unlink it or select only the current deposits.",
      );
    activeJobs.set(job, row.id);
    const accounts = new Set<string>();
    for (const id of splitPayComponents(rows, row.id)) {
      checked.add(id);
      const leg = byId.get(id);
      if (!leg?.active) continue;
      if (
        id !== row.id &&
        (!row.accountId ||
          !leg.accountId ||
          !leg.date ||
          leg.cadence !== row.cadence ||
          leg.date !== row.date ||
          accounts.has(leg.accountId))
      )
        return invalid(
          "Use distinct accounts with the same payday and frequency for a split paycheck.",
        );
      if (leg.accountId) accounts.add(leg.accountId);
    }
  }
  // The end of an earlier paycheck stays effective on later edits and resumes,
  // including when the new source is paused. Unlink to correct that decision.
  for (const { transition } of rows) {
    if (transition?.kind !== "payroll_switch" && transition?.kind !== "job_change") continue;
    for (const id of splitPayComponents(rows, transition.previousId))
      if (byId.get(id)?.active)
        return invalid("Unlink the pay change in setup before resuming a former paycheck.");
  }
  return new Map(
    rows.map((row) => [
      row.id,
      { payrollJobId: jobs.get(row.id) ?? row.id, payrollTransition: row.transition },
    ]),
  );
}
