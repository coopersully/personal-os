import {
  type Database,
  financeAccounts,
  financeIncomeStreams,
  financeOnboardingStates,
  financeProviderItems,
  financeRecurringObligations,
  financeRecurringScheduleVersions,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import {
  addDays,
  classifyFinanceSpendingAccounts,
  dateIn,
  type FinanceBudgetResource,
  type FinanceLeftToSpend,
  type FinanceRecurringOccurrencesView,
  type FinanceSetupVerdict,
  financeAccountDroppedCode,
  financeAccountFeedsSpending,
  financeOwnedBalanceCents,
  financePaydaySources,
  financeSetupBillAnchor,
  financeSetupOccurrencesBetween,
  financeSpendingAccount,
  isAwaitedPay,
  nextPayCalendarDate,
  projectFinanceLeftToSpend,
  selectedBudgetPayday,
} from "@personal-os/domain";
import { and, eq, gte, inArray } from "drizzle-orm";
import { AppError } from "../errors.js";
import { financeProviderDuplicateGroups } from "./account-duplicate-service.js";
import { effectiveFinanceAccountSync } from "./account-source-current.js";
import { selectApplicableBudgetVersion } from "./applicable-budget.js";
import { readFinanceBalanceReconciliation } from "./balance-evidence.js";
import { protectedCashFloor, readBalanceReservations } from "./balance-reservations.js";
import { forecastCashflow } from "./cashflow.js";
import { readPaydayHolds } from "./payday-holds.js";
import { ownerPostingDay, readFinancePlanningDate } from "./posting-day.js";
import { accountsWithHistoryBlocks } from "./provider-history-gaps.js";
import { createFinanceRecurringOccurrenceService } from "./recurring-occurrence-service.js";

type Reader = Pick<Database, "select">;

export { readFinancePlanningDate } from "./posting-day.js";
/**
 * The owner's pay, bills and synced accounts in the shape the shared left-to-spend projection
 * reads. Setup uses connected accounts. A completed workspace also honors manual balances.
 */
export async function readFinanceLeftToSpendRows(
  tx: Reader,
  userId: string,
  at: Date,
  manual = false,
) {
  // A transaction holds one connection: read one after another, never concurrently.
  const streams = await tx
    .select()
    .from(financeIncomeStreams)
    .where(eq(financeIncomeStreams.userId, userId));
  const obligations = await tx
    .select({ bill: financeRecurringObligations, anchorDate: ownerPostingDay(userId) })
    .from(financeRecurringObligations)
    .leftJoin(
      financeTransactions,
      and(
        eq(financeTransactions.userId, userId),
        eq(financeTransactions.accountId, financeRecurringObligations.accountId),
        eq(financeTransactions.id, financeRecurringObligations.anchorTransactionId),
      ),
    )
    .where(eq(financeRecurringObligations.userId, userId));
  const accounts = await accountsWithHistoryBlocks(
    tx,
    await tx.select().from(financeAccounts).where(eq(financeAccounts.userId, userId)),
    at,
  );
  const items = await tx
    .select()
    .from(financeProviderItems)
    .where(eq(financeProviderItems.userId, userId));
  const itemMap = new Map(items.map((row) => [row.id, row]));
  const synced = accounts.filter((account) => account.provider === "plaid");
  // CSV wallets have no live balance. They cannot establish checking
  // liquidity. An actual bill or paycheck tied to one is still checked by
  // the source-reference guard and prevents a speculative verdict.
  const relevant = (
    manual
      ? accounts.filter((row) => row.provider === "manual" || row.provider === "plaid")
      : synced
  ).filter(
    (row) =>
      // An abandoned Link draft has never represented bank funds. A lost
      // connection with prior evidence must still block the projection.
      !(
        row.provider === "plaid" &&
        row.status === "needs_reauth" &&
        !row.providerItemRecordId &&
        !row.providerAccountId &&
        !row.providerItemId &&
        !row.lastSyncedAt &&
        row.balance === null
      ) &&
      row.syncErrorCode !== "finance_account_disconnected" &&
      row.syncErrorCode !== "finance_account_legacy_disconnected" &&
      // An investment the bank stopped sharing holds nothing Safe to spend counts.
      (row.syncErrorCode !== financeAccountDroppedCode || financeAccountFeedsSpending(row)),
  );
  const duplicates = new Set(
    financeProviderDuplicateGroups(relevant.filter((row) => row.includeInPlanning)).flat(),
  );
  const setupAccounts = relevant.map((account) => ({
    provider: account.provider,
    id: account.id,
    kind: account.kind,
    providerType: account.providerType ?? null,
    providerSubtype: account.providerSubtype ?? null,
    connectionId: account.providerItemRecordId ?? account.providerItemId ?? null,
    confirmedRole: account.confirmedRole,
    name: account.name,
    connected:
      account.status === "connected" ||
      (account.provider === "manual" && account.status === "manual"),
    syncCurrent:
      effectiveFinanceAccountSync(
        account,
        account.providerItemRecordId ? itemMap.get(account.providerItemRecordId) : undefined,
        at,
      ).state === "current",
    ownershipKnown:
      !duplicates.has(account.id) &&
      account.ownershipType !== "unknown" &&
      account.ownershipShareBps !== null,
    includeInPlanning: account.includeInPlanning,
    balanceCents: financeOwnedBalanceCents(
      account.balance,
      account.ownershipType === "unknown" ? null : account.ownershipShareBps,
    ),
    currencyCode: account.currencyCode,
  }));
  const accountsById = new Map(accounts.map((row) => [row.id, row]));
  const incomeStreams = streams.map((row) => ({
    id: row.id,
    revision: row.revision,
    displayName: row.displayName,
    payCalendarDays: row.payCalendarDays,
    cadence: row.cadence,
    expectedAmountCents: row.expectedAmount,
    nextExpectedDate: row.nextExpectedDate,
    lastObservedDate: row.lastObservedDate,
    reviewed: Boolean(row.setupPayReviewedAt),
    jobId: row.payrollJobId,
    transition: row.payrollTransition,
    accountId: row.accountId,
    currencyCode:
      row.sourceCurrencyCode ??
      (row.accountId ? (accountsById.get(row.accountId)?.currencyCode ?? null) : null),
    accountLabel: row.accountId ? (accountsById.get(row.accountId)?.name ?? null) : null,
    confidenceBasisPoints: row.confidence,
    status: row.status,
  }));
  const obligationRows = obligations.map(({ bill: row, anchorDate }) => ({
    accountId: row.accountId,
    currencyCode:
      row.sourceCurrencyCode ??
      (row.accountId ? (accountsById.get(row.accountId)?.currencyCode ?? null) : null),
    anchorDate: row.anchorTransactionId ? (anchorDate ?? row.lastObservedDate) : null,
    dueAnchorDate: financeSetupBillAnchor(row.nextExpectedDate, row.cadence, row.dueAnchorDate),
    id: row.id,
    revision: row.revision,
    displayName: row.displayName,
    merchant: row.merchant,
    merchantId: row.merchantId,
    kind: row.kind,
    cadence: row.cadence,
    expectedAmountCents: row.expectedAmount,
    amountToleranceCents: row.amountTolerance,
    nextExpectedDate: row.nextExpectedDate,
    status: row.status,
  }));
  return {
    synced,
    rawAccounts: relevant,
    accounts: setupAccounts,
    incomeStreams,
    /** Each stored schedule's payer and tolerance, to recognize its own deposit. */
    paySchedules: new Map(streams.map((row) => [row.id, row])),
    obligations: obligationRows,
    obligationRecords: obligations.map((row) => row.bill),
  };
}

type Facts = Awaited<ReturnType<typeof readFinanceLeftToSpendRows>>;
type Reason = Extract<FinanceSetupVerdict, { state: "unknown" }>["reason"];

export async function readPaydayBasis(db: Database, tx: Reader, userId: string, at: Date) {
  const today = await readFinancePlanningDate(tx, userId, at);
  const facts = await readFinanceLeftToSpendRows(tx, userId, at, true);
  return qualifyPayday(db, tx, userId, at, today, facts, false);
}

const cadenceDays: Record<string, number> = {
  weekly: 7,
  biweekly: 14,
  monthly: 31,
  quarterly: 92,
  yearly: 366,
};
/** How long a charge can take to post before its date counts as missed. */
const postingGraceDays = 5;

/**
 * Whether a detected bill nobody has confirmed could still take money from checking by payday. A
 * charge on a card is paid with the card, whose balance is already named as left out. One that
 * missed its date and the next one too was a pattern that ended, not a bill that is owed.
 */
export function pendingBillCouldBeDue(
  bill: { accountId: string | null; cadence: string; nextExpectedDate: string | null },
  accountKinds: ReadonlyMap<string, string>,
  today: string,
) {
  if (bill.accountId && accountKinds.get(bill.accountId) === "debt") return false;
  const cycle = cadenceDays[bill.cadence];
  if (!cycle || !bill.nextExpectedDate) return true;
  const late = (Date.parse(today) - Date.parse(bill.nextExpectedDate)) / 86_400_000;
  return late <= cycle + postingGraceDays;
}

/** Pay can be confirmed before the first bill review. Once setup is complete, only active
 * bills affect the verdict and a new suggestion cannot take a working estimate away. */
async function pendingSetupBills(tx: Reader, userId: string, facts: Facts, today: string) {
  const kinds = new Map(facts.rawAccounts.map((row) => [row.id, row.kind]));
  const candidates = facts.obligations.filter(
    (row) =>
      row.status === "needs_review" &&
      row.kind !== "savings" &&
      pendingBillCouldBeDue(row, kinds, today),
  );
  if (!candidates.length) return [];
  const [onboarding] = await tx
    .select({ completedAt: financeOnboardingStates.completedAt })
    .from(financeOnboardingStates)
    .where(eq(financeOnboardingStates.userId, userId))
    .limit(1);
  return onboarding?.completedAt ? [] : candidates;
}

/**
 * Whether money the size of an awaited paycheck already reached its account. The balance may then
 * hold the paycheck, so an estimate that says it is still waiting would offer it as spare.
 */
async function awaitedPayMayHaveArrived(
  tx: Reader,
  userId: string,
  awaited: readonly FinanceLeftToSpend["pay"][number][],
) {
  for (const row of awaited) {
    if (!row.accountId || !row.nextDate) return true;
    const from = addDays(row.nextDate, -3);
    const [deposit] = await tx
      .select({ id: financeTransactions.id })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          eq(financeTransactions.accountId, row.accountId),
          eq(financeTransactions.direction, "income"),
          gte(financeTransactions.amount, Math.ceil(row.amountCents / 2)),
          gte(ownerPostingDay(userId), from),
        ),
      )
      .limit(1);
    if (deposit) return true;
  }
  return false;
}

