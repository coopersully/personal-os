import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  activityVolumeQuerySchema,
  applyFinanceAccountRepairInputSchema,
  financeStaleBalancesQuerySchema,
  idSchema,
  requestFinanceAccountRepairInputSchema,
} from "@personal-os/domain";
import { apiResult } from "../tool-result.js";

/** Repair account plus the read-only diagnose tools from the Dec 14 production health check. */
export function registerFinanceRepairTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "request_finance_account_repair",
    {
      title: "Repair a Finance account from the bank",
      description:
        "Start a background re-read of one connected account's bank history in small date windows. It changes nothing: when it finishes, get_finance_account_repair shows a preview of missing transactions, missing direction or currency, conflicting facts and rows the bank no longer returns. Repeating the call while a repair is running returns that repair. Requires finances:write and Finance execution authority for agents.",
      inputSchema: requestFinanceAccountRepairInputSchema.extend({ accountId: idSchema }),
    },
    async ({ accountId, ...input }) =>
      apiResult(() => api.requestFinanceAccountRepair(accountId, input)),
  );
  server.registerTool(
    "get_finance_account_repair",
    {
      title: "Read a Finance account repair",
      description:
        "Read an account's latest repair, or a specific one by repairId: status (queued, running, preview_ready, applied or failed), progress, preview, revision and previewExpiresAt. Returns null when the account was never repaired. A running repair has not finished; a failed one explains why. Requires finances:read.",
      inputSchema: { accountId: idSchema, repairId: idSchema.optional() },
    },
    async ({ repairId, accountId }) =>
      apiResult(() =>
        repairId
          ? api.getFinanceAccountRepair(repairId)
          : api.getLatestFinanceAccountRepair(accountId),
      ),
  );
  server.registerTool(
    "apply_finance_account_repair",
    {
      title: "Apply a Finance account repair",
      description:
        "Apply a ready repair preview with its exact revision before previewExpiresAt (a day after it was read); an older preview must be repaired again. Adds the bank's missing posted transactions and fills in missing direction and currency on rows unchanged since the preview. It never edits or deletes existing transactions or decisions: conflicting facts and rows the bank no longer returns become Review items. Reuse the idempotency key on uncertain retries. Requires finances:write, finances:execute and Finance execution authority for agents.",
      inputSchema: applyFinanceAccountRepairInputSchema.extend({ repairId: idSchema }),
    },
    async ({ repairId, ...input }) =>
      apiResult(() => api.applyFinanceAccountRepair(repairId, input)),
  );
  server.registerTool(
    "explain_finance_upkeep_blocker",
    {
      title: "Explain why Finance upkeep is blocked",
      description:
        "Name each reason Finance upkeep is blocked or waiting, its source and the one next step that clears it: blocked connections, leftover accounts from a reconnect, a stopped run, transactions waiting in Review (with the oldest date) and rows missing the bank's direction or currency. Read only. Requires finances:read.",
      inputSchema: {},
    },
    async () => apiResult(() => api.explainFinanceUpkeep()),
  );
  server.registerTool(
    "find_finance_leftover_accounts",
    {
      title: "Find leftover accounts after a reconnect",
      description:
        "List accounts left behind when a bank was reconnected: no current connection, but a connected account looks like the same one. Each has the kept account, overlapping and unique transaction counts, and the duplicate preview revision for resolve_finance_account_duplicate. Read only. Requires finances:read.",
      inputSchema: {},
    },
    async () => apiResult(() => api.findFinanceLeftoverAccounts()),
  );
  server.registerTool(
    "find_finance_missing_source_facts",
    {
      title: "Find transactions missing bank facts",
      description:
        "Count, per account, bank transactions missing the provider's direction or currency (which stops transfers from pairing), with the date range and whether Repair account can fill them in. Read only. Requires finances:read.",
      inputSchema: {},
    },
    async () => apiResult(() => api.findFinanceMissingSourceFacts()),
  );
  server.registerTool(
    "find_finance_stale_balances",
    {
      title: "Find stale balances in planning",
      description:
        "List balances still counted in planning whose account is disconnected, never synced, or last synced more than thresholdDays ago (default 3), with the asset and debt totals they affect. Read only. Requires finances:read.",
      inputSchema: financeStaleBalancesQuerySchema.shape,
    },
    async ({ thresholdDays }) => apiResult(() => api.findFinanceStaleBalances(thresholdDays)),
  );
  server.registerTool(
    "get_finance_connection_health",
    {
      title: "Check Finance bank connections",
      description:
        "Classify each bank connection as healthy, reconnect required, replay failed, stuck sync, retrying, never synced, overdue or blocked, with its last success and one next step. Read only. Requires finances:read.",
      inputSchema: {},
    },
    async () => apiResult(() => api.getFinanceConnectionHealth()),
  );
  server.registerTool(
    "get_activity_volume",
    {
      title: "Show activity volume",
      description:
        "Count recent activity by action, record type and actor over the last `days` (default 7), with a per-day rate and share, and flag actions noisy enough to drown out real changes. Read only. Requires audit:read.",
      inputSchema: activityVolumeQuerySchema.shape,
    },
    async ({ days }) => apiResult(() => api.getActivityVolume(days)),
  );
}
