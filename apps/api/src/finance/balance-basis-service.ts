import { createHash } from "node:crypto";
import {
  auditEvents,
  type Database,
  financeAccounts,
  financeBalanceInclusions,
  financeCashBalanceBases,
  financeIncomeStreams,
  financeRecurringObligations,
  financeRecurringScheduleVersions,
  type financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  type ConfirmFinanceBalanceBasisInput,
  confirmFinanceBalanceBasisInputSchema,
  type FinanceBalanceBasis,
  type FinanceBalanceBasisSourceSnapshots,
  type FinanceBalanceBasisSourcesQuery,
  type FinanceCashflowActualEligibilityReason,
  type FinanceCashflowProjectionQuery,
  type FinanceCashflowProjectionView,
  type FinanceCashflowSourceSnapshots,
  type FinanceRecurringOccurrencesQuery,
  type FinanceRecurringOccurrencesView,
  financeBalanceBasisSchema,
  financeBalanceBasisSourcesQuerySchema,
  financeCashflowProjectionQuerySchema,
  financePlanningEvidenceCurrencySchema,
  financeProvenanceSchema,
  financeRecurringOccurrencesQuerySchema,
  localDateAt,
  localDateToIso,
  type PaydayActualMovement,
  type PaydayOccurrence,
  projectPaydayCycle,
} from "@personal-os/domain";
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import { executeFinanceIdempotently, type FinanceMutationContext } from "./context.js";
import { requirePlanningConfirmation } from "./planning-evidence-service.js";
import {
  movementDirection,
  replacedPendingTransactionIds,
  resolveFinanceSpendingEvidence,
} from "./recognition.js";
import { type CashflowTransaction, cashflowResult } from "./recurring-schedule-service.js";
import { financeScopedLedgerReadLimit, readScopedFinanceLedger } from "./scoped-ledger-reader.js";
import { financeSpendingLocalDate, localPostingDates } from "./spending-local-date.js";

type Executor = Database | CashflowTransaction;
/** Private source-read ceiling shared by composed Finance projections. */
export const financeCashflowReadLimit = financeScopedLedgerReadLimit;
const LIMIT = financeCashflowReadLimit;
/** Matching exclusions do not remove cash already evidenced in the opening statement.
 * The caller still validates the complete basis, account scope, bounds and date horizon.
 */
export function isIncludedNonRecurringCredit(input: {
  userId: string;
  transaction: Pick<
    typeof financeTransactions.$inferSelect,
    | "id"
    | "userId"
    | "accountId"
    | "direction"
    | "pending"
    | "contextualRevision"
    | "reimbursementRelationshipRevision"
  >;
  actualCurrencyCode: string | null;
  basis: Pick<FinanceBalanceBasis, "accountId" | "currencyCode"> | undefined;
  reflection: FinanceBalanceBasis["reflections"][number] | undefined;
  requiredForOccurrence: boolean;
  eligibility: { eligible: boolean; reasons: FinanceCashflowActualEligibilityReason[] };
}): boolean {
  const { transaction, basis, reflection, eligibility } = input;
  return (
    transaction.userId === input.userId &&
    transaction.accountId === basis?.accountId &&
    transaction.direction === "income" &&
    !transaction.pending &&
    financePlanningEvidenceCurrencySchema.safeParse(input.actualCurrencyCode).success &&
    input.actualCurrencyCode === basis?.currencyCode &&
    reflection?.transactionId === transaction.id &&
    reflection.reflection === "included" &&
    reflection.transactionRevision === transaction.contextualRevision.toString() &&
    reflection.reimbursementRelationshipRevision ===
      transaction.reimbursementRelationshipRevision.toString() &&
    !input.requiredForOccurrence &&
    !eligibility.eligible &&
    eligibility.reasons.length === 1 &&
    eligibility.reasons[0] === "reimbursement_or_refund_credit"
  );
}

