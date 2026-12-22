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
  type FinanceMonthCloseBlocker,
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
import { readBalanceProvenPeriods } from "./balance-evidence.js";
import { type CloseBasis, closeBasisSchema, readRecordedCloses } from "./budget-close-snapshot.js";
import { budgetPlanningDate } from "./budget-plan-projection.js";
import type { FinanceTransaction } from "./context.js";
import { createFinanceRecurringOccurrenceService } from "./recurring-occurrence-service.js";
import { projectFinanceSpending } from "./spending-contributions.js";
import { spendingDateCoverage, spendingPeriodVerification } from "./spending-coverage.js";
import { loadFinanceSpendingEvidence } from "./spending-evidence.js";
import { spendingQualificationsForScope } from "./spending-qualification-scope.js";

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

/** Reads never create a close. Recorded months are final. Others stay posted-only projections. */
export async function readFinanceBudgetRollover(
  input: RolloverInput,
): Promise<FinanceBudgetRolloverRead> {
  const month = input.month ?? (await planningMonth(input.tx, input.userId, input.asOf));
  const closes = await readRecordedCloses(
    input.tx,
    input.userId,
    shiftFinanceMonth(month, -financeRolloverLookbackMonths - 1),
    shiftFinanceMonth(month, -1),
  );
  const recorded = new Map([...closes].map(([key, value]) => [key, value.result]));
  return (await projectBudgetHistory({ ...input, month }, recorded)).read;
}

async function planningMonth(tx: Reader, userId: string, asOf: Date) {
  const [owner] = await tx
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId));
  return budgetPlanningDate(asOf, owner?.timezone ?? "UTC").slice(0, 7);
}

const blockerMessages = {
  month_open: "This month hasn't finished posting.",
  approved_budget_missing: "This month has no approved budget with a recorded approver.",
  source_not_current: "Sync or reconnect these accounts so their posted activity is current.",
  posted_history_unproven:
    "The bank's balances don't yet prove these accounts hold every posted transaction. Sync them, or check a statement for the month.",
  ownership_unknown: "Say how much of these accounts is yours.",
  unresolved_transactions: "Resolve these transfers, splits, refunds or currencies first.",
  set_aside_unlinked: "Link each set-aside to an active bill.",
  bill_match_ambiguous: "Choose which bill these payments belong to.",
  plan_incomplete: "The approved budget or its evidence doesn't add up.",
} as const;

/** Collects every reason a month can't be confirmed, once each. */
function createDoubts() {
  const months = new Map<string, Map<keyof typeof blockerMessages, FinanceMonthCloseBlocker>>();
  return {
    has: (month: string) => months.has(month),
    add(
      month: string,
      code: keyof typeof blockerMessages,
      detail: { accounts?: { id: string; name: string }[]; sourceIds?: string[] } = {},
    ) {
      const codes = months.get(month) ?? new Map();
      months.set(month, codes);
      const blocker = codes.get(code) ?? { code, message: blockerMessages[code] };
      codes.set(code, blocker);
      for (const account of detail.accounts ?? []) {
        blocker.accounts ??= [];
        if (!blocker.accounts.some((row: { id: string }) => row.id === account.id))
          blocker.accounts.push({ id: account.id, name: account.name });
      }
      if (detail.sourceIds?.length)
        blocker.sourceIds = [...new Set([...(blocker.sourceIds ?? []), ...detail.sourceIds])];
    },
    list: (month: string): FinanceMonthCloseBlocker[] => [...(months.get(month)?.values() ?? [])],
  };
}

