import {
  type Database,
  financeBudgetAllocations,
  financeBudgetPlans,
  financeBudgetVersions,
  financeGoals,
  financeProviderItems,
  financeRecurringObligations,
  financesWorkspaceSettings,
  users,
} from "@personal-os/database";
import {
  type FinanceBudgetRolloverMonth,
  type FinanceBudgetRolloverRead,
  type FinanceRolloverBillPayment,
  type FinanceRolloverChainMonth,
  finalDayOfMonth,
  financeBudgetLineIdentity,
  financeBudgetRolloverReadSchema,
  financeRolloverCarryIn,
  financeRolloverLineClass,
  financeRolloverLineIdentity,
  financeRolloverSettings,
  financeSetupChargeIsBill,
  isFinanceExportProvider,
  projectFinanceRolloverChain,
  resolveWorkspaceSettings,
} from "@personal-os/domain";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import {
  isFinanceAccountSourceCurrent,
  isFinanceAccountSourceIdentified,
} from "./account-source-current.js";
import { approvedBudgetVersion, latestBudgetApprovalFirst } from "./applicable-budget.js";
import { type CloseBasis, closeBasisSchema } from "./budget-close-snapshot.js";
import { budgetPlanningDate } from "./budget-plan-projection.js";
import type { FinanceTransaction } from "./context.js";
import { createFinanceRecurringOccurrenceService } from "./recurring-occurrence-service.js";
import { projectFinanceSpending } from "./spending-contributions.js";
import { spendingPeriodVerification } from "./spending-coverage.js";
import { loadFinanceSpendingEvidence } from "./spending-evidence.js";

/** Closed months reach back at most this far; older carry is not reconstructed. */
export const financeRolloverLookbackMonths = 12;

export function shiftFinanceMonth(month: string, by: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year ?? 0, (number ?? 1) - 1 + by, 1)).toISOString().slice(0, 7);
}

type Reader = Pick<Database, "select">;

export async function readFinanceRolloverSettings(reader: Reader, userId: string) {
  const [row] = await reader
    .select()
    .from(financesWorkspaceSettings)
    .where(eq(financesWorkspaceSettings.userId, userId));
  return financeRolloverSettings(resolveWorkspaceSettings("finances", row).preferences);
}

type RolloverInput = {
  db: Database;
  tx: FinanceTransaction;
  userId: string;
  asOf: Date;
  /** Rebuild the carry entering a historical month, relative to the same observation. */
  month?: string;
  /** The accounts this month's budget scope reads; null reads every account. */
  accountIds: string[] | null;
};

/** Reads never create a close. Keep unrecorded months as posted-only projections. */
export async function readFinanceBudgetRollover(
  input: RolloverInput,
): Promise<FinanceBudgetRolloverRead> {
  return (await projectBudgetHistory(input)).read;
}

