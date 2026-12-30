import {
  auditEvents,
  type Database,
  financeAccounts,
  financeProviderItems,
  financeReviewCases,
  financeTransactions,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  type ActivityVolume,
  type FinanceConnectionHealth,
  type FinanceDiagnosticNextStep,
  type FinanceLedgerHealth,
  type FinanceLeftoverAccounts,
  type FinanceMissingSourceFacts,
  type FinancePersonFactId,
  type FinancePositionConfirmation,
  type FinanceStaleBalances,
  type FinanceStatus,
  type FinanceUpkeepExplanation,
  financeAccountDropped,
  financeAccountDroppedCode,
  financeChallengeExpiredCode,
  financePersonFactIdSchema,
  financePositionConfirmationSchema,
  isExpiredFinanceChallenge,
  type MaintenanceScope,
} from "@personal-os/domain";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { type ActivityAccess, activityWindow, readActivity } from "../scoped-read.js";
import type { Principal } from "../types.js";
import {
  financeAccountDuplicateEvidence,
  inspectFinanceAccountDuplicate,
} from "./account-duplicate-service.js";
import { repairPreviewTtlMs } from "./account-repair-service.js";
import { financeChallengeExpiryHours } from "./challenge-expiry.js";
import { activeMissingFinancePersonFacts } from "./person-fact-recovery.js";
import { accountsWithHistoryBlocks } from "./provider-history-gaps.js";

type Options = {
  activityCutoff?: string;
  activityAccess?: ActivityAccess;
  db: Database;
  now: () => Date;
  /** Only the upkeep explanation reads full status; ledger health uses the other reads. */
  getFinanceStatus?: (userId: string, scope: MaintenanceScope) => Promise<FinanceStatus>;
};
type AccountRow = typeof financeAccounts.$inferSelect;
type ItemRow = typeof financeProviderItems.$inferSelect;

const day = 86_400_000;
const personFactMessages: Record<FinancePersonFactId, string> = {
  commitments:
    "Upkeep finished everything else but needs the person's regular commitments before it can work out what's safe to spend.",
  protection_policy:
    "Upkeep finished everything else but needs how much cash the person wants kept protected before it can work out what's safe to spend.",
};
const confirmationMessages: Record<FinancePositionConfirmation, string> = {
  balance_payments:
    "Upkeep finished everything else but can't work out what's left to spend until the person checks which payments their balance includes.",
  spending_balance:
    "Upkeep finished everything else but can't work out what's left to spend without a current balance in an account the person spends from.",
};
const step = (
  label: string,
  tool: string | null,
  accountId: string | null = null,
): FinanceDiagnosticNextStep => ({ label, tool, accountId });

/** Status blockers carry either a recovery keyword or a sentence; turn both into one step. */
function recoveryStep(recovery: string | null): FinanceDiagnosticNextStep {
  if (recovery === "reconnect")
    return step("Sign in to the bank again.", "start_finance_account_connection");
  if (recovery === "automatic")
    return step("nohmi is retrying automatically. No action needed yet.", null);
  if (recovery === "operator" || recovery === null)
    return step("nohmi has to fix this source; nothing you do in the app clears it.", null);
  return step(recovery, null);
}

/** Only the person knows whether an account the bank stopped sharing was closed. */
const droppedAccountStep = (accountId: string) =>
  step(
    "Ask the person whether this account is closed. If it is, disconnect it with closed: true; its history stays. If it is still open, they reconnect it from the account's page in nohmi.",
    "disconnect_finance_account",
    accountId,
  );

const repairable = (account: AccountRow) =>
  account.provider === "plaid" &&
  account.status === "connected" &&
  account.providerItemRecordId !== null &&
  account.providerAccountId !== null;

/** The oldest day a repair reads: it covers at most the bank's last 24 months. */
function repairReachesBackTo(now: Date) {
  const start = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  start.setUTCMonth(start.getUTCMonth() - 24);
  return start.toISOString().slice(0, 10);
}

/** Codes the status service uses for a source; anything else is ledger or maintenance work. */
const sourceCodePattern = /^(plaid_|finance_account_|finance_source_|connector_)/u;

/**
 * Read-only diagnosis of the Dec 14 production failure modes. Every finding names one next step;
 * only disclosure receipts are written.
 */
