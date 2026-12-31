import {
  auditEvents,
  financeAccounts,
  financeAlerts,
  financeIncomeStreams,
  financeRecurringObligations,
  financeTransactions,
} from "@personal-os/database";
import {
  financeSetupNextDateAfter,
  type MaterialSourceReference,
  nextPayCalendarDate,
} from "@personal-os/domain";
import { and, asc, eq, getTableColumns, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { AppError } from "../../errors.js";
import { billTolerance, detectBill, expectedBillAmount } from "../bill-detection.js";
import { obsoleteMissingAlertIds, payCadenceFromDates } from "../cashflow.js";
import { advanceConfirmedBills } from "../confirmed-bill-refresh.js";
import { reservedLedgerTransactions } from "../ledger-relationships.js";
import {
  exactPayerName,
  normalizedMerchant,
  payrollDescriptor,
  payrollSourceLabel,
  titleCaseMerchant,
} from "../merchant-identity.js";
import { payCorrectionRefused, recordPayCorrection } from "../pay-correction.js";
import { financePostingDay } from "../posting-day.js";
import { lockReimbursementTopology } from "../reimbursement-locks.js";
import {
  carrySchedule,
  observedPayAdvance,
  payTolerance,
  relearnedPaySchedule,
} from "../schedule-revision.js";
import { financeSpendingLocalDate } from "../spending-contributions.js";
import type { FinanceRecords } from "./records.js";
import {
  clearedBySchedule,
  dateAfter,
  type FinanceActionWriteExecutor,
  type FinanceWriteExecutor,
  formatCurrency,
  isCardPayment,
  type MutationContext,
  maintenanceAuditAttribution,
  type Options,
} from "./support.js";

/** Finds income, bills and alerts in the ledger. */
export function createFinanceCashflowIntelligence(
  options: Options,
  { records }: { records: FinanceRecords },
) {
  const { db, now } = options;
  const {
    planningTimezone,
    financeIncomeStreamSourceValue,
    financeTransactionSource,
    financeRecurringObligationSourceValue,
  } = records;
  async function openAlert(
    input: {
      body: string;
      evidence: Record<string, unknown>;
      incomeStreamId?: string | null;
      recurringObligationId?: string | null;
      severity: "info" | "warning";
      title: string;
      transactionId?: string | null;
      type:
        | "income_changed"
        | "income_missing"
        | "recurring_amount_changed"
        | "recurring_missing"
        | "subscription_price_changed";
      userId: string;
    },
    executor: FinanceWriteExecutor = db,
    context?: MutationContext,
    source?: MaterialSourceReference,
  ) {
    if (context?.maintenance && !source) {
      throw new AppError("conflict", "The Finance alert source evidence is unavailable.");
    }
    const { expectedAmount: _expectedAmount, ...occurrence } = input.evidence;
    const existing = await executor
      .select({ id: financeAlerts.id })
      .from(financeAlerts)
      .where(
        and(
          eq(financeAlerts.userId, input.userId),
          eq(financeAlerts.type, input.type),
          or(
            eq(financeAlerts.status, "open"),
            // An alert someone closed stays closed for the same missed date or charge. One nohmi
            // cleared itself can open again: the payment that cleared it is no longer there.
            and(
              sql`${financeAlerts.evidence} @> ${JSON.stringify(occurrence)}::jsonb`,
              sql`NOT ${financeAlerts.evidence} @> ${clearedBySchedule}::jsonb`,
            ),
          ),
          input.incomeStreamId
            ? eq(financeAlerts.incomeStreamId, input.incomeStreamId)
            : isNull(financeAlerts.incomeStreamId),
          input.recurringObligationId
            ? eq(financeAlerts.recurringObligationId, input.recurringObligationId)
            : isNull(financeAlerts.recurringObligationId),
        ),
      )
      .limit(1);
    if (existing.length) return;
    const [saved] = await executor
      .insert(financeAlerts)
      .values({
        ...input,
        incomeStreamId: input.incomeStreamId ?? null,
        recurringObligationId: input.recurringObligationId ?? null,
        transactionId: input.transactionId ?? null,
      })
      .returning();
    if (saved && context?.maintenance && source) {
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.alert_queued",
          after: {
            severity: saved.severity,
            status: saved.status,
            type: saved.type,
            ...maintenanceAuditAttribution(context, source),
          },
          before: null,
          entityId: saved.id,
          entityType: "finance_alert",
          ...context,
        }),
      );
    }
  }
  async function refreshCashflowIntelligence(
    userId: string,
    executor: FinanceActionWriteExecutor = db,
    context?: MutationContext,
  ): Promise<void> {
    // Keep eligibility, credit reservations and the resulting schedule in one
    // transaction, including standalone sync, backfill and refresh requests.
    if (executor === db)
      return db.transaction((tx) => refreshCashflowIntelligence(userId, tx, context));
    await lockReimbursementTopology(executor, userId);
    // Dates drive both schedule arithmetic and grouping. Normalize the read only,
    // including the original charge used as a month-end anchor.
    const timezone = await planningTimezone(userId, executor);
    const today = financeSpendingLocalDate(now().toISOString(), timezone);
    const postingDay = financePostingDay(timezone);
    const transactions = await executor
      .select({ ...getTableColumns(financeTransactions), transactionDate: postingDay })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          eq(financeTransactions.pending, false),
          lte(postingDay, today),
        ),
      )
      .orderBy(asc(postingDay), asc(financeTransactions.id));
    const incomeByPayer = new Map<string, Array<typeof financeTransactions.$inferSelect>>();
    const payrollAccounts = new Set(
      (
        await executor
          .select({ id: financeAccounts.id })
          .from(financeAccounts)
          .where(
            and(
              eq(financeAccounts.userId, userId),
              eq(financeAccounts.currencyCode, "USD"),
              eq(financeAccounts.kind, "cash"),
              eq(financeAccounts.includeInPlanning, true),
              inArray(financeAccounts.status, ["connected", "manual"]),
            ),
          )
      ).map((row) => row.id),
    );
    const reservedCredits = await reservedLedgerTransactions(
      executor,
      userId,
      transactions.filter((row) => row.direction === "income").map((row) => row.id),
    );
    type PaySource = typeof financeIncomeStreams.$inferSelect;
    const knownPay = await executor
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, userId));
    const storedPayers = new Set(knownPay.map((row) => row.payer));
    const payrollKey = (label: string, accountId: string) =>
      `${payrollDescriptor(label)}:${accountId}`;
    const sourceKey = (row: PaySource) =>
      row.accountId ? payrollKey(payrollSourceLabel(row), row.accountId) : row.payer;
    const bySource = new Map<string, PaySource[]>();
    for (const stream of knownPay) {
      const key = sourceKey(stream);
      bySource.set(key, [...(bySource.get(key) ?? []), stream]);
    }
    const needsPayReview = async (row: PaySource) => {
      if (row.status !== "active") return;
      const [saved] = await executor
        .update(financeIncomeStreams)
        .set({
          status: "needs_review",
          scheduleCarry: null,
          revision: sql`${financeIncomeStreams.revision}+1`,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeIncomeStreams.userId, userId),
            eq(financeIncomeStreams.id, row.id),
            eq(financeIncomeStreams.revision, row.revision),
          ),
        )
        .returning();
      if (saved && context?.maintenance)
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.income_stream_refreshed",
            before: { status: row.status },
            after: {
              status: saved.status,
              ...maintenanceAuditAttribution(context, financeIncomeStreamSourceValue(row)),
            },
            entityId: row.id,
            entityType: "finance_income_stream",
            ...context,
          }),
        );
    };
    const disqualified = new Map<string, Set<string>>();
    const billKey = (merchant: string, accountId: string | null) =>
      JSON.stringify([normalizedMerchant(merchant), accountId]);
    const expensesByMerchant = new Map<string, Array<typeof financeTransactions.$inferSelect>>();
    for (const item of transactions) {
      if (
        item.direction === "income" &&
        payrollAccounts.has(item.accountId) &&
        item.currencyCode === "USD" &&
        !reservedCredits.has(item.id) &&
        item.reconciliationStatus === "not_applicable" &&
        item.providerDirection !== "expense" &&
        ![item.providerCategory, item.providerCategoryDetailed].some((value) =>
          /^(?:TRANSFER|REFUND|REVERSAL|LOAN_PAYMENTS)(?:_|$)/.test(value ?? ""),
        ) &&
        normalizedMerchant(item.merchant) &&
        item.amount > 0 &&
        !/^(?:OTHER|TRANSFERS?|REFUNDS?|REVERSALS?)$/i.test(item.category ?? "") &&
        !item.transferGroupId &&
        !isCardPayment(item.merchant) &&
        !/\b(?:refund|reimbursement|bonus)\b/i.test(item.merchant)
      ) {
        // Split deposits and identical processor labels on different accounts must each
        // reach review. A bank description alone cannot identify the person's job.
        const key = payrollKey(item.merchant, item.accountId);
        const deposits = incomeByPayer.get(key) ?? [];
        deposits.push(item);
        incomeByPayer.set(key, deposits);
      } else if (item.direction === "income" || item.providerDirection === "income") {
        const key = payrollKey(item.merchant, item.accountId);
        const dates = disqualified.get(key) ?? new Set<string>();
        dates.add(item.transactionDate);
        disqualified.set(key, dates);
      }
      if (item.direction === "expense") {
        const key = billKey(item.merchant, item.accountId);
        expensesByMerchant.set(key, [...(expensesByMerchant.get(key) ?? []), item]);
      }
    }
    // A manual source additionally requires the exact original punctuation.
    const depositsForStream = (row: PaySource) => {
      const deposits = incomeByPayer.get(sourceKey(row)) ?? [];
      if (!row.payer.startsWith("manual:")) return deposits;
      const name = exactPayerName(row.displayName);
      return deposits.filter((deposit) => exactPayerName(deposit.merchant) === name);
    };
    // A later receipt match or correction may disqualify the deposit that
    // advanced an existing source. Do not keep using its successor silently.
    const disputed = new Set<string>();
    for (const row of knownPay) {
      const key = sourceKey(row);
      const eligible = depositsForStream(row);
      if (
        row.status === "active" &&
        row.lastObservedDate &&
        disqualified.has(key) &&
        ((disqualified.get(key)?.has(row.lastObservedDate) &&
          !eligible.some((item) => item.transactionDate === row.lastObservedDate)) ||
          (row.source === "inferred" &&
            new Set(eligible.map((item) => item.transactionDate)).size < 3))
      ) {
        await needsPayReview(row);
        disputed.add(key);
      }
    }
    const latestForStream = (stream: PaySource) => depositsForStream(stream).at(-1);
    for (const [payer, deposits] of incomeByPayer) {
      if (disputed.has(payer)) continue;
      const matches = bySource.get(payer) ?? [];
      if (!matches.length) {
        // A previous inferred key may still occupy this storage slot. When both
        // stored labels lost the reference, never infer a second active stream.
        // The same number may arrive with and without the old # or * prefix.
        if (
          storedPayers.has(payer) ||
          deposits.some((deposit) => {
            const legacy = `${normalizedMerchant(deposit.merchant)}:${deposit.accountId}`;
            return (
              legacy !== payer &&
              bySource.get(legacy)?.some((source) => !source.payer.startsWith("manual:"))
            );
          })
        )
          continue;
      }
      const existing = matches.filter((row) => row.status !== "paused");
      // Two user-confirmed jobs with the same descriptor are not proof that
      // either one received this deposit. Never advance both, pick the newest
      // arbitrarily, or create a third inferred payer.
      if (existing.length > 1) {
        for (const row of existing) await needsPayReview(row);
        continue;
      }
      if (matches.length && !existing.length) continue;
      const reviewed = existing[0];
      const history = reviewed ? depositsForStream(reviewed) : deposits;
      const last = history.at(-1);
      if (!last) continue;
      const observed =
        reviewed?.setupPayReviewedAt && reviewed.accountId === last.accountId
          ? observedPayAdvance(reviewed, history)
          : null;
      // The parts of one job share a payday, so only pay that stands alone finds its own.
      const alone =
        reviewed &&
        !reviewed.payrollTransition &&
        !knownPay.some(
          (row) =>
            row.id !== reviewed.id &&
            row.status !== "paused" &&
            row.payrollJobId !== null &&
            row.payrollJobId === reviewed.payrollJobId,
        );
      const learned =
        alone &&
        reviewed.setupPayReviewedAt &&
        reviewed.accountId === last.accountId &&
        observed?.state !== "ambiguous"
          ? relearnedPaySchedule({ ...reviewed, ...observed?.values }, history, today)
          : null;
      const relearned =
        reviewed &&
        learned &&
        !(await payCorrectionRefused(executor, reviewed, learned.values.cadence))
          ? learned
          : null;
      const advancement = relearned ? { state: "relearned" as const, ...relearned } : observed;
      if (reviewed && advancement?.state === "ambiguous") {
        await needsPayReview(reviewed);
        continue;
      }
      if (reviewed && advancement) {
        const [saved] = await executor
          .update(financeIncomeStreams)
          .set({
            ...advancement.values,
            revision: sql`${financeIncomeStreams.revision} + 1`,
            updatedAt: now(),
          })
          .where(
            and(
              eq(financeIncomeStreams.id, reviewed.id),
              eq(financeIncomeStreams.revision, reviewed.revision),
            ),
          )
          .returning();
        // Whatever started this read, the person is told and can undo it.
        if (saved && relearned) await recordPayCorrection(executor, reviewed, saved, context);
        if (saved && context?.maintenance) {
          const source = await financeTransactionSource(userId, advancement.receipt, executor);
          await executor.insert(auditEvents).values(
            auditValues({
              action: "finance.income_stream_refreshed",
              before: { nextExpectedDate: reviewed.nextExpectedDate },
              after: {
                nextExpectedDate: saved.nextExpectedDate,
                ...maintenanceAuditAttribution(context, source),
              },
              entityId: reviewed.id,
              entityType: "finance_income_stream",
              ...context,
            }),
          );
        }
        continue;
      }
      const rows = history.slice(-6);
      const depositDates = [...new Set(rows.map((row) => row.transactionDate))];
      const cadence = payCadenceFromDates(depositDates);
      if (!cadence || !["weekly", "biweekly", "monthly", "semimonthly"].includes(cadence.cadence))
        continue;
      const amounts = rows.map((row) => row.amount).sort((a, b) => a - b);
      const upper = amounts[Math.floor(amounts.length / 2)];
      const lower = amounts[Math.ceil(amounts.length / 2) - 1];
      if (upper === undefined || lower === undefined) continue;
      const expectedAmount = Math.round((upper + lower) / 2);
      const tolerance = payTolerance(expectedAmount);
      const confidence =
        cadence.regular &&
        depositDates.length >= 4 &&
        depositDates.length === rows.length &&
        amounts.every((amount) => Math.abs(amount - expectedAmount) <= tolerance)
          ? 9700
          : 8200;
      if (!existing[0] || existing[0].source === "inferred") {
        const values = {
          accountId: last.accountId,
          amountTolerance: tolerance,
          cadence: cadence.cadence as "weekly" | "biweekly" | "monthly" | "semimonthly",
          payCalendarDays: cadence.days,
          sourceCurrencyCode: last.currencyCode,
          confidence,
          displayName: titleCaseMerchant(last.merchant),
          expectedAmount,
          lastObservedDate: last.transactionDate,
          nextExpectedDate:
            ("next" in cadence ? cadence.next : null) ??
            nextPayCalendarDate(last.transactionDate, cadence.cadence, cadence.days) ??
            dateAfter(last.transactionDate, cadence.average),
          payer: existing[0]?.payer ?? payer,
          source: "inferred" as const,
          status: confidence >= 9500 ? ("active" as const) : ("needs_review" as const),
        };
        const unchanged =
          existing[0] &&
          Object.entries(values).every(([key, value]) =>
            key === "payCalendarDays"
              ? JSON.stringify(existing[0]?.payCalendarDays) === JSON.stringify(value)
              : existing[0]?.[key as keyof typeof values] === value,
          );
        const [saved] = existing[0]
          ? unchanged
            ? [existing[0]]
            : await executor
                .update(financeIncomeStreams)
                .set({
                  ...values,
                  scheduleCarry: carrySchedule(existing[0], values, true),
                  revision: sql`${financeIncomeStreams.revision} + 1`,
                  updatedAt: now(),
                })
                .where(
                  and(
                    eq(financeIncomeStreams.id, existing[0].id),
                    eq(financeIncomeStreams.source, "inferred"),
                    eq(financeIncomeStreams.revision, existing[0].revision),
                  ),
                )
                .returning()
          : await executor
              .insert(financeIncomeStreams)
              .values({ ...values, userId })
              .returning();
        if (saved && !unchanged && context?.maintenance) {
          const source = await financeTransactionSource(userId, last, executor);
          await executor.insert(auditEvents).values(
            auditValues({
              action: "finance.income_stream_refreshed",
              after: {
                accountId: saved.accountId,
                cadence: saved.cadence,
                expectedAmount: saved.expectedAmount,
                source: saved.source,
                status: saved.status,
                ...maintenanceAuditAttribution(context, source),
              },
              before: existing[0]
                ? {
                    accountId: existing[0].accountId,
                    cadence: existing[0].cadence,
                    expectedAmount: existing[0].expectedAmount,
                    source: existing[0].source,
                    status: existing[0].status,
                  }
                : null,
              entityId: saved.id,
              entityType: "finance_income_stream",
              ...context,
            }),
          );
        }
      }
      if (
        existing[0]?.status === "active" &&
        Math.abs(last.amount - existing[0].expectedAmount) > existing[0].amountTolerance
      )
        await openAlert(
          {
            body: `${titleCaseMerchant(last.merchant)} was ${formatCurrency(Math.abs(last.amount - existing[0].expectedAmount))} ${last.amount < existing[0].expectedAmount ? "lower" : "higher"} than its expected deposit. Confirm whether your pay changed or this was one-time.`,
            evidence: {
              expectedAmount: existing[0].expectedAmount / 100,
              observedAmount: last.amount / 100,
              observedDate: last.transactionDate,
            },
            incomeStreamId: existing[0].id,
            severity: "warning",
            title: "Expected income changed",
            transactionId: last.id,
            type: "income_changed",
            userId,
          },
          executor,
          context,
          await financeTransactionSource(userId, last, executor),
        );
    }
    // Bills already known, matched by normalized merchant or merchant identity rather than
    // exact text, so "RENT" and "rent" are one bill.
    const knownObligations = await executor
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    const observedBills = await advanceConfirmedBills(
      db,
      executor,
      userId,
      today,
      now,
      knownObligations,
      transactions,
    );
    if (context?.maintenance) {
      for (const { before, saved, receipt } of observedBills) {
        const source = await financeTransactionSource(userId, receipt, executor);
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.recurring_refreshed",
            before: { nextExpectedDate: before.nextExpectedDate },
            after: {
              nextExpectedDate: saved.nextExpectedDate,
              ...maintenanceAuditAttribution(context, source),
            },
            entityId: saved.id,
            entityType: "finance_recurring_obligation",
            ...context,
          }),
        );
      }
    }
    const observedReceipts = new Map(
      observedBills.map(({ saved, receipt }) => [saved.id, receipt]),
    );
    const latestForBill = (bill: typeof financeRecurringObligations.$inferSelect) =>
      observedReceipts.get(bill.id) ??
      expensesByMerchant
        .get(billKey(bill.merchant, bill.accountId))
        ?.findLast(
          (row) =>
            !bill.anchorTransactionId ||
            (row.currencyCode === bill.sourceCurrencyCode &&
              Math.abs(row.amount - bill.expectedAmount) <= bill.amountTolerance),
        );
    const withdrawBill = async (
      row: typeof financeRecurringObligations.$inferSelect,
      evidence: typeof financeTransactions.$inferSelect | undefined,
    ) => {
      const [saved] = await executor
        .update(financeRecurringObligations)
        .set({
          status: "cancelled",
          revision: sql`${financeRecurringObligations.revision} + 1`,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeRecurringObligations.id, row.id),
            eq(financeRecurringObligations.userId, userId),
            eq(financeRecurringObligations.revision, row.revision),
            eq(financeRecurringObligations.source, "inferred"),
            eq(financeRecurringObligations.status, row.status),
          ),
        )
        .returning({ id: financeRecurringObligations.id });
      if (saved && context?.maintenance) {
        const source = evidence
          ? await financeTransactionSource(userId, evidence, executor)
          : financeRecurringObligationSourceValue(row);
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.recurring_refreshed",
            after: {
              accountId: row.accountId,
              cadence: row.cadence,
              expectedAmount: row.expectedAmount,
              source: row.source,
              status: "cancelled",
              ...maintenanceAuditAttribution(context, source),
            },
            before: {
              accountId: row.accountId,
              cadence: row.cadence,
              expectedAmount: row.expectedAmount,
              source: row.source,
              status: row.status,
            },
            entityId: row.id,
            entityType: "finance_recurring_obligation",
            ...context,
          }),
        );
      }
    };
    // Which merchants are bills today, decided before any stored bill changes. An account that is
    // closed, disconnected or left out of planning no longer says anything about today's bills.
    const billAccounts = new Map(
      (
        await executor
          .select({
            id: financeAccounts.id,
            provider: financeAccounts.provider,
            includeInPlanning: financeAccounts.includeInPlanning,
            status: financeAccounts.status,
            syncErrorCode: financeAccounts.syncErrorCode,
            lastSyncedAt: financeAccounts.lastSyncedAt,
          })
          .from(financeAccounts)
          .where(eq(financeAccounts.userId, userId))
      ).map((row) => [row.id, row]),
    );
    const lastPostingByAccount = new Map(
      transactions.map((row) => [row.accountId, row.transactionDate]),
    );
    const detectedBills = new Map(
      [...expensesByMerchant].map(([key, rows]) => {
        const account = billAccounts.get(rows[0]?.accountId ?? "");
        if (
          !account?.includeInPlanning ||
          account.syncErrorCode === "finance_account_disconnected" ||
          account.syncErrorCode === "finance_account_legacy_disconnected"
        )
          return [key, null] as const;
        // Silence since the last successful sync means nohmi stopped hearing, not that a bill
        // stopped. A failing sync leaves the account connected, so its status can't say so.
        const knownThrough =
          account.provider !== "manual" && account.lastSyncedAt
            ? financeSpendingLocalDate(account.lastSyncedAt.toISOString(), timezone)
            : account.status === "connected"
              ? today
              : (lastPostingByAccount.get(account.id) ?? today);
        return [key, detectBill(rows, knownThrough < today ? knownThrough : today)] as const;
      }),
    );
    for (const [key, charges] of expensesByMerchant) {
      const detected = detectedBills.get(key);
      if (!detected) continue;
      const { cadence, kind, rows } = detected;
      // Do not average known amounts from different currencies. Preserve the
      // established single-posting legacy path when its currency is unspecified.
      const currencies = new Set(
        charges.flatMap((row) => (row.currencyCode ? [row.currencyCode] : [])),
      );
      if (currencies.size > 1) continue;
      const merchant = normalizedMerchant(rows.at(-1)?.merchant ?? "");
      if (!merchant) continue;
      const lastRow = rows.at(-1);
      // A retained inferred alias can keep its key when a withdrawn peer owns the
      // canonical key. Recover only one compatible, previously observed alias when
      // provider identity disappears; ambiguous/conflicting peers stay untouched.
      // Currency continuity belongs to the existing series, before either its
      // stored name or an alias can select it for multi-posting advancement.
      const blockedCurrencies = new Set(
        knownObligations
          .filter((row) => {
            const { lastObservedDate } = row;
            if (
              row.accountId !== lastRow?.accountId ||
              row.source !== "inferred" ||
              row.status !== "active" ||
              row.cadence !== cadence.cadence ||
              !lastObservedDate ||
              !(
                normalizedMerchant(row.merchant) === merchant ||
                normalizedMerchant(row.displayName) === merchant ||
                (lastRow?.merchantId && row.merchantId === lastRow.merchantId)
              )
            )
              return false;
            const backfill = rows.filter((item) => item.transactionDate > lastObservedDate);
            if (backfill.length <= 1) return false;
            let originalCurrency = row.sourceCurrencyCode;
            if (!originalCurrency) {
              // The account and normalized label can include another merchant's
              // charges. Only use unambiguous evidence from the original bill.
              const observed = rows.filter((item) => item.transactionDate === lastObservedDate);
              const currency = observed[0]?.currencyCode;
              if (
                !currency ||
                !row.merchantId ||
                observed.some(
                  (item) =>
                    item.merchantId !== row.merchantId ||
                    Math.abs(item.amount - row.expectedAmount) > row.amountTolerance ||
                    item.currencyCode !== currency,
                )
              )
                return true;
              originalCurrency = currency;
            }
            return backfill.some((item) => item.currencyCode !== originalCurrency);
          })
          .map((row) => row.id),
      );
      const withdrawnKey = knownObligations.find(
        (row) =>
          row.accountId === lastRow?.accountId &&
          row.merchant === merchant &&
          !row.anchorTransactionId &&
          row.source === "inferred" &&
          row.status === "cancelled",
      );
      const potentialAliasPeers =
        withdrawnKey && lastRow
          ? knownObligations.filter(
              (row) =>
                !blockedCurrencies.has(row.id) &&
                row.id !== withdrawnKey.id &&
                row.accountId === lastRow.accountId &&
                row.source === "inferred" &&
                row.status !== "cancelled" &&
                row.lastObservedDate &&
                normalizedMerchant(row.displayName) === merchant,
            )
          : [];
      const dateCompatible = (row: (typeof knownObligations)[number]) =>
        Boolean(
          lastRow &&
            row.nextExpectedDate &&
            [lastRow.transactionDate, dateAfter(lastRow.transactionDate, cadence.average)].some(
              (date) =>
                Math.abs(Date.parse(date) - Date.parse(row.nextExpectedDate ?? "")) <= 3 * 86400000,
            ),
        );
      const equivalentSeries = (row: (typeof knownObligations)[number]) =>
        Boolean(
          lastRow &&
            row.cadence === cadence.cadence &&
            dateCompatible(row) &&
            Math.abs(row.expectedAmount - lastRow.amount) <= row.amountTolerance,
        );
      const directLiveMatches = knownObligations.filter(
        (row) =>
          !blockedCurrencies.has(row.id) &&
          row.accountId === lastRow?.accountId &&
          row.status !== "cancelled" &&
          (normalizedMerchant(row.merchant) === merchant ||
            Boolean(lastRow?.merchantId && row.merchantId === lastRow.merchantId)),
      );
      if (
        directLiveMatches.some(
          (row) =>
            row.sourceCurrencyCode && currencies.size && !currencies.has(row.sourceCurrencyCode),
        )
      )
        continue;
      const directOwner = directLiveMatches.some(
        (row) => row.source === "user" && row.status === "active",
      );
      // A backfill can span several cycles. Keep a unique merchant alias only when
      // new charges cover the expected date and every following cycle.
      const coversBackfill = (row: (typeof knownObligations)[number]) => {
        const { lastObservedDate, nextExpectedDate } = row;
        if (
          !lastObservedDate ||
          !nextExpectedDate ||
          !cadence.regular ||
          row.source !== "inferred" ||
          row.status !== "active"
        )
          return false;
        const charges = rows.filter((item) => item.transactionDate > lastObservedDate);
        return (
          charges.length > 1 &&
          charges.every((item, index) => {
            const prior = charges[index - 1];
            const expected = prior
              ? dateAfter(prior.transactionDate, cadence.average)
              : nextExpectedDate;
            return (
              item.merchantId === row.merchantId &&
              item.currencyCode !== null &&
              item.currencyCode === lastRow?.currencyCode &&
              Math.abs(item.amount - row.expectedAmount) <= row.amountTolerance &&
              Math.abs(Date.parse(item.transactionDate) - Date.parse(expected)) <= 3 * 86400000
            );
          })
        );
      };
      const hasDirectMerchantMatch = Boolean(
        directLiveMatches.length === 1 &&
          directLiveMatches[0]?.merchantId &&
          directLiveMatches[0].merchantId === lastRow?.merchantId &&
          directLiveMatches[0].cadence === cadence.cadence &&
          (dateCompatible(directLiveMatches[0]) || coversBackfill(directLiveMatches[0])) &&
          (potentialAliasPeers.length === 0 ||
            (potentialAliasPeers.length === 1 &&
              potentialAliasPeers[0]?.id === directLiveMatches[0].id)) &&
          (!withdrawnKey?.merchantId || withdrawnKey.merchantId === lastRow?.merchantId),
      );
      if (
        !directOwner &&
        (potentialAliasPeers.some(
          (row) =>
            row.status === "paused" &&
            ((row.cadence === cadence.cadence && dateCompatible(row)) ||
              normalizedMerchant(row.merchant) === merchant),
        ) ||
          directLiveMatches.some(
            (row) =>
              row.status === "paused" &&
              ((row.cadence === cadence.cadence && dateCompatible(row)) ||
                normalizedMerchant(row.merchant) === merchant),
          ))
      )
        continue;
      if (
        !directOwner &&
        !hasDirectMerchantMatch &&
        (potentialAliasPeers.length > 1 ||
          (potentialAliasPeers[0] &&
            (!potentialAliasPeers[0].merchantId ||
              (lastRow?.merchantId && potentialAliasPeers[0].merchantId !== lastRow.merchantId) ||
              !equivalentSeries(potentialAliasPeers[0]) ||
              (withdrawnKey?.merchantId &&
                potentialAliasPeers[0].merchantId !== withdrawnKey.merchantId))))
      )
        continue;
      const retainedAlias =
        directOwner || hasDirectMerchantMatch ? undefined : potentialAliasPeers[0];
      const matches = knownObligations
        .filter(
          (row) =>
            !blockedCurrencies.has(row.id) &&
            row.accountId === lastRow?.accountId &&
            (row.id === retainedAlias?.id ||
              normalizedMerchant(row.merchant) === merchant ||
              Boolean(lastRow?.merchantId && row.merchantId === lastRow.merchantId)) &&
            (row.source === "user" ||
              normalizedMerchant(row.merchant) === merchant ||
              row.id === retainedAlias?.id ||
              equivalentSeries(row) ||
              (hasDirectMerchantMatch && row.id === directLiveMatches[0]?.id)),
        )
        // A stable order: what the person confirmed first, then open bills before withdrawn
        // ones, then active schedules, the normalized merchant name and the oldest.
        // Otherwise row order could pick a withdrawn bill on one refresh
        // and its open twin on the next, flipping both every time.
        .sort(
          (a, b) =>
            Number(a.source === "inferred") - Number(b.source === "inferred") ||
            Number(a.status === "cancelled") - Number(b.status === "cancelled") ||
            Number(b.status === "active") - Number(a.status === "active") ||
            Number(normalizedMerchant(a.merchant) !== merchant) -
              Number(normalizedMerchant(b.merchant) !== merchant) ||
            a.createdAt.getTime() - b.createdAt.getTime() ||
            a.id.localeCompare(b.id),
        );
      if (!matches.length && directLiveMatches.some((row) => row.status === "paused")) continue;
      if (blockedCurrencies.size && !matches.some((row) => row.status !== "cancelled")) continue;
      // An inferred bill still waiting for review is withdrawn when it repeats a bill the person
      // already has; what the person confirmed always stays.
      const confirmed = matches.some((row) => row.source === "user");
      const withdrawn = matches.filter(
        (row, index) =>
          row.source === "inferred" && row.status === "needs_review" && (confirmed || index > 0),
      );
      for (const row of withdrawn) await withdrawBill(row, lastRow);
      const amounts = rows.map((row) => row.amount);
      const expectedAmount = expectedBillAmount(rows);
      const tolerance = billTolerance(expectedAmount);
      const last = rows.at(-1);
      if (!last) continue;
      const highConfidence =
        cadence.regular &&
        rows.length >= 4 &&
        Math.max(...amounts) - Math.min(...amounts) <= tolerance * 2;
      const confidence = highConfidence ? 9700 : 8200;
      const existing = matches.slice(0, 1);
      // Cancelled rows still own their unanchored merchant key. Keep the selected open
      // alias's key when normalizing it would collide; never revive a cancelled peer or
      // replace the retained identity merely to free that key. Anchored rows are outside
      // this partial unique index, so they do not prevent normalizing a sole alias.
      const merchantKeyOccupied =
        existing[0] &&
        !existing[0].anchorTransactionId &&
        knownObligations.some(
          (row) =>
            row.id !== existing[0]?.id &&
            !row.anchorTransactionId &&
            row.accountId === last.accountId &&
            row.merchant === merchant,
        );
      if (!existing[0] || existing[0].source === "inferred") {
        const values = {
          accountId: last.accountId,
          amountTolerance: tolerance,
          cadence: cadence.cadence,
          confidence,
          displayName: titleCaseMerchant(last.merchant),
          expectedAmount,
          kind,
          lastObservedDate: last.transactionDate,
          merchant: merchantKeyOccupied && existing[0] ? existing[0].merchant : merchant,
          ...(last.merchantId
            ? { merchantId: last.merchantId }
            : existing[0]
              ? {}
              : { merchantId: null }),
          // The same day next month, not an average gap that drifts away from it.
          nextExpectedDate: financeSetupNextDateAfter(
            last.transactionDate,
            cadence.cadence,
            dateAfter(last.transactionDate, 1),
            // A short month pulls a charge on the 30th back to the 28th only once.
            rows.findLast((row) => row.transactionDate.slice(8) > last.transactionDate.slice(8))
              ?.transactionDate,
          ),
          source: "inferred" as const,
          status:
            kind === "subscription" && highConfidence
              ? ("active" as const)
              : ("needs_review" as const),
        };
        const unchanged =
          existing[0] &&
          Object.entries(values).every(
            ([key, value]) => existing[0]?.[key as keyof typeof values] === value,
          );
        const [saved] = existing[0]
          ? unchanged
            ? [existing[0]]
            : await executor
                .update(financeRecurringObligations)
                .set({
                  ...values,
                  scheduleCarry: carrySchedule(existing[0], values, true),
                  revision: sql`${financeRecurringObligations.revision} + 1`,
                  updatedAt: now(),
                })
                .where(
                  and(
                    eq(financeRecurringObligations.id, existing[0].id),
                    eq(financeRecurringObligations.revision, existing[0].revision),
                    eq(financeRecurringObligations.source, "inferred"),
                  ),
                )
                .returning()
          : await executor
              .insert(financeRecurringObligations)
              .values({ ...values, userId })
              .returning();
        if (saved && !unchanged && context?.maintenance) {
          const source = await financeTransactionSource(userId, last, executor);
          await executor.insert(auditEvents).values(
            auditValues({
              action: "finance.recurring_refreshed",
              after: {
                accountId: saved.accountId,
                cadence: saved.cadence,
                expectedAmount: saved.expectedAmount,
                source: saved.source,
                status: saved.status,
                ...maintenanceAuditAttribution(context, source),
              },
              before: existing[0]
                ? {
                    accountId: existing[0].accountId,
                    cadence: existing[0].cadence,
                    expectedAmount: existing[0].expectedAmount,
                    source: existing[0].source,
                    status: existing[0].status,
                  }
                : null,
              entityId: saved.id,
              entityType: "finance_recurring_obligation",
              ...context,
            }),
          );
        }
      }
      if (
        existing[0]?.status === "active" &&
        Math.abs(last.amount - existing[0].expectedAmount) > existing[0].amountTolerance
      )
        await openAlert(
          {
            body: `${titleCaseMerchant(last.merchant)} was ${formatCurrency(Math.abs(last.amount - existing[0].expectedAmount))} ${last.amount < existing[0].expectedAmount ? "lower" : "higher"} than its expected recurring charge.`,
            evidence: {
              expectedAmount: existing[0].expectedAmount / 100,
              observedAmount: last.amount / 100,
              observedDate: last.transactionDate,
            },
            recurringObligationId: existing[0].id,
            severity: "info",
            title:
              kind === "subscription" ? "Subscription price changed" : "Recurring payment changed",
            transactionId: last.id,
            type:
              kind === "subscription" ? "subscription_price_changed" : "recurring_amount_changed",
            userId,
          },
          executor,
          context,
          await financeTransactionSource(userId, last, executor),
        );
    }
    // A bill nohmi found by itself goes away once its charges stop looking like one: the habit
    // broke, the bill ended, or it was never a bill. Bills the person confirmed stay.
    for (const row of knownObligations) {
      if (row.source !== "inferred" || !["active", "needs_review"].includes(row.status)) continue;
      const names = new Set([
        normalizedMerchant(row.merchant),
        normalizedMerchant(row.displayName),
      ]);
      const groups = [...expensesByMerchant].filter(
        ([, charges]) =>
          charges[0]?.accountId === row.accountId &&
          charges.some(
            (charge) =>
              names.has(normalizedMerchant(charge.merchant)) ||
              Boolean(row.merchantId && charge.merchantId === row.merchantId),
          ),
      );
      if (groups.some(([key]) => detectedBills.get(key))) continue;
      await withdrawBill(row, groups.at(-1)?.[1].at(-1));
    }
    // Maintenance refreshes run inside one fenced transaction client. Keep
    // these reads sequential: pg does not support concurrent queries on one
    // client, and pg@9 removes the legacy implicit serialization behavior.
    const streams = await executor
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, userId));
    const obligations = await executor
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    const openAlerts = await executor
      .select({
        id: financeAlerts.id,
        incomeStreamId: financeAlerts.incomeStreamId,
        recurringObligationId: financeAlerts.recurringObligationId,
        type: financeAlerts.type,
      })
      .from(financeAlerts)
      .where(
        and(
          eq(financeAlerts.userId, userId),
          eq(financeAlerts.status, "open"),
          or(eq(financeAlerts.type, "income_missing"), eq(financeAlerts.type, "recurring_missing")),
        ),
      );
    const obsoleteAlerts = obsoleteMissingAlertIds({
      alerts: openAlerts,
      incomeStreams: streams,
      obligations,
      today,
    });
    if (obsoleteAlerts.length) {
      const cleared = {
        evidence: sql`${financeAlerts.evidence} || ${clearedBySchedule}::jsonb`,
        resolvedAt: now(),
        status: "resolved" as const,
        updatedAt: now(),
      };
      if (context?.maintenance) {
        for (const alertId of obsoleteAlerts) {
          const [beforeAlert] = await executor
            .select()
            .from(financeAlerts)
            .where(eq(financeAlerts.id, alertId))
            .limit(1);
          if (!beforeAlert) continue;
          const stream = streams.find((item) => item.id === beforeAlert.incomeStreamId);
          const obligation = obligations.find(
            (item) => item.id === beforeAlert.recurringObligationId,
          );
          const sourceTransaction = stream
            ? latestForStream(stream)
            : obligation
              ? latestForBill(obligation)
              : undefined;
          const source = sourceTransaction
            ? await financeTransactionSource(userId, sourceTransaction, executor)
            : stream
              ? financeIncomeStreamSourceValue(stream)
              : obligation
                ? financeRecurringObligationSourceValue(obligation)
                : null;
          if (!source) {
            throw new AppError("conflict", "The Finance alert source evidence is unavailable.");
          }
          const [saved] = await executor
            .update(financeAlerts)
            .set(cleared)
            .where(and(eq(financeAlerts.id, alertId), eq(financeAlerts.status, "open")))
            .returning();
          if (!saved) continue;
          await executor.insert(auditEvents).values(
            auditValues({
              action: "finance.alert_resolved",
              after: {
                status: saved.status,
                type: saved.type,
                ...maintenanceAuditAttribution(context, source),
              },
              before: { status: beforeAlert.status, type: beforeAlert.type },
              entityId: saved.id,
              entityType: "finance_alert",
              ...context,
            }),
          );
        }
      } else {
        await executor
          .update(financeAlerts)
          .set(cleared)
          .where(inArray(financeAlerts.id, obsoleteAlerts));
      }
    }
    for (const stream of streams.filter((row) => row.status === "active" && row.nextExpectedDate)) {
      if ((stream.nextExpectedDate ?? today) < today)
        await openAlert(
          {
            body: `${stream.displayName} has not arrived by its expected window. Confirm whether it is delayed, one-time, or a schedule change.`,
            evidence: {
              expectedAmount: stream.expectedAmount / 100,
              expectedDate: stream.nextExpectedDate,
            },
            incomeStreamId: stream.id,
            severity: "warning",
            title: "Expected income has not arrived",
            type: "income_missing",
            userId,
          },
          executor,
          context,
          latestForStream(stream)
            ? await financeTransactionSource(
                userId,
                latestForStream(stream) as typeof financeTransactions.$inferSelect,
                executor,
              )
            : financeIncomeStreamSourceValue(stream),
        );
    }
    for (const obligation of obligations.filter(
      (row) => row.status === "active" && row.nextExpectedDate,
    )) {
      if ((obligation.nextExpectedDate ?? today) < today)
        await openAlert(
          {
            body: `${obligation.displayName} has not appeared by its expected window. Check whether it was paid elsewhere, paused, or changed.`,
            evidence: {
              expectedAmount: obligation.expectedAmount / 100,
              expectedDate: obligation.nextExpectedDate,
            },
            recurringObligationId: obligation.id,
            severity: "info",
            title: "Expected recurring payment is missing",
            type: "recurring_missing",
            userId,
          },
          executor,
          context,
          latestForBill(obligation)
            ? await financeTransactionSource(
                userId,
                latestForBill(obligation) as typeof financeTransactions.$inferSelect,
                executor,
              )
            : financeRecurringObligationSourceValue(obligation),
        );
    }
  }
  return {
    refreshCashflowIntelligence,
  };
}

export type FinanceCashflowIntelligence = ReturnType<typeof createFinanceCashflowIntelligence>;
