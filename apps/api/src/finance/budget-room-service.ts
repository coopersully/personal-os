import {
  type Database,
  financeAccounts,
  financeBalanceInclusions,
  financeBudgetBucketCategories,
  financeBudgetBuckets,
  financeBudgetTaxonomies,
  financeCashBalanceBases,
  financeCategories,
  financeIncomeStreams,
  financeOccurrenceMatchEvents,
  financeProviderItems,
  financeRecurringObligations,
  financeRecurringOccurrences,
  financeRecurringScheduleVersions,
  financeTransactionCoverage,
} from "@personal-os/database";
import type { FinanceBudgetPlanContext, FinanceBudgetVersion } from "@personal-os/domain";
import { financeSpendingAccount, selectedBudgetPayday } from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import { AppError } from "../errors.js";
import { selectApplicableBudgetVersion } from "./applicable-budget.js";
import {
  createFinanceBalanceBasisService,
  financeCashflowReadLimit,
} from "./balance-basis-service.js";
import { createFinanceBudgetBaselineQualificationService } from "./baseline-qualification-service.js";
import { budgetPlanningDate } from "./budget-plan-projection.js";
import { carriedInByCategory, readFinanceBudgetRollover } from "./budget-rollover-service.js";
import {
  type BudgetRoomSources,
  budgetRoomFunding,
  projectFinanceBudgetRoom,
} from "./budget-room.js";
import type { FinanceTransaction } from "./context.js";
import { createFinancePositionService } from "./position-service.js";
import { createFinanceRecurringOccurrenceService } from "./recurring-occurrence-service.js";
import { readScopedFinanceLedger } from "./scoped-ledger-reader.js";
import { createFinanceSpendingService } from "./spending-service.js";

/** The pay the budget was made with, or the next confirmed regular pay once that one has ended. */
export async function currentBudgetPayday(
  tx: Pick<Database, "select">,
  userId: string,
  selected: string | null,
  fundingAccountIds: readonly string[],
  today: string,
) {
  if (!selected) return null;
  const streams = await tx
    .select()
    .from(financeIncomeStreams)
    .where(eq(financeIncomeStreams.userId, userId));
  if (streams.find((row) => row.id === selected)?.status !== "paused") return selected;
  const next = streams
    .filter(
      (row) =>
        row.status === "active" &&
        row.setupPayReviewedAt &&
        row.cadence !== "irregular" &&
        row.accountId &&
        fundingAccountIds.includes(row.accountId) &&
        row.nextExpectedDate &&
        row.nextExpectedDate > today,
    )
    .toSorted(
      (a, b) =>
        String(a.nextExpectedDate).localeCompare(String(b.nextExpectedDate)) ||
        a.id.localeCompare(b.id),
    )[0];
  return next?.id ?? selected;
}

/** Private read composition for canonical budget status. All ports use the caller's
 * transaction and one observation instant; no nested transaction or financial effect. */
