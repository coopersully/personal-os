import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  createFinanceAccountAgentInputSchema,
  createFinanceCategoryInputSchema,
  disconnectFinanceAccountInputSchema,
  financeBudgetPacePeriodSchema,
  financeBudgetPolicyListSchema,
  financePositionReadScopeSchema,
  financeReviewDecisionInputSchema,
  financeReviewHistoryQuerySchema,
  idSchema,
  resolveFinanceAccountDuplicateInputSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

export function registerFinanceManagementTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "get_finance_profile",
    {
      title: "Get Finance planning profile",
      description:
        "Read current income, employment, household and reserve assumptions, including updatedAt for update_finance_profile. Returns null until configured. Distinct from get_financial_profile, which reads the versioned complete-budget profile. Requires finances:read.",
      inputSchema: {},
    },
    async () => apiResult(() => api.getFinanceProfile()),
  );

  server.registerTool(
    "resolve_finance_transaction_review",
    {
      title: "Resolve Finance transaction review",
      description:
        "Resolve an owned transaction review: approve, recategorize, explicitly confirm a transfer, or defer. Use a row id from get_finance_review_queue as reviewId, then get_finance_transaction for the exact expectedTransactionUpdatedAt and expectedEditRevision. Non-deferred agent decisions must match the current server proposal from propose_finance_categorizations, including its confidence and evidence threshold. Bypass does not let an agent confirm an unresolved ambiguous transfer; defer it for owner evidence. learnMerchant always creates a reusable rule and requires explicit intent. Requires finances:write, finances:execute and enabled review bypass. This does not answer contextual questions or approve queued action reviews.",
      inputSchema: financeReviewDecisionInputSchema.safeExtend({ reviewId: idSchema }),
    },
    async ({ reviewId, ...input }) => apiResult(() => api.resolveFinanceReview(reviewId, input)),
  );
  server.registerTool(
    "get_finance_category_budget_status",
    {
      title: "Get Finance category budget status",
      description:
        "Read monthly category budget limits, actual spending and remaining amounts. This is the category budget view; get_finance_budget_status reads the active versioned allocation plan. Omit month for the current planning month. Requires finances:read.",
      inputSchema: {
        month: z
          .string()
          .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
          .optional(),
      },
    },
    async ({ month }) => apiResult(() => api.getFinanceBudgetStatus(month)),
  );
  server.registerTool(
    "get_finance_connection_capabilities",
    {
      title: "Get Finance connection capabilities",
      description:
        "Check whether bank connectivity is configured before starting provider consent. Configuration availability alone does not prove provider authentication or a working bank connection. Requires finances:read.",
      inputSchema: {},
    },
    async () => apiResult(() => api.getPlaidStatus()),
  );

  server.registerTool(
    "get_finance_configuration",
    {
      title: "Get finance configuration",
      description:
        "Read financial configuration, readiness, saved preferences and section availability. Missing sections remain unavailable, not empty. Requires finances:read.",
      inputSchema: {},
    },
    async () => apiResult(() => api.getFinanceConfiguration()),
  );
  server.registerTool(
    "get_finance_budget_pace",
    {
      title: "Get finance budget pace",
      description:
        "Read budget pace for week, month, or year with actual spending and period boundaries. A week starts on the owner's check-in day (financeCheckInDay in finance settings). Requires finances:read.",
      inputSchema: { period: financeBudgetPacePeriodSchema },
    },
    async ({ period }) => apiResult(() => api.getFinanceBudgetPace(period)),
  );
  server.registerTool(
    "get_finance_position",
    {
      title: "Get finance position",
      description:
        "Read ownership-qualified financial position for the inclusive date range and optional canonical account IDs. leftToSpend is the amount the person sees in nohmi, across all their spending accounts: use it whenever you tell them what they can spend, and give its unavailableReason when it has no amount. spendable is a stricter check for budget changes that also keeps a protected minimum back; never quote it as what they can spend. Requires finances:read.",
      inputSchema: financePositionReadScopeSchema,
    },
    async (input) => apiResult(() => api.getFinancePosition(input)),
  );
  server.registerTool(
    "list_finance_review_history",
    {
      title: "List finance review history",
      description:
        "Read a bounded cursor page of resolved Finance reviews and retained evidence. Keep the same filters when following nextCursor. Requires finances:read.",
      inputSchema: financeReviewHistoryQuerySchema,
    },
    async (input) => apiResult(() => api.listFinanceReviewHistory(input)),
  );
  server.registerTool(
    "get_finance_review_history_item",
    {
      title: "Get finance review history item",
      description:
        "Read a retained Finance review, provenance, and availability of its related transaction. Requires finances:read.",
      inputSchema: { reviewId: idSchema },
    },
    async ({ reviewId }) => apiResult(() => api.getFinanceReviewHistoryItem(reviewId)),
  );
  server.registerTool(
    "get_finance_maintenance_run",
    {
      title: "Get finance maintenance run",
      description:
        "Inspect a durable Finance maintenance run by its returned run ID; do not infer completion from acceptance. Requires finances:read.",
      inputSchema: { runId: idSchema },
    },
    async ({ runId }) => apiResult(() => api.getFinanceMaintenanceRun(runId)),
  );
  server.registerTool(
    "list_finance_questions",
    {
      title: "List finance questions",
      description:
        "Read outstanding Finance questions, including the evidence required to answer each, with total pending. A pending question whose stored form no longer reads is listed under unreadable with its failing field paths instead of failing the page; questions plus unreadable add up to total. Pass nextAfter as after until it is null. Use questionId alone for an exact lookup, including resolved items. Requires finances:read.",
      inputSchema: {
        limit: z.number().int().min(1).max(200).default(50),
        questionId: idSchema.optional(),
        after: idSchema.optional(),
      },
    },
    async ({ limit, questionId, after }) =>
      apiResult(() =>
        questionId
          ? api.listFinanceQuestions(limit, questionId, after)
          : api.listFinanceQuestionsPage({ after, limit }),
      ),
  );
  server.registerTool(
    "list_finance_action_reviews",
    {
      title: "List finance action reviews",
      description:
        "Inspect pending Finance action reviews with total pending. When fewer reviews than total have been read, pass the last ID as after. Use reviewId alone to include resolved items. For maintenance summaries at the 100-change or 100-source limit request manifest with reviewId, follow nextCursor as cursor until approvalProof is returned. Requires finances:read.",
      inputSchema: {
        limit: z.number().int().min(1).max(200).default(50),
        reviewId: idSchema.optional(),
        after: idSchema.optional(),
        manifest: z.boolean().optional(),
        cursor: z.string().min(1).max(256).optional(),
      },
    },
    async ({ limit, reviewId, manifest, cursor, after }) => {
      if (manifest || cursor)
        return apiResult(async () => {
          if (!reviewId) throw new Error("A review ID is required for a manifest.");
          return api.getFinanceReviewManifest(reviewId, cursor);
        });
      return apiResult(() =>
        reviewId
          ? api.listFinanceActionReviews(limit, reviewId, after)
          : api.listFinanceActionReviewsPage({ after, limit }),
      );
    },
  );
  server.registerTool(
    "list_finance_budget_policies",
    {
      title: "List finance budget policies",
      description:
        "Read a bounded page of budget policy definitions. Policy management is available; automatic policy execution remains explicitly unavailable. Requires finances:read.",
      inputSchema: financeBudgetPolicyListSchema,
    },
    async (input) => apiResult(() => api.listFinanceBudgetPolicies(input)),
  );
  server.registerTool(
    "create_finance_account",
    {
      title: "Create finance account",
      description:
        "Create a manually maintained financial account. Balance is a decimal currency amount, not integer cents. Bank authentication uses start_finance_account_connection. Requires finances:write, finances:execute and enabled review bypass for agents.",
      inputSchema: createFinanceAccountAgentInputSchema,
    },
    async (input) => apiResult(() => api.createFinanceAccount(input)),
  );
  server.registerTool(
    "create_finance_category",
    {
      title: "Create finance category",
      description:
        "Create a named financial category; inspect get_finance_categories first to avoid duplicates. Category icons are assigned automatically from meaning; do not ask about or narrate cosmetic icon choices unless the user requests them. Requires finances:write, finances:execute and enabled review bypass for agents.",
      inputSchema: createFinanceCategoryInputSchema,
    },
    async (input) => apiResult(() => api.createFinanceCategory(input)),
  );
  server.registerTool(
    "get_finance_account_duplicate_preview",
    {
      title: "Preview Finance account duplicate resolution",
      description:
        "Compare an owned redundant account with the account to keep tracking. Inspect masked identity, freshness, overlapping and unique transaction counts, and the returned revision before resolving. Matching provider details do not establish that accounts are the same. Requires finances:read.",
      inputSchema: { redundantAccountId: idSchema, keepAccountId: idSchema },
    },
    async ({ redundantAccountId, keepAccountId }) =>
      apiResult(() => api.getFinanceAccountDuplicatePreview(redundantAccountId, keepAccountId)),
  );
  server.registerTool(
    "resolve_finance_account_duplicate",
    {
      title: "Resolve Finance account duplicate",
      description:
        "After reviewing get_finance_account_duplicate_preview and confirming both records represent the same account, stop local tracking of the redundant account and exclude it from planning. Preserve all history on its original account without merging transactions; unique redundant history remains visible but excluded from planning and may change past spending totals. Does not revoke provider access or cancel billing. Use the exact preview revision and retain the idempotency key on uncertain retries; reload the preview after a conflict. Requires finances:write, finances:execute and enabled review bypass for agents.",
      inputSchema: resolveFinanceAccountDuplicateInputSchema.extend({
        redundantAccountId: idSchema,
      }),
    },
    async ({ redundantAccountId, ...input }) =>
      apiResult(() => api.resolveFinanceAccountDuplicate(redundantAccountId, input)),
  );
  server.registerTool(
    "disconnect_finance_account",
    {
      title: "Disconnect finance account",
      description:
        "Disconnect an owned financial source while retaining ledger history. An account the bank stopped sharing also leaves planning when disconnected. Pass closed: true only when the person says the account is closed; it then also leaves planning and every total, past spending and income included, and reconnecting it later does not put it back in planning. Use an idempotency key and verify its returned lifecycle state. Requires finances:write, finances:execute and enabled review bypass for agents.",
      inputSchema: disconnectFinanceAccountInputSchema.extend({ accountId: idSchema }),
    },
    async ({ accountId, ...input }) =>
      apiResult(() => api.disconnectFinanceAccount(accountId, input)),
  );
  server.registerTool(
    "delete_finance_account",
    {
      title: "Delete finance account",
      description:
        "Delete an owned financial account through its domain lifecycle. Inspect account and related ledger evidence first. Requires finances:write, finances:execute and enabled review bypass for agents.",
      inputSchema: { accountId: idSchema },
    },
    async ({ accountId }) =>
      apiResult(() =>
        (async () => {
          await api.deleteFinanceAccount(accountId);
          return { deleted: true, accountId };
        })(),
      ),
  );
}
