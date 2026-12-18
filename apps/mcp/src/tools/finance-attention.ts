import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  executeFinanceReviewBatchInputSchema,
  financeMonthSchema,
  idSchema,
  prepareFinanceEvidenceRefreshInputSchema,
  previewFinanceBudgetStartInputSchema,
  previewFinanceReviewBatchUndoInputSchema,
  recordFinanceStatedDecisionsInputSchema,
  setFinancePersonFactsInputSchema,
  undoFinanceStatedDecisionInputSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";
export function registerFinanceAttentionTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "get_finance_review_batch_continuation",
    {
      title: "Read approved batch progress",
      description:
        "Read the exact owner's saved batch approval and durable continuation state. Does not approve, cancel or expand agent authority. Requires finances:read.",
      inputSchema: z.strictObject({ id: idSchema }),
    },
    async ({ id }) => apiResult(() => api.getFinanceBatchContinuation(id)),
  );
  server.registerTool(
    "record_finance_stated_decisions",
    {
      title: "Record categories the person stated",
      description:
        "Record, for up to 50 unverified historical category changes from get_finance_status details.unverifiedEffects.items (acceptsStatedDecision true), the category the person told you, with their words and when they said it. Use only what the person actually stated; never infer or assume a decision. The record keeps you as the actor and the person as the decider, appears in activity, and can be undone with undo_finance_stated_decision. It confirms the current category or corrects it, and clears that upkeep blocker. Refused for possible transfers, splits and reimbursements, and for relationship and other changes; those still need review in nohmi. Open reviews on the transaction stay open. Requires finances:read, finances:write and finances:execute, and the owner's review bypass.",
      inputSchema: recordFinanceStatedDecisionsInputSchema,
    },
    async (input) => apiResult(() => api.recordFinanceStatedDecisions(input)),
  );
  server.registerTool(
    "undo_finance_stated_decision",
    {
      title: "Undo a stated decision",
      description:
        "Retract a decision recorded with record_finance_stated_decisions, restoring every field it changed (category, its source and rationale, the review flag and the breakdown). The historical change becomes unverified again. Pass the transactionUpdatedAt the record returned; refused when the transaction or its category changed after the decision. Requires finances:read, finances:write and finances:execute, and the owner's review bypass.",
      inputSchema: z.strictObject({
        decisionId: idSchema,
        expectedTransactionUpdatedAt:
          undoFinanceStatedDecisionInputSchema.shape.expectedTransactionUpdatedAt,
      }),
    },
    async ({ decisionId, expectedTransactionUpdatedAt }) =>
      apiResult(() => api.undoFinanceStatedDecision(decisionId, { expectedTransactionUpdatedAt })),
  );
  server.registerTool(
    "get_finance_person_facts",
    {
      title: "Read commitments and protection floor",
      description:
        "Read both owner-only Finance position inputs: commitments (bills and other committed outflows before the next payday) and the protection floor (cash to keep untouched). Each lists its state (set, inferred or missing), amountCents, source (person, agent or inferred), basis, evidence, updatedAt and its open questionId; missing and inferred list every fact still needing the person. Finance upkeep fills a fact nobody has set with nohmi's estimate and keeps a question open until it is confirmed. Requires finances:read.",
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getFinancePersonFacts()),
  );
  server.registerTool(
    "set_finance_person_facts",
    {
      title: "Set commitments or protection floor",
      description:
        "Set or confirm one or both owner-only Finance position inputs in whole cents: commitments (what to hold for bills before the next payday) and protection_policy (the cash floor to keep untouched). To confirm nohmi's estimate, pass its amountCents. When the person told you the amount or confirmed it, pass statedByPerson with their words and when they said it: the fact is recorded as source person, with you as recorder. Otherwise give basis; it is recorded as source agent. Setting a fact resolves its open Finance question; set it again to change it. Returns both facts and every fact still missing or inferred. Requires finances:read and finances:write.",
      inputSchema: setFinancePersonFactsInputSchema,
    },
    async (input) => apiResult(() => api.setFinancePersonFacts(input)),
  );
  server.registerTool(
    "get_finance_attention",
    {
      title: "Read active Finance attention",
      description:
        "Read the canonical active decisions, historical work, processing, blockers and budget readiness. Zero questions alone is not budget-ready. Requires finances:read.",
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getFinanceAttention()),
  );
  server.registerTool(
    "get_finance_glance",
    {
      title: "Read the Finances glance",
      description:
        "Read the one-line answer to \"Am I okay?\": okay, heads up, can't tell or not set up, with its plain reason, left to spend until payday, up to four budget categories, the next bill, open questions and one goal. A can't-tell answer carries no amount; it is not a stale figure. Reading it also records the verdict, and a changed verdict keeps the previous one; nothing else changes. Requires finances:read.",
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getFinanceGlance()),
  );
  server.registerTool(
    "get_finance_budget_start",
    {
      title: "Read Finance starting month",
      description:
        "Read the approved first maintained month; historical work is retained, not resolved. Requires finances:read.",
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getFinanceBudgetStart()),
  );
  server.registerTool(
    "get_finance_budget_start_preview",
    {
      title: "Read starting-month preview",
      description:
        "Read an exact preview available to this authorization. The owner can approve it in Finance Chat; agent write access is not human approval. Requires finances:read.",
      inputSchema: z.strictObject({ id: idSchema }),
    },
    async ({ id }) => apiResult(() => api.getFinanceBudgetStartPreview(id)),
  );
  server.registerTool(
    "preview_finance_budget_start",
    {
      title: "Preview Finance starting month",
      description:
        "Prepare an exact current and proposed attention breakdown for an owner approval card. Does not change policy or clear records. Requires finances:read and finances:write.",
      inputSchema: previewFinanceBudgetStartInputSchema,
    },
    async (input) => apiResult(() => api.previewFinanceBudgetStart(input)),
  );
  server.registerTool(
    "get_finance_opening_position",
    {
      title: "Read qualified opening position",
      description:
        "Read exact opening balances or missing evidence for the selected month. Current balances and provider sync are not proof of historical completeness. Requires finances:read.",
      inputSchema: z.strictObject({ month: financeMonthSchema }),
    },
    async ({ month }) => apiResult(() => api.getFinanceOpeningPosition(month)),
  );
  server.registerTool(
    "prepare_finance_evidence_refresh",
    {
      title: "Prepare Finance evidence refresh",
      description:
        "Persist an exact-source refresh request using the existing provider scheduler. Read its saved outcome before retrying. Freshness and historical coverage are separate; this does not classify transactions. Requires finances:read, finances:write and finances:maintain.",
      inputSchema: prepareFinanceEvidenceRefreshInputSchema,
    },
    async (input) => apiResult(() => api.prepareFinanceEvidenceRefresh(input)),
  );
  server.registerTool(
    "get_finance_evidence_refresh",
    {
      title: "Read evidence refresh outcome",
      description:
        "Read the timestamped refresh receipt, pending work or exact recovery reason. A completed observation is not perpetual freshness. Requires finances:read.",
      inputSchema: z.strictObject({ id: idSchema }),
    },
    async ({ id }) => apiResult(() => api.getFinanceEvidenceRefresh(id)),
  );
  server.registerTool(
    "preview_finance_review_batch_undo",
    {
      title: "Preview Finance batch correction",
      description:
        "Prepare revision-safe compensating changes for exact completed batch outcomes. Refuses later edits and retains original audit evidence. Requires finances:read and finances:write.",
      inputSchema: previewFinanceReviewBatchUndoInputSchema,
    },
    async (input) => apiResult(() => api.previewFinanceReviewBatchUndo(input)),
  );
  server.registerTool(
    "get_finance_review_batch_undo",
    {
      title: "Read Finance batch correction",
      description:
        "Read a saved correction and its actual outcomes before retrying. Requires finances:read.",
      inputSchema: z.strictObject({ id: idSchema }),
    },
    async ({ id }) => apiResult(() => api.getFinanceReviewBatchUndo(id)),
  );
  server.registerTool(
    "execute_finance_review_batch_undo",
    {
      title: "Apply Finance batch correction",
      description:
        "Apply at most ten pending corrections from the exact preview fingerprint. Authorization, policy and later edits are checked again per effect. Only changes this agent applied under its own authority can be undone here; changes the owner executed or approved, including confirmed transfer pairs, are forbidden and need the owner to apply the published preview. Requires finances:read, finances:write and finances:execute.",
      inputSchema: executeFinanceReviewBatchInputSchema.extend({ id: idSchema }),
    },
    async ({ id, ...input }) => apiResult(() => api.executeFinanceReviewBatchUndo(id, input)),
  );
}