async function billReadStarts(
  tx: Reader,
  userId: string,
  bills: Pick<FinanceLeftToSpend["bills"][number], "id" | "nextDate">[],
  today: string,
) {
  const starts = new Map<string, string>();
  if (!bills.length) return starts;
  for (const row of bills) {
    if (row.nextDate && row.nextDate < today) starts.set(row.id, row.nextDate);
  }
  // A confirmed schedule may have a different date from the older source
  // or no legacy cursor at all. Include every open date since confirmation
  // without turning imported history before confirmation into arrears.
  const versions = await tx
    .select({
      id: financeRecurringScheduleVersions.obligationId,
      recordedAt: financeRecurringScheduleVersions.recordedAt,
      timezone: financeRecurringScheduleVersions.timezone,
      effectiveFrom: financeRecurringScheduleVersions.effectiveFrom,
      anchor: financeRecurringScheduleVersions.anchorLocalDate,
    })
    .from(financeRecurringScheduleVersions)
    .where(
      and(
        eq(financeRecurringScheduleVersions.userId, userId),
        inArray(
          financeRecurringScheduleVersions.obligationId,
          bills.map((row) => row.id),
        ),
      ),
    )
    .limit(1001);
  if (versions.length > 1000) return null;
  const coverage = new Map<string, string>();
  for (const version of versions) {
    if (!version.id) continue;
    const first = version.anchor > version.effectiveFrom ? version.anchor : version.effectiveFrom;
    const prior = coverage.get(version.id);
    if (!prior || first < prior) coverage.set(version.id, first);
    const recorded = dateIn(version.timezone, version.recordedAt);
    const start = [version.effectiveFrom, version.anchor, recorded].sort()[2] as string;
    if (start < (starts.get(version.id) ?? today)) starts.set(version.id, start);
  }
  // An overdue cursor before the first schedulable date is unresolved evidence.
  // Starting at the later version would silently drop that debt.
  for (const [id, start] of starts) {
    const first = coverage.get(id);
    if (first && start < first) return null;
  }
  return starts;
}

