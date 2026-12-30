import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createDatabaseClient, migrateDatabase } from "@personal-os/database";
import { dateIn } from "@personal-os/domain";
import { createApp, type PersonalOsApp } from "./app.js";
import { purgeWaitlistChallenges, sealLegacySignupPhones } from "./auth/waitlist.js";
import { loadConfig } from "./config.js";
import { financeReconciliationDiagnostic } from "./finance/reconciliation-errors.js";
import { jobFailureLine } from "./job-failure.js";
import { knowledgePurgeFailureLine } from "./knowledge/purge-service.js";
import { qaFixtureClockEnabled, refreshQaFinanceFixtures } from "./qa/fixture-clock.js";
import {
  closeNodeHttpServer,
  createRuntimeLifecycle,
  shutdownApiRuntime,
} from "./runtime-lifecycle.js";
import { ensureMailSearchIndex } from "./workspace-search/mail-index.js";

const config = loadConfig(process.env);
const database = createDatabaseClient(config.databaseUrl, {
  onConnectionLost: () =>
    process.stderr.write("[personal-os] database connection lost; the pool opens a new one\n"),
});
const runtimeLifecycle = createRuntimeLifecycle();
const currentDirectory = dirname(fileURLToPath(import.meta.url));
const migrationsFolder =
  process.env.MIGRATIONS_DIR ?? resolve(currentDirectory, "../../../packages/database/migrations");

// Temporary HTTP replicas serve requests during a gateway handoff. The
// canonical instance alone owns schema initialization and scheduled work.
const httpOnly = process.env.NOHMI_HTTP_ONLY === "1";
if (!httpOnly) {
  await migrateDatabase(database.db, migrationsFolder);
  await sealLegacySignupPhones(database.db, config.encryptionKey);
  await purgeWaitlistChallenges(database.db, new Date());
}
let lastFixtureDay: string | undefined;
async function refreshLocalDemo(): Promise<void> {
  if (!qaFixtureClockEnabled(process.env, config.databaseUrl)) return;
  const now = new Date();
  const day = dateIn("America/New_York", now);
  if (lastFixtureDay === day) return;
  try {
    const result = await refreshQaFinanceFixtures(database.db, now);
    if (result?.caughtUp) lastFixtureDay = day;
    if (result?.days)
      process.stdout.write(
        `[personal-os] Added ${result.days} days of local demo Finance activity.\n`,
      );
  } catch (error) {
    process.stderr.write(
      `[personal-os] Local demo refresh failed; retrying next minute: ${String(error)}\n`,
    );
  }
}
if (!httpOnly) await refreshLocalDemo();