export async function readFinanceBudgetRoom(input: {
  db: Database;
  tx: FinanceTransaction;
  userId: string;
  asOf: Date;
  context: FinanceBudgetPlanContext;
  budget: FinanceBudgetVersion;
}) {
  const { db, tx, userId, asOf, context, budget } = input;
  const stored = await selectApplicableBudgetVersion(tx, userId, context.month);
  if (!stored || stored.id !== budget.id)
    throw new AppError("not_found", "The room budget was not found.");
  if (
    stored.planId !== budget.planId ||
    stored.version !== budget.version ||
    stored.effectiveFrom !== context.month ||
    stored.status !== budget.status ||
    stored.approvedAt?.toISOString() !== budget.approvedAt
  )
    throw new AppError("conflict", "The current approved budget changed; reload it.");
  const now = () => asOf;
  const qualification = await createFinanceBudgetBaselineQualificationService({
    db,
    now,
  }).getQualification(userId, context.month, tx);
  const sources: BudgetRoomSources = {
    ownerUserId: userId,
    asOf: asOf.toISOString(),
    context,
    budget,
    qualification,
    spending: null,
    position: null,
    cashflow: null,
    fundingAccountIds: [],
  };
  if (qualification.state !== "qualified") return projectFinanceBudgetRoom(sources);
  const scope = qualification.qualification;
  const today = budgetPlanningDate(asOf, context.timezone);
  if (
    scope.month !== context.month ||
    scope.planId !== budget.planId ||
    scope.period.timezone !== context.timezone ||
    today.slice(0, 7) !== context.month
  )
    return projectFinanceBudgetRoom(sources);
  const scoped = await readScopedFinanceLedger(tx, userId, {
    from: scope.period.from,
    through: today,
    accountIds: scope.accountIds,
  });
  if (scoped.state === "unavailable") {
    sources.readUnavailableReasons = [scoped.reason];
    return projectFinanceBudgetRoom(sources);
  }
  // Non-ledger metadata readers retain their existing complete-owner contracts and bounds.
  // Ledger preflight and actual dependency loads share the scoped closure above.
  for (const table of [
    financeTransactionCoverage,
    financeAccounts,
    financeProviderItems,
    financeCategories,
    financeBudgetTaxonomies,
    financeBudgetBuckets,
    financeBudgetBucketCategories,
    financeIncomeStreams,
    financeRecurringObligations,
    financeRecurringScheduleVersions,
    financeRecurringOccurrences,
    financeOccurrenceMatchEvents,
    financeCashBalanceBases,
    financeBalanceInclusions,
  ]) {
    const rows = await tx
      .select({ owner: table.userId })
      .from(table)
      .where(eq(table.userId, userId))
      .limit(financeCashflowReadLimit + 1);
    if (rows.length > financeCashflowReadLimit) {
      sources.readUnavailableReasons = ["ledger_bound_exceeded"];
      return projectFinanceBudgetRoom(sources);
    }
  }
  // Only spending accounts fund the room. Reserves (savings, vaults) stay out; every cash
  // account is read, planning or not, so a vault can see the checking account on its connection.
  const accounts = await tx
    .select({
      id: financeAccounts.id,
      name: financeAccounts.name,
      kind: financeAccounts.kind,
      provider: financeAccounts.provider,
      providerSubtype: financeAccounts.providerSubtype,
      confirmedRole: financeAccounts.confirmedRole,
      providerItemRecordId: financeAccounts.providerItemRecordId,
      providerItemId: financeAccounts.providerItemId,
      includeInPlanning: financeAccounts.includeInPlanning,
    })
    .from(financeAccounts)
    .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.kind, "cash")));
  const funding = budgetRoomFunding(accounts.map(financeSpendingAccount), scope.accountIds);
  sources.fundingAccountIds = funding.accountIds;
  sources.fundingAssumptions = funding.assumptions;
  sources.spending = await createFinanceSpendingService({ db, now }).readSpending(
    userId,
    {
      scope: {
        from: scope.period.from,
        through: today,
        timezone: context.timezone,
        accountIds: scope.accountIds,
        categoryIds: null,
        basis: "personal_cost",
        includePending: true,
        subtractRefunds: true,
      },
      grouping: "categories",
      includeUncategorized: true,
    },
    tx,
    qualification,
    scoped.ledger,
  );
  // Last month's close by the person's rollover settings; carried money adds to what's left.
  // A failed rollover read leaves the carry out and says so; it never fails the room. The
  // savepoint keeps a failed query from aborting the rest of this read.
  try {
    const rollover = await tx.transaction((savepoint) =>
      readFinanceBudgetRollover({
        db,
        tx: savepoint,
        userId,
        asOf,
        accountIds: scope.accountIds,
      }),
    );
    sources.carriedInByCategory = carriedInByCategory(rollover);
    if (rollover.provisionalCarry?.lines.length) {
      sources.provisionalByCategory = carriedInByCategory(rollover, true);
      sources.carryUnavailable = true;
    }
  } catch {
    sources.carryUnavailable = true;
  }
  sources.position = await createFinancePositionService({ db, now }).readPosition(
    userId,
    { from: scope.period.from, through: today, accountIds: scope.accountIds },
    tx,
    scoped.ledger,
  );
  // Only the exact income identity explicitly attached to the approved resources is eligible,
  // until that pay ends. Then the next confirmed pay into a funding account takes its place.
  const selectedIncomeStreamId = await currentBudgetPayday(
    tx,
    userId,
    selectedBudgetPayday(budget.resources),
    sources.fundingAccountIds,
    today,
  );
  sources.selectedPayday = selectedIncomeStreamId;
  const occurrences = createFinanceRecurringOccurrenceService({ db, now });
  sources.cashflow = await createFinanceBalanceBasisService({
    db,
    now,
    readOccurrences: occurrences.listFinanceRecurringOccurrences,
  }).getFinanceCashflowProjection(
    userId,
    {
      from: today,
      to: scope.period.through,
      accountIds: sources.fundingAccountIds,
      selectedIncomeStreamId,
    },
    tx,
  );
  return projectFinanceBudgetRoom(sources);
}
