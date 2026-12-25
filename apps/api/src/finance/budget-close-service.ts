import {
  auditEvents,
  type Database,
  financeAccounts,
  financeForecastPredictions,
  users,
} from "@personal-os/database";
import {
  type AccountEntitlements,
  type FinanceMonthClose,
  type FinanceMonthCloseBlocker,
  type FinanceMonthCloseReceipt,
  finalDayOfMonth,
  financeAccountFeedsSpending,
  financeForecastScorecard,
  financeMonthCloseReceiptSchema,
  financeMonthCloseSchema,
  financeMonthSchema,
  financePeriodProvableOn,
  type RecordFinanceMonthCloseInput,
  recordFinanceMonthCloseInputSchema,
} from "@personal-os/domain";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { getAccountEntitlements, lockAccountEntitlements } from "../account-entitlements.js";
import { auditValues } from "../audit.js";
import { AppError, isUniqueViolation } from "../errors.js";
import { createFinanceBudgetBaselineQualificationService } from "./baseline-qualification-service.js";
import {
  type CloseBasis,
  type CloseSnapshot,
  closeSnapshotSchema,
  ownCloseSnapshot,
  readRecordedCloses,
  replayClose,
} from "./budget-close-snapshot.js";
import { budgetPlanningDate } from "./budget-plan-projection.js";
import { projectBudgetHistory, shiftFinanceMonth } from "./budget-rollover-service.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  type FinanceTransaction,
  requireFinanceExecution,
  requireFinanceMutation,
} from "./context.js";

/** Automatic closing looks back this far. Older months close only when someone asks. */
const automaticCloseMonths = 3;
/** A month that can't close yet is looked at again after this long, not on every tick. */
const automaticRetryMs = 6 * 60 * 60 * 1_000;

/** Account access is read inside the same transaction as any disclosure or write. */
function requireFinances(entitlements: AccountEntitlements | null) {
  if (!entitlements?.workspaces.includes("finances"))
    throw new AppError("forbidden", "Finances is unavailable for this account.");
  return entitlements;
}

const closeLock = (userId: string) => `finance-budget-close:${userId}`;

/** A month closes over its whole approved scope, never a selection the caller invents. */
async function readScope(
  db: Database,
  tx: FinanceTransaction,
  userId: string,
  asOf: Date,
  month?: string,
) {
  const [owner] = await tx
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId));
  if (!owner?.timezone) throw new AppError("conflict", "Check the planning timezone.");
  const today = budgetPlanningDate(asOf, owner.timezone);
  const current = today.slice(0, 7);
  const period = month ?? shiftFinanceMonth(current, -1);
  const read = await createFinanceBudgetBaselineQualificationService({
    db,
    now: () => asOf,
  }).getQualification(userId, period, tx);
  const qualified = read.state === "qualified" ? read.qualification : null;
  const planned = await tx
    .select({
      id: financeAccounts.id,
      kind: financeAccounts.kind,
      name: financeAccounts.name,
      currency: financeAccounts.currencyCode,
      planning: financeAccounts.includeInPlanning,
    })
    .from(financeAccounts)
    .where(
      and(
        eq(financeAccounts.userId, userId),
        qualified
          ? inArray(financeAccounts.id, qualified.accountIds)
          : eq(financeAccounts.includeInPlanning, true),
      ),
    );
  // An investment's balance moves with the market, so its activity can never explain it. It holds no
  // spending to close, unless the person's own budget names it.
  const accounts = qualified ? planned : planned.filter(financeAccountFeedsSpending);
  const blockers: FinanceMonthCloseBlocker[] = [];
  const unsupported = accounts.filter((row) => !row.planning || row.currency !== "USD");
  if (unsupported.length)
    blockers.push({
      code: "accounts_unsupported",
      message: "These accounts are outside planning or not in US dollars.",
      accounts: unsupported.map(({ id, name }) => ({ id, name })),
    });
  if (
    !accounts.length ||
    (read.state === "unavailable" && read.reason === "scope_unavailable") ||
    (qualified && (qualified.currency !== "USD" || qualified.period.timezone !== owner.timezone))
  )
    blockers.push({
      code: "scope_unavailable",
      message: "Review which accounts this month's budget covers.",
    });
  return {
    userId,
    timezone: owner.timezone,
    today,
    current,
    month: period,
    accountIds: accounts.map((row) => row.id).sort(),
    blockers,
  };
}
type Scope = Awaited<ReturnType<typeof readScope>>;

function conflict() {
  return new AppError("conflict", "The close changed. Refresh the history before trying again.");
}