const app = createApp({
  config,
  db: database.db,
  log: (entry) => process.stdout.write(`${JSON.stringify(entry)}\n`),
  runtimeLifecycle,
});
const server = serve({ fetch: app.fetch, port: config.port });
const stopJobs = httpOnly ? () => {} : scheduleJobs();
function scheduleJobs() {
  runtimeLifecycle.startBackgroundTask("startup-native-push", async () => {
    await app.dispatchNativePush();
  });
  const scheduler = setInterval(() => {
    runtimeLifecycle.startBackgroundTask("waitlist-expiry", async () => {
      await purgeWaitlistChallenges(database.db, new Date()).catch(() => {
        // Never log the error itself: a database error can echo stored contact details.
        process.stderr.write("[personal-os] waitlist expiry purge failed\n");
        throw new Error("Waitlist expiry purge failed.");
      });
    });
    runtimeLifecycle.startBackgroundTask("local-demo-fixtures", refreshLocalDemo);
    runtimeLifecycle.startBackgroundTask("knowledge-purge", dispatchKnowledgePurge);
    runtimeLifecycle.startBackgroundTask("account-email", dispatchAccountEmails);
    runtimeLifecycle.startBackgroundTask("credential-revocation", dispatchCredentialRevocations);
    runtimeLifecycle.startBackgroundTask("scheduled-connector-sync", async () => {
      await app.syncDueConnectors().catch(() => {
        process.stderr.write("[personal-os] scheduled connector sync failed\n");
        throw new Error("Scheduled connector sync failed.");
      });
    });
    runtimeLifecycle.startBackgroundTask("scheduled-cloud-storage", async () => {
      await app.runCloudStorage().catch((error: unknown) => {
        process.stderr.write(jobFailureLine("Cloud storage pass", error));
        throw error;
      });
    });
    runtimeLifecycle.startBackgroundTask("scheduled-mail-rule-dispatch", async () => {
      await app.dispatchDueMailRuleWork().catch((error: unknown) => {
        process.stderr.write(jobFailureLine("scheduled Mail rule dispatch", error));
        throw error;
      });
    });
    runtimeLifecycle.startBackgroundTask("scheduled-mail-maintenance", dispatchMailMaintenance);
    runtimeLifecycle.startBackgroundTask("scheduled-mail-ingest-outbox", dispatchMailIngestOutbox);
    runtimeLifecycle.startBackgroundTask("scheduled-finance-sync", dispatchFinanceSync);
    runtimeLifecycle.startBackgroundTask(
      "scheduled-finance-account-repair",
      dispatchAccountRepairs,
    );
    runtimeLifecycle.startBackgroundTask(
      "scheduled-finance-maintenance",
      dispatchFinanceMaintenance,
    );
    runtimeLifecycle.startBackgroundTask(
      "scheduled-finance-month-close",
      dispatchFinanceMonthClose,
    );
    runtimeLifecycle.startBackgroundTask("scheduled-finance-backfill", dispatchFinanceBackfill);
    runtimeLifecycle.startBackgroundTask(
      "scheduled-finance-setup-integrity",
      dispatchFinanceSetupIntegrity,
    );
  }, 60_000);
  const textingScheduler = setInterval(() => {
    runtimeLifecycle.startBackgroundTask("scheduled-native-push", async () => {
      await app.dispatchNativePush();
    });
    runtimeLifecycle.startBackgroundTask("scheduled-texting-recovery", dispatchTextingRecovery);
    runtimeLifecycle.startBackgroundTask(
      "scheduled-finance-channel-outbox",
      dispatchFinanceChannelOutbox,
    );
    runtimeLifecycle.startBackgroundTask("scheduled-finance-mail-scan", dispatchFinanceMailScans);
    runtimeLifecycle.startBackgroundTask(
      "scheduled-finance-notifications",
      dispatchFinanceNotifications,
    );
  }, 30_000);
  runtimeLifecycle.startBackgroundTask("startup-connector-sync", async () => {
    await app.syncDueConnectors().catch(() => {
      process.stderr.write("[personal-os] startup connector sync failed\n");
      throw new Error("Startup connector sync failed.");
    });
  });
  runtimeLifecycle.startBackgroundTask("icloud-mail-idle-supervisor", () =>
    app.superviseICloudMail(),
  );
  runtimeLifecycle.startBackgroundTask("startup-mail-rule-dispatch", async () => {
    await app.dispatchDueMailRuleWork().catch((error: unknown) => {
      process.stderr.write(jobFailureLine("scheduled Mail rule dispatch", error));
      throw error;
    });
  });
  runtimeLifecycle.startBackgroundTask("startup-mail-maintenance", dispatchMailMaintenance);
  runtimeLifecycle.startBackgroundTask("startup-mail-search-index", async () => {
    try {
      const result = await ensureMailSearchIndex(database.pool, runtimeLifecycle.signal);
      if (result === "built") process.stdout.write("[personal-os] Mail search index built.\n");
    } catch (error) {
      if (error !== runtimeLifecycle.signal.reason)
        process.stderr.write(jobFailureLine("Mail search index", error));
      throw error;
    }
  });
  runtimeLifecycle.startBackgroundTask("startup-finance-sync", dispatchFinanceSync);
  runtimeLifecycle.startBackgroundTask("startup-finance-account-repair", dispatchAccountRepairs);
  runtimeLifecycle.startBackgroundTask("startup-finance-maintenance", dispatchFinanceMaintenance);
  runtimeLifecycle.startBackgroundTask("startup-finance-backfill", dispatchFinanceBackfill);
  runtimeLifecycle.startBackgroundTask("startup-texting-recovery", dispatchTextingRecovery);
  runtimeLifecycle.startBackgroundTask(
    "startup-finance-channel-outbox",
    dispatchFinanceChannelOutbox,
  );
  runtimeLifecycle.startBackgroundTask("startup-finance-mail-scan", dispatchFinanceMailScans);
  runtimeLifecycle.startBackgroundTask(
    "startup-finance-notifications",
    dispatchFinanceNotifications,
  );
  runtimeLifecycle.startBackgroundTask("knowledge-purge", dispatchKnowledgePurge);
  runtimeLifecycle.startBackgroundTask(
    "startup-finance-setup-integrity",
    dispatchFinanceSetupIntegrity,
  );
  runtimeLifecycle.startBackgroundTask(
    "startup-finance-ledger-integrity",
    dispatchFinanceLedgerIntegrity,
  );
  runtimeLifecycle.startBackgroundTask(
    "startup-finance-cashflow-insights",
    dispatchFinanceCashflowInsights,
  );

  return () => {
    clearInterval(scheduler);
    clearInterval(textingScheduler);
  };
}

