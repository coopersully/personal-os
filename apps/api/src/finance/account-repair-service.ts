import { createHash, randomUUID } from "node:crypto";
import type { PlaidTransactionSnapshot, PlaidTransactionWindow } from "@personal-os/connectors";
import {
  auditEvents,
  type Database,
  financeAccountRepairs,
  financeAccounts,
  financeProviderEvidenceRows,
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
import { and, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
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
    preflight: boolean;
    maxPages: number;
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
const tickBudgetMs = 40_000;
const maxAttempts = 5;
const day = 86_400_000;
/** A preview older than this may no longer match the bank; apply refuses it. */
export const repairPreviewTtlMs = day;
/**
 * Plaid limits each Item to 15 `/item/get` and 30 `/transactions/get` calls a minute. A pass
 * makes one `/item/get` and at most `pagesPerItemPass` listing calls, and no repair on the
 * same Item starts another pass until `itemPaceMs` after the last one ended.
 */
const pagesPerItemPass = 24;
const maxPagesPerWindow = 16;
const itemPaceMs = 60_000;
// Reasons that end after every request in the read succeeded; anything else also spent a call.
const completedReadReasons = new Set([
  "exhausted",
  "page_limit",
  "changed_total",
  "inconsistent_page",
  "duplicate_identity",
]);

class RepairRetry extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

const terminalFailures: Record<string, { code: string; message: string }> = {
  not_initialized: {
    code: "bank_history_not_ready",
    message: "The bank has not finished preparing this account's history. Try again later.",
  },
  reconnect_required: {
    code: "bank_reconnect_required",
    message: "The bank needs you to sign in again. Reconnect the account, then repair it again.",
  },
};
const exhaustedFailures = {
  bank: {
    code: "bank_history_unavailable",
    message:
      "The bank did not return this account's history after several tries. Try again later, or reconnect the account if it keeps failing.",
  },
  internal: {
    code: "repair_error",
    message:
      "nohmi could not finish reading this account's history after several tries. Try the repair again later.",
  },
};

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
    previewExpiresAt:
      row.status === "preview_ready" && row.completedAt
        ? new Date(row.completedAt.getTime() + repairPreviewTtlMs).toISOString()
        : null,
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

const relinkedMessage =
  "This account was reconnected to the bank after the repair began. Run the repair again.";

/** True while the account still reads from the Plaid Item and account that supplied the repair. */
function sameSource(
  row: Pick<RepairRow, "providerAccountId" | "providerItemRecordId">,
  account: typeof financeAccounts.$inferSelect | undefined,
) {
  return (
    account?.providerItemRecordId === row.providerItemRecordId &&
    account.providerAccountId === row.providerAccountId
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

  /**
   * Claim the next due repair whose recorded Plaid Item is idle: no other repair on that Item holds a
   * live claim, and none called the bank within `itemPaceMs`. Claims serialize on one advisory
   * lock so two workers cannot both see the same Item as idle.
   */
  async function claimNext(): Promise<{ row: RepairRow; claimId: string } | null> {
    const claimId = randomUUID();
    const at = now();
    const paced = new Date(at.getTime() - itemPaceMs);
    const claimed = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended('finance-account-repair-claim', 0))`,
      );
      return tx.execute<{ id: string }>(sql`
        UPDATE finance_account_repairs SET claim_id = ${claimId},
          claim_expires_at = ${new Date(at.getTime() + claimLeaseMs)}, status = 'running',
          updated_at = ${at}
        WHERE id = (
          SELECT r.id FROM finance_account_repairs r
          WHERE r.status IN ('queued', 'running') AND r.next_attempt_at <= ${at}
            AND (r.claim_expires_at IS NULL OR r.claim_expires_at < ${at})
            AND NOT EXISTS (
              SELECT 1 FROM finance_account_repairs o
              WHERE o.provider_item_record_id = r.provider_item_record_id
                AND (
                  (o.id <> r.id AND o.status IN ('queued', 'running')
                    AND o.claim_expires_at >= ${at})
                  OR o.last_read_at > ${paced}
                )
            )
          ORDER BY r.next_attempt_at, r.id FOR UPDATE OF r SKIP LOCKED LIMIT 1
        ) RETURNING id`);
    });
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
        lastReadAt: now(),
        status: "failed",
      },
      systemAudit(row, "finance.account_repair_failed", { code }),
    );
  }

  /** Count a failed pass; back off, or stop for good once the attempts run out. */
  async function retryOrFail(
    row: RepairRow,
    claimId: string,
    exhausted: { code: string; message: string },
  ) {
    const [current] = await db
      .select({ attempts: financeAccountRepairs.attempts })
      .from(financeAccountRepairs)
      .where(eq(financeAccountRepairs.id, row.id))
      .limit(1);
    const attempts = (current?.attempts ?? row.attempts) + 1;
    if (attempts >= maxAttempts) return fail(row, claimId, exhausted.code, exhausted.message);
    await saveClaimed(row.id, claimId, {
      attempts,
      claimExpiresAt: null,
      claimId: null,
      lastReadAt: now(),
      nextAttemptAt: new Date(now().getTime() + 2 ** attempts * 60_000),
    });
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
    if (!sameSource(row, account)) return fail(row, claimId, "account_relinked", relinkedMessage);
    const findings = findingsOf(row);
    let start = row.nextWindowStart;
    let windowDays = Math.min(initialWindowDays, Math.max(1, row.windowDays));
    let windowsRead = row.windowsRead;
    const deadline = Date.now() + tickBudgetMs;
    let pagesLeft = pagesPerItemPass;
    let preflight = true;
    try {
      while (start !== null && start <= row.historyEnd) {
        if (pagesLeft <= 0 || Date.now() > deadline) break;
        const proposedEnd = addDays(start, windowDays - 1);
        const end = proposedEnd < row.historyEnd ? proposedEnd : row.historyEnd;
        const maxPages = Math.min(maxPagesPerWindow, pagesLeft);
        let read: PlaidTransactionWindow;
        try {
          read = await options.readWindow({
            userId: row.userId,
            itemRecordId: account.providerItemRecordId,
            providerAccountId: account.providerAccountId,
            startDate: start,
            endDate: end,
            preflight,
            maxPages,
          });
        } catch {
          throw new RepairRetry("provider_error");
        }
        preflight = false;
        const { reason, state } = read.coverage;
        pagesLeft -= read.coverage.pages + (completedReadReasons.has(reason) ? 0 : 1);
        const span = spanDays(start, end);
        // A first page too large to accept means the window is too big, not that the bank
        // refused it: halve it. A single day that still does not fit is read as incomplete.
        const oversized = state === "unavailable" && reason === "byte_limit";
        if (oversized && span > 1) {
          windowDays = Math.max(1, Math.floor(span / 2));
          continue;
        }
        // A refused read says nothing about the window's size: wait, never split.
        if ((state === "unavailable" && !oversized) || reason === "rate_limited")
          throw new RepairRetry(reason);
        // Out of this pass's call budget, not too big: read the same window next pass.
        if (reason === "page_limit" && maxPages < maxPagesPerWindow) break;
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
        // Never checkpoint a preview the schema would refuse to read back: stop with a reason.
        if (!financeAccountRepairFindingsSchema.safeParse(findings).success)
          return fail(
            row,
            claimId,
            "repair_error",
            "nohmi could not save what it read from this account's history. Try the repair again later.",
          );
        // Progress resets the retry count: only consecutive failures end a long repair.
        const owned = await saveClaimed(row.id, claimId, {
          attempts: 0,
          claimExpiresAt: new Date(now().getTime() + claimLeaseMs),
          findings,
          lastReadAt: now(),
          nextWindowStart: start > row.historyEnd ? null : start,
          windowDays,
          windowsRead,
        });
        if (!owned) return;
      }
    } catch (error) {
      if (!(error instanceof RepairRetry)) throw error;
      const terminal = terminalFailures[error.reason];
      if (terminal) return fail(row, claimId, terminal.code, terminal.message);
      return retryOrFail(row, claimId, exhaustedFailures.bank);
    }
    if (start === null || start > row.historyEnd) return finalize(row, claimId, findings);
    await saveClaimed(row.id, claimId, {
      claimExpiresAt: null,
      claimId: null,
      lastReadAt: now(),
      windowDays,
      nextAttemptAt: new Date(now().getTime() + itemPaceMs),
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
        if (active && sameSource(active, account)) return serializeFinanceAccountRepair(active);
        // A repair queued before a relink reads the old Item: retire it so the new one can run.
        // Clearing the claim makes any worker still reading it unable to save. A read may still
        // be in flight until its lease ends, so the old Item rests from then, not from now.
        if (active) {
          const leased =
            active.claimExpiresAt && active.claimExpiresAt > now() ? active.claimExpiresAt : null;
          await tx
            .update(financeAccountRepairs)
            .set({
              ...(leased ? { lastReadAt: leased } : {}),
              claimExpiresAt: null,
              claimId: null,
              completedAt: now(),
              failureCode: "account_relinked",
              failureMessage: relinkedMessage,
              status: "failed",
              updatedAt: now(),
            })
            .where(eq(financeAccountRepairs.id, active.id));
        }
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
            providerAccountId: account.providerAccountId as string,
            providerItemRecordId: account.providerItemRecordId as string,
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
        try {
          await advance(next.row, next.claimId);
        } catch {
          // An unexpected failure must not strand the repair as running: count it like a bank
          // failure, and stop with a stated reason once the attempts run out.
          await retryOrFail(next.row, next.claimId, exhaustedFailures.internal);
        }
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
                  pendingTransactionId: item.pendingTransactionId,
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
          if (!row.completedAt || now().getTime() - row.completedAt.getTime() > repairPreviewTtlMs)
            throw new AppError(
              "conflict",
              "This repair preview is more than a day old and may not match the bank. Run the repair again.",
            );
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
          if (!sameSource(row, current)) throw new AppError("conflict", relinkedMessage);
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
          // A row the bank removed after the preview lost its provider key, so the unique index
          // cannot catch it: skip any id that a removal tombstone on this account still names.
          const missingIds = prepared.map((item) => item.remote.transactionId);
          const removed = new Set(
            missingIds.length
              ? (
                  await tx
                    .select({
                      providerTransactionId: sql<string>`${financeProviderEvidenceRows.providerRemoval}->>'providerTransactionId'`,
                    })
                    .from(financeProviderEvidenceRows)
                    .where(
                      and(
                        eq(financeProviderEvidenceRows.userId, context.userId),
                        eq(financeProviderEvidenceRows.accountId, row.accountId),
                        inArray(
                          sql`${financeProviderEvidenceRows.providerRemoval}->>'providerTransactionId'`,
                          missingIds,
                        ),
                      ),
                    )
                ).map((entry) => entry.providerTransactionId)
              : [],
          );
          // A pending row that reached the ledger after the preview is this posted row's
          // predecessor: ordinary sync moves it to the posted id, so inserting here would count
          // the same purchase twice. This runs under the provider lookup lock sync also holds.
          const pendingIds = [
            ...new Set(findings.missing.flatMap((item) => item.pendingTransactionId ?? [])),
          ];
          const predecessors = new Set(
            pendingIds.length
              ? (
                  await tx
                    .select({ id: financeTransactions.providerTransactionId })
                    .from(financeTransactions)
                    .where(
                      and(
                        eq(financeTransactions.userId, context.userId),
                        eq(financeTransactions.accountId, row.accountId),
                        inArray(financeTransactions.providerTransactionId, pendingIds),
                      ),
                    )
                ).map((entry) => entry.id)
              : [],
          );
          // A row sync saved after the preview is already in the ledger: skip it before resolving
          // its category or merchant, so a skipped row creates no projection records.
          const existing = new Set(
            missingIds.length
              ? (
                  await tx
                    .select({ id: financeProviderEvidenceRows.providerTransactionId })
                    .from(financeProviderEvidenceRows)
                    .where(
                      and(
                        eq(financeProviderEvidenceRows.userId, context.userId),
                        eq(financeProviderEvidenceRows.accountId, row.accountId),
                        inArray(financeProviderEvidenceRows.providerTransactionId, missingIds),
                      ),
                    )
                ).map((entry) => entry.id)
              : [],
          );
          for (const item of prepared) {
            const pendingId = item.remote.pendingTransactionId;
            if (
              removed.has(item.remote.transactionId) ||
              existing.has(item.remote.transactionId) ||
              (pendingId && predecessors.has(pendingId))
            ) {
              result.skippedChanged += 1;
              continue;
            }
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
                pendingTransactionId: remote.pendingTransactionId ?? null,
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
            {
              reason: "amount_changed" | "possible_duplicate";
              rationale: string;
              evidence: object;
              fingerprint: string;
            }
          >();
          for (const conflict of findings.conflicts) {
            const existing = reviews.get(conflict.transactionId);
            const fields = [
              ...((existing?.evidence as { fields?: object[] } | undefined)?.fields ?? []),
              { field: conflict.field, ledger: conflict.ledger, bank: conflict.bank },
            ];
            reviews.set(conflict.transactionId, {
              reason: "amount_changed",
              // The question is the exact difference, never the repair that found it: a resolved
              // difference stays quiet, and a new one for the same transaction is asked.
              fingerprint: createHash("sha256")
                .update(JSON.stringify(fields.map((entry) => JSON.stringify(entry)).sort()))
                .digest("hex")
                .slice(0, 32),
              rationale:
                "The bank's record of this transaction differs from nohmi's. Check which is right; nothing was changed.",
              evidence: { source: "account_repair", repairId: row.id, fields },
            });
          }
          for (const item of findings.notReturned)
            reviews.set(item.transactionId, {
              reason: "possible_duplicate",
              fingerprint: "not-returned",
              rationale:
                "The bank no longer returns this transaction. It may be a duplicate or a reversed charge; nothing was removed.",
              evidence: { source: "account_repair", repairId: row.id, notReturned: true },
            });
          const reviewIds = [...reviews.keys()].sort();
          // Once a person resolved a repair question, a later repair does not ask it again.
          const answered = new Set(
            reviewIds.length
              ? (
                  await tx
                    .select({ stableKey: financeReviewCases.stableKey })
                    .from(financeReviewCases)
                    .where(
                      and(
                        eq(financeReviewCases.userId, context.userId),
                        inArray(financeReviewCases.transactionId, reviewIds),
                        sql`${financeReviewCases.stableKey} like 'account-repair:%'`,
                        sql`${financeReviewCases.status} not in ('open', 'deferred')`,
                        sql`coalesce(${financeReviewCases.resolution}->>'withdrawn', 'false') <> 'true'`,
                      ),
                    )
                ).map((entry) => entry.stableKey)
              : [],
          );
          // Only rows still live: one the bank removed after the preview gets no review case.
          const present = reviewIds.length
            ? await tx
                .select({ id: financeProviderEvidenceRows.id })
                .from(financeProviderEvidenceRows)
                .where(
                  and(
                    eq(financeProviderEvidenceRows.userId, context.userId),
                    eq(financeProviderEvidenceRows.accountId, row.accountId),
                    inArray(financeProviderEvidenceRows.id, reviewIds),
                    isNull(financeProviderEvidenceRows.providerRemoval),
                  ),
                )
            : [];
          for (const { id: transactionId } of present) {
            const review = reviews.get(transactionId);
            /* v8 ignore next -- present ids come from the review map's own keys. */
            if (!review) continue;
            const stableKey = `account-repair:${transactionId}:${review.reason}:${review.fingerprint}`;
            if (answered.has(stableKey)) continue;
            const [opened] = await tx
              .insert(financeReviewCases)
              .values({
                evidence: review.evidence as Record<string, unknown>,
                rationale: review.rationale,
                reason: review.reason,
                reasonCode: "source_freshness",
                stableKey,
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