/** The caller supplies only already authorized, exact-scope revisions from the same transaction. */
export async function projectBudgetHistory(
  input: RolloverInput,
  recorded: ReadonlyMap<string, FinanceBudgetRolloverMonth> = new Map(),
  captureMonth?: string,
) {
  let basis: CloseBasis | undefined;
  const { db, tx, userId, asOf } = input;
  const settings = await readFinanceRolloverSettings(tx, userId);
  const [owner] = await tx
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId));
  const timezone = owner?.timezone ?? "UTC";
  const currentMonth = input.month ?? budgetPlanningDate(asOf, timezone).slice(0, 7);
  // Recording needs only this month and the preceding approval. A frozen predecessor
  // already carries all earlier money, even outside the interactive history window.
  const earliest = captureMonth
    ? shiftFinanceMonth(captureMonth, -1)
    : shiftFinanceMonth(currentMonth, -financeRolloverLookbackMonths);
  const versions = await tx
    .select({ version: financeBudgetVersions })
    .from(financeBudgetVersions)
    .innerJoin(
      financeBudgetPlans,
      and(
        eq(financeBudgetPlans.id, financeBudgetVersions.planId),
        eq(financeBudgetPlans.userId, userId),
      ),
    )
    .where(
      and(
        eq(financeBudgetVersions.userId, userId),
        eq(financeBudgetPlans.status, "active"),
        approvedBudgetVersion(),
        gte(financeBudgetVersions.effectiveFrom, earliest),
        lte(financeBudgetVersions.effectiveFrom, currentMonth),
      ),
    )
    .orderBy(...latestBudgetApprovalFirst());
  // The latest approval for a month governs it, as the current budget read does.
  const byMonth = new Map<string, typeof financeBudgetVersions.$inferSelect>();
  for (const { version } of versions)
    if (!byMonth.has(version.effectiveFrom)) byMonth.set(version.effectiveFrom, version);
  const allocations = byMonth.size
    ? await tx
        .select()
        .from(financeBudgetAllocations)
        .where(
          and(
            eq(financeBudgetAllocations.userId, userId),
            inArray(
              financeBudgetAllocations.budgetVersionId,
              [...byMonth.values()].map((row) => row.id),
            ),
          ),
        )
    : [];
  const goals = await tx
    .select({ id: financeGoals.id, priority: financeGoals.priority, status: financeGoals.status })
    .from(financeGoals)
    .where(eq(financeGoals.userId, userId));
  const priorityOf = new Map(goals.map((goal) => [goal.id, goal.priority]));
  const activeGoalIds = goals.filter((goal) => goal.status === "active").map((goal) => goal.id);
  const linesFor = (versionId: string) =>
    allocations
      .filter((row) => row.budgetVersionId === versionId)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((row) => ({
        allocationId: row.id,
        key: row.allocationKey,
        // Historical category-linked rows can be identified without guessing from a name.
        lineIdentity:
          row.lineIdentity ?? financeBudgetLineIdentity({ ...row, group: row.lineGroup }) ?? row.id,
        obligationId: row.obligationId,
        kind: row.kind,
        group: row.lineGroup,
        setAside: row.setAside,
        categoryId: row.categoryId,
        goalId: row.goalId,
        goalPriority: row.goalId ? (priorityOf.get(row.goalId) ?? null) : null,
        budgetedCents: row.amount,
      }));
  const closedMonths = [...new Set([...byMonth.keys(), ...recorded.keys()])]
    .filter((month) => month >= earliest && month < currentMonth)
    .sort();
  const first = closedMonths[0];
  const chainMonths: string[] = [];
  if (first)
    for (let month = first; month < currentMonth; month = shiftFinanceMonth(month, 1))
      chainMonths.push(month);
  const spendingByMonth = new Map<string, Map<string | null, number>>();
  const billPaymentsByMonth = new Map<string, Map<string, FinanceRolloverBillPayment[]>>();
  const uncertain = new Set<string>();
  let evidence: FinanceBudgetRolloverRead["evidence"] = { coverage: "none", freshness: null };
  const live = chainMonths.filter((month) => !recorded.has(month) && byMonth.has(month));
  if (!live.length && chainMonths.some((month) => recorded.has(month))) {
    evidence = { coverage: "complete", freshness: null };
  }
  // The current budget may still receive carry when every prior month is frozen.
  // Check its obligation links independently of the historical ledger scan.
  const linesByMonth = new Map(
    [...byMonth]
      .filter(([month]) => !recorded.has(month))
      .map(([month, version]) => [month, linesFor(version.id).filter((row) => row.setAside)]),
  );
  const hasSetAsides = [...linesByMonth.values()].some((lines) => lines.length > 0);
  const bills = hasSetAsides
    ? await tx
        .select()
        .from(financeRecurringObligations)
        .where(eq(financeRecurringObligations.userId, userId))
    : [];
  const byId = new Map(bills.map((bill) => [bill.id, bill]));
  for (const [month, lines] of linesByMonth)
    if (
      lines.some((line) => !line.obligationId || byId.get(line.obligationId)?.status !== "active")
    )
      uncertain.add(month);
  const start = live[0];
  const last = live.at(-1);
  if (start && last) {
    const scope = {
      from: `${start}-01`,
      through: finalDayOfMonth(last),
      timezone,
      accountIds: input.accountIds,
      categoryIds: null,
      basis: "personal_cost" as const,
      includePending: false,
      subtractRefunds: true,
    };
    const ledger = await loadFinanceSpendingEvidence(tx, userId, asOf.toISOString(), scope);
    const spending = projectFinanceSpending(ledger, scope);
    const items = await tx
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.userId, userId));
    const selected = ledger.accounts.filter((account) =>
      input.accountIds ? input.accountIds.includes(account.id) : account.includeInPlanning,
    );
    const fresh =
      selected.length > 0 &&
      selected.every(
        (account) =>
          account.includeInPlanning &&
          account.currencyCode === "USD" &&
          (isFinanceExportProvider(account.provider)
            ? isFinanceAccountSourceIdentified(account, undefined) &&
              spendingPeriodVerification({
                account,
                userId,
                ...scope,
                asOf: asOf.toISOString(),
                intervals: ledger.coverageIntervals,
              }) !== null
            : isFinanceAccountSourceCurrent(
                account,
                items.find((item) => item.id === account.providerItemRecordId),
                asOf,
              )),
      );
    evidence = { coverage: spending.coverage, freshness: fresh ? "current" : "unavailable" };
    for (const bin of spending.bins) {
      if (recorded.has(bin.date.slice(0, 7))) continue;
      if (!fresh || bin.coverage !== "complete" || bin.provisional)
        uncertain.add(bin.date.slice(0, 7));
    }
    // A recorded match (including a subsequently reversed one) outranks an inferred
    // charge. Never resurrect a rejected payment by matching its merchant again.
    const occurrences = live.some((month) => linesByMonth.get(month)?.length)
      ? await createFinanceRecurringOccurrenceService({
          db,
          now: () => asOf,
        }).listFinanceRecurringOccurrences(userId, { from: scope.from, to: scope.through }, tx)
      : null;
    const decisions = new Set(
      occurrences?.matchEvents.flatMap((event) => (event.allocationId ? [event.allocationId] : [])),
    );
    const valid = new Map(
      occurrences?.occurrences.flatMap((occurrence) =>
        occurrence.matchIds.map((id) => [id, occurrence] as const),
      ),
    );
    const payments = new Map<string, { bill: string; cents: number }[]>();
    for (const event of occurrences?.matchEvents ?? []) {
      if (!event.allocationId) continue;
      const occurrence = valid.get(event.id);
      if (occurrence?.source.kind !== "obligation") continue;
      const rows = payments.get(event.allocationId) ?? [];
      rows.push({ bill: occurrence.source.id, cents: event.amountCents });
      payments.set(event.allocationId, rows);
    }
    const transactions = new Map(ledger.transactions.map((row) => [row.id, row]));
    for (const contribution of spending.contributions) {
      const month = contribution.date.slice(0, 7);
      const totals = spendingByMonth.get(month) ?? new Map<string | null, number>();
      totals.set(
        contribution.categoryId,
        (totals.get(contribution.categoryId) ?? 0) + contribution.netCents,
      );
      spendingByMonth.set(month, totals);
      const lines = linesByMonth.get(month);
      const charge = transactions.get(contribution.transactionId);
      if (!lines?.length || !charge || contribution.netCents <= 0) continue;
      const recorded = contribution.allocationId && decisions.has(contribution.allocationId);
      const linked =
        recorded && contribution.allocationId
          ? (payments.get(contribution.allocationId) ?? [])
          : [];
      const candidates = lines.filter((line) => {
        const bill = line.obligationId ? byId.get(line.obligationId) : undefined;
        if (bill?.status !== "active") return false;
        if (recorded) return linked.some((entry) => entry.bill === bill.id);
        return financeSetupChargeIsBill(
          {
            ...bill,
            currencyCode: bill.sourceCurrencyCode,
            anchorDate: bill.nextExpectedDate,
            expectedAmountCents: bill.expectedAmount,
            amountToleranceCents: bill.amountTolerance,
          },
          {
            ...charge,
            date: contribution.date,
            currencyCode: contribution.currencyCode,
            amountCents: charge.amount,
          },
        );
      });
      const [line] = candidates;
      if (!line) continue;
      if (candidates.length > 1 || linked.length > 1) {
        uncertain.add(month);
        continue;
      }
      const map = billPaymentsByMonth.get(month) ?? new Map<string, FinanceRolloverBillPayment[]>();
      const cents = Math.min(linked[0]?.cents ?? contribution.netCents, contribution.netCents);
      map.set(line.key, [
        ...(map.get(line.key) ?? []),
        { categoryId: contribution.categoryId, cents },
      ]);
      billPaymentsByMonth.set(month, map);
    }
    const plan = captureMonth ? byMonth.get(captureMonth) : null;
    if (
      captureMonth &&
      plan?.approvedAt &&
      plan.approvedByActorType &&
      plan.approvedByActorId &&
      plan.approvedAt <= asOf &&
      !uncertain.has(captureMonth) &&
      owner?.timezone &&
      selected.every((row) => row.ownershipType !== "unknown" && row.ownershipShareBps !== null)
    ) {
      const lines = linesFor(plan.id);
      const coverage = ledger.coverageIntervals.filter(
        (row) =>
          row.fromDate <= finalDayOfMonth(captureMonth) &&
          row.throughDate >= `${captureMonth}-01` &&
          row.currencyCode === "USD" &&
          row.evidenceRef.trim(),
      );
      const snapshot = closeBasisSchema.safeParse({
        month: captureMonth,
        observedAt: asOf.toISOString(),
        timezone,
        currency: "USD",
        accountIds: selected.map((row) => row.id).sort(),
        accountEvidence: selected.map((row) => ({
          id: row.id,
          revision: row.contextualRevision.toString(),
          ownershipShareBps: row.ownershipShareBps,
        })),
        plan: {
          id: plan.planId,
          resourcesCents: plan.expectedResources,
          budgetVersionId: plan.id,
          version: plan.version,
          approvedAt: plan.approvedAt.toISOString(),
          approvedByActorType: plan.approvedByActorType,
          approvedByActorId: plan.approvedByActorId,
          lines,
        },
        settings,
        activeGoalIds,
        coverage: coverage.map((row) => ({
          id: row.id,
          accountId: row.accountId,
          evidenceRef: row.evidenceRef,
          from: row.fromDate,
          through: row.throughDate,
          recordedAt: row.recordedAt.toISOString(),
        })),
        postings: spending.contributions
          .filter((item) => item.date.slice(0, 7) === captureMonth)
          .map((contribution) => {
            const txRow = transactions.get(contribution.transactionId);
            return {
              contribution,
              transactionRevision: txRow?.contextualRevision.toString(),
              reimbursementRevision: txRow?.reimbursementRelationshipRevision.toString(),
            };
          }),
        billPayments: lines
          .filter((row) => row.setAside)
          .map(({ key }) => [key, billPaymentsByMonth.get(captureMonth)?.get(key) ?? []]),
      });
      if (snapshot.success) basis = snapshot.data;
    }
  }
  const months: FinanceRolloverChainMonth[] = chainMonths.map((month) => {
    const version = byMonth.get(month);
    return {
      month,
      budget: version ? { id: version.id, version: version.version } : null,
      lines: version ? linesFor(version.id) : null,
      spendingByCategory: spendingByMonth.get(month) ?? new Map(),
      billPayments: version
        ? new Map(
            linesFor(version.id)
              .filter((line) => line.setAside)
              .map((line) => [line.key, billPaymentsByMonth.get(month)?.get(line.key) ?? []]),
          )
        : new Map(),
    };
  });
  const openingClose =
    recorded.get(shiftFinanceMonth(first ?? currentMonth, -1))?.close ?? undefined;
  const chain = projectFinanceRolloverChain({
    months,
    settings,
    activeGoalIds,
    recorded,
    openingClose,
  });
  const current = byMonth.get(currentMonth);
  const placed = current
    ? financeRolloverCarryIn(chain.carry, linesFor(current.id))
    : {
        lines: [],
        unplacedCarryInCents: [...chain.carry.lines.values()].reduce(
          (total, value) => total + value,
          0,
        ),
      };
  // An overrun can draw from a different line, so the whole continuous chain
  // depends on each earlier close. A missing budget resets that chain.
  const provisionalMonths: string[] = [];
  for (const month of chain.months) {
    if (month.revision) {
      provisionalMonths.length = 0;
      continue;
    }
    if (!month.budget) {
      provisionalMonths.length = 0;
      month.verification = "no_budget";
      continue;
    }
    if (uncertain.has(month.month)) provisionalMonths.push(month.month);
    month.verification = provisionalMonths.length ? "provisional" : "confirmed";
  }
  if (uncertain.has(currentMonth)) provisionalMonths.push(currentMonth);
  const projected = {
    budget: current ? { id: current.id, version: current.version } : null,
    lines: placed.lines
      .filter((line) => line.carriedInCents > 0)
      .map((line) => ({
        key: line.key,
        identity: financeRolloverLineIdentity(line),
        lineClass: financeRolloverLineClass(line),
        categoryId: line.categoryId ?? null,
        goalId: line.goalId ?? null,
        cents: line.carriedInCents,
      })),
    unplacedCents: placed.unplacedCarryInCents,
  };
  const read = financeBudgetRolloverReadSchema.parse({
    currentMonth,
    settings,
    accountIds: input.accountIds,
    months: chain.months,
    evidence: { ...evidence, provisionalMonths, recalculatedAt: asOf.toISOString() },
    ...(provisionalMonths.length
      ? {
          carriedIntoCurrent: { budget: projected.budget, lines: [], unplacedCents: 0 },
          provisionalCarry: projected,
        }
      : { carriedIntoCurrent: projected }),
  });
  return { read, basis };
}

/** Carried-in cents for this month's spending lines, by category. */
export function carriedInByCategory(read: FinanceBudgetRolloverRead, provisional = false) {
  const totals = new Map<string, number>();
  for (const line of (provisional ? read.provisionalCarry : read.carriedIntoCurrent)?.lines ?? [])
    if (line.categoryId && ["bill", "flexible", "set_aside"].includes(line.lineClass))
      totals.set(line.categoryId, (totals.get(line.categoryId) ?? 0) + line.cents);
  return totals;
}