/** What this month's own posted evidence supports right now, or every reason it can't close. */
async function captureClose(db: Database, tx: FinanceTransaction, scope: Scope, asOf: Date) {
  const uncategorized = { count: 0, netCents: 0 };
  if (scope.blockers.length)
    return { basis: undefined, approved: true, priorBudgeted: false, uncategorized, ...scope };
  const { basis, capture } = await projectBudgetHistory(
    {
      db,
      tx,
      userId: scope.userId,
      asOf,
      accountIds: scope.accountIds,
      month: shiftFinanceMonth(scope.month, 1),
    },
    new Map(),
    scope.month,
  );
  return {
    basis,
    approved: capture?.approved ?? false,
    priorBudgeted: capture?.priorBudgeted ?? false,
    blockers: capture?.blockers ?? [],
    uncategorized: capture?.uncategorized ?? uncategorized,
  };
}

/** The posted records a close counted, for telling whether they changed since. */
function postedDigest(basis: CloseBasis) {
  return JSON.stringify([
    basis.postings
      .map(({ contribution: row }) => [
        row.transactionId,
        row.allocationId,
        row.categoryId,
        row.netCents,
      ])
      .map((row) => JSON.stringify(row))
      .sort(),
    [...basis.billPayments].sort(([a], [b]) => a.localeCompare(b)),
  ]);
}

/** Append a close and any dependent carry corrections atomically. Descendants keep
 * their own posting evidence, approved budget and priorities from their existing close. */
async function appendCloseChain(
  tx: FinanceTransaction,
  input: {
    scope: Scope;
    basis: CloseBasis;
    operation: "close" | "reopen";
    entitlementRevision: number;
    actor: CloseSnapshot["actor"];
    requestId: string;
    closes: ReadonlyMap<string, CloseSnapshot>;
    asOf: Date;
  },
) {
  const { scope, closes, asOf } = input;
  const affected: CloseSnapshot["result"][] = [];
  let predecessor = closes.get(shiftFinanceMonth(scope.month, -1))?.result;
  let month = scope.month;
  for (;;) {
    const old = closes.get(month);
    if (month !== scope.month && !old) break;
    const frozen = month === scope.month ? input.basis : old?.basis;
    if (!frozen || (old && old.result.cutoff > asOf.toISOString())) throw conflict();
    const snapshot = closeSnapshotSchema.parse({
      userId: scope.userId,
      actor: input.actor,
      entitlementRevision: input.entitlementRevision,
      operation: month === scope.month ? input.operation : "rebase",
      priorMonthRevision: predecessor?.revision ?? null,
      basis: frozen,
      result: {
        ...replayClose(frozen, predecessor),
        verification: "confirmed",
        revision: (old?.result.revision ?? 0) + 1,
        cutoff: asOf.toISOString(),
      },
    });
    await tx.execute(sql`
      INSERT INTO finance_budget_close_revisions (user_id, period_month, revision, cutoff, snapshot)
      VALUES (${scope.userId}, ${month}, ${snapshot.result.revision}, ${asOf.toISOString()}, ${JSON.stringify(snapshot)}::jsonb)
    `);
    affected.push(snapshot.result);
    predecessor = snapshot.result;
    month = shiftFinanceMonth(month, 1);
  }
  // One quiet activity entry. A close never notifies or texts anyone.
  await tx.insert(auditEvents).values(
    auditValues({
      action: input.operation === "close" ? "finance.month_closed" : "finance.month_reopened",
      entityId: input.basis.plan.budgetVersionId,
      entityType: "finance_budget_version",
      before: null,
      after: {
        month: scope.month,
        revisions: affected.map((row) => ({ month: row.month, revision: row.revision })),
      },
      principal: { userId: scope.userId, actorId: input.actor.id, actorType: input.actor.type },
      requestId: input.requestId,
    }),
  );
  return affected;
}

function isSerializationFailure(error: unknown) {
  for (let e: unknown = error; e instanceof Error; e = e.cause)
    if ("code" in e && e.code === "40001") return true;
  return false;
}

/**
 * Records finished months. Reads never close anything: a month closes when its posted records are
 * proven, either automatically or because someone asks, and changes only by an explicit reopen.
 */