/**
 * Read disjoint date ranges inside the caller's snapshot. A paid occurrence can
 * be reversed later, so no earlier page may be skipped or treated as settled.
 * Bound both the number of reads and the total history the projection can use.
 */
async function readPaydaySchedule(
  db: Database,
  tx: Reader,
  userId: string,
  at: Date,
  starts: Map<string, string>,
  today: string,
  horizon: string,
) {
  const day = 86_400_000;
  const windowDays = 366;
  const maxWindows = 10;
  const first = Date.parse([today, ...starts.values()].sort()[0] as string);
  const end = Date.parse(horizon);
  if (!Number.isFinite(end - first) || end - first >= maxWindows * windowDays * day) return null;
  const { listFinanceRecurringOccurrences } = createFinanceRecurringOccurrenceService({
    db,
    now: () => at,
  });
  const occurrences: FinanceRecurringOccurrencesView["occurrences"] = [];
  const matchEvents: FinanceRecurringOccurrencesView["matchEvents"] = [];
  const versionGaps = new Map<
    string,
    FinanceRecurringOccurrencesView["unavailableSources"][number]["reason"]
  >();
  for (let start = first; start <= end; start += windowDays * day) {
    const from = new Date(start).toISOString().slice(0, 10);
    const to = new Date(Math.min(end, start + (windowDays - 1) * day)).toISOString().slice(0, 10);
    const page = await listFinanceRecurringOccurrences(userId, { from, to }, tx).catch(
      (error: unknown) => {
        if (error instanceof AppError && error.code === "conflict") return null;
        throw error;
      },
    );
    if (
      !page ||
      occurrences.length + page.occurrences.length > 5000 ||
      matchEvents.length + page.matchEvents.length > 10000
    )
      return null;
    occurrences.push(...page.occurrences);
    matchEvents.push(...page.matchEvents);
    for (const { source, reason } of page.unavailableSources) {
      // An old bill must not drag historical income schedules into today's forecast.
      const relevantFrom = source.kind === "income" ? today : (starts.get(source.id) ?? today);
      if (to >= relevantFrom) versionGaps.set(`${source.kind}:${source.id}`, reason);
    }
  }
  return { occurrences, matchEvents, versionGaps };
}

