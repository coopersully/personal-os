import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  answerFinancePaydaySchema,
  changeFinancePaydaySchema,
  executeFinanceReviewBatchInputSchema,
  financeMonthSchema,
  idSchema,
  prepareFinanceEvidenceRefreshInputSchema,
  previewFinanceBudgetStartInputSchema,
  previewFinanceReviewBatchUndoInputSchema,
  recordFinanceMonthCloseInputSchema,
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
        "Read both owner-only Finance position inputs: commitments (bills and other committed outflows before the next payday) and the protection floor (cash to keep untouched). Each lists its state (set, inferred or missing), amountCents, source (person, agent or inferred), basis, evidence, updatedAt and its open questionId; missing and inferred list every fact still needing the person. Finance upkeep estimates a fact nobody has set only when evidence supports it and keeps a confirm-or-correct question open for 14 days; unanswered questions then stay suppressed until material evidence changes. Requires finances:read.",
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getFinancePersonFacts()),
  );
  server.registerTool(
    "set_finance_person_facts",
    {
      title: "Set commitments or protection floor",
      description:
        "Set one or both Finance position inputs in cents. Read current facts first and supply expectedRevision per item (null only for absent rows). Stale batches fail atomically. Agent writes require basis, remain qualified estimates and keep confirmation questions open. Agent writes cannot overwrite owner-confirmed facts. statedByPerson is rejected; only authenticated owner requests confirm facts. Returns both facts with current revisions. Requires finances:read and finances:write.",
      inputSchema: setFinancePersonFactsInputSchema,
    },
    async (input) => apiResult(() => api.setFinancePersonFacts(input)),
  );
  server.registerTool(
    "get_finance_month_close",
    {
      title: "Read a month's close",
      description:
        "Read one month's budget close; omit month for last month. Returns its state (open, no_budget, waiting, ready or closed), every blocker with the accounts or records behind it, uncategorized purchases, the recorded or projected result with each line's carry in cents, any earlier unclosed month, whether posted records changed since the close, how that month's Safe to spend forecasts held up, all revisions and the selection to send back. nohmi closes finished months by itself about four days after they end, once bank balances or checked statements prove every posted transaction arrived and every purchase has a category. Resolve blockers through the normal Finance tools; a waiting month is not a reason to message the person. Requires finances:read.",
      inputSchema: z.strictObject({ month: financeMonthSchema.optional() }),
    },
    async ({ month }) => apiResult(() => api.getFinanceMonthClose(month)),
  );
  server.registerTool(
    "record_finance_month_close",
    {
      title: "Close or reopen a month",
      description:
        "Record a finished month's close, or reopen a closed month to correct it from current posted records. Read get_finance_month_close first and send its selection back unchanged. Use expectedRevision 0 to close. Reopening adds a revision, keeps the earlier one and recalculates the carry of later closed months from their own saved evidence. startFresh closes without an earlier unclosed month's carry; use it only when the person chose that. Reopen when changedSinceClose is true and the change is a real correction. Never moves money. Requires finances:read, finances:write and finances:execute, and the owner's review bypass.",
      inputSchema: recordFinanceMonthCloseInputSchema,
    },
    async (input) => apiResult(() => api.recordFinanceMonthClose(input)),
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
        "Read the one-line answer to \"Am I okay?\": okay, heads up, can't tell or not set up, with its plain reason, left to spend until payday, up to four budget categories, the next bill, open questions and one goal. A can't-tell answer carries no amount; it is not a stale figure. Every read works the answer out again from current records, so an edit shows at once. computedAt is when the oldest spending balance was read from the bank, not when the answer was worked out, so an edit does not move it. openQuestions counts only what the person has been asked; get_finance_review_backlog counts everything still to sort. Reading it also records the verdict, and a changed verdict keeps the previous one; nothing else changes. Requires finances:read.",
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getFinanceGlance()),
  );
  server.registerTool(
    "get_finance_needs_you",
    {
      title: "Read the next Finance yes or no",
      description:
        'Read the one question the Finances "Needs you" widget asks: a proposed category for one charge, with the revisions its answer needs, or null when none of the questions the Inbox highlights now is a plain yes or no, or each was put off for today. Also returns how many Finance questions are open in all; page get_finance_review_queue for every open review. Relay the person\'s own answer with answer_finance_review; never answer for them. Requires finances:read.',
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getFinanceNeedsYou()),
  );
  server.registerTool(
    "get_finance_payday",
    {
      title: "Read payday",
      description:
        "Read what the Payday screen shows: the latest paycheck that really arrived, bills before the next payday, Safe to spend, one hold question per goal with its amount and reason, current holds, and choices already settled. A predicted paycheck is never shown as received. Requires finances:read.",
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getFinancePayday()),
  );
  server.registerTool(
    "answer_finance_payday",
    {
      title: "Answer a payday question",
      description:
        "Record the person's own yes (hold) or no (skip) to one question from get_finance_payday, copying its id, revision as expectedRevision and amountCents. Never answer for them. A hold lowers Safe to spend until the next payday; it moves no money and changes no budget or goal. A changed question is refused; read again. Requires finances:read and finances:write.",
      inputSchema: answerFinancePaydaySchema,
    },
    async (input) => apiResult(() => api.answerFinancePayday(input)),
  );
  server.registerTool(
    "mark_finance_payday_moved",
    {
      title: "Mark a held amount as moved",
      description:
        "Use only when the person says they moved the held money themselves. Safe to spend stops subtracting the hold because the balance already shows it. Moves no money and does not update the goal's progress. Requires finances:read and finances:write.",
      inputSchema: changeFinancePaydaySchema,
    },
    async (input) => apiResult(() => api.markFinancePaydayMoved(input)),
  );
  server.registerTool(
    "undo_finance_payday_answer",
    {
      title: "Undo a payday answer",
      description:
        "Take back the last payday answer when the person asks: a moved amount is held again, and a held or skipped question is asked again while its paycheck is current. Pass the choice's id and current revision from get_finance_payday. Requires finances:read and finances:write.",
      inputSchema: changeFinancePaydaySchema,
    },
    async (input) => apiResult(() => api.undoFinancePaydayAnswer(input)),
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
