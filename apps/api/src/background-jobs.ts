import { randomUUID } from "node:crypto";
import type { createAccountDeletionService } from "./auth/account-deletion-service.js";
import type { createAccountEmails } from "./auth/account-emails.js";
import type { createConnectorService } from "./connectors/service.js";
import type { createFinanceBudgetCloseService } from "./finance/budget-close-service.js";
import type { createFinanceChallengeExpiry } from "./finance/challenge-expiry.js";
import {
  drainFinanceChannelOutbox,
  type FinanceChannelOutboxDrainResult,
} from "./finance/channel-outbox.js";
import {
  type FinanceChatDeferredPostResult,
  postDeferredFinanceChatMessages,
} from "./finance/chat-messages.js";
import type { createFinanceEvidenceRefreshService } from "./finance/evidence-refresh-service.js";
import type { createFinanceMaintenanceIntentService } from "./finance/maintenance-intent-service.js";
import type { createFinanceMaintenanceService } from "./finance/maintenance-service.js";
import { runFinanceMaintenanceTick } from "./finance/maintenance-tick.js";
import type { createFinanceProviderItemService } from "./finance/provider-item-service.js";
import type { createFinanceReviewBatchService } from "./finance/review-batch-service.js";
import type { createFinanceService } from "./finance/service.js";
import type { createKnowledgePurgeService } from "./knowledge/purge-service.js";
import { drainMailIngestOutbox, type MailIngestDrainResult } from "./mail/ingest-outbox.js";
import type { createMailMaintenanceService } from "./mail/maintenance-service.js";
import type { createNativePushRuntime } from "./notifications/native-push-runtime.js";
import type { createTextingRecoveryRuntime } from "./texting/recovery-runtime.js";
import type { AppDependencies } from "./types.js";

// The purge runs well inside the daily guarantee for Trash retention.
const knowledgePurgeIntervalMs = 6 * 60 * 60 * 1000;
const knowledgePurgeBatchSize = 100;

/** Everything the scheduler in `main.ts` runs. No request waits for any of it. */
export type BackgroundJobs = {
  backfillFinanceProviderItems: () => Promise<{
    blocked: number;
    complete: boolean;
    created: number;
    linked: number;
    replayDue: number;
  }>;
  backfillFinanceCashflowInsights: () => Promise<{ processed: number }>;
  runFinanceAccountRepairs: () => Promise<{ processed: number }>;
  closeDueFinanceMonths: () => Promise<{ closed: number; failed: number }>;
  backfillFinanceLedgerIntegrity: () => Promise<{
    confirmedMovements: number;
    paired: number;
    processed: number;
  }>;
  backfillFinanceLearning: () => Promise<{ processed: number }>;
  backfillFinanceSetupIntegrity: () => Promise<{
    categoriesComplete: boolean;
    categoriesInserted: number;
    claimed: boolean;
    processed: number;
    profileRowsScanned: number;
    profilesComplete: boolean;
    profilesDemoted: number;
    userRowsScanned: number;
  }>;
  dispatchDueMailRuleWork: () => Promise<void>;
  dispatchMailIngestOutbox: () => Promise<MailIngestDrainResult>;
  dispatchFinanceChannelOutbox: () => Promise<
    FinanceChannelOutboxDrainResult & FinanceChatDeferredPostResult
  >;
  dispatchDueMailMaintenance: () => Promise<void>;
  dispatchDueFinanceMaintenance: () => Promise<void>;
  runTextingRecovery: () => Promise<void> | null;
  runFinanceNotifications: () => Promise<void> | null;
  runKnowledgePurge: () => Promise<void>;
  /** Withdraws bank, Google and X access left behind by deleted accounts. */
  sendAccountEmails: () => Promise<{ failed: number; expired: number }>;
  revokeDeletedCredentials: () => Promise<{ failed: number; expired: number }>;
  dispatchNativePush: () => Promise<void> | null;
  /** One pass over due looks through Mail for missed accounts; `null` while quiescing. */
  runFinanceMailScans: () => Promise<{ claimed: number }> | null;
  quiesceTextingRecovery: () => void;
  superviseICloudMail: () => Promise<void>;
  /** Reads storage accounts that are due and sends waiting file changes. */
  runCloudStorage: () => Promise<void>;
  syncDueConnectors: () => Promise<{
    attempted: number;
    failed: number;
    recovered: number;
    skipped: number;
    succeeded: number;
  }>;
  syncDueFinances: () => Promise<{
    attempted: number;
    failed: number;
    recovered: number;
    skipped: number;
    succeeded: number;
  }>;
};

