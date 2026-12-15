import { createHash, randomUUID } from "node:crypto";
import type { PlaidTransactionSnapshot, PlaidTransactionWindow } from "@personal-os/connectors";
import {
  auditEvents,
  type Database,
  financeAccountRepairs,
  financeAccounts,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import {
  type ApplyFinanceAccountRepairInput,
  emptyFinanceAccountRepairFindings,
  type FinanceAccountRepair,
  type FinanceAccountRepairFindings,
  type FinanceAccountRepairResult,
  financeAccountRepairFindingsSchema,
  type RequestFinanceAccountRepairInput,
} from "@personal-os/domain";
import { and, desc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import type { PreparedFinanceProviderTransaction } from "../finance-provider-item-sync-service.js";
import { lockReimbursementTopology } from "../finance-reimbursement-locks.js";
import { financeAccountDuplicateEvidence } from "./account-duplicate-service.js";
import { diffRepairWindow, type RepairLedgerRow } from "./account-repair-diff.js";
import { reconcileCardPurposeReviews } from "./card-purpose-review.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  type FinanceTransaction,
  requireFinanceExecution,
  requireFinanceMutation,
} from "./context.js";

type RepairRow = typeof financeAccountRepairs.$inferSelect;
type SourceFact = {
  transactionId: string;
  accountId: string;
  transactionRevision: string;
  currencyCode: string;
  providerDirection: "income" | "expense";
};

export type FinanceAccountRepairOptions = {
  db: Database;
  now: () => Date;
  readWindow: (input: {
    userId: string;
    itemRecordId: string;
    providerAccountId: string;
    startDate: string;
    endDate: string;
  }) => Promise<PlaidTransactionWindow>;
  prepareTransaction: (
    remote: PlaidTransactionSnapshot,
    userId: string,
  ) => Promise<PreparedFinanceProviderTransaction>;
  resolveProjectionLookups: (
    executor: FinanceTransaction,
    userId: string,
    prepared: PreparedFinanceProviderTransaction,
  ) => Promise<{ categoryId: string | null; merchantId: string | null }>;
  admitSourceFacts: (
    facts: readonly SourceFact[],
    sourceHash: string,
    context: FinanceMutationContext,
    tx: FinanceTransaction,
  ) => Promise<unknown[]>;
};

const claimLeaseMs = 5 * 60_000;
const initialWindowDays = 14;
const maxWindowsPerTick = 24;
const tickBudgetMs = 40_000;
const maxAttempts = 5;
const day = 86_400_000;

class RepairRetry extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

const isoDate = (value: Date) => value.toISOString().slice(0, 10);
const addDays = (value: string, days: number) =>
  isoDate(new Date(Date.parse(`${value}T00:00:00Z`) + days * day));
const spanDays = (start: string, end: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / day) + 1;

function findingsOf(row: RepairRow): FinanceAccountRepairFindings {
  const parsed = financeAccountRepairFindingsSchema.safeParse(row.findings);
  if (!parsed.success) throw new AppError("conflict", "The saved repair preview is unreadable.");
  return parsed.data;
}

export function serializeFinanceAccountRepair(row: RepairRow): FinanceAccountRepair {
  return {
    id: row.id,
    accountId: row.accountId,
    status: row.status,
    historyStart: row.historyStart,
    historyEnd: row.historyEnd,
    progress: {
      readThrough:
        row.nextWindowStart === null
          ? row.status === "preview_ready" || row.status === "applied"
            ? row.historyEnd
            : null
          : row.nextWindowStart > row.historyStart
            ? addDays(row.nextWindowStart, -1)
            : null,
      windowsRead: row.windowsRead,
    },
    findings: findingsOf(row),
    revision: row.revision,
    result: row.result ?? null,
    failure:
      row.failureCode === null
        ? null
        : { code: row.failureCode, message: row.failureMessage ?? "The repair failed." },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    appliedAt: row.appliedAt?.toISOString() ?? null,
  };
}

function repairable(account: typeof financeAccounts.$inferSelect | undefined) {
  return (
    account !== undefined &&
    account.provider === "plaid" &&
    account.status === "connected" &&
    account.providerItemRecordId !== null &&
    account.providerAccountId !== null
  );
}

/**
 * "Repair account": re-read a connected account's bank history window by window, preview the
 * differences, and apply only additions and fill-ins. Changed or vanished rows become reviews.
 */
export function createFinanceAccountRepairService(options: FinanceAccountRepairOptions) {
  const { db, now } = options;

  async function ownedRepair(userId: string, id: string) {
    const [row] = await db
      .select()
      .from(financeAccountRepairs)
      .where(and(eq(financeAccountRepairs.id, id), eq(financeAccountRepairs.userId, userId)))
      .limit(1);
    if (!row) throw new AppError("not_found", "The account repair was not found.");
    return row;
  }

  async function claimNext(): Promise<{ row: RepairRow; claimId: string } | null> {
    const claimId = randomUUID();
    const at = now();
    const claimed = await db.execute<{ id: string }>(sql`
      UPDATE finance_account_repairs SET claim_id = ${claimId},
        claim_expires_at = ${new Date(at.getTime() + claimLeaseMs)}, status = 'running',
        updated_at = ${at}
      WHERE id = (
        SELECT id FROM finance_account_repairs
        WHERE status IN ('queued', 'running') AND next_attempt_at <= ${at}
          AND (claim_expires_at IS NULL OR claim_expires_at < ${at})
        ORDER BY next_attempt_at, id FOR UPDATE SKIP LOCKED LIMIT 1
      ) RETURNING id`);
    const id = claimed.rows[0]?.id;
    if (!id) return null;
    const [row] = await db
      .select()
      .from(financeAccountRepairs)
      .where(eq(financeAccountRepairs.id, id))
      .limit(1);
    /* v8 ignore next -- the claimed row was just returned by the same database. */
    if (!row) return null;
    return { row, claimId };
  }

  /** Writes only while this worker still holds the claim; false means another worker took over. */
  async function saveClaimed(
    id: string,
    claimId: string,
    values: Partial<typeof financeAccountRepairs.$inferInsert>,
    audit?: Parameters<typeof auditValues>[0],
  ) {
    return db.transaction(async (tx) => {
      const [saved] = await tx
        .update(financeAccountRepairs)
        .set({ ...values, updatedAt: now() })
        .where(and(eq(financeAccountRepairs.id, id), eq(financeAccountRepairs.claimId, claimId)))
        .returning({ id: financeAccountRepairs.id });
      if (saved && audit) await tx.insert(auditEvents).values(auditValues(audit));
      return saved !== undefined;
    });
  }

  function systemAudit(row: RepairRow, action: string, after: Record<string, unknown>) {
    return {
      action,
      after,
      before: null,
      entityId: row.accountId,
      entityType: "finance_account",
      principal: { actorId: "account-repair", actorType: "system" as const, userId: row.userId },
      requestId: `account-repair:${row.id}`,
    };
  }

  async function ledgerFor(
    accountId: string,
    start: string,
    end: string,
    remote: readonly PlaidTransactionSnapshot[],
  ): Promise<RepairLedgerRow[]> {
    const ids = [
      ...new Set(
        remote.flatMap((item) =>
          item.pendingTransactionId
            ? [item.transactionId, item.pendingTransactionId]
            : [item.transactionId],
        ),
      ),
    ];
    return db
      .select({
        id: financeTransactions.id,
        amount: financeTransactions.amount,
        contextualRevision: financeTransactions.contextualRevision,
        currencyCode: financeTransactions.currencyCode,
        merchant: financeTransactions.merchant,
        pending: financeTransactions.pending,
        pendingTransactionId: financeTransactions.pendingTransactionId,
        providerDirection: financeTransactions.providerDirection,
        providerTransactionId: financeTransactions.providerTransactionId,
        transactionDate: financeTransactions.transactionDate,
      })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.accountId, accountId),
          or(
            and(
              sql`${financeTransactions.transactionDate} >= ${start}`,
              lte(financeTransactions.transactionDate, end),
            ),
            ...(ids.length
              ? [
                  inArray(financeTransactions.providerTransactionId, ids),
                  inArray(financeTransactions.pendingTransactionId, ids),
                ]
              : []),
          ),
        ),
      );
  }

  async function leftoverAccountIds(userId: string, accountId: string) {
    const accounts = await db
      .select()
      .from(financeAccounts)
      .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.provider, "plaid")));
    const kept = accounts.find((account) => account.id === accountId);
    /* v8 ignore next -- the repaired account was loaded moments earlier; cascade deletes repairs. */
    if (!kept) return [];
    return accounts
      .filter(
        (account) =>
          account.id !== accountId &&
          account.providerItemRecordId === null &&
          financeAccountDuplicateEvidence(account, kept) !== null,
      )
      .map((account) => account.id)
      .sort();
  }

  async function finalize(row: RepairRow, claimId: string, findings: FinanceAccountRepairFindings) {
    const conflicted = new Set(findings.conflicts.map((item) => item.transactionId));
    findings.notReturned = findings.notReturned.filter(
      (item) => !conflicted.has(item.transactionId),
    );
    findings.leftoverAccountIds = await leftoverAccountIds(row.userId, row.accountId);
    const revision = createHash("sha256")
      .update(JSON.stringify({ id: row.id, accountId: row.accountId, findings }))
      .digest("hex");
    await saveClaimed(
      row.id,
      claimId,
      {
        claimExpiresAt: null,
        claimId: null,
        completedAt: now(),
        findings,
        nextWindowStart: null,
        revision,
        status: "preview_ready",
      },
      systemAudit(row, "finance.account_repair_previewed", {
        missing: findings.missing.length,
        fillIns: findings.fillIns.length,
        conflicts: findings.conflicts.length,
        notReturned: findings.notReturned.length,
        truncated: findings.truncated,
      }),
    );
  }

  async function fail(row: RepairRow, claimId: string, code: string, message: string) {
    await saveClaimed(
      row.id,
      claimId,
      {
        claimExpiresAt: null,
        claimId: null,
        completedAt: now(),
        failureCode: code,
        failureMessage: message,
        status: "failed",
      },
      systemAudit(row, "finance.account_repair_failed", { code }),
    );
  }

  async function advance(row: RepairRow, claimId: string) {
    const [account] = await db
      .select()
      .from(financeAccounts)
      .where(and(eq(financeAccounts.id, row.accountId), eq(financeAccounts.userId, row.userId)))
      .limit(1);
    if (!repairable(account) || !account?.providerItemRecordId || !account.providerAccountId)
      return fail(
        row,
        claimId,
        "account_not_repairable",
        "This account is no longer connected to its bank. Reconnect it, then repair again.",
      );
    const findings = findingsOf(row);
    let start = row.nextWindowStart;
    let windowDays = initialWindowDays;
    let windowsRead = row.windowsRead;
    const deadline = Date.now() + tickBudgetMs;
    let reads = 0;
    try {
      while (start !== null && start <= row.historyEnd) {
        if (reads >= maxWindowsPerTick || Date.now() > deadline) break;
        const proposedEnd = addDays(start, windowDays - 1);
        const end = proposedEnd < row.historyEnd ? proposedEnd : row.historyEnd;
        reads += 1;
        let read: PlaidTransactionWindow;
        try {
          read = await options.readWindow({
            userId: row.userId,
            itemRecordId: account.providerItemRecordId,
            providerAccountId: account.providerAccountId,
            startDate: start,
            endDate: end,
          });
        } catch {
          throw new RepairRetry("provider_error");
        }
        const state = read.coverage.state;
        if (state === "unavailable") throw new RepairRetry(read.coverage.reason);
        const span = spanDays(start, end);
        if (state !== "complete" && span > 1) {
          // Too much for one bounded read: halve the window and read the same start again.
          windowDays = Math.max(1, Math.floor(span / 2));
          continue;
        }
        if (state === "complete") findings.windows.complete += 1;
        else findings.windows.incomplete += 1;
        if (state !== "conflict") {
          diffRepairWindow({
            findings,
            remote: read.transactions,
            ledger: await ledgerFor(account.id, start, end, read.transactions),
            window: { start, end, complete: state === "complete" },
          });
        }
        windowsRead += 1;
        start = addDays(end, 1);
        if (state === "complete") windowDays = Math.min(initialWindowDays, windowDays * 2);
        const owned = await saveClaimed(row.id, claimId, {
          claimExpiresAt: new Date(now().getTime() + claimLeaseMs),
          findings,
          nextWindowStart: start > row.historyEnd ? null : start,
          windowsRead,
        });
        if (!owned) return;
      }
    } catch (error) {
      /* v8 ignore next -- only bank reads raise RepairRetry; anything else is a defect to surface. */
      if (!(error instanceof RepairRetry)) throw error;
      if (error.reason === "not_initialized")
        return fail(
          row,
          claimId,
          "bank_history_not_ready",
          "The bank has not finished preparing this account's history. Try again later.",
        );
      const attempts = row.attempts + 1;
      if (attempts >= maxAttempts)
        return fail(
          row,
          claimId,
          "bank_history_unavailable",
          "The bank did not return this account's history after several tries. Try again later, or reconnect the account if it keeps failing.",
        );
      await saveClaimed(row.id, claimId, {
        attempts,
        claimExpiresAt: null,
        claimId: null,
        failureCode: null,
        nextAttemptAt: new Date(now().getTime() + 2 ** attempts * 60_000),
      });
      return;
    }
    if (start === null || start > row.historyEnd) return finalize(row, claimId, findings);
    await saveClaimed(row.id, claimId, {
      claimExpiresAt: null,
      claimId: null,
      nextAttemptAt: now(),
    });
  }

  return {
    async requestRepair(
      accountId: string,
      input: RequestFinanceAccountRepairInput,
      context: FinanceMutationContext,
    ): Promise<FinanceAccountRepair> {
      requireFinanceMutation(context);
      return db.transaction(async (tx) => {
        await requireFinanceExecution(tx, context, now());
        const [account] = await tx
          .select()
          .from(financeAccounts)
          .where(and(eq(financeAccounts.id, accountId), eq(financeAccounts.userId, context.userId)))
          .for("update")
          .limit(1);
        if (!account) throw new AppError("not_found", "The financial account was not found.");
        if (!repairable(account))
          throw new AppError(
            "invalid_request",
            "Repair needs an account connected to its bank. Reconnect it first.",
          );
        const [active] = await tx
          .select()
          .from(financeAccountRepairs)
          .where(
            and(
              eq(financeAccountRepairs.accountId, accountId),
              inArray(financeAccountRepairs.status, ["queued", "running"]),
            ),
          )
          .limit(1);
        if (active) return serializeFinanceAccountRepair(active);
        const historyEnd = isoDate(now());
        const startDate = new Date(`${historyEnd}T00:00:00Z`);
        startDate.setUTCMonth(startDate.getUTCMonth() - input.months);
        const historyStart = isoDate(startDate);
        const [created] = await tx
          .insert(financeAccountRepairs)
          .values({
            accountId,
            findings: emptyFinanceAccountRepairFindings(),
            historyEnd,
            historyStart,
            nextAttemptAt: now(),
            nextWindowStart: historyStart,
            requestedByActorId: context.actorId,
            requestedByActorType: context.actorType,
            status: "queued",
            userId: context.userId,
          })
          .returning();
        /* v8 ignore next -- INSERT ... RETURNING yields the row or throws. */
        if (!created) throw new AppError("internal_error", "The repair was not saved.");
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.account_repair_requested",
            after: { repairId: created.id, historyStart, historyEnd },
            before: null,
            entityId: accountId,
            entityType: "finance_account",
            principal: {
              actorId: context.actorId,
              actorType: context.actorType,
              userId: context.userId,
            },
            requestId: context.requestId,
          }),
        );
        return serializeFinanceAccountRepair(created);
      });
    },

    async getRepair(userId: string, id: string) {
      return serializeFinanceAccountRepair(await ownedRepair(userId, id));
    },

    async getLatestRepair(userId: string, accountId: string) {
      const [row] = await db
        .select()
        .from(financeAccountRepairs)
        .where(
          and(
            eq(financeAccountRepairs.userId, userId),
            eq(financeAccountRepairs.accountId, accountId),
          ),
        )
        .orderBy(desc(financeAccountRepairs.createdAt), desc(financeAccountRepairs.id))
        .limit(1);
      return row ? serializeFinanceAccountRepair(row) : null;
    },

    /** Background tick: advance at most `limit` repairs by a bounded number of windows each. */
    async runDue(limit = 2) {
      let processed = 0;
      for (let index = 0; index < limit; index++) {
        const next = await claimNext();
        if (!next) break;
        processed += 1;
        await advance(next.row, next.claimId);
      }
      return { processed };
    },

    async applyRepair(
      id: string,
      input: ApplyFinanceAccountRepairInput,
      context: FinanceMutationContext,
    ): Promise<FinanceAccountRepair> {
      requireFinanceMutation(context);
      const preview = await ownedRepair(context.userId, id);
      const findings = findingsOf(preview);
      const [account] = await db
        .select()
        .from(financeAccounts)
        .where(
          and(
            eq(financeAccounts.id, preview.accountId),
            eq(financeAccounts.userId, context.userId),
          ),
        )
        .limit(1);
      // Classification reads outside the write transaction, exactly as ordinary sync does.
      const prepared = account?.providerAccountId
        ? await Promise.all(
            findings.missing.map((item) =>
              options.prepareTransaction(
                {
                  accountId: account.providerAccountId as string,
                  amount: item.sourceAmount,
                  currencyCode: item.currencyCode,
                  date: item.date,
                  merchantName: item.merchant,
                  name: item.merchant,
                  pending: false,
                  pendingTransactionId: null,
                  personalFinanceCategory: item.category,
                  transactionId: item.providerTransactionId,
                },
                context.userId,
              ),
            ),
          )
        : [];
      return executeFinanceIdempotently(
        db,
        context,
        {
          executionOwnerPlan: {
            actorIds: context.actorType === "agent" ? [context.actorId] : [],
          },
          idempotencyKey: input.idempotencyKey,
          lockIdentities: [`finance-account-repair:${id}`],
          operation: "finance.account.repair_apply",
          payload: { id, revision: input.revision },
        },
        async (tx) => {
          await requireFinanceExecution(tx, context, now());
          await lockReimbursementTopology(tx, context.userId);
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`finance-provider-lookups:${context.userId}`}, 0))`,
          );
          const [row] = await tx
            .select()
            .from(financeAccountRepairs)
            .where(
              and(
                eq(financeAccountRepairs.id, id),
                eq(financeAccountRepairs.userId, context.userId),
              ),
            )
            .for("update")
            .limit(1);
          /* v8 ignore next -- ownership was checked above and repairs cascade with their account. */
          if (!row) throw new AppError("not_found", "The account repair was not found.");
          if (row.status !== "preview_ready")
            throw new AppError(
              "conflict",
              row.status === "applied"
                ? "This repair was already applied."
                : "This repair has no preview ready to apply yet.",
            );
          if (row.revision !== input.revision || row.revision !== preview.revision)
            throw new AppError("conflict", "The repair preview changed. Review it again.");
          const [current] = await tx
            .select()
            .from(financeAccounts)
            .where(eq(financeAccounts.id, row.accountId))
            .for("update")
            .limit(1);
          if (!repairable(current) || !current?.providerAccountId)
            throw new AppError(
              "conflict",
              "This account is no longer connected to its bank. Reconnect it, then repair again.",
            );
          const result: FinanceAccountRepairResult = {
            added: 0,
            filledIn: 0,
            reviewItems: 0,
            skippedChanged: 0,
          };

          // 1. Fill-ins: only missing source facts, only on rows unchanged since the preview.
          const fillIds = findings.fillIns.map((item) => item.transactionId).sort();
          const locked = fillIds.length
            ? await tx
                .select()
                .from(financeTransactions)
                .where(
                  and(
                    eq(financeTransactions.userId, context.userId),
                    inArray(financeTransactions.id, fillIds),
                  ),
                )
                .orderBy(financeTransactions.id)
                .for("update")
            : [];
          const facts: SourceFact[] = [];
          for (const fill of findings.fillIns) {
            const target = locked.find((entry) => entry.id === fill.transactionId);
            if (
              !target ||
              target.accountId !== row.accountId ||
              target.contextualRevision.toString() !== fill.transactionRevision ||
              target.transactionDate !== fill.date ||
              (target.currencyCode !== null && target.currencyCode !== fill.currencyCode) ||
              (target.providerDirection !== null &&
                target.providerDirection !== fill.providerDirection) ||
              (target.currencyCode !== null && target.providerDirection !== null)
            ) {
              result.skippedChanged += 1;
              continue;
            }
            facts.push({
              accountId: row.accountId,
              currencyCode: fill.currencyCode,
              providerDirection: fill.providerDirection,
              transactionId: fill.transactionId,
              transactionRevision: fill.transactionRevision,
            });
          }
          if (facts.length) {
            await options.admitSourceFacts(
              facts,
              `account-repair:${row.id}:${row.revision}`,
              context,
              tx,
            );
            result.filledIn = facts.length;
          }

          // 2. Additions: insert the bank's posted rows the ledger lacks; never touch others.
          for (const item of prepared) {
            const lookups = await options.resolveProjectionLookups(tx, context.userId, item);
            const remote = item.remote;
            const direction = remote.amount < 0 ? ("income" as const) : ("expense" as const);
            const [inserted] = await tx
              .insert(financeTransactions)
              .values({
                accountId: row.accountId,
                amount: Math.round(Math.abs(remote.amount) * 100),
                category: item.category,
                categoryConfidence: item.categoryConfidence,
                categoryId: lookups.categoryId,
                categorySource: item.categorySource,
                currencyCode: remote.currencyCode,
                direction,
                merchant: item.merchant,
                merchantId: lookups.merchantId,
                needsReview: item.isTransfer || item.needsReview,
                pending: false,
                pendingTransactionId: null,
                providerCategory: remote.personalFinanceCategory?.primary ?? null,
                providerCategoryConfidence: remote.personalFinanceCategory?.confidenceLevel ?? null,
                providerCategoryDetailed: remote.personalFinanceCategory?.detailed ?? null,
                providerDirection: direction,
                providerTransactionId: remote.transactionId,
                reconciliationStatus: item.isTransfer ? "candidate" : "not_applicable",
                transactionDate: remote.date,
                userId: context.userId,
              })
              .onConflictDoNothing()
              .returning({ id: financeTransactions.id });
            if (inserted) result.added += 1;
          }
          if (result.added)
            await reconcileCardPurposeReviews(tx, {
              accountIds: [row.accountId],
              now: now(),
              userId: context.userId,
            });

          // 3. Anything that would change or remove existing history becomes a review item.
          const reviews = new Map<
            string,
            { reason: "amount_changed" | "possible_duplicate"; rationale: string; evidence: object }
          >();
          for (const conflict of findings.conflicts) {
            const existing = reviews.get(conflict.transactionId);
            const fields = [
              ...((existing?.evidence as { fields?: object[] } | undefined)?.fields ?? []),
              { field: conflict.field, ledger: conflict.ledger, bank: conflict.bank },
            ];
            reviews.set(conflict.transactionId, {
              reason: "amount_changed",
              rationale:
                "The bank's record of this transaction differs from nohmi's. Check which is right; nothing was changed.",
              evidence: { source: "account_repair", repairId: row.id, fields },
            });
          }
          for (const item of findings.notReturned)
            reviews.set(item.transactionId, {
              reason: "possible_duplicate",
              rationale:
                "The bank no longer returns this transaction. It may be a duplicate or a reversed charge; nothing was removed.",
              evidence: { source: "account_repair", repairId: row.id, notReturned: true },
            });
          const reviewIds = [...reviews.keys()].sort();
          const present = reviewIds.length
            ? await tx
                .select({ id: financeTransactions.id })
                .from(financeTransactions)
                .where(
                  and(
                    eq(financeTransactions.userId, context.userId),
                    eq(financeTransactions.accountId, row.accountId),
                    inArray(financeTransactions.id, reviewIds),
                  ),
                )
            : [];
          for (const { id: transactionId } of present) {
            const review = reviews.get(transactionId);
            /* v8 ignore next -- present ids come from the review map's own keys. */
            if (!review) continue;
            const [opened] = await tx
              .insert(financeReviewCases)
              .values({
                evidence: review.evidence as Record<string, unknown>,
                rationale: review.rationale,
                reason: review.reason,
                reasonCode: "source_freshness",
                stableKey: `account-repair:${transactionId}:${review.reason}`,
                status: "open",
                transactionId,
                userId: context.userId,
              })
              .onConflictDoNothing()
              .returning({ id: financeReviewCases.id });
            if (opened) result.reviewItems += 1;
          }

          const [applied] = await tx
            .update(financeAccountRepairs)
            .set({ appliedAt: now(), result, status: "applied", updatedAt: now() })
            .where(eq(financeAccountRepairs.id, row.id))
            .returning();
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.account_repaired",
              after: { repairId: row.id, ...result },
              before: null,
              entityId: row.accountId,
              entityType: "finance_account",
              principal: {
                actorId: context.actorId,
                actorType: context.actorType,
                userId: context.userId,
              },
              requestId: context.requestId,
            }),
          );
          /* v8 ignore next -- the locked row was updated in this transaction. */
          if (!applied) throw new AppError("conflict", "The repair could not be saved.");
          return serializeFinanceAccountRepair(applied);
        },
      );
    },
  };
}