export function createFinanceDiagnosticsService({
  db,
  now,
  getFinanceStatus,
  activityCutoff,
  activityAccess,
}: Options) {
  async function accountsFor(userId: string) {
    const [accounts, items] = await Promise.all([
      db
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.id),
      db
        .select()
        .from(financeProviderItems)
        .where(eq(financeProviderItems.userId, userId))
        .orderBy(financeProviderItems.id),
    ]);
    return { accounts, items };
  }

  const isCurrentKeeper = (account: AccountRow, items: readonly ItemRow[]) =>
    repairable(account) &&
    account.syncState === "current" &&
    items.find((item) => item.id === account.providerItemRecordId)?.syncState === "current";

  async function leftoverAccounts(userId: string): Promise<FinanceLeftoverAccounts> {
    const { accounts, items } = await accountsFor(userId);
    const leftovers: FinanceLeftoverAccounts["accounts"] = [];
    for (const legacy of accounts) {
      if (legacy.provider !== "plaid" || legacy.providerItemRecordId !== null) continue;
      const keepers = accounts.filter(
        (candidate) =>
          candidate.id !== legacy.id &&
          isCurrentKeeper(candidate, items) &&
          financeAccountDuplicateEvidence(legacy, candidate) !== null,
      );
      if (keepers.length === 0) continue;
      const keeper = keepers.length === 1 ? keepers[0] : undefined;
      const evidence = keeper
        ? await inspectFinanceAccountDuplicate(db, userId, legacy.id, keeper.id, false, now).catch(
            () => null,
          )
        : null;
      const [count] = await db
        .select({ value: sql<number>`count(*)::int` })
        .from(financeTransactions)
        .where(
          and(eq(financeTransactions.userId, userId), eq(financeTransactions.accountId, legacy.id)),
        );
      const transactionCount = count?.value ?? 0;
      leftovers.push({
        accountId: legacy.id,
        name: legacy.name,
        institution: legacy.institution,
        accountMask: legacy.providerAccountMask,
        includeInPlanning: legacy.includeInPlanning,
        balance: legacy.balance === null ? null : legacy.balance / 100,
        keeper: keeper ? { accountId: keeper.id, name: keeper.name } : null,
        match: evidence?.match ?? null,
        transactionCount,
        overlappingTransactionCount: evidence?.overlappingTransactionCount ?? 0,
        uniqueTransactionCount: evidence?.uniqueRedundantTransactionCount ?? transactionCount,
        revision: evidence?.revision ?? null,
        nextStep: evidence
          ? step(
              evidence.uniqueRedundantTransactionCount > 0
                ? `Stop tracking it in favor of ${keeper?.name}. Its ${evidence.uniqueRedundantTransactionCount} unique transactions stay visible.`
                : `Stop tracking it in favor of ${keeper?.name}. Every transaction also exists on the kept account.`,
              "resolve_finance_account_duplicate",
              legacy.id,
            )
          : step(
              "Several connected accounts look like this one. Compare them and choose which to keep.",
              "get_finance_account_duplicate_preview",
              legacy.id,
            ),
      });
    }
    return { asOf: now().toISOString(), accounts: leftovers };
  }

  async function missingSourceFacts(userId: string): Promise<FinanceMissingSourceFacts> {
    const { accounts } = await accountsFor(userId);
    const rows = await db
      .select({
        accountId: financeTransactions.accountId,
        missingDirection: sql<number>`count(*) filter (where ${financeTransactions.providerDirection} is null)::int`,
        missingCurrency: sql<number>`count(*) filter (where ${financeTransactions.currencyCode} is null)::int`,
        oldestDate: sql<string | null>`min(${financeTransactions.transactionDate})::text`,
        newestDate: sql<string | null>`max(${financeTransactions.transactionDate})::text`,
      })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          sql`${financeTransactions.providerTransactionId} is not null`,
          sql`(${financeTransactions.providerDirection} is null or ${financeTransactions.currencyCode} is null)`,
        ),
      )
      .groupBy(financeTransactions.accountId)
      .orderBy(financeTransactions.accountId);
    const result: FinanceMissingSourceFacts["accounts"] = rows.flatMap((row) => {
      const account = accounts.find((entry) => entry.id === row.accountId);
      /* v8 ignore next -- transactions cascade with their account. */
      if (!account) return [];
      const connected = repairable(account);
      // A repair can't reach these rows, so suggesting one would never clear them.
      const tooOld = row.newestDate !== null && row.newestDate < repairReachesBackTo(now());
      const canRepair = connected && !tooOld;
      return [
        {
          accountId: account.id,
          name: account.name,
          missingDirection: row.missingDirection,
          missingCurrency: row.missingCurrency,
          oldestDate: row.oldestDate,
          newestDate: row.newestDate,
          repairable: canRepair,
          nextStep: canRepair
            ? step(
                "Repair the account to fill in the bank's direction and currency.",
                "request_finance_account_repair",
                account.id,
              )
            : connected
              ? step(
                  "Nothing to do. These are older than the 24 months of history a repair can read.",
                  null,
                  account.id,
                )
              : step(
                  "Reconnect this account before it can be repaired.",
                  "start_finance_account_connection",
                  account.id,
                ),
        },
      ];
    });
    return {
      asOf: now().toISOString(),
      total: result.reduce(
        (sum, row) => sum + Math.max(row.missingDirection, row.missingCurrency),
        0,
      ),
      accounts: result,
    };
  }

  async function staleBalances(
    userId: string,
    thresholdDays: number,
  ): Promise<FinanceStaleBalances> {
    const { accounts, items } = await accountsFor(userId);
    const at = now();
    const affected = { assets: 0, debt: 0 };
    const stale: FinanceStaleBalances["accounts"] = [];
    for (const account of accounts) {
      if (!account.includeInPlanning || account.balance === null || account.provider === "manual")
        continue;
      const item = items.find((entry) => entry.id === account.providerItemRecordId);
      const lastSyncedAt = item ? item.lastSyncedAt : account.lastSyncedAt;
      const ageDays =
        lastSyncedAt === null ? null : Math.floor((at.getTime() - lastSyncedAt.getTime()) / day);
      const reason =
        account.status !== "connected" || (account.provider === "plaid" && !item)
          ? ("disconnected" as const)
          : lastSyncedAt === null
            ? ("never_synced" as const)
            : ageDays !== null && ageDays >= thresholdDays
              ? ("stale" as const)
              : null;
      if (!reason) continue;
      const balance = account.balance / 100;
      if (account.kind === "debt") affected.debt += Math.abs(balance);
      else affected.assets += balance;
      stale.push({
        accountId: account.id,
        name: account.name,
        kind: account.kind,
        balance,
        lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
        ageDays,
        reason,
        nextStep:
          reason === "disconnected"
            ? step(
                "Leave it out of planning, or reconnect it so the balance updates.",
                "update_finance_account",
                account.id,
              )
            : step("Sync the account to refresh its balance.", "sync_finance_accounts", account.id),
      });
    }
    return {
      asOf: at.toISOString(),
      thresholdDays,
      affected: {
        assets: Math.round(affected.assets * 100) / 100,
        debt: Math.round(affected.debt * 100) / 100,
      },
      accounts: stale,
    };
  }

  async function connectionHealth(userId: string): Promise<FinanceConnectionHealth> {
    const { accounts: rows, items } = await accountsFor(userId);
    const at = now();
    const accounts = await accountsWithHistoryBlocks(db, rows, at);
    return {
      asOf: at.toISOString(),
      connections: items.map((item) => {
        const linked = accounts.filter((account) => account.providerItemRecordId === item.id);
        const firstAccount = linked[0]?.id ?? null;
        const gap = linked.find(
          (row) =>
            row.status === "connected" &&
            row.syncErrorCode === "plaid_account_history_gap" &&
            row.syncState === "blocked",
        );
        const issue: FinanceConnectionHealth["connections"][number]["issue"] =
          item.syncRecovery === "reconnect"
            ? "reconnect_required"
            : item.syncErrorCode === "plaid_invalid_cursor_replay_failed"
              ? "replay_failed"
              : item.syncClaimId !== null &&
                  item.syncClaimExpiresAt !== null &&
                  item.syncClaimExpiresAt.getTime() < at.getTime() - 10 * 60_000
                ? "stuck_claim"
                : item.syncState === "blocked" || gap
                  ? "blocked"
                  : item.syncState === "retrying"
                    ? "retrying"
                    : item.lastSyncedAt === null
                      ? "never_synced"
                      : at.getTime() - item.lastSyncedAt.getTime() > day
                        ? "overdue"
                        : "healthy";
        const nextStep = {
          reconnect_required: step(
            "Sign in to the bank again to restore this connection.",
            "start_finance_account_connection",
            firstAccount,
          ),
          replay_failed: step(
            "Repair an account on this connection to re-read its history from the bank.",
            "request_finance_account_repair",
            firstAccount,
          ),
          stuck_claim: step(
            "A sync stopped without finishing. Start a new sync.",
            "sync_finance_accounts",
            firstAccount,
          ),
          blocked: step(
            gap?.syncError ?? item.syncError ?? "nohmi needs to look at this connection.",
            null,
            gap?.id ?? firstAccount,
          ),
          retrying: step("nohmi is retrying automatically. No action needed yet.", null, null),
          never_synced: step("Start the first sync.", "sync_finance_accounts", firstAccount),
          overdue: step(
            "The last sync is over a day old. Start a sync.",
            "sync_finance_accounts",
            firstAccount,
          ),
          healthy: step("No action needed.", null, null),
        }[issue];
        return {
          connectionId: item.id,
          institution: linked[0]?.institution ?? "Bank connection",
          accountIds: linked.map((account) => account.id),
          syncState: issue === "blocked" ? "blocked" : item.syncState,
          failureCode: issue === "blocked" && gap ? gap.syncErrorCode : item.syncErrorCode,
          lastSuccessAt: item.lastSyncedAt?.toISOString() ?? null,
          nextAttemptAt: issue === "blocked" ? null : (item.nextSyncAt?.toISOString() ?? null),
          issue,
          nextStep,
        };
      }),
    };
  }

  async function explainUpkeep(userId: string): Promise<FinanceUpkeepExplanation> {
    if (!getFinanceStatus) throw new Error("Finance status is required to explain upkeep.");
    const [status, [run], reviewRows, leftovers, missing] = await Promise.all([
      getFinanceStatus(userId, { type: "all_outstanding" }),
      db
        .select()
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.userId, userId),
            eq(workspaceMaintenanceRuns.domain, "finances"),
          ),
        )
        .orderBy(desc(workspaceMaintenanceRuns.updatedAt), desc(workspaceMaintenanceRuns.id))
        .limit(1),
      db
        .select({
          reason: financeReviewCases.reason,
          count: sql<number>`count(*)::int`,
          oldest: sql<string | null>`min(${financeTransactions.transactionDate})::text`,
        })
        .from(financeReviewCases)
        .innerJoin(
          financeTransactions,
          eq(financeTransactions.id, financeReviewCases.transactionId),
        )
        .where(
          and(
            eq(financeReviewCases.userId, userId),
            inArray(financeReviewCases.status, ["open", "deferred"]),
          ),
        )
        .groupBy(financeReviewCases.reason)
        .orderBy(financeReviewCases.reason),
      leftoverAccounts(userId),
      missingSourceFacts(userId),
    ]);
    const blockers: FinanceUpkeepExplanation["blockers"] = [];
    // Status already lists every unverified historical effect; count from it, never re-derive.
    const unverified = status.details.unverifiedEffects?.items ?? [];
    // Listed account by account: one answer never stands for another account.
    const dropped = status.details.accounts.items.filter(
      (account) => account.includeInPlanning && financeAccountDropped(account),
    );
    for (const account of dropped)
      blockers.push({
        code: financeAccountDroppedCode,
        source: "account",
        message:
          account.synchronization?.message ??
          `${account.institution} stopped sharing ${account.name}.`,
        count: 1,
        nextStep: droppedAccountStep(account.id),
      });
    for (const blocker of status.freshness.blockers) {
      if (blocker.code === financeAccountDroppedCode) continue;
      const effects = unverified.filter((effect) => effect.code === blocker.code);
      const leftover =
        blocker.code === "finance_account_superseded" ||
        blocker.code === "finance_provider_item_migration_required";
      blockers.push({
        code: blocker.code,
        source: leftover
          ? "account"
          : sourceCodePattern.test(blocker.code)
            ? "connection"
            : blocker.code.startsWith("legacy_") || blocker.code.includes("evidence")
              ? "ledger"
              : "maintenance",
        message: blocker.message,
        count: Math.max(1, effects.length),
        nextStep: leftover
          ? step(
              "Resolve the leftover account from before a reconnect.",
              "find_finance_leftover_accounts",
            )
          : effects.some((effect) => effect.acceptsStatedDecision)
            ? step(
                blocker.recovery ?? "Record the categories the person states.",
                "record_finance_stated_decisions",
              )
            : recoveryStep(blocker.recovery),
      });
    }
    const planningLeftovers = leftovers.accounts.filter((account) => account.includeInPlanning);
    if (planningLeftovers.length > 0)
      blockers.push({
        code: "leftover_accounts_in_planning",
        source: "account",
        message: `${planningLeftovers.length} account(s) left over from a reconnect still count in planning.`,
        count: planningLeftovers.length,
        nextStep: planningLeftovers[0]?.nextStep ?? step("Resolve leftovers.", null),
      });
    const runCode = (() => {
      if (!run) return null;
      const settled = run.settledResult as { code?: unknown } | null;
      if (settled && typeof settled.code === "string") return settled.code;
      return run.lastSafeError?.code ?? null;
    })();
    if (run?.status === "blocked" && status.freshness.blockers.length === 0)
      blockers.push({
        code: runCode ?? "finance_maintenance_blocked",
        source: "maintenance",
        message:
          runCode === "finance_position_evidence_changed" ||
          runCode === "finance_budget_evaluation_changed" ||
          runCode === "finance_canonical_evidence_changed"
            ? "Balances or the budget changed while upkeep was checking them. Starting upkeep again usually clears this."
            : "The last upkeep run stopped before finishing.",
        count: 1,
        nextStep: step("Start upkeep again.", "maintain_finances"),
      });
    const challengeExpired = isExpiredFinanceChallenge(run);
    if (challengeExpired)
      blockers.push({
        code: financeChallengeExpiredCode,
        source: "maintenance",
        message: `The last upkeep run closed because no agent finished checking its evidence within ${financeChallengeExpiryHours} hours. It changed nothing.`,
        count: 1,
        nextStep: step("Start upkeep again.", "maintain_finances"),
      });
    // Every missing owner-only fact is its own item, so an agent sees them all at once.
    const personFactRecovery =
      (run?.settledResult as { recovery?: unknown } | null)?.recovery === "needs_person_facts";
    const historicalPersonFacts = (() => {
      const settled = run?.settledResult as { recovery?: unknown; missingFacts?: unknown } | null;
      if (settled?.recovery !== "needs_person_facts") return [];
      const parsed = z.array(financePersonFactIdSchema).safeParse(settled.missingFacts);
      return parsed.success ? parsed.data : [];
    })();
    const personFacts = await activeMissingFinancePersonFacts(
      db,
      now,
      userId,
      historicalPersonFacts,
    );
    for (const fact of personFacts)
      blockers.push({
        code: `needs_person_facts:${fact}`,
        source: "maintenance",
        message: personFactMessages[fact],
        count: 1,
        nextStep: step(
          "Read current facts and revisions first. If evidence supports an estimate, use set_finance_person_facts with basis and expectedRevision; it stays qualified. Only authenticated owner confirmation resolves a question. Do not prompt from historical gaps or replay a suppressed question. Upkeep keeps running meanwhile.",
          "get_finance_person_facts",
        ),
      });
    const confirmations = financePositionConfirmationSchema
      .array()
      .safeParse(
        run?.status === "completed_with_questions" &&
          (run.settledResult as { confirmations?: unknown } | null)?.confirmations,
      );
    // As of the last run: a payment can settle since, so the next step reads the current answer.
    for (const confirmation of confirmations.success ? confirmations.data : [])
      blockers.push({
        code: `needs_confirmation:${confirmation}`,
        source: "maintenance",
        message: confirmationMessages[confirmation],
        count: 1,
        nextStep: step(
          "Read whether this is still needed: a balance_review reason means it is, and without a payday the glance can't tell. The person confirms it in Cash Flow. Upkeep keeps running meanwhile.",
          "get_finance_glance",
        ),
      });
    const open = reviewRows.reduce((sum, row) => sum + row.count, 0);
    const oldest =
      reviewRows
        .map((row) => row.oldest)
        .filter((value): value is string => value !== null)
        .sort()[0] ?? null;
    const waiting =
      (run?.status === "completed_with_questions" &&
        !challengeExpired &&
        (!personFactRecovery || personFacts.length > 0)) ||
      run?.status === "awaiting_approval" ||
      run?.status === "awaiting_agent_challenge";
    if (open > 0)
      blockers.push({
        code: "reviews_waiting",
        source: "review",
        message: `${open} transaction(s) are waiting for a decision in Review${oldest ? `, the oldest from ${oldest}` : ""}.`,
        count: open,
        nextStep: step("Answer the oldest review items first.", "get_finance_review_queue"),
      });
    if (missing.total > 0) {
      // The next step is the repair that can work, not the largest gap when that one is out of reach.
      const worst = missing.accounts.toSorted(
        (left, right) =>
          Number(right.repairable) - Number(left.repairable) ||
          Math.max(right.missingDirection, right.missingCurrency) -
            Math.max(left.missingDirection, left.missingCurrency),
      )[0];
      blockers.push({
        code: "missing_source_facts",
        source: "ledger",
        message: `${missing.total} transaction(s) lack the bank's direction or currency, so transfers cannot be paired.`,
        count: missing.total,
        nextStep: worst?.nextStep ?? step("Repair the account.", "request_finance_account_repair"),
      });
    }
    const hardBlocked =
      status.freshness.blockers.length > 0 ||
      planningLeftovers.length > 0 ||
      run?.status === "blocked";
    const state = hardBlocked
      ? "blocked"
      : waiting || open > 0 || dropped.length > 0
        ? "waiting_on_you"
        : "clear";
    const first = blockers[0];
    return {
      asOf: now().toISOString(),
      state,
      summary:
        state === "clear"
          ? challengeExpired
            ? `Upkeep is not blocked. ${first?.message} Next: ${first?.nextStep.label}`
            : "Upkeep is not blocked."
          : `${state === "blocked" ? "Upkeep is blocked" : "Upkeep is waiting on you"}: ${first?.message ?? "see the items below."} Next: ${first?.nextStep.label ?? "review the items below."}`,
      latestRun: run
        ? { id: run.id, status: run.status, code: runCode, updatedAt: run.updatedAt.toISOString() }
        : null,
      blockers,
      reviews: {
        open,
        byReason: Object.fromEntries(reviewRows.map((row) => [row.reason, row.count])),
        oldestDate: oldest,
      },
    };
  }

  /** Repair suggestions for ledger health: drift the ordinary sync cannot fix on its own. */
  async function repairSuggestions(
    userId: string,
    reconciliation: NonNullable<FinanceLedgerHealth["balanceReconciliation"]> = [],
  ): Promise<FinanceLedgerHealth["repairSuggestions"]> {
    const [{ accounts, items }, missing, gaps, repairs] = await Promise.all([
      accountsFor(userId),
      missingSourceFacts(userId),
      db.execute<{ account_id: string; gap_days: number }>(sql`
        WITH dated AS (
          SELECT account_id, transaction_date::date AS d,
            lag(transaction_date::date) OVER (PARTITION BY account_id ORDER BY transaction_date) AS prev,
            count(*) OVER (PARTITION BY account_id) AS total
          FROM finance_transactions
          WHERE user_id = ${userId} AND provider_transaction_id IS NOT NULL
            AND transaction_date >= ${new Date(now().getTime() - 365 * day).toISOString().slice(0, 10)}
        )
        SELECT account_id, max(d - prev)::int AS gap_days FROM dated
        WHERE prev IS NOT NULL AND total >= 30 GROUP BY account_id HAVING max(d - prev) > 30`),
      // Each account's latest repair, so a running or ready repair stays reachable.
      db.execute<{ account_id: string; status: string; completed_at: string | Date | null }>(sql`
        SELECT DISTINCT ON (account_id) account_id, status, completed_at
        FROM finance_account_repairs WHERE user_id = ${userId}
        ORDER BY account_id, created_at DESC, id DESC`),
    ]);
    const suggestions: FinanceLedgerHealth["repairSuggestions"] = [];
    for (const account of accounts) {
      if (!repairable(account)) continue;
      const facts = missing.accounts.find((entry) => entry.accountId === account.id);
      const gap = gaps.rows.find((row) => row.account_id === account.id);
      const item = items.find((entry) => entry.id === account.providerItemRecordId);
      const repair = repairs.rows.find((row) => row.account_id === account.id);
      const mismatch = reconciliation.find((row) => row.accountId === account.id);
      const ready =
        repair?.status === "preview_ready" &&
        repair.completed_at !== null &&
        now().getTime() - new Date(repair.completed_at).getTime() <= repairPreviewTtlMs;
      if (repair?.status === "queued" || repair?.status === "running")
        suggestions.push({
          accountId: account.id,
          name: account.name,
          reason: "repair_running",
          message: "nohmi is re-reading this account's bank history.",
        });
      else if (ready)
        suggestions.push({
          accountId: account.id,
          name: account.name,
          reason: "repair_ready",
          message: "A repair preview is ready. Apply it to add what the bank has and nohmi lacks.",
        });
      else if (facts?.repairable)
        suggestions.push({
          accountId: account.id,
          name: account.name,
          reason: "missing_source_facts",
          message: `${Math.max(facts.missingDirection, facts.missingCurrency)} transactions lack the bank's direction or currency. Repair the account to fill them in.`,
        });
      else if (gap)
        suggestions.push({
          accountId: account.id,
          name: account.name,
          reason: "history_gap",
          message: `No transactions for ${gap.gap_days} days in a row. Repair the account to check the bank for missing history.`,
        });
      else if (mismatch?.state === "broken")
        suggestions.push({
          accountId: account.id,
          name: account.name,
          reason: "balance_mismatch",
          message: `The bank balance changed by ${(Math.abs(mismatch.gapCents) / 100).toFixed(2)} more than this account's transactions explain between ${mismatch.from} and ${mismatch.through}. Repair the account to check the bank for missing transactions.`,
        });
      else if (item?.syncErrorCode === "plaid_invalid_cursor_replay_failed")
        suggestions.push({
          accountId: account.id,
          name: account.name,
          reason: "stale_source",
          message: "The bank sync could not restart. Repair the account to re-read its history.",
        });
    }
    return suggestions;
  }

  async function activityVolume(principal: Principal, days: number): Promise<ActivityVolume> {
    const { since, until } = await activityWindow(db, days, activityCutoff);
    const operation = "activity.volume";
    return readActivity(
      db,
      principal,
      { operation, now, cutoff: until, access: activityAccess },
      async (tx, predicate) => {
        const rows = await tx
          .select({
            action: auditEvents.action,
            entityType: auditEvents.entityType,
            actorType: auditEvents.actorType,
            count: sql<number>`count(*)::int`,
          })
          .from(auditEvents)
          .where(and(predicate, gte(auditEvents.createdAt, sql`${since}::timestamptz`)))
          .groupBy(auditEvents.action, auditEvents.entityType, auditEvents.actorType)
          .orderBy(
            desc(sql`count(*)`),
            auditEvents.action,
            auditEvents.entityType,
            auditEvents.actorType,
          );
        // The display limit applies only to groups. Totals, shares and noisy actions
        // must include the eligible tail even when it falls beyond that limit.
        const total = rows.reduce((sum, row) => sum + row.count, 0);
        const byAction = new Map<string, number>();
        for (const row of rows)
          byAction.set(row.action, (byAction.get(row.action) ?? 0) + row.count);
        const volume: ActivityVolume = {
          since,
          until,
          total,
          groups: rows.slice(0, 50).map((row) => ({
            ...row,
            perDay: Math.round((row.count / days) * 10) / 10,
            share: total === 0 ? 0 : Math.round((row.count / total) * 1000) / 1000,
          })),
          noisy: [...byAction.entries()]
            .filter(([, count]) => count / total > 0.25 && count / days > 20)
            .map(([action]) => action),
        };
        // Only aggregates are disclosed, never individual record IDs.
        return { value: volume, fields: Object.keys(volume), recordIds: [] };
      },
    );
  }

  return {
    activityVolume,
    connectionHealth,
    explainUpkeep,
    leftoverAccounts,
    missingSourceFacts,
    repairSuggestions,
    staleBalances,
  };
}