type BackgroundJobOptions = {
  dependencies: AppDependencies;
  now: () => Date;
  runCloudStorage: () => Promise<void>;
  accountDeletion: ReturnType<typeof createAccountDeletionService>;
  accountEmails: ReturnType<typeof createAccountEmails>;
  canonicalFinanceMaintenance: ReturnType<typeof createFinanceMaintenanceIntentService>;
  connectors: ReturnType<typeof createConnectorService>;
  expireUnreviewedChallenges: ReturnType<typeof createFinanceChallengeExpiry>;
  financeCloses: ReturnType<typeof createFinanceBudgetCloseService>;
  financeEvidenceRefresh: ReturnType<typeof createFinanceEvidenceRefreshService>;
  financeMailScanRuntime: ReturnType<typeof createTextingRecoveryRuntime<{ claimed: number }>>;
  financeMaintenance: ReturnType<typeof createFinanceMaintenanceService>;
  financeNotificationRuntime: ReturnType<typeof createTextingRecoveryRuntime<void>>;
  financeProviderItems: ReturnType<typeof createFinanceProviderItemService>;
  financeReviewBatches: ReturnType<typeof createFinanceReviewBatchService>;
  finances: ReturnType<typeof createFinanceService>;
  knowledgePurge: ReturnType<typeof createKnowledgePurgeService>;
  mailMaintenance: ReturnType<typeof createMailMaintenanceService>;
  nativePushRuntime: ReturnType<typeof createNativePushRuntime>;
  textingRecoveryRuntime: ReturnType<typeof createTextingRecoveryRuntime<void>>;
};

