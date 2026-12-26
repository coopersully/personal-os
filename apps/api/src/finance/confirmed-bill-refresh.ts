import {
  type Database,
  financeAccounts,
  financeOccurrenceMatchEvents,
  financeRecurringObligations,
  financeRecurringScheduleVersions,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import {
  type FinanceRecurringOccurrencesView,
  financeSetupBillAnchor,
  financeSetupNextDateAfter,
} from "@personal-os/domain";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { isCreditCardPaymentMovement } from "./card-payment.js";
import { activeLinks } from "./ledger-relationships.js";
import { normalizedMerchant } from "./merchant-identity.js";
import { createFinanceRecurringOccurrenceService } from "./recurring-occurrence-service.js";
import { scheduleTermsRevision } from "./schedule-revision.js";

type Bill = typeof financeRecurringObligations.$inferSelect;
type Charge = typeof financeTransactions.$inferSelect;
const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

/** A posting delay is not a change to the due date. Keep a month-end anchor
 * across shorter months, but respect an explicitly corrected next date. */
function nextBillDate(bill: Bill, due: string, anchor: string) {
  if (bill.cadence === "irregular") return null;
  const next = financeSetupNextDateAfter(due, bill.cadence, shift(due, 1), anchor);
  return next > due ? next : null;
}

/** Tax rounding does not make it another bill. A real price change or part payment still waits. */
const chargeTolerance = (amount: number) => Math.max(5, Math.round(amount * 0.005));

const daysAfter = (date: string, due: string) => (Date.parse(date) - Date.parse(due)) / 86400000;

/** A usual posting delay. */
const onTime = (bill: Bill, row: Charge, due: string) =>
  Math.abs(daysAfter(row.transactionDate, due)) <= (bill.cadence === "weekly" ? 2 : 3);

/** Up to a week off, for bills a month or more apart. An early charge counts only once the due
 * date has passed without one, because it could belong to a date the person just moved. */
function offSchedule(bill: Bill, row: Charge, due: string, today: string) {
  const days = daysAfter(row.transactionDate, due);
  return (
    ["monthly", "quarterly", "yearly"].includes(bill.cadence) &&
    Math.abs(days) <= 7 &&
    (days > 0 || daysAfter(today, due) > 3)
  );
}

function sameCharge(
  bill: Bill,
  row: Pick<Bill, "accountId" | "merchant" | "merchantId"> & { amount: number },
) {
  if (
    row.accountId !== bill.accountId ||
    Math.abs(row.amount - bill.expectedAmount) > chargeTolerance(bill.expectedAmount)
  )
    return false;
  if (bill.merchantId && row.merchantId) return bill.merchantId === row.merchantId;
  const key = normalizedMerchant(bill.merchant);
  return !!key && normalizedMerchant(row.merchant) === key;
}

export async function advanceConfirmedBills(
  db: Database,
  tx: Pick<Database, "select" | "update">,
  userId: string,
  today: string,
  now: () => Date,
  obligations: Bill[],
  transactions: Charge[],
): Promise<Array<{ before: Bill; saved: Bill; receipt: Charge }>> {
  const through = shift(today, 3);
  const bills = obligations.filter(
    (row) =>
      row.source === "user" &&
      row.status === "active" &&
      row.cadence !== "irregular" &&
      row.accountId &&
      row.nextExpectedDate &&
      row.nextExpectedDate <= through,
  );
  if (!bills.length) return [];
  if (tx === db)
    return db.transaction((executor) =>
      advanceConfirmedBills(db, executor, userId, today, now, obligations, transactions),
    );
  const accounts = await tx
    .select({ id: financeAccounts.id, currencyCode: financeAccounts.currencyCode })
    .from(financeAccounts)
    .where(eq(financeAccounts.userId, userId));
  const currencies = new Map(accounts.map((row) => [row.id, row.currencyCode]));
  const versions = await tx
    .select({
      id: financeRecurringScheduleVersions.id,
      obligationId: financeRecurringScheduleVersions.obligationId,
      anchor: financeRecurringScheduleVersions.anchorLocalDate,
      cadence: financeRecurringScheduleVersions.cadence,
    })
    .from(financeRecurringScheduleVersions)
    .where(
      and(
        eq(financeRecurringScheduleVersions.userId, userId),
        isNotNull(financeRecurringScheduleVersions.obligationId),
      ),
    );
  const versioned = new Set(versions.map((row) => row.obligationId));
  const calendars = new Map(versions.map((row) => [row.id, row]));
  // A charge allocated to a dated occurrence must never advance another series
  // by merchant similarity. Only current, fully matched occurrences advance it.
  const events = versioned.size
    ? await tx
        .select({
          id: financeOccurrenceMatchEvents.id,
          transactionId: financeTransactionAllocations.transactionId,
        })
        .from(financeOccurrenceMatchEvents)
        .innerJoin(
          financeTransactionAllocations,
          and(
            eq(financeTransactionAllocations.id, financeOccurrenceMatchEvents.allocationId),
            eq(financeTransactionAllocations.userId, userId),
          ),
        )
        .where(
          and(
            eq(financeOccurrenceMatchEvents.userId, userId),
            sql`not exists (select 1 from ${financeOccurrenceMatchEvents} reversal where reversal.user_id=${financeOccurrenceMatchEvents.userId} and reversal.reverses_match_id=${financeOccurrenceMatchEvents.id})`,
          ),
        )
    : [];
  const booked = new Set(events.map((row) => row.transactionId));
  const byId = new Map(transactions.map((row) => [row.id, row]));
  const matched = new Map(events.map((row) => [row.id, byId.get(row.transactionId)]));
  let schedule: FinanceRecurringOccurrencesView | undefined;
  if (bills.some((row) => versioned.has(row.id))) {
    const from = shift(through, -365);
    schedule = await createFinanceRecurringOccurrenceService({ db, now })
      .listFinanceRecurringOccurrences(userId, { from, to: through }, tx)
      .catch((error: unknown) => {
        if (!(error instanceof AppError) || error.code !== "conflict") throw error;
        return undefined;
      });
  }
  const byAccount = new Map<string, Charge[]>();
  for (const row of transactions) {
    if (
      row.pending ||
      row.transactionDate > today ||
      row.direction !== "expense" ||
      row.amount <= 0 ||
      row.transferGroupId ||
      // A possible transfer still counts here: the person confirmed this payee as a bill, and a
      // transfer that was actually linked is dropped below.
      !["not_applicable", "candidate"].includes(row.reconciliationStatus) ||
      !row.currencyCode ||
      row.currencyCode !== currencies.get(row.accountId) ||
      booked.has(row.id) ||
      isCreditCardPaymentMovement(row, true)
    )
      continue;
    const rows = byAccount.get(row.accountId) ?? [];
    rows.push(row);
    byAccount.set(row.accountId, rows);
  }
  const twins = (bill: Bill) =>
    obligations.some(
      (row) =>
        row.id !== bill.id &&
        row.source === "user" &&
        row.status === "active" &&
        sameCharge(bill, { ...row, amount: row.expectedAmount }),
    );
  const claimed = new Map<string, number>();
  const advances = [];
  for (const bill of bills) {
    const currency = bill.accountId && currencies.get(bill.accountId);
    if (
      !bill.accountId ||
      !currency ||
      (bill.sourceCurrencyCode && bill.sourceCurrencyCode !== currency) ||
      !bill.nextExpectedDate
    )
      continue;
    const history = byAccount.get(bill.accountId) ?? [];
    const anchor =
      (bill.anchorTransactionId && byId.get(bill.anchorTransactionId)?.transactionDate) ||
      bill.lastObservedDate ||
      bill.nextExpectedDate;
    let due = bill.nextExpectedDate;
    let last = bill.lastObservedDate;
    let kept = bill.dueAnchorDate;
    const steps: { receipt: Charge; evidence: string[]; next: string; kept: string }[] = [];
    while (due <= through) {
      let receipt: Charge | undefined;
      let calendarAnchor = anchor;
      let evidence: string[] = [];
      if (versioned.has(bill.id)) {
        const occurrence = schedule?.occurrences.find(
          (item) =>
            item.source.kind === "obligation" &&
            item.source.id === bill.id &&
            item.inCurrentSchedule &&
            item.localDate === due,
        );
        if (
          occurrence?.matchState !== "matched" ||
          occurrence.currencyCode !== currency ||
          occurrence.accountId !== bill.accountId ||
          occurrence.expectedAmountCents !== bill.expectedAmount
        )
          break;
        const calendar = calendars.get(occurrence.scheduleVersionId);
        if (!calendar || calendar.cadence !== bill.cadence) break;
        calendarAnchor = calendar.anchor;
        const postings = occurrence.matchIds.map((id) => matched.get(id));
        if (postings.some((row) => !row || row.transactionDate > today)) break;
        evidence = postings.flatMap((row) => (row ? [row.id] : []));
        receipt = postings
          .sort((a, b) => (a?.transactionDate ?? "").localeCompare(b?.transactionDate ?? ""))
          .at(-1);
      } else {
        const later = history.filter(
          (row) => (!last || row.transactionDate > last) && sameCharge(bill, row),
        );
        let near = later.filter((row) => onTime(bill, row, due));
        // Two bills alike in payee and amount are told apart only by their dates.
        if (!near.length && !twins(bill))
          near = later.filter((row) => offSchedule(bill, row, due, today));
        const exact = near.filter((row) => row.amount === bill.expectedAmount);
        const candidates = exact.length ? exact : near;
        for (const row of candidates) claimed.set(row.id, (claimed.get(row.id) ?? 0) + 1);
        if (candidates.length !== 1) break;
        receipt = candidates[0];
      }
      if (!receipt) break;
      // The charge can post late, so its own date never becomes the day the bill is due.
      kept = financeSetupBillAnchor(due, bill.cadence, kept, calendarAnchor) ?? due;
      const next = nextBillDate(bill, due, kept);
      if (!next) break;
      steps.push({ receipt, evidence: evidence.length ? evidence : [receipt.id], next, kept });
      last = receipt.transactionDate;
      due = next;
    }
    if (steps.length) advances.push({ bill, steps });
  }
  if (!advances.length) return [];
  // The original refresh read can predate a provider removal, transfer link or
  // user correction. Recheck only the selected evidence under stable row locks.
  const ids = [
    ...new Set(advances.flatMap(({ steps }) => steps.flatMap(({ evidence }) => evidence))),
  ].sort();
  const valid = new Set<string>();
  for (let i = 0; i < ids.length; i += 500) {
    const batch = ids.slice(i, i + 500);
    const rows = await tx
      .select()
      .from(financeTransactions)
      .where(and(eq(financeTransactions.userId, userId), inArray(financeTransactions.id, batch)))
      .orderBy(financeTransactions.id)
      .for("share");
    for (const row of rows) {
      const seen = byId.get(row.id);
      if (
        seen &&
        !row.pending &&
        seen.contextualRevision === row.contextualRevision &&
        seen.reimbursementRelationshipRevision === row.reimbursementRelationshipRevision
      )
        valid.add(row.id);
    }
    for (const link of await activeLinks(tx, userId, batch))
      for (const id of link.transactionIds) valid.delete(id);
  }
  const updated = [];
  for (const { bill, steps } of advances) {
    const ambiguous = steps.findIndex(
      ({ receipt, evidence }) =>
        evidence.some((id) => !valid.has(id)) || (claimed.get(receipt.id) ?? 0) > 1,
    );
    const step = steps[ambiguous < 0 ? steps.length - 1 : ambiguous - 1];
    if (!step) continue;
    const [saved] = await tx
      .update(financeRecurringObligations)
      .set({
        nextExpectedDate: step.next,
        dueAnchorDate: step.kept,
        lastObservedDate: step.receipt.transactionDate,
        revision: bill.revision + 1,
        scheduleCarry: { from: scheduleTermsRevision(bill), through: bill.revision + 1 },
        updatedAt: now(),
      })
      .where(
        and(
          eq(financeRecurringObligations.id, bill.id),
          eq(financeRecurringObligations.userId, userId),
          eq(financeRecurringObligations.revision, bill.revision),
        ),
      )
      .returning();
    if (saved) updated.push({ before: bill, saved, receipt: step.receipt });
  }
  return updated;
}