export async function readCashflowActuals(
  tx: Pick<Database, "select">,
  userId: string,
  query:
    | FinanceRecurringOccurrencesQuery
    | { actuals: Pick<typeof financeTransactions.$inferSelect, "accountId" | "transactionDate">[] },
) {
  const requestedAccounts =
    "actuals" in query ? [...new Set(query.actuals.map((row) => row.accountId))] : query.accountIds;
  const accounts = await tx
    .select()
    .from(financeAccounts)
    .where(
      and(
        eq(financeAccounts.userId, userId),
        ...(requestedAccounts !== undefined
          ? [inArray(financeAccounts.id, requestedAccounts)]
          : []),
      ),
    )
    .orderBy(financeAccounts.id)
    .limit(101);
  const [owner] = await tx
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!owner) throw new AppError("not_found", "The user was not found.");
  // Compare owner-local days before choosing bounds. A timestamped posting
  // can precede an earlier-looking date-only posting in the owner's zone.
  const dates =
    "actuals" in query
      ? query.actuals
          .map((row) => financeSpendingLocalDate(row.transactionDate, owner.timezone))
          .sort()
      : [query.from, query.to];
  const from = dates[0];
  const through = dates.at(-1);
  if (!from || !through) throw new AppError("invalid_request", "Cash Flow needs a posting date.");
  const accountIds = new Set(accounts.map((row) => row.id));
  const scoped = await readScopedFinanceLedger(tx, userId, {
    from,
    through,
    accountIds: [...accountIds],
  });
  const ledger = scoped.state === "complete" ? scoped.ledger : null;
  const transactions = localPostingDates(ledger?.transactions ?? [], owner.timezone);
  const allocations = ledger?.allocations ?? [];
  const cases = ledger?.reimbursements ?? [];
  const matches = ledger?.matches ?? [];
  const events = ledger?.events ?? [];
  // Persisted occurrence-match fingerprints bind raw relationship history.
  // Include superseding rows even when their transaction set changes.
  const relationships = events.length
    ? await tx
        .select()
        .from(financeTransactionRelationships)
        .where(
          and(
            eq(financeTransactionRelationships.userId, userId),
            inArray(
              financeTransactionRelationships.economicEventId,
              events.map((event) => event.id),
            ),
          ),
        )
        .limit(LIMIT + 1)
    : [];
  const eventById = new Map(events.map((row) => [row.id, row]));
  const projectedRelationships = relationships.flatMap((row) => {
    const event = eventById.get(row.economicEventId);
    const provenance = financeProvenanceSchema.safeParse(row.provenance);
    return event &&
      provenance.success &&
      ["user", "agent", "system"].includes(provenance.data.actorType)
      ? [
          {
            ...row,
            createdAt: row.createdAt.toISOString(),
            eventId: event.id,
            eventUserId: event.userId,
            provenanceValidated: true,
            provenance: { actorType: provenance.data.actorType as "user" | "agent" | "system" },
          },
        ]
      : [];
  });
  const resolved = resolveFinanceSpendingEvidence({
    userId,
    accounts: ledger?.accounts ?? accounts,
    transactions,
    allocations,
    reimbursements: cases,
    matches,
    relationships: projectedRelationships,
  });
  const truncated =
    scoped.state !== "complete" || accounts.length > 100 || relationships.length > LIMIT;
  // Card receipts and other dependency rows establish recognition only.
  // Never add them to the caller's timeline or opening balance.
  const selected = transactions
    .filter(
      (row) =>
        accountIds.has(row.accountId) &&
        row.transactionDate >= from &&
        row.transactionDate <= through,
    )
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, LIMIT);
  const selectedIds = new Set(selected.map((row) => row.id));
  function eligibility(
    transaction: typeof financeTransactions.$inferSelect,
    kind: "income" | "expense",
    allocation?: typeof financeTransactionAllocations.$inferSelect,
  ) {
    const reasons: FinanceCashflowActualEligibilityReason[] = [];
    const account = accounts.find((row) => row.id === transaction.accountId);
    if (account?.kind !== "cash") reasons.push("account_unavailable");
    if (transaction.pending) reasons.push("pending");
    if ((transaction.providerDirection ?? transaction.direction) !== kind)
      reasons.push(kind === "income" ? "not_income" : "not_expense");
    const currency = transaction.currencyCode ?? account?.currencyCode;
    if (
      !financePlanningEvidenceCurrencySchema.safeParse(currency).success ||
      (transaction.currencyCode &&
        account?.currencyCode &&
        transaction.currencyCode !== account.currencyCode)
    )
      reasons.push("unsupported_currency");
    if (
      transaction.direction === "transfer" ||
      transaction.transferGroupId ||
      transaction.reconciliationStatus === "matched" ||
      transaction.reconciliationStatus === "confirmed" ||
      resolved.evidence.transferTransactionIds.has(transaction.id) ||
      resolved.evidence.cardPayments.has(transaction.id)
    )
      reasons.push("transfer_or_card_payment");
    const linked = relationships.filter((row) => row.transactionIds.includes(transaction.id));
    if (
      !selectedIds.has(transaction.id) ||
      resolved.evidence.excludedTransactionIds.has(transaction.id) ||
      linked.some((row) => !projectedRelationships.some((valid) => valid.id === row.id)) ||
      truncated
    )
      reasons.push("unclassified");
    if (
      kind === "income" &&
      (resolved.evidence.refundTransactionIds.has(transaction.id) ||
        matches.some((row) => row.creditTransactionId === transaction.id) ||
        linked.some((row) => ["refund", "reimbursement", "reversal"].includes(row.relationship)))
    )
      reasons.push("reimbursement_or_refund_credit");
    if (!transaction.category || transaction.category === "OTHER") reasons.push("unclassified");
    if (allocation) {
      if (allocation.state !== "active") reasons.push("allocation_invalidated");
      const active = allocations.filter(
        (row) => row.transactionId === transaction.id && row.state === "active",
      );
      if (active.reduce((sum, row) => sum + row.amount, 0) !== transaction.amount)
        reasons.push("unclassified");
    }
    return { eligible: reasons.length === 0, reasons: [...new Set(reasons)] };
  }
  function recognitionFingerprint(transactionId: string) {
    const ownAllocations = allocations
      .filter((row) => row.transactionId === transactionId)
      .sort((a, b) => a.id.localeCompare(b.id));
    const ownCases = cases
      .filter(
        (row) =>
          ownAllocations.some((allocation) => allocation.id === row.allocationId) ||
          matches.some(
            (match) =>
              match.creditTransactionId === transactionId && match.reimbursementId === row.id,
          ),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    return createHash("sha256")
      .update(
        JSON.stringify({
          allocations: ownAllocations.map((row) => [row.id, row.revision, row.state, row.amount]),
          cases: ownCases,
          matches: matches
            .filter(
              (row) =>
                row.creditTransactionId === transactionId ||
                ownCases.some((entry) => entry.id === row.reimbursementId),
            )
            .sort((a, b) => a.id.localeCompare(b.id)),
          relationships: relationships
            .filter((row) => row.transactionIds.includes(transactionId))
            .sort((a, b) => a.id.localeCompare(b.id)),
        }),
      )
      .digest("hex");
  }
  return {
    accounts: accounts.slice(0, 100),
    transactions: selected,
    allocations: allocations.filter((row) => selectedIds.has(row.transactionId)),
    truncated,
    eligibility,
    recognitionFingerprint,
  };
}
export async function assertCashflowAccountMayBeDeleted(
  tx: Executor,
  userId: string,
  accountId: string,
) {
  const [schedule] = await tx
    .select({ id: financeRecurringScheduleVersions.id })
    .from(financeRecurringScheduleVersions)
    .where(
      and(
        eq(financeRecurringScheduleVersions.userId, userId),
        eq(financeRecurringScheduleVersions.accountId, accountId),
      ),
    )
    .limit(1);
  const [basis] = await tx
    .select({ id: financeCashBalanceBases.id })
    .from(financeCashBalanceBases)
    .where(
      and(
        eq(financeCashBalanceBases.userId, userId),
        eq(financeCashBalanceBases.accountId, accountId),
      ),
    )
    .limit(1);
  if (schedule || basis)
    throw new AppError(
      "conflict",
      "This account has immutable schedule or balance-statement history. Disconnect it or exclude it from planning instead of deleting it.",
    );
}
export function basisValue(
  row: typeof financeCashBalanceBases.$inferSelect,
  reflections: Array<typeof financeBalanceInclusions.$inferSelect>,
): FinanceBalanceBasis {
  return financeBalanceBasisSchema.parse({
    id: row.id,
    accountId: row.accountId,
    basisRevision: row.basisRevision,
    accountRevision: row.accountContextualRevision.toString(),
    kind: row.kind,
    amountCents: row.amountCents,
    currencyCode: row.currencyCode,
    asOf: row.asOf.toISOString(),
    validUntil: row.validUntil.toISOString(),
    protectedFloorCents: row.protectedFloorCents,
    actorUserId: row.actorUserId,
    ...(row.approvalActor ? { approvalActor: row.approvalActor } : {}),
    recordedAt: row.recordedAt.toISOString(),
    reflections: reflections.map((entry) => ({
      transactionId: entry.transactionId,
      transactionRevision: entry.transactionContextualRevision.toString(),
      reimbursementRelationshipRevision:
        entry.reimbursementRelationshipRevision?.toString() ?? null,
      reflection: entry.reflection,
    })),
  });
}
export function createFinanceBalanceBasisService({
  db,
  now,
  readOccurrences,
}: {
  db: Database;
  now: () => Date;
  readOccurrences: (
    userId: string,
    query: FinanceRecurringOccurrencesQuery,
    tx?: CashflowTransaction,
  ) => Promise<FinanceRecurringOccurrencesView>;
}) {
  async function listFinanceBalanceBases(userId: string, accountIds?: string[], tx: Executor = db) {
    const rows = await tx
      .selectDistinctOn([financeCashBalanceBases.accountId])
      .from(financeCashBalanceBases)
      .where(
        and(
          eq(financeCashBalanceBases.userId, userId),
          ...(accountIds !== undefined
            ? [inArray(financeCashBalanceBases.accountId, accountIds)]
            : []),
        ),
      )
      .orderBy(financeCashBalanceBases.accountId, desc(financeCashBalanceBases.basisRevision))
      .limit(101);
    if (rows.length > 100) throw new AppError("conflict", "Select at most100 balance accounts.");
    const refs = rows.length
      ? await tx
          .select()
          .from(financeBalanceInclusions)
          .where(
            and(
              eq(financeBalanceInclusions.userId, userId),
              inArray(
                financeBalanceInclusions.basisId,
                rows.map((row) => row.id),
              ),
            ),
          )
          .limit(100001)
      : [];
    if (refs.length > 100000)
      throw new AppError("conflict", "Balance reflection history exceeds the safe read bound.");
    return rows.map((row) =>
      basisValue(
        row,
        refs.filter((ref) => ref.basisId === row.id),
      ),
    );
  }
  async function readSourceSnapshots(
    userId: string,
    raw: FinanceRecurringOccurrencesQuery,
    allHistory = false,
  ): Promise<FinanceCashflowSourceSnapshots> {
    const query = allHistory ? raw : financeRecurringOccurrencesQuerySchema.parse(raw);
    return db.transaction(
      async (tx) => {
        const data = await readCashflowActuals(tx, userId, query);
        const income = await tx
          .select()
          .from(financeIncomeStreams)
          .where(
            and(
              eq(financeIncomeStreams.userId, userId),
              ...(query.accountIds !== undefined
                ? [inArray(financeIncomeStreams.accountId, query.accountIds)]
                : []),
            ),
          )
          .limit(1001);
        const obligations = await tx
          .select()
          .from(financeRecurringObligations)
          .where(
            and(
              eq(financeRecurringObligations.userId, userId),
              ...(query.accountIds !== undefined
                ? [inArray(financeRecurringObligations.accountId, query.accountIds)]
                : []),
            ),
          )
          .limit(1001);
        return {
          from: query.from,
          to: query.to,
          accounts: data.accounts.map((row) => ({
            id: row.id,
            name: row.name,
            currencyCode: row.currencyCode,
            kind: row.kind,
            includeInPlanning: row.includeInPlanning,
            ownershipType: row.ownershipType,
            ownershipShare: row.ownershipShareBps === null ? null : row.ownershipShareBps / 10000,
            accountRevision: row.contextualRevision.toString(),
          })),
          income: income.slice(0, 1000).map((row) => ({
            accountId: row.accountId,
            cadence: row.cadence,
            confidence: row.confidence / 10000,
            displayName: row.displayName,
            expectedAmount: row.expectedAmount / 100,
            id: row.id,
            lastObservedDate: row.lastObservedDate,
            nextExpectedDate: row.nextExpectedDate,
            payer: row.payer,
            source: row.source,
            status: row.status,
            revision: row.revision,
          })),
          obligations: obligations.slice(0, 1000).map((row) => ({
            accountId: row.accountId,
            cadence: row.cadence,
            confidence: row.confidence / 10000,
            displayName: row.displayName,
            expectedAmount: row.expectedAmount / 100,
            id: row.id,
            lastObservedDate: row.lastObservedDate,
            nextExpectedDate: row.nextExpectedDate,
            merchant: row.merchant,
            kind: row.kind,
            source: row.source,
            status: row.status,
            revision: row.revision,
          })),
          transactions: data.transactions.map((row) => ({
            id: row.id,
            accountId: row.accountId,
            merchant: row.merchant,
            date: row.transactionDate,
            amountCents: row.amount,
            currencyCode:
              row.currencyCode ??
              data.accounts.find((account) => account.id === row.accountId)?.currencyCode ??
              null,
            direction: row.direction,
            pending: row.pending,
            transactionRevision: row.contextualRevision.toString(),
            reimbursementRelationshipRevision: row.reimbursementRelationshipRevision.toString(),
            incomeEligibility: data.eligibility(row, "income"),
            allocations: data.allocations
              .filter(
                (allocation) =>
                  allocation.transactionId === row.id && allocation.state === "active",
              )
              .map((allocation) => ({
                id: allocation.id,
                revision: allocation.revision,
                amountCents: allocation.amount,
                treatment: allocation.treatment,
                expenseEligibility: data.eligibility(row, "expense", allocation),
              })),
          })),
          coverage: {
            truncated: data.truncated || income.length > 1000 || obligations.length > 1000,
            transactionLimit: LIMIT,
          },
        };
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  }
  return {
    listFinanceBalanceBases,
    listFinanceCashflowSources(userId: string, raw: FinanceRecurringOccurrencesQuery) {
      return readSourceSnapshots(userId, raw);
    },
    async listFinanceBalanceBasisSources(
      userId: string,
      raw: FinanceBalanceBasisSourcesQuery = {},
    ): Promise<FinanceBalanceBasisSourceSnapshots> {
      const query = financeBalanceBasisSourcesQuerySchema.parse(raw);
      const snapshots = await readSourceSnapshots(
        userId,
        { from: "0001-01-01", to: "9999-12-31", ...query },
        true,
      );
      return {
        accounts: snapshots.accounts,
        transactions: snapshots.transactions,
        coverage: { ...snapshots.coverage, complete: !snapshots.coverage.truncated },
      };
    },
    async confirmFinanceBalanceBasis(
      raw: ConfirmFinanceBalanceBasisInput,
      context: FinanceMutationContext,
    ) {
      requirePlanningConfirmation(context);
      const input = confirmFinanceBalanceBasisInputSchema.parse(raw);
      if (Date.parse(input.asOf) > now().getTime())
        throw new AppError(
          "invalid_request",
          "Balance statement as-of time cannot be in the future.",
        );
      return executeFinanceIdempotently(
        db,
        context,
        {
          operation: "finance.balance_basis.confirm",
          idempotencyKey: input.idempotencyKey,
          payload: input,
          lockLedgerTopology: true,
        },
        async (tx) => {
          const [account] = await tx
            .select()
            .from(financeAccounts)
            .where(
              and(
                eq(financeAccounts.userId, context.userId),
                eq(financeAccounts.id, input.accountId),
              ),
            )
            .limit(1)
            .for("update");
          if (!account) throw new AppError("not_found", "Cash account not found.");
          if (
            account.kind !== "cash" ||
            account.contextualRevision.toString() !== input.expectedAccountRevision
          )
            throw new AppError(
              "conflict",
              "Account changed or is not a cash account; reload its current revision.",
            );
          if (account.currencyCode !== null && account.currencyCode !== input.currencyCode)
            throw new AppError("invalid_request", "Statement and account currency differ.");
          const [previous] = await tx
            .select()
            .from(financeCashBalanceBases)
            .where(
              and(
                eq(financeCashBalanceBases.userId, context.userId),
                eq(financeCashBalanceBases.accountId, account.id),
              ),
            )
            .orderBy(desc(financeCashBalanceBases.basisRevision))
            .limit(1);
          if ((previous?.basisRevision ?? 0) !== input.expectedBasisRevision)
            throw new AppError("conflict", "A newer balance statement exists; reload it.");
          const ids = input.reflections.map((row) => row.transactionId).sort();
          const transactions = await tx
            .select()
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.userId, context.userId),
                eq(financeTransactions.accountId, account.id),
              ),
            )
            .orderBy(financeTransactions.id)
            .limit(LIMIT + 1)
            .for("update");
          if (
            transactions.length > LIMIT ||
            transactions.length !== ids.length ||
            transactions.some(
              (row) =>
                input.reflections.find((ref) => ref.transactionId === row.id)
                  ?.transactionRevision !== row.contextualRevision.toString() ||
                input.reflections.find((ref) => ref.transactionId === row.id)
                  ?.reimbursementRelationshipRevision !==
                  row.reimbursementRelationshipRevision.toString(),
            )
          )
            throw new AppError(
              "conflict",
              "Review every known account transaction at its current revision before recording a statement; the safe review limit is 1000.",
            );
          const [saved] = await tx
            .insert(financeCashBalanceBases)
            .values({
              userId: context.userId,
              actorUserId: context.userId,
              approvalActor:
                context.actorType === "agent" ? { type: "agent", id: context.actorId } : null,
              recordedAt: now(),
              accountId: account.id,
              basisRevision: input.expectedBasisRevision + 1,
              accountContextualRevision: account.contextualRevision,
              kind: input.kind,
              amountCents: input.amountCents,
              currencyCode: input.currencyCode,
              asOf: new Date(input.asOf),
              validUntil: new Date(input.validUntil),
              protectedFloorCents: input.protectedFloorCents,
            })
            .returning();
          if (!saved)
            throw new AppError("internal_error", "Balance statement could not be recorded.");
          const reflections = input.reflections.length
            ? await tx
                .insert(financeBalanceInclusions)
                .values(
                  input.reflections.map((ref) => ({
                    userId: context.userId,
                    basisId: saved.id,
                    recordedAt: saved.recordedAt,
                    transactionId: ref.transactionId,
                    transactionContextualRevision: BigInt(ref.transactionRevision),
                    reimbursementRelationshipRevision: BigInt(
                      ref.reimbursementRelationshipRevision,
                    ),
                    reflection: ref.reflection,
                  })),
                )
                .returning()
            : [];
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.balance_basis.confirmed",
              before: { basisRevision: previous?.basisRevision ?? 0 },
              after: {
                basisId: saved.id,
                basisRevision: saved.basisRevision,
                reflectionCount: reflections.length,
              },
              entityId: account.id,
              entityType: "finance_account",
              principal: context,
              requestId: context.requestId,
            }),
          );
          return cashflowResult(
            basisValue(saved, reflections),
            "Your balance statement and exact transaction reflections were recorded.",
          );
        },
      );
    },
    async getFinanceCashflowProjection(
      userId: string,
      raw: FinanceCashflowProjectionQuery,
      executor?: CashflowTransaction,
    ): Promise<FinanceCashflowProjectionView> {
      const query = financeCashflowProjectionQuerySchema.parse(raw);
      const read = <T>(
        fn: (tx: CashflowTransaction) => Promise<T>,
        options: Parameters<Database["transaction"]>[1],
      ) => (executor ? fn(executor) : db.transaction(fn, options));
      return read(
        async (tx) => {
          const schedule = await readOccurrences(
            userId,
            {
              from: query.from,
              to: query.to,
              ...(query.accountIds !== undefined ? { accountIds: query.accountIds } : {}),
            },
            tx,
          );
          const unavailable = (
            code:
              | "balance_basis_unavailable"
              | "actual_review_required"
              | "unconfirmed_schedule"
              | "unknown_amount",
          ): FinanceCashflowProjectionView => ({
            schedule,
            projection: { status: "unavailable", reasons: [{ code, evidenceId: null }] },
          });
          if (schedule.unavailableSources.some((source) => source.reason !== "irregular_cadence"))
            return unavailable("unconfirmed_schedule");
          // Preserve full selected-account history for opening-balance reflection checks.
          // A scoped closure overflow remains unavailable; never drop old unreviewed actuals.
          const data = await readCashflowActuals(tx, userId, {
            ...query,
            from: "0001-01-01",
            to: "9999-12-31",
          });
          const bases = await listFinanceBalanceBases(userId, query.accountIds, tx);
          const selected = data.accounts.filter((row) => row.includeInPlanning);
          if (
            data.truncated ||
            !selected.length ||
            selected.some(
              (account) =>
                !bases.some(
                  (basis) =>
                    basis.accountId === account.id &&
                    basis.accountRevision === account.contextualRevision.toString(),
                ),
            )
          )
            return unavailable("balance_basis_unavailable");
          const asOf = now();
          const timezone = await tx.query.users.findFirst({
            where: (table, { eq }) => eq(table.id, userId),
            columns: { planningTimezone: true },
          });
          if (!timezone) return unavailable("balance_basis_unavailable");
          const today = localDateToIso(localDateAt(asOf, timezone.planningTimezone));
          // Reversal restores an occurrence's residual; it never cancels its commitment.
          // Only the canonical effective interval determines whether history is forecastable.
          const active = schedule.occurrences.filter((row) => row.inCurrentSchedule);
          const paydayRow = active
            .filter(
              (row) =>
                row.source.kind === "income" &&
                row.source.id === query.selectedIncomeStreamId &&
                row.localDate >= today &&
                row.localDate >= query.from,
            )
            .sort(
              (a, b) => a.localDate.localeCompare(b.localDate) || a.key.localeCompare(b.key),
            )[0];
          if (!paydayRow)
            return {
              schedule,
              projection: {
                status: "unavailable",
                reasons: [{ code: "next_payday_unavailable", evidenceId: null }],
              },
            } satisfies FinanceCashflowProjectionView;
          // Historical irregular intervals remain visible in the schedule read. Only an
          // interval overlapping the prospective payday horizon makes its forecast unknown.
          const horizonVersions = await tx
            .select()
            .from(financeRecurringScheduleVersions)
            .where(
              and(
                eq(financeRecurringScheduleVersions.userId, userId),
                inArray(
                  financeRecurringScheduleVersions.accountId,
                  selected.map((account) => account.id),
                ),
                lte(financeRecurringScheduleVersions.effectiveFrom, paydayRow.localDate),
              ),
            )
            .limit(1001);
          if (
            horizonVersions.length > 1000 ||
            horizonVersions.some(
              (version) =>
                version.cadence === "irregular" &&
                !horizonVersions.some(
                  (successor) =>
                    successor.supersedesId === version.id && successor.effectiveFrom <= today,
                ),
            )
          )
            return unavailable("unconfirmed_schedule");
          const horizon = active.filter((row) => row.localDate <= paydayRow.localDate);
          // Out-of-effective-interval history remains inspectable, outside forecast inputs.
          if (
            horizon.some(
              (row) =>
                row.amountBasis !== "fixed" ||
                row.matchState === "invalidated" ||
                row.expectedAmountCents === null,
            )
          )
            return unavailable("unknown_amount");
          const horizonMatchIds = new Set(horizon.flatMap((row) => row.matchIds));
          const horizonEvents = schedule.matchEvents.filter(
            (event) => horizonMatchIds.has(event.id) && event.kind === "match",
          );
          const requiredActualIds = new Set(
            horizonEvents.flatMap((event) => {
              const id =
                event.incomeTransactionId ??
                data.allocations.find((allocation) => allocation.id === event.allocationId)
                  ?.transactionId;
              return id ? [id] : [];
            }),
          );
          const replacedHolds = replacedPendingTransactionIds(
            data.transactions.filter((row) => row.pending),
            data.transactions.filter((row) => !row.pending && row.transactionDate <= today),
          );
          const movements: PaydayActualMovement[] = [];
          // Validate all known reflection revisions before filtering the calculation horizon.
          // Unexplained historical/new/changed actuals never disappear from the basis check.
          for (const row of data.transactions.filter((entry) =>
            selected.some((account) => account.id === entry.accountId),
          )) {
            if (replacedHolds.has(row.id) && !requiredActualIds.has(row.id)) continue;
            const basis = bases.find((entry) => entry.accountId === row.accountId);
            const reflection = basis?.reflections.find(
              (ref) =>
                ref.transactionId === row.id &&
                ref.transactionRevision === row.contextualRevision.toString() &&
                ref.reimbursementRelationshipRevision ===
                  row.reimbursementRelationshipRevision.toString(),
            );
            if (!reflection) return unavailable("actual_review_required");
            // Balance-only syncs do not advance the account contextual revision.
            // Validate the replacement against today's amount even for older postings.
            const account = selected.find((account) => account.id === row.accountId);
            if (
              !basis ||
              !account ||
              ((row.pending || row.pendingTransactionId) &&
                (basis.amountCents !== account.balance ||
                  Date.parse(basis.recordedAt) > asOf.getTime()))
            )
              return unavailable("actual_review_required");
            if (row.pending) {
              // A reviewed hold can reserve cash without ever qualifying as settlement.
              // Consume the bank amount once, not its category splits or expected matches.
              // A future credit can already inflate opening cash, even on a transfer leg.
              // Only known outflows may be ignored beyond the payday horizon.
              const direction = movementDirection(row);
              if (!direction) return unavailable("actual_review_required");
              if (
                direction === "expense" &&
                row.transactionDate > paydayRow.localDate &&
                !requiredActualIds.has(row.id)
              )
                continue;
              const eligibility = data.eligibility(row, direction);
              if (
                requiredActualIds.has(row.id) ||
                eligibility.reasons.length !== 1 ||
                eligibility.reasons[0] !== "pending"
              )
                return unavailable("actual_review_required");
              movements.push({
                id: `transaction:${row.id}`,
                version: `${row.contextualRevision}:${row.reimbursementRelationshipRevision}`,
                accountId: row.accountId,
                localDate: today,
                amountMinorUnits: row.amount,
                currencyCode: row.currencyCode ?? account.currencyCode ?? "",
                direction: direction === "income" ? "incoming" : "outgoing",
                classification: direction === "income" ? "external_income" : "external_expense",
                pairedMovementId: null,
                postingStatus: "pending",
                balanceReflection: reflection.reflection,
              });
              continue;
            }
            if (row.pendingTransactionId && reflection.reflection !== "included")
              return unavailable("actual_review_required");
            if (row.transactionDate < query.from) {
              if (reflection.reflection !== "included")
                return unavailable("actual_review_required");
              if (!requiredActualIds.has(row.id)) continue;
            }
            if (row.transactionDate > paydayRow.localDate) {
              if (requiredActualIds.has(row.id)) return unavailable("actual_review_required");
              continue;
            }
            const eligibility = data.eligibility(
              row,
              row.direction === "income" ? "income" : "expense",
            );
            if (
              isIncludedNonRecurringCredit({
                userId,
                transaction: row,
                basis,
                reflection,
                actualCurrencyCode:
                  row.currencyCode ??
                  selected.find((account) => account.id === row.accountId)?.currencyCode ??
                  null,
                requiredForOccurrence: requiredActualIds.has(row.id),
                eligibility,
              })
            )
              continue;
            if (!eligibility.eligible) return unavailable("actual_review_required");
            const common = {
              localDate: row.transactionDate,
              currencyCode: row.currencyCode ?? basis?.currencyCode ?? "",
              accountId: row.accountId,
              direction: row.direction === "income" ? ("incoming" as const) : ("outgoing" as const),
              classification:
                row.direction === "income"
                  ? ("external_income" as const)
                  : ("external_expense" as const),
              pairedMovementId: null,
              postingStatus: "posted" as const,
              balanceReflection: reflection.reflection,
            };
            const allocations = data.allocations.filter(
              (allocation) => allocation.transactionId === row.id && allocation.state === "active",
            );
            if (row.direction === "expense" && allocations.length) {
              if (
                allocations.reduce((sum, allocation) => sum + allocation.amount, 0) !== row.amount
              )
                return unavailable("actual_review_required");
              for (const allocation of allocations) {
                if (!data.eligibility(row, "expense", allocation).eligible)
                  return unavailable("actual_review_required");
                movements.push({
                  ...common,
                  id: `allocation:${allocation.id}`,
                  version: `${row.contextualRevision}:${row.reimbursementRelationshipRevision}:${allocation.revision}`,
                  amountMinorUnits: allocation.amount,
                });
              }
            } else
              movements.push({
                ...common,
                id: `transaction:${row.id}`,
                version: `${row.contextualRevision}:${row.reimbursementRelationshipRevision}`,
                amountMinorUnits: row.amount,
              });
          }
          const occurrences: PaydayOccurrence[] = horizon.map((row) => {
            const replacements = new Map<string, number>();
            for (const event of horizonEvents.filter((entry) => row.matchIds.includes(entry.id))) {
              const actualId = event.allocationId
                ? `allocation:${event.allocationId}`
                : event.incomeTransactionId
                  ? `transaction:${event.incomeTransactionId}`
                  : "";
              replacements.set(actualId, (replacements.get(actualId) ?? 0) + event.amountCents);
            }
            return {
              id: row.key,
              version: row.scheduleVersionId,
              localDate: row.localDate,
              amountMinorUnits: row.expectedAmountCents,
              currencyCode: row.currencyCode,
              accountId: row.accountId ?? "",
              direction: row.source.kind === "income" ? "incoming" : "outgoing",
              classification: row.source.kind === "income" ? "external_income" : "external_expense",
              incomeStreamId: row.source.kind === "income" ? row.source.id : null,
              pairedOccurrenceId: null,
              remainingExpectedMinorUnits: row.remainingExpectedCents,
              matches: [...replacements].map(([actualMovementId, replacedExpectedMinorUnits]) => ({
                actualMovementId,
                replacedExpectedMinorUnits,
              })),
            };
          });
          const payday = occurrences.find((row) => row.id === paydayRow.key);
          const chosen = bases.filter((basis) =>
            selected.some((account) => account.id === basis.accountId),
          );
          const floors = chosen.map((basis) => basis.protectedFloorCents);
          const floorKnown = floors.every((value) => value !== null);
          const projection = projectPaydayCycle({
            periodStartLocalDate: query.from,
            asOfLocalDate: localDateToIso(localDateAt(asOf, timezone.planningTimezone)),
            asOfInstant: asOf.toISOString(),
            selectedIncomeStreamId: query.selectedIncomeStreamId,
            nextPayday: {
              occurrenceId: payday?.id ?? "",
              localDate: payday?.localDate ?? null,
              dateBasis: payday ? "authoritative" : "unknown",
            },
            balances: chosen.map((basis) => {
              const account = selected.find((row) => row.id === basis.accountId);
              return {
                accountId: basis.accountId,
                accountKind: account?.kind === "cash" ? "cash" : "other",
                basis: basis.kind,
                amountMinorUnits: basis.amountCents,
                currencyCode: basis.currencyCode,
                asOfInstant: basis.asOf,
                validUntilInstant: basis.validUntil,
                sourceRevision: `${basis.id}:${basis.basisRevision}`,
                included: true,
                ownershipFraction:
                  account?.ownershipType === "individual"
                    ? 1
                    : account?.ownershipShareBps === null
                      ? 0
                      : (account?.ownershipShareBps ?? 0) / 10000,
              };
            }),
            occurrences,
            actualMovements: movements,
            ...(floorKnown && chosen.length
              ? {
                  protectedFloor: {
                    amountMinorUnits: floors.reduce<number>((sum, value) => sum + (value ?? 0), 0),
                    currencyCode: chosen[0]?.currencyCode ?? "",
                    accountIds: chosen.map((basis) => basis.accountId),
                    confirmed: true,
                    asOfLocalDate: query.from,
                    sourceRevision: chosen.map((basis) => basis.id).join(":"),
                  },
                }
              : {}),
          });
          return { schedule, projection };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
  };
}