/** The work that runs on a schedule, over services the API composition root has built. */
export function createBackgroundJobs({
  dependencies,
  now,
  runCloudStorage,
  accountDeletion,
  accountEmails,
  canonicalFinanceMaintenance,
  connectors,
  expireUnreviewedChallenges,
  financeCloses,
  financeEvidenceRefresh,
  financeMailScanRuntime,
  financeMaintenance,
  financeNotificationRuntime,
  financeProviderItems,
  financeReviewBatches,
  finances,
  knowledgePurge,
  mailMaintenance,
  nativePushRuntime,
  textingRecoveryRuntime,
}: BackgroundJobOptions): BackgroundJobs {
  let knowledgePurgedAt = Number.NEGATIVE_INFINITY;
  let knowledgePurgeRunning = false;
  return {
    runTextingRecovery() {
      return textingRecoveryRuntime.run();
    },
    runFinanceNotifications() {
      return financeNotificationRuntime.run();
    },
    sendAccountEmails: accountEmails.deliver,
    revokeDeletedCredentials: accountDeletion.revokeCredentials,
    /** Purges memory past its Trash retention at most every six hours. A failed pass retries
     * on the next scheduler tick. */
    async runKnowledgePurge() {
      const startedAt = now().getTime();
      // One pass at a time: a tick that arrives while the previous pass runs leaves it alone.
      if (knowledgePurgeRunning || startedAt - knowledgePurgedAt < knowledgePurgeIntervalMs) return;
      knowledgePurgeRunning = true;
      try {
        const signal = dependencies.runtimeLifecycle?.signal;
        for (let batch = 0; batch < 10 && !signal?.aborted; batch++) {
          const { selected } = await knowledgePurge.purgeExpired({
            limit: knowledgePurgeBatchSize,
            ...(signal ? { signal } : {}),
          });
          // A short selection means nothing past retention remained when this batch began.
          if (selected < knowledgePurgeBatchSize && !signal?.aborted) {
            knowledgePurgedAt = startedAt;
            break;
          }
        }
      } finally {
        knowledgePurgeRunning = false;
      }
    },
    dispatchNativePush() {
      return nativePushRuntime.run();
    },
    runFinanceMailScans() {
      return financeMailScanRuntime.run();
    },
    quiesceTextingRecovery() {
      financeMailScanRuntime.quiesce();
      nativePushRuntime.quiesce();
      financeNotificationRuntime.quiesce();
      textingRecoveryRuntime.quiesce();
    },
    async backfillFinanceProviderItems() {
      return financeProviderItems.backfillLegacyItems();
    },
    async backfillFinanceCashflowInsights() {
      return finances.backfillCashflowInsights();
    },
    async backfillFinanceLedgerIntegrity() {
      return finances.backfillLedgerIntegrity();
    },
    async backfillFinanceLearning() {
      return finances.backfillLearning();
    },
    async backfillFinanceSetupIntegrity() {
      return finances.backfillSetupIntegrity();
    },
    async dispatchDueMailRuleWork() {
      const mailDispatchStartedAt = Date.now();
      await connectors.dispatchDueMailRuleWork().catch((error: unknown) => {
        dependencies.log?.({
          durationMs: Date.now() - mailDispatchStartedAt,
          event: "mail_rule_work_dispatch_failed",
          method: "SCHEDULER",
          path: "/internal/mail/rule-work/dispatch",
          requestId: randomUUID(),
          status: 500,
        });
        throw error;
      });
    },
    async dispatchMailIngestOutbox() {
      const signal = dependencies.runtimeLifecycle?.signal;
      return drainMailIngestOutbox({
        consumers: dependencies.mailIngestConsumers ?? [],
        db: dependencies.db,
        log: (entry) =>
          dependencies.log?.({
            code: entry.code,
            durationMs: 0,
            event: entry.code,
            method: "SCHEDULER",
            path: "/internal/mail/ingest-outbox/dispatch",
            requestId: randomUUID(),
            status: 500,
          }),
        now,
        ...(signal ? { signal } : {}),
      });
    },
    async dispatchFinanceChannelOutbox() {
      const signal = dependencies.runtimeLifecycle?.signal;
      // Deferred Finance chat posts (such as approved batch results) first, then any message an
      // API instance from the previous release wrote to the archived Finance table.
      const posts = await postDeferredFinanceChatMessages({
        db: dependencies.db,
        now,
        ...(signal ? { signal } : {}),
      });
      const drained = await drainFinanceChannelOutbox({
        db: dependencies.db,
        now,
        ...(signal ? { signal } : {}),
      });
      return { ...drained, ...posts };
    },
    async dispatchDueMailMaintenance() {
      const blocked = await mailMaintenance.resumeClearedBlocked(5);
      await mailMaintenance.dispatchDue(5);
      if (blocked.failed)
        throw new Error("Some blocked Mail maintenance runs could not be re-checked.");
    },
    runCloudStorage,
    async syncDueConnectors() {
      const observeFreshness = async () => {
        const freshnessStartedAt = Date.now();
        const freshness = await connectors.observeSyncFreshness();
        dependencies.log?.({
          durationMs: Date.now() - freshnessStartedAt,
          eligibleAccountCount: freshness.eligibleAccountCount,
          event: "connector_sync_freshness_observed",
          freshnessAgeMs: freshness.freshnessAgeMs,
          method: "SCHEDULER",
          path: "/internal/connectors/freshness",
          requestId: randomUUID(),
          status: 200,
        });
      };
      let syncResult: Awaited<ReturnType<BackgroundJobs["syncDueConnectors"]>>;
      try {
        await connectors.purgeExpiredAuthorizationAttempts();
        await connectors.renewSubscriptions();
        const triggered = await connectors.dispatchTriggeredSyncs();
        const scheduled = await connectors.syncDueAccounts();
        syncResult = {
          attempted: triggered.attempted + scheduled.attempted,
          failed: triggered.failed + scheduled.failed,
          recovered: scheduled.recovered,
          skipped: scheduled.skipped,
          succeeded: triggered.succeeded + scheduled.succeeded,
        };
      } catch (error: unknown) {
        await observeFreshness().catch(() => undefined);
        throw error;
      }
      await observeFreshness();
      return syncResult;
    },
    async superviseICloudMail() {
      if (!dependencies.config.icloudMailIdleEnabled) return;
      const signal = dependencies.runtimeLifecycle?.signal;
      if (!signal) {
        await connectors.runICloudIdlePass();
        return;
      }
      while (!signal?.aborted) {
        const startedAt = Date.now();
        try {
          await connectors.runICloudIdlePass();
        } catch {
          dependencies.log?.({
            code: "icloud_idle_supervisor_failed",
            durationMs: Date.now() - startedAt,
            event: "connector_subscription_failed",
            method: "SCHEDULER",
            path: "/internal/connectors/icloud/mail-idle",
            provider: "icloud",
            requestId: randomUUID(),
            status: 503,
            subscriptionKind: "icloud_mail_idle",
          });
        }
        await new Promise<void>((resolveDelay) => {
          const timeout = setTimeout(resolveDelay, 5_000);
          signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timeout);
              resolveDelay();
            },
            { once: true },
          );
        });
      }
    },
    /** Advance queued "Repair account" bank reads; each tick is bounded and resumable. */
    runFinanceAccountRepairs() {
      return finances.accountRepairs.runDue();
    },
    /** Records finished months whose posted records are proven. Never notifies anyone. */
    closeDueFinanceMonths() {
      return financeCloses.closeDue();
    },
    async syncDueFinances() {
      const startedAt = Date.now();
      try {
        try {
          return await finances.syncDuePlaidAccounts();
        } finally {
          await financeEvidenceRefresh.reconcilePending();
        }
      } catch {
        dependencies.log?.({
          code: "finance_sync_scheduler_failed",
          durationMs: Date.now() - startedAt,
          event: "connector_sync_failed",
          method: "SCHEDULER",
          path: "/internal/finances/sync",
          provider: "plaid",
          requestId: randomUUID(),
          status: 500,
        });
        throw new Error("Scheduled Finance synchronization failed.");
      }
    },
    async dispatchDueFinanceMaintenance() {
      await runFinanceMaintenanceTick({
        recoverAcceptedWork: () => canonicalFinanceMaintenance.recoverAcceptedWork(),
        expireUnreviewedChallenges: () => expireUnreviewedChallenges(5),
        resumeClearedBlockedRuns: () => canonicalFinanceMaintenance.resumeClearedBlockedRuns(5),
        dispatchDue: () => financeMaintenance.dispatchDue(5),
        processApprovedBatches: () => financeReviewBatches.processApproved(),
        log: dependencies.log,
      });
    },
  };
}