async function dispatchAccountRepairs(): Promise<void> {
  try {
    await app.runFinanceAccountRepairs();
  } catch (error) {
    process.stderr.write(jobFailureLine("finance account repair tick", error));
  }
}

async function dispatchFinanceMonthClose(): Promise<void> {
  try {
    const { failed } = await app.closeDueFinanceMonths();
    if (failed)
      process.stderr.write(`[personal-os] finance month close failed for ${failed} accounts\n`);
  } catch {
    // A database error can echo private amounts. The next tick retries.
    process.stderr.write("[personal-os] finance month close tick failed\n");
  }
}

async function dispatchFinanceSync(): Promise<void> {
  let backfill: Awaited<ReturnType<PersonalOsApp["backfillFinanceProviderItems"]>>;
  try {
    backfill = await app.backfillFinanceProviderItems();
  } catch {
    process.stderr.write("[personal-os] Finance Provider Item backfill failed\n");
    throw new Error("Finance Provider Item backfill failed.");
  }
  if (backfill.created || backfill.linked || backfill.blocked || !backfill.complete) {
    process.stdout.write(
      `[personal-os] Finance Provider Item backfill: ${backfill.created} Items created, ${backfill.linked} accounts linked, ${backfill.blocked} blocked, ${backfill.replayDue} due for replay, complete=${backfill.complete}.\n`,
    );
  }
  await app.syncDueFinances();
}

async function dispatchFinanceMaintenance(): Promise<void> {
  await app.dispatchDueFinanceMaintenance();
}

async function dispatchMailIngestOutbox(): Promise<void> {
  await app.dispatchMailIngestOutbox().catch((error: unknown) => {
    process.stderr.write(jobFailureLine("Mail ingest outbox dispatch", error));
    throw new Error("Mail ingest outbox dispatch failed.");
  });
}

async function dispatchFinanceChannelOutbox(): Promise<void> {
  const result = await app.dispatchFinanceChannelOutbox().catch((error: unknown) => {
    process.stderr.write(jobFailureLine("Finance channel outbox dispatch", error));
    throw new Error("Finance channel outbox dispatch failed.");
  });
  if (result.retried || result.conflicts || result.rescheduled)
    process.stdout.write(
      `[personal-os] Finance channel outbox: ${result.delivered} delivered, ${result.retried} retrying, ${result.conflicts} conflicts; ${result.posted} chat posts, ${result.rescheduled} rescheduled.\n`,
    );
}

async function dispatchMailMaintenance(): Promise<void> {
  await app.dispatchDueMailMaintenance();
}

async function dispatchFinanceBackfill(): Promise<void> {
  try {
    await app.backfillFinanceLearning();
  } catch (error) {
    process.stderr.write(jobFailureLine("finance learning backfill", error));
    throw error;
  }
}

async function dispatchFinanceNotifications(): Promise<void> {
  const pass = app.runFinanceNotifications();
  if (pass)
    await pass.catch((error: unknown) => {
      process.stderr.write(
        `[personal-os] Finance notification reconciliation failed: ${financeReconciliationDiagnostic(error)}\n`,
      );
      throw new Error("Finance notification reconciliation failed.");
    });
}