/**
 * The caller supplies recorded closes from the same transaction. `captureMonth` also returns that
 * month's close basis, or every blocker when it can't be verified.
 */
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
  const uncertain = createDoubts();
  const uncategorized = { count: 0, netCents: 0 };
  let evidence: FinanceBudgetRolloverRead["evidence"] = { coverage: "none", freshness: null };
  // A close replays only its own month's evidence; the preceding approval decides its carry.
  const live = chainMonths.filter(
    (month) =>
      !recorded.has(month) && byMonth.has(month) && (!captureMonth || month === captureMonth),
  );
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
  for (const [month, lines] of linesByMonth) {
    const unlinked = lines.filter(
      (line) => !line.obligationId || byId.get(line.obligationId)?.status !== "active",
    );
    if (unlinked.length)
      uncertain.add(month, "set_aside_unlinked", {
        sourceIds: unlinked.map((line) => line.allocationId),
      });
  }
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
    const evidenceRead = await loadFinanceSpendingEvidence(tx, userId, asOf.toISOString(), scope);
    const selected = evidenceRead.accounts.filter((account) =>
      input.accountIds ? input.accountIds.includes(account.id) : account.includeInPlanning,
    );
    // A statement someone checked proves a month. So do the bank's own balances around it.
    const ledger = {
      ...evidenceRead,
      coverageIntervals: [
        ...evidenceRead.coverageIntervals,
        ...(await readBalanceProvenPeriods(
          tx,
          { userId, timezone, today: budgetPlanningDate(asOf, timezone) },
          selected,
          live.map((month) => ({ from: `${month}-01`, through: finalDayOfMonth(month) })),
        )),
      ],
    };
    const spending = projectFinanceSpending(ledger, scope);
    const items = await tx
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.userId, userId));
    const stale = selected.filter(
      (account) =>
        !(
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
              ))
        ),
    );
    const fresh = selected.length > 0 && !stale.length;
    evidence = { coverage: spending.coverage, freshness: fresh ? "current" : "unavailable" };
    for (const bin of spending.bins) {
      const month = bin.date.slice(0, 7);
      // Name each account and record only for the month being closed.
      if (recorded.has(month) || (uncertain.has(month) && month !== captureMonth)) continue;
      if (!fresh) uncertain.add(month, "source_not_current", { accounts: stale });
      if (bin.future || bin.provisional) uncertain.add(month, "month_open");
      if (bin.coverage === "complete") continue;
      const unproven = selected.filter(
        (account) =>
          spendingDateCoverage({
            userId,
            accounts: [account],
            date: bin.date,
            timezone,
            asOf: asOf.toISOString(),
            intervals: ledger.coverageIntervals,
          }) !== "complete",
      );
      if (unproven.length) uncertain.add(month, "posted_history_unproven", { accounts: unproven });
    }
    for (const month of live) {
      if (uncertain.has(month) && month !== captureMonth) continue;
      const unresolved = spendingQualificationsForScope(
        ledger,
        { ...scope, from: `${month}-01`, through: finalDayOfMonth(month) },
        spending.qualifications,
      );
      if (unresolved.length)
        uncertain.add(month, "unresolved_transactions", {
          sourceIds: unresolved.flatMap((row) => row.sourceIds),
        });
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
      if (month === captureMonth && !contribution.categoryId) {
        uncategorized.count += 1;
        uncategorized.netCents += contribution.netCents;
      }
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
        uncertain.add(month, "bill_match_ambiguous", { sourceIds: [contribution.transactionId] });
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
    const unowned = selected.filter(
      (row) => row.ownershipType === "unknown" || row.ownershipShareBps === null,
    );
    if (captureMonth && unowned.length)
      uncertain.add(captureMonth, "ownership_unknown", { accounts: unowned });
    if (
      captureMonth &&
      plan?.approvedAt &&
      plan.approvedByActorType &&
      plan.approvedByActorId &&
      plan.approvedAt <= asOf &&
      !uncertain.has(captureMonth)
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
      else uncertain.add(captureMonth, "plan_incomplete");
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
  if (captureMonth && !basis && !uncertain.has(captureMonth))
    uncertain.add(captureMonth, "approved_budget_missing");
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
  return {
    read,
    basis,
    capture: captureMonth
      ? {
          approved: byMonth.has(captureMonth),
          blockers: uncertain.list(captureMonth),
          priorBudgeted: byMonth.has(earliest),
          uncategorized,
        }
      : null,
  };
}

/** Carried-in cents for this month's spending lines, by category. */
export function carriedInByCategory(read: FinanceBudgetRolloverRead, provisional = false) {
  const totals = new Map<string, number>();
  for (const line of (provisional ? read.provisionalCarry : read.carriedIntoCurrent)?.lines ?? [])
    if (line.categoryId && ["bill", "flexible", "set_aside"].includes(line.lineClass))
      totals.set(line.categoryId, (totals.get(line.categoryId) ?? 0) + line.cents);
  return totals;
}