export function createFinanceBudgetCloseService({ db, now }: { db: Database; now: () => Date }) {
  const retryAfter = new Map<string, number>();

  async function closeFinishedMonths(userId: string) {
    return db.transaction(
      async (tx) => {
        const entitlements = await lockAccountEntitlements(tx, userId);
        if (!entitlements?.workspaces.includes("finances")) return [];
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${closeLock(userId)}, 0))`,
        );
        const asOf = now();
        const { today, current } = await readScope(db, tx, userId, asOf);
        const closed: string[] = [];
        const { rows } = await tx.execute<{ latest: string | null }>(sql`
          SELECT max(period_month) AS latest FROM finance_budget_close_revisions
          WHERE user_id = ${userId}
        `);
        let latest = rows[0]?.latest ?? null;
        for (let back = automaticCloseMonths; back > 0; back -= 1) {
          const month = shiftFinanceMonth(current, -back);
          if (latest && month <= latest) continue;
          if (today < financePeriodProvableOn(finalDayOfMonth(month))) break;
          const scope = await readScope(db, tx, userId, asOf, month);
          const capture = await captureClose(db, tx, scope, asOf);
          if (!capture.approved) continue;
          const closes = await readRecordedCloses(tx, userId, shiftFinanceMonth(month, -1), month);
          // The first close may start fresh. After that a month waits for the one before it,
          // so carried money is never dropped without someone choosing to.
          const skipsCarry = latest !== null && capture.priorBudgeted && !closes.size;
          // An uncategorized purchase would eat into other lines, so it waits for a category.
          if (!capture.basis || capture.uncategorized.count || skipsCarry) {
            // Skip only a month whose evidence can't be had, and only before the first close.
            if (latest || capture.basis) break;
            continue;
          }
          await appendCloseChain(tx, {
            scope,
            basis: capture.basis,
            operation: "close",
            entitlementRevision: entitlements.revision,
            actor: { type: "system", id: "monthly-close" },
            requestId: `monthly-close:${month}`,
            closes,
            asOf,
          });
          closed.push(month);
          latest = month;
        }
        return closed;
      },
      { isolationLevel: "serializable" },
    );
  }

  return {
    /** One month's close, what still blocks it and its history. Defaults to last month. */
    async status(userId: string, rawMonth?: string): Promise<FinanceMonthClose> {
      const requested = financeMonthSchema.optional().parse(rawMonth);
      return db.transaction(
        async (tx) => {
          const entitlements = requireFinances(await getAccountEntitlements(tx, userId));
          const asOf = now();
          const scope = await readScope(db, tx, userId, asOf, requested);
          const { month } = scope;
          const history = await tx.execute<{ snapshot: unknown }>(sql`
            SELECT snapshot FROM finance_budget_close_revisions
            WHERE user_id = ${userId} AND period_month = ${month}
            ORDER BY revision DESC
          `);
          const revisions = history.rows.map((row) =>
            ownCloseSnapshot(row.snapshot, userId, month),
          );
          const predictions = await tx
            .select({ outcome: financeForecastPredictions.outcome })
            .from(financeForecastPredictions)
            .where(
              and(
                eq(financeForecastPredictions.userId, userId),
                gte(financeForecastPredictions.untilDate, `${month}-01`),
                lte(financeForecastPredictions.untilDate, finalDayOfMonth(month)),
              ),
            );
          const priorMonth = shiftFinanceMonth(month, -1);
          const prior = (await readRecordedCloses(tx, userId, priorMonth, priorMonth)).get(
            priorMonth,
          );
          const [recorded] = revisions;
          const finished = month < scope.current;
          const capture = finished ? await captureClose(db, tx, scope, asOf) : null;
          const state = recorded
            ? "closed"
            : !capture
              ? "open"
              : !capture.approved
                ? "no_budget"
                : capture.basis
                  ? "ready"
                  : "waiting";
          return financeMonthCloseSchema.parse({
            month,
            state,
            result:
              recorded?.result ??
              (capture?.basis ? replayClose(capture.basis, prior?.result) : null),
            blockers: state === "waiting" ? capture?.blockers : [],
            uncategorized: capture?.uncategorized ?? { count: 0, netCents: 0 },
            priorUnclosedMonth: capture?.priorBudgeted && !prior ? priorMonth : null,
            changedSinceClose:
              recorded && capture?.basis
                ? postedDigest(capture.basis) !== postedDigest(recorded.basis)
                : null,
            forecasts: financeForecastScorecard(predictions.map((row) => row.outcome)),
            revisions: revisions.map((row) => ({
              revision: row.result.revision,
              operation: row.operation,
              closedAt: row.result.cutoff,
              closedBy: row.actor.type,
              priorMonthRevision: row.priorMonthRevision,
              close: row.result.close,
            })),
            selection: {
              accountIds: scope.accountIds,
              entitlementRevision: entitlements.revision,
              expectedRevision: recorded?.result.revision ?? 0,
            },
          });
        },
        { accessMode: "read only", isolationLevel: "repeatable read" },
      );
    },

    async record(
      raw: RecordFinanceMonthCloseInput,
      context: FinanceMutationContext,
    ): Promise<FinanceMonthCloseReceipt> {
      const parsed = recordFinanceMonthCloseInputSchema.parse(raw);
      const input = { ...parsed, accountIds: [...new Set(parsed.accountIds)].sort() };
      requireFinanceMutation(
        context,
        context.actorType === "agent" ? { approvalSource: "agent_self_approval" } : {},
      );
      try {
        return await db.transaction(
          async (tx) => {
            const entitlements = requireFinances(await lockAccountEntitlements(tx, context.userId));
            if (entitlements.revision !== input.entitlementRevision)
              throw new AppError("forbidden", "Account access changed. Refresh the close first.");
            const asOf = now();
            await requireFinanceExecution(tx, context, asOf);
            const result = await executeFinanceIdempotently(
              db,
              context.actorType === "agent"
                ? { ...context, requiresApprovalBypass: true }
                : context,
              {
                operation: "finance_budget_close",
                idempotencyKey: input.idempotencyKey,
                payload: { ...input, actorId: context.actorId, actorType: context.actorType },
                requireUserAdmission: true,
                lockIdentities: [closeLock(context.userId)],
              },
              async (executor) => {
                // A receipt belongs to the exact authorized request. Today's planning
                // selection and period constrain new writes only.
                const scope = await readScope(db, executor, context.userId, asOf, input.month);
                if (input.month >= scope.current)
                  throw new AppError("invalid_request", "Choose a finished month.");
                if (JSON.stringify(scope.accountIds) !== JSON.stringify(input.accountIds))
                  throw new AppError(
                    "conflict",
                    "Refresh the close and send back every account in its scope.",
                  );
                const priorMonth = shiftFinanceMonth(input.month, -1);
                const closes = await readRecordedCloses(
                  executor,
                  context.userId,
                  priorMonth,
                  shiftFinanceMonth(scope.current, -1),
                );
                const existing = closes.get(input.month);
                if ((existing?.result.revision ?? 0) !== input.expectedRevision) throw conflict();
                const capture = await captureClose(db, executor, scope, asOf);
                if (!capture.basis)
                  throw new AppError(
                    "conflict",
                    `This month can't close yet. ${capture.blockers.map((row) => row.message).join(" ")}`,
                    { blockers: capture.blockers },
                  );
                const startedFresh = existing?.priorMonthRevision === null;
                if (
                  capture.priorBudgeted &&
                  !closes.has(priorMonth) &&
                  !input.startFresh &&
                  !startedFresh
                )
                  throw new AppError(
                    "conflict",
                    `Close ${priorMonth} first, or start fresh without its carry.`,
                  );
                return financeMonthCloseReceiptSchema.parse({
                  affected: await appendCloseChain(executor, {
                    scope,
                    basis: capture.basis,
                    operation: input.operation,
                    entitlementRevision: entitlements.revision,
                    actor: {
                      type: context.actorType === "agent" ? "agent" : "user",
                      id: context.actorId,
                    },
                    requestId: context.requestId,
                    closes,
                    asOf,
                  }),
                });
              },
              tx,
            );
            // Completed idempotent receipts skip the mutator. An expired grant
            // cannot disclose a result after waiting on the same lock.
            await requireFinanceExecution(tx, context, now());
            return result;
          },
          { isolationLevel: "serializable" },
        );
      } catch (error) {
        if (isUniqueViolation(error) || isSerializationFailure(error)) throw conflict();
        throw error;
      }
    },

    /**
     * Closes every finished month whose evidence is complete, oldest first, for owners with an
     * approved budget. Safe to repeat: a closed month is never closed again. One owner's failure
     * never stops the others.
     */
    async closeDue() {
      const at = now();
      const month = at.toISOString().slice(0, 7);
      const { rows } = await db.execute<{ user_id: string }>(sql`
        SELECT DISTINCT v.user_id
        FROM finance_budget_versions v
        JOIN finance_budget_plans p ON p.id = v.plan_id AND p.user_id = v.user_id
        WHERE p.status = 'active' AND v.status IN ('active', 'retired')
          AND v.approved_at IS NOT NULL
          AND v.effective_from >= ${shiftFinanceMonth(month, -automaticCloseMonths - 1)}
          AND v.effective_from < ${month}
          AND NOT EXISTS (
            SELECT 1 FROM finance_budget_close_revisions c
            WHERE c.user_id = v.user_id AND c.period_month >= v.effective_from
          )
      `);
      const result = { closed: 0, failed: 0 };
      for (const { user_id: userId } of rows) {
        if ((retryAfter.get(userId) ?? 0) > at.getTime()) continue;
        retryAfter.set(userId, at.getTime() + automaticRetryMs);
        try {
          result.closed += (await closeFinishedMonths(userId)).length;
        } catch (error) {
          // Another writer won the same month, or its ledger is too large to read. Try later.
          if (
            error instanceof AppError ||
            isUniqueViolation(error) ||
            isSerializationFailure(error)
          )
            continue;
          result.failed += 1;
        }
      }
      return result;
    },
  };
}