async function dispatchTextingRecovery(): Promise<void> {
  const pass = app.runTextingRecovery();
  if (pass)
    await pass.catch((error: unknown) => {
      process.stderr.write(jobFailureLine("Texting recovery", error));
      throw error;
    });
}

async function dispatchFinanceMailScans(): Promise<void> {
  const pass = app.runFinanceMailScans();
  if (pass)
    await pass.catch((error: unknown) => {
      process.stderr.write(
        `[personal-os] Finance Mail account look failed; its lease expires and it resumes: ${error instanceof Error ? error.name : "unknown"}\n`,
      );
      throw new Error("Finance Mail account look failed.");
    });
}

async function dispatchKnowledgePurge(): Promise<void> {
  await app.runKnowledgePurge().catch((error: unknown) => {
    process.stderr.write(knowledgePurgeFailureLine(error));
    throw new Error("Memory Trash purge pass failed.");
  });
}

async function dispatchAccountEmails(): Promise<void> {
  const { failed, expired } = await app.sendAccountEmails().catch((error: unknown) => {
    process.stderr.write(jobFailureLine("account email", error));
    throw new Error("Account email pass failed.");
  });
  if (failed || expired)
    process.stderr.write(
      `[personal-os] account email: ${failed} will be retried, ${expired} given up\n`,
    );
}

async function dispatchCredentialRevocations(): Promise<void> {
  const { failed, expired } = await app.revokeDeletedCredentials().catch((error: unknown) => {
    process.stderr.write(jobFailureLine("credential revocation", error));
    throw new Error("Credential revocation pass failed.");
  });
  if (failed || expired)
    process.stderr.write(
      `[personal-os] credential revocation: ${failed} will be retried, ${expired} given up\n`,
    );
}

async function dispatchFinanceSetupIntegrity(): Promise<void> {
  try {
    const result = await app.backfillFinanceSetupIntegrity();
    if (result.profilesDemoted || result.categoriesInserted)
      process.stdout.write(
        `[personal-os] repaired Finance setup after scanning ${result.processed} records: ${result.profilesDemoted} unapproved profiles demoted, ${result.categoriesInserted} default categories inserted.\n`,
      );
  } catch (error) {
    process.stderr.write(jobFailureLine("Finance setup integrity backfill", error));
    throw error;
  }
}

async function dispatchFinanceLedgerIntegrity(): Promise<void> {
  try {
    const result = await app.backfillFinanceLedgerIntegrity();
    if (result.paired || result.confirmedMovements)
      process.stdout.write(
        `[personal-os] reconciled finance ledger for ${result.processed} users: ${result.paired} matched pairs, ${result.confirmedMovements} confirmed movement records.\n`,
      );
  } catch (error) {
    process.stderr.write(jobFailureLine("finance ledger integrity backfill", error));
    throw error;
  }
}

async function dispatchFinanceCashflowInsights(): Promise<void> {
  try {
    const result = await app.backfillFinanceCashflowInsights();
    if (result.processed)
      process.stdout.write(
        `[personal-os] refreshed finance cash-flow patterns for ${result.processed} users.\n`,
      );
  } catch (error) {
    process.stderr.write(jobFailureLine("finance cash-flow backfill", error));
    throw error;
  }
}

let shutdownStarted = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shutdownStarted) return;
  shutdownStarted = true;
  const active = runtimeLifecycle.inFlight();
  process.stdout.write(
    `[personal-os] ${signal} received; draining ${active.requests} requests and ${active.background} background tasks (${active.backgroundLabels.join(", ") || "none"}).\n`,
  );
  try {
    await shutdownApiRuntime({
      closeDatabase: database.close,
      closeHttpServer: () => closeNodeHttpServer(server),
      lifecycle: runtimeLifecycle,
      stopScheduling: () => {
        stopJobs();
        app.quiesceTextingRecovery();
      },
      timeoutMs: config.apiShutdownTimeoutMs,
    });
    process.stdout.write("[personal-os] API drain completed successfully.\n");
  } catch (error) {
    process.stderr.write(`[personal-os] API drain failed: ${String(error)}\n`);
    process.exit(1);
  }
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