/** All amounts are integer cents. Explicit versioned schedules supersede the
 * reviewed next-date projection. A broken version must never fall back to it. */
export async function qualifyPayday(
  db: Database,
  tx: Reader,
  userId: string,
  at: Date,
  today: string,
  facts: Facts,
  preview: boolean,
) {
  const accounts = facts.rawAccounts;
  const accountKinds = new Map(accounts.map((row) => [row.id, row.kind]));
  const split = classifyFinanceSpendingAccounts(accounts.map(financeSpendingAccount));
  const spendingAccounts = accounts.filter(
    (account) =>
      split.spendingIds.includes(account.id) && ["manual", "connected"].includes(account.status),
  );
  // Names of spending accounts whose posted transactions do not explain the bank's balance.
  const unreconciledAccounts: string[] = [];
  const base = { asOf: at, today, accounts, split, spendingAccounts, facts, unreconciledAccounts };
  const left: FinanceLeftToSpend = projectFinanceLeftToSpend({
    asOf: today,
    ...facts,
    // Setup previews the bills it still has to ask about, but only those checking could owe.
    obligations: facts.obligations.filter(
      (row) =>
        row.status === "active" || (preview && pendingBillCouldBeDue(row, accountKinds, today)),
    ),
  });
  const unavailable = (reason: Reason) => ({
    ...base,
    horizon: null,
    forecast: null,
    depositBeforePayday: false,
    left: { ...left, verdict: { state: "unknown", reason } as const },
  });
  if (left.verdict.state === "unknown") return unavailable(left.verdict.reason);
  const ids = spendingAccounts.map((account) => account.id);
  if (!ids.length) return unavailable("no_spending_account");
  // A balance the ledger cannot explain is withheld, not spent from.
  for (const check of await readFinanceBalanceReconciliation(tx, userId, today, spendingAccounts))
    if (check.state === "broken")
      unreconciledAccounts.push(
        spendingAccounts.find((account) => account.id === check.accountId)?.name ?? "An account",
      );
  if (unreconciledAccounts.length) return unavailable("balance_review");
  const { pay, landsInSavings } = financePaydaySources(left.pay, split);
  const approved = await selectApplicableBudgetVersion(tx, userId, today.slice(0, 7));
  const chosen = approved && selectedBudgetPayday(approved.resources as FinanceBudgetResource[]);
  // A budget outlives the job it was made with. Once that pay ends, the next confirmed payday counts.
  const selected = left.pastPay.some((row) => row.id === chosen) ? null : chosen;
  const awaited = pay.filter((row) => isAwaitedPay(row, today));
  const awaitedIds = new Set(awaited.map((row) => row.id));
  const waitingForPay = selected ? awaitedIds.has(selected) : awaited.length > 0;
  const horizon = waitingForPay
    ? today
    : selected
      ? pay.find((row) => row.id === selected)?.nextDate
      : left.verdict.untilDate;
  if (
    !horizon ||
    (horizon <= today && !waitingForPay) ||
    Date.parse(horizon) - Date.parse(today) > 365 * 86400000
  )
    return unavailable("no_payday");
  if (pay.some((row) => !row.nextDate || (row.nextDate <= today && !awaitedIds.has(row.id))))
    return unavailable("unconfirmed_schedule");
  if (await awaitedPayMayHaveArrived(tx, userId, awaited))
    return unavailable("unconfirmed_schedule");
  const through = new Date(Date.parse(horizon) + 86400000).toISOString().slice(0, 10);
  if (facts.incomeStreams.length > 1000 || facts.obligations.length > 1000)
    return unavailable("unconfirmed_schedule");
  // A confirmed bill only advances after settlement. Walk back to its
  // outstanding due date without pulling other bills or old paychecks back
  // into this forecast. Fail closed if the full range cannot be inspected.
  const candidates = await pendingSetupBills(tx, userId, facts, today);
  const readBills = preview
    ? left.bills
    : [...left.bills, ...candidates.map((row) => ({ id: row.id, nextDate: row.nextExpectedDate }))];
  const starts = await billReadStarts(tx, userId, readBills, today);
  if (!starts) return unavailable("unconfirmed_schedule");
  const schedule = await readPaydaySchedule(db, tx, userId, at, starts, today, horizon);
  if (!schedule) return unavailable("unconfirmed_schedule");
  const { versionGaps } = schedule;
  const current = schedule.occurrences.filter((row) => row.inCurrentSchedule);
  const billReviewRequired = candidates.some((bill) => {
    if (versionGaps.has(`obligation:${bill.id}`))
      return bill.nextExpectedDate !== null && bill.nextExpectedDate <= horizon;
    const start = starts.get(bill.id) ?? today;
    return current.some(
      (event) =>
        event.source.kind === "obligation" &&
        event.source.id === bill.id &&
        event.localDate >= start &&
        event.remainingExpectedCents !== 0,
    );
  });
  if (!preview && billReviewRequired) return unavailable("unconfirmed_schedule");
  const billEvents: { key: string; name: string; date: string; amountCents: number }[] = [];
  const income: { date: string; amount: number; kind: "income" }[] = [];
  const matched = new Set<string>();
  const anchors = new Map(
    facts.obligations.map((row) => [row.id, row.dueAnchorDate ?? row.anchorDate]),
  );
  const adjustedBills = new Map<
    string,
    { amountCents: number; nextDate: string; outstanding: true } | null
  >();
  for (const row of [...left.bills, ...pay]) {
    const isPay = "steady" in row;
    // A bill charged to a card is paid with the card, so it takes nothing from checking.
    if (!isPay && row.accountId && accountKinds.get(row.accountId) === "debt") continue;
    const gap = versionGaps.get((isPay ? "income:" : "obligation:") + row.id);
    if (gap && gap !== "unconfirmed_schedule") return unavailable("unconfirmed_schedule");
    if (!row.accountId || row.currencyCode !== "USD") return unavailable("missing_source");
    // Late pay is never counted as money until its deposit is matched.
    if (isPay && awaitedIds.has(row.id)) continue;
    if (gap === "unconfirmed_schedule") {
      if (!row.nextDate || row.cadence === "irregular") return unavailable("unconfirmed_schedule");
      // A bill just past its date is still owed. One a whole cycle late needs the person.
      const late = (Date.parse(today) - Date.parse(row.nextDate)) / 86_400_000;
      if (late > 0 && (isPay || late >= (cadenceDays[row.cadence] ?? 0)))
        return unavailable("unconfirmed_schedule");
      if (isPay) {
        const dates = payDatesThrough(row.nextDate, row.cadence, row.payCalendarDays, horizon);
        if (!dates) return unavailable("unconfirmed_schedule");
        if (!landsInSavings)
          for (const date of dates) income.push({ date, amount: row.amountCents, kind: "income" });
      } else {
        for (const date of financeSetupOccurrencesBetween(
          row.nextDate,
          row.cadence,
          late > 0 ? row.nextDate : today,
          through,
          anchors.get(row.id),
        ))
          billEvents.push({
            key: `${row.id}:${date}`,
            name: row.name,
            date,
            amountCents: row.amountCents,
          });
        if (late > 0)
          adjustedBills.set(row.id, {
            amountCents: row.amountCents,
            nextDate: row.nextDate,
            outstanding: true,
          });
      }
      continue;
    }
    const start = isPay ? today : (starts.get(row.id) ?? today);
    const occurrences = current.filter(
      (event) =>
        event.source.id === row.id &&
        event.source.kind === (isPay ? "income" : "obligation") &&
        event.localDate >= start,
    );
    if (!isPay && (occurrences.length || (row.nextDate && row.nextDate <= horizon))) {
      const due = occurrences
        .filter((event) => event.remainingExpectedCents)
        .sort((a, b) => a.localDate.localeCompare(b.localDate))[0];
      adjustedBills.set(
        row.id,
        due?.remainingExpectedCents
          ? { amountCents: due.remainingExpectedCents, nextDate: due.localDate, outstanding: true }
          : null,
      );
    }
    for (const event of occurrences) {
      if (
        event.matchState === "invalidated" ||
        event.amountBasis !== "fixed" ||
        event.remainingExpectedCents === null ||
        event.currencyCode !== "USD" ||
        event.accountId !== row.accountId
      )
        return unavailable("unconfirmed_schedule");
      for (const id of event.matchIds) matched.add(id);
      if (!event.remainingExpectedCents) continue;
      if (isPay) {
        // Pay that lands in savings marks the day. It never becomes money to spend by itself.
        if (!landsInSavings)
          income.push({
            date: event.localDate,
            amount: event.remainingExpectedCents,
            kind: "income",
          });
      } else
        billEvents.push({
          key: event.key,
          name: row.name,
          date: event.localDate,
          amountCents: event.remainingExpectedCents,
        });
    }
    if (
      isPay &&
      row.nextDate === horizon &&
      !occurrences.some((event) => event.localDate === horizon && event.remainingExpectedCents)
    )
      return unavailable("unconfirmed_schedule");
  }
  // A paid or partially matched occurrence must not reappear in the Glance as a full bill.
  left.bills = left.bills.flatMap((bill) => {
    const current = adjustedBills.get(bill.id);
    return current === null ? [] : [{ ...bill, ...current }];
  });
  const events = schedule.matchEvents.filter((row) => matched.has(row.id));
  const allocationIds = events.flatMap((row) => (row.allocationId ? [row.allocationId] : []));
  const allocations = allocationIds.length
    ? await tx
        .select()
        .from(financeTransactionAllocations)
        .where(
          and(
            eq(financeTransactionAllocations.userId, userId),
            inArray(financeTransactionAllocations.id, allocationIds),
          ),
        )
    : [];
  const actualIds = events.map(
    (row) =>
      row.incomeTransactionId ?? allocations.find((a) => a.id === row.allocationId)?.transactionId,
  );

  const matchedIds = actualIds.filter((id): id is string => !!id);
  if (matchedIds.length !== events.length || matched.size !== events.length)
    return unavailable("balance_review");
  const reservations = await readBalanceReservations(
    tx,
    userId,
    at,
    accounts,
    ids,
    today,
    horizon,
    matchedIds,
  );
  if ("reason" in reservations) return unavailable(reservations.reason);
  const floor = protectedCashFloor(spendingAccounts, reservations.basisByAccount, at);
  if (floor === null) return unavailable("balance_review");
  const pendingCents = [...reservations.pendingReservations.values()].reduce(
    (sum, row) => sum + row.cents,
    0,
  );
  const reflectedCents = events.reduce(
    (sum, event, i) =>
      sum + (reservations.reflectedDebits.has(matchedIds[i] as string) ? event.amountCents : 0),
    0,
  );
  billEvents.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const obligations = billEvents.map((event) => ({
    // Reserve overdue debits immediately, keeping the actual due date for display.
    date: event.date < today ? today : event.date,
    amount: event.amountCents,
    kind: "obligation" as const,
  }));
  const cash = left.verdict.balanceCents;
  const forecast = forecastCashflow({
    asOf: today,
    cash: cash - pendingCents,
    horizon,
    income,
    obligations,
  });
  const spending = spendingAccounts.map((row) => ({
    id: row.id,
    name: row.name,
    shareBps: row.ownershipShareBps ?? 0,
    amountCents: financeOwnedBalanceCents(row.balance, row.ownershipShareBps) ?? 0,
    asOf: (row.lastSyncedAt ?? row.updatedAt).toISOString(),
  }));
  if (cash !== spending.reduce((sum, row) => sum + row.amountCents, 0))
    return unavailable("missing_source");
  // A hold only sets aside what is there: a later shortfall is the bills' story, not the hold's.
  const room = forecast.lowestBalance - (floor ?? 0);
  const heldCents = Math.min(
    (await readPaydayHolds(tx, userId, today, ids)).reduce((sum, row) => sum + row.amount, 0),
    Math.max(0, room),
  );
  const { waitingForPay: _shared, ...shared } = left.verdict;
  const verdict: FinanceSetupVerdict = {
    ...shared,
    ...(waitingForPay ? { waitingForPay: true } : {}),
    untilDate: horizon,
    // A selected payday can be later than another deposit. The forecast reserves every
    // same-day debit first and never lets a future deposit raise today's spending limit.
    amountCents: room - heldCents,
    ...(heldCents ? { heldCents } : {}),
    ...(floor !== undefined ? { protectedFloorCents: floor } : {}),
    ...(billReviewRequired ? { billReviewRequired: true } : {}),
    billsBeforePaydayCents: forecast.upcomingObligations,
    billsBeforePaydayCount: billEvents.length,
    spendingAccounts: spending,
    remainingBills: billEvents,
    pendingCents,
    reflectedCents,
  };
  return {
    ...base,
    horizon,
    forecast,
    left: { ...left, verdict },
    depositBeforePayday: income.some((event) => event.date < horizon),
  };
}

/** Called only inside the bounded (one year) projection. Never guess a
 * second payday from a single date or roll a month-end anchor into the 28th. */
export function payDatesThrough(
  first: string,
  cadence: string,
  days: readonly number[] | null | undefined,
  horizon: string,
) {
  const dates: string[] = [];
  const anchors = days ?? (cadence === "monthly" ? [Number(first.slice(8))] : null);
  let date = first;
  while (date <= horizon) {
    dates.push(date);
    if (date === horizon) break;
    const next = nextPayCalendarDate(date, cadence, anchors);
    if (!next || next <= date || dates.length > 54) return null;
    date = next;
  }
  return dates;
}
