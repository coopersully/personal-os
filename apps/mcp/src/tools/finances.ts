import type { McpServer } from "@modelcontextprotocol/server";
import { ApiClientError, type PersonalOsApiClient } from "@personal-os/api-client";
import {
  answerFinanceReviewInputSchema,
  automationHostPromptIssueInputSchema,
  automationHostPromptPageInputSchema,
  automationHostScheduleObservationInputSchema,
  createFinanceTransactionAgentInputSchema,
  type FinanceReceiptReview,
  type FinanceToolResult,
  financeAccountRoleSchema,
  financeBudgetBaselineQualificationQuerySchema,
  financeBudgetLineGroupSchema,
  financeCashflowProjectionQuerySchema,
  financeConversationAcknowledgmentInputSchema,
  financeConversationEvidenceReadInputSchema,
  financeConversationProofOperationSchema,
  financeConversationReplyInputSchema,
  financeDebtProfileSchema,
  financeInsuranceProfileSchema,
  financeLinkEditsSchema,
  financeMaintenanceInputSchema,
  financeOnboardingCompleteInputSchema,
  financeOnboardingSaveInputSchema,
  financePlanningPreferencesSchema,
  financeProviderSourceAdmissionInputSchema,
  financeProviderTransactionEvidenceInputSchema,
  financeReceiptReviewInputSchema,
  financeSetupInputSchema,
  financeSpendingQuerySchema,
  financeSpendingReferenceFilterSchema,
  financeTransactionFlowSchema,
  financeTransactionQuerySchema,
  maintenanceRunStatusSchema,
  manageFinanceGoalInputSchema,
  manageFinanceRecurringItemAgentInputSchema,
  manageFinanceRuleInputSchema,
  prepareFinanceBudgetBaselineQualificationInputSchema,
  previewFinanceRuleInputSchema,
  refreshFinanceMaintenanceExecutionInputSchema,
  removeFinanceTransactionInputSchema,
  transactionAmountSchema,
  transactionIdsSchema,
  undoFinanceReviewAnswerInputSchema,
  updateFinanceTransactionInputSchema,
  utcIsoDateTimeSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult, result } from "../tool-result.js";

const id = z.string().uuid().describe("nohmi object identifier");
const idempotencyKey = z
  .string()
  .min(1)
  .max(200)
  .describe("Reuse only to retry the exact same mutation.");

function envelope<T>(data: T, headline: string): FinanceToolResult<T> {
  return {
    changes: [],
    communication: { headline, optionalDetails: [], requiredDisclosures: [] },
    data,
    outcome: "completed",
    remainingWork: { categories: [], count: 0 },
    schemaVersion: 1,
  };
}

function financeResult<T>(value: FinanceToolResult<T>) {
  return {
    ...result(value),
    structuredContent: value,
  };
}

function receiptReviewResult(
  review: FinanceReceiptReview,
): FinanceToolResult<FinanceReceiptReview> {
  const value = envelope(review, "Receipt evidence reviewed.");
  if (review.evidence.nextAction !== "ask_person") return value;
  return {
    ...value,
    communication: {
      ...value.communication,
      nextQuestion: {
        answerType: "text",
        id: `finance:receipt:${review.transaction.id}`,
        prompt: review.evidence.question,
      },
    },
    outcome: "user_input_required",
    remainingWork: { categories: ["receipt_review"], count: 1 },
  };
}

export async function financeApiResult<T>(operation: () => Promise<FinanceToolResult<T>>) {
  try {
    return financeResult(await operation());
  } catch (error) {
    if (!(error instanceof ApiClientError)) throw error;
    const value = {
      code: error.code,
      details: error.details,
      message: error.message,
      requestId: error.requestId,
      status: error.status,
    };
    return {
      content: [{ type: "text" as const, text: JSON.stringify({ error: value }, null, 2) }],
      isError: true,
      structuredContent: { error: value },
    };
  }
}

/** Fields every budget line shares: its amount, name, reason and which part of the budget it is in. */
const line = {
  amount: z.number().nonnegative(),
  description: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .optional()
    .describe("Why the line is this amount, in plain words the person will read."),
  group: financeBudgetLineGroupSchema
    .optional()
    .describe("fixed for bills, flexible for everyday spending, saving for goals and set-asides."),
  key: z.string().min(1),
};
const allocation = z.discriminatedUnion("kind", [
  z.object({
    ...line,
    categoryId: id,
    kind: z.literal("spending"),
    setAside: z
      .boolean()
      .optional()
      .describe(
        "True for a monthly set-aside toward a yearly or quarterly bill. Month close keeps or resets set-asides by the owner's rollover settings, apart from bills.",
      ),
  }),
  z.object({ ...line, accountId: id, kind: z.literal("debt") }),
  z.object({ ...line, goalId: id, kind: z.literal("goal") }),
  z.object({ ...line, goalId: id.optional(), kind: z.literal("savings") }),
  z.object({ ...line, kind: z.literal("buffer") }),
]);
const resource = z.object({
  amount: z.number().nonnegative(),
  key: z.string().min(1),
  kind: z.enum(["income", "reserve_draw", "borrowing", "other"]),
  sourceId: id.optional(),
});
const budget = {
  allocations: z.array(allocation).min(1).max(500),
  assumptions: z.array(z.string().min(1).max(1000)).max(100),
  effectiveFrom: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  idempotencyKey,
  name: z.string().min(1).max(160).default("Monthly plan"),
  rationale: z.string().min(1).max(4000),
  resources: z.array(resource).min(1).max(100),
};
const answerFinanceReviewToolInputSchema = z
  .object({ reviewId: id })
  .and(answerFinanceReviewInputSchema);
const undoFinanceReviewAnswerToolInputSchema = z
  .object({ reviewId: id })
  .extend(undoFinanceReviewAnswerInputSchema.shape)
  .strict();

/** Intent-first Finance MCP surface. Domain policy and accounting stay in the API. */
export function registerFinanceTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "admit_finance_provider_source_facts",
    {
      annotations: {
        openWorldHint: true,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Admit missing raw currency and provider direction for up to 20 exact owned Finance transactions at their displayed transaction and account revisions. The API obtains fresh bounded provider evidence, validates every target and current execution authority, then commits source facts and a durable receipt atomically. Existing economic decisions and nonmissing facts are preserved. Reuse the exact idempotency key and input for replay; advisory read output is never write authority.",
      inputSchema: financeProviderSourceAdmissionInputSchema,
      title: "Admit missing Finance source facts",
    },
    async (input) =>
      apiResult(() =>
        api.admitFinanceProviderSourceFacts(financeProviderSourceAdmissionInputSchema.parse(input)),
      ),
  );

  server.registerTool(
    "read_finance_provider_transaction_evidence",
    {
      annotations: { openWorldHint: true, readOnlyHint: true },
      description:
        "Read historical provider evidence for up to 20 exact owned native Finance transactions on one connection. Provider reads never initialize, synchronize or change Finance records. Coverage is bounded and non-atomic; missing evidence is not proof of absence.",
      inputSchema: financeProviderTransactionEvidenceInputSchema,
      title: "Read historical Finance evidence",
    },
    async (input) =>
      apiResult(() =>
        api.readFinanceProviderTransactionEvidence(
          financeProviderTransactionEvidenceInputSchema.parse(input),
        ),
      ),
  );

  server.registerTool(
    "get_finance_playbook",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read nohmi's approved, versioned Finance playbook and current assessment before setup, recommendations, or maintenance. It defaults toward cash-flow stability, resilience, risk protection, costly-debt removal, retirement, diversified long-term investing, and a sustainable good life. Use native web search for current tax, retirement, insurance, accounting, or product facts; never imply research occurred without recorded evidence.",
      inputSchema: {},
      title: "Get Finance playbook",
    },
    async () =>
      financeApiResult(async () =>
        envelope(await api.getFinancePlaybook(), "Finance playbook loaded."),
      ),
  );

  server.registerTool(
    "review_finance_receipt",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read one ambiguous transaction. Only set searchMail=true with mail:read and explicit mailAccountIds selected by the person. This never categorizes or creates a merchant rule; missing or conflicting evidence becomes a question for the person.",
      inputSchema: { id, ...financeReceiptReviewInputSchema.shape },
      title: "Review Finance receipt evidence",
    },
    async ({ id: transactionId, ...input }) =>
      financeApiResult(async () =>
        receiptReviewResult(await api.reviewFinanceReceipt(transactionId, input)),
      ),
  );
  server.registerTool(
    "get_finance_onboarding",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the current owner's durable Finance setup revision, actual source/context evidence and review blockers. Existing access and host registration do not mean setup is completed or Chat is verified. This read never inserts setup state.",
      inputSchema: z.object({}).strict(),
      title: "Read Finance setup readiness",
    },
    async () => apiResult(() => api.getFinanceOnboarding()),
  );
  server.registerTool(
    "save_finance_onboarding_answers",
    {
      annotations: { openWorldHint: false, idempotentHint: true },
      description:
        "Save reviewed Finance setup dispositions using exact question IDs and the current onboarding revision. Save canonical financial values through their owned operations first; answered requires actual stored evidence, none requires allowsNone, and unknown never means zero. Requires current owner-authorized Finance execution; this does not approve a budget or complete setup.",
      inputSchema: financeOnboardingSaveInputSchema,
      title: "Save Finance setup review",
    },
    async (input) =>
      apiResult(() =>
        api.saveFinanceOnboardingAnswers(financeOnboardingSaveInputSchema.parse(input)),
      ),
  );
  server.registerTool(
    "complete_finance_onboarding",
    {
      annotations: { openWorldHint: false, idempotentHint: true },
      description:
        "Complete the exact reviewed Finance setup revision after the server revalidates source, context, display review and automation choice. Later needs no host; now requires an actual authorized registration and cadence, while Chat proof remains separate. Only returned completedAt confirms completion. Requires current owner-authorized execution and never approves or activates a budget.",
      inputSchema: financeOnboardingCompleteInputSchema,
      title: "Complete Finance setup",
    },
    async (input) =>
      apiResult(() =>
        api.completeFinanceOnboarding(financeOnboardingCompleteInputSchema.parse(input)),
      ),
  );

  server.registerTool(
    "setup_finances",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Use this when the user asks to set up their finances, create or finish a financial profile, or make their first budget. Read get_finance_playbook first, then inspect existing state, return one question at a time, persist each answer, preserve unknowns or record an explicit skip, and show the first plan with its missing evidence. Budget activation binds the current profile and proposal. Agents can activate with finances:write, finances:execute and enabled review bypass using agent_self_approval; otherwise the owner approves in nohmi. Do not ask the user to name a tool.",
      inputSchema: financeSetupInputSchema,
      title: "Set up finances",
    },
    async (input) =>
      financeApiResult(() => api.setupFinances(financeSetupInputSchema.parse(input))),
  );

  server.registerTool(
    "get_finance_conversation_evidence",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the committed financial-effect receipt for one exact existing Finance run, candidate and revision, using the original verified host with current execution authority. Follow nextCursor for bounded audit/record reference pages. This read never applies or retries effects and never reads a live conversation queue. Expired/revoked original credentials require explicit recovery.",
      inputSchema: z
        .object({ runId: id, ...financeConversationEvidenceReadInputSchema.shape })
        .strict(),
      title: "Read committed Finance run evidence",
    },
    async ({ runId, ...input }) =>
      apiResult(() =>
        api.getFinanceConversationEvidence(
          runId,
          financeConversationEvidenceReadInputSchema.parse(input),
        ),
      ),
  );

  server.registerTool(
    "begin_finance_conversation_turn",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Capture or resume one bounded immutable conversation turn under the original verified host. Returns only unanswered delivered sources, or null when none remain. Independent of blocked financial maintenance; creates no financial run or execution authority. ACK is delivery evidence; only committed causal replies settle sources.",
      inputSchema: z.object({ scheduleId: id }).strict(),
      title: "Begin Finance conversation turn",
    },
    async ({ scheduleId }) => apiResult(() => api.beginFinanceConversationTurn(scheduleId)),
  );
  server.registerTool(
    "acknowledge_finance_conversation_turn",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Acknowledge exact delivered conversation-turn source IDs. Does not mark human history read, settle sources, or approve financial effects.",
      inputSchema: z
        .object({ turnId: id, ...financeConversationAcknowledgmentInputSchema.shape })
        .strict(),
      title: "Acknowledge Finance conversation turn",
    },
    async ({ turnId, ...input }) =>
      apiResult(() => api.acknowledgeFinanceConversationTurn(turnId, input)),
  );
  server.registerTool(
    "reply_to_finance_conversation_turn",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Commit one reply to exact delivered sources of a fixed conversation turn. Retry the same idempotency key only with identical text and sources. A committed reply settles only its sources; it never authorizes or proves a financial effect.",
      inputSchema: z.object({ turnId: id, ...financeConversationReplyInputSchema.shape }).strict(),
      title: "Reply to Finance conversation turn",
    },
    async ({ turnId, ...input }) =>
      apiResult(() => api.replyToFinanceConversationTurn(turnId, input)),
  );
  server.registerTool(
    "get_finance_conversation_batch",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Page only the immutable message batch captured by the existing maintain_finances run, using its original verified host connection. Follow the returned signed cursor; never scan a live queue or start another Chat job. Reading persists exact delivery receipts but does not acknowledge messages or mark them read by the human. Later messages belong to a later run.",
      inputSchema: z
        .object({
          runId: id,
          cursor: z.string().min(1).max(2000).optional(),
          limit: z.int().min(1).max(100).optional(),
        })
        .strict(),
      title: "Read fixed Finance conversation batch",
    },
    async ({ runId, cursor, limit }) =>
      apiResult(() =>
        api.getFinanceConversationBatch(runId, {
          ...(cursor === undefined ? {} : { cursor }),
          ...(limit === undefined ? {} : { limit }),
        }),
      ),
  );
  server.registerTool(
    "acknowledge_finance_conversation_batch",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Acknowledge only the exact delivered message IDs from this existing Finance run's fixed batch. The server validates original host authority and delivery receipts. This does not move the human rendered/read cursor, approve a financial change or consume later messages.",
      inputSchema: z
        .object({ runId: id, ...financeConversationAcknowledgmentInputSchema.shape })
        .strict(),
      title: "Acknowledge delivered Finance messages",
    },
    async ({ runId, ...input }) =>
      apiResult(() =>
        api.acknowledgeFinanceConversationBatch(
          runId,
          financeConversationAcknowledgmentInputSchema.parse(input),
        ),
      ),
  );
  server.registerTool(
    "reply_to_finance_conversation_batch",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Persist a contextual reply to exact source messages delivered within this existing Finance run's fixed cutoff. Reuse the idempotency key only for the same reply. Read committed effect evidence before recovering a lost reply; publishing text never authorizes or repeats a financial effect and cannot approve a budget.",
      inputSchema: z.object({ runId: id, ...financeConversationReplyInputSchema.shape }).strict(),
      title: "Reply to fixed Finance conversation batch",
    },
    async ({ runId, ...input }) =>
      apiResult(() =>
        api.replyToFinanceConversationBatch(
          runId,
          financeConversationReplyInputSchema.parse(input),
        ),
      ),
  );
  server.registerTool(
    "exchange_finance_conversation_challenge",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Complete a human-issued Finance message-protocol challenge with the original authorized host connection: fetch the actual challenge, acknowledge its exact nonce and ID, then persist a harmless response. Verification is server-owned; registration, check-in and self-reported verified flags cannot unlock Chat. Challenge traffic stays outside conversation history and unread counts.",
      inputSchema: z
        .object({ challengeId: id, operation: financeConversationProofOperationSchema })
        .strict(),
      title: "Verify Finance message protocol",
    },
    async ({ challengeId, operation }) =>
      apiResult(() =>
        api.exchangeFinanceConversationChallenge(
          challengeId,
          financeConversationProofOperationSchema.parse(operation),
        ),
      ),
  );

  server.registerTool(
    "get_finance_spending",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the Finance Spending dashboard for the exact account/category selection, dates, timezone, basis and grouping. For what came in, went out and was kept month by month, use get_finance_months. This read never approves or changes a budget.",
      inputSchema: financeSpendingQuerySchema,
      title: "Read Finance Spending",
    },
    async (query) =>
      apiResult(() => api.getFinanceSpending(financeSpendingQuerySchema.parse(query))),
  );
  server.registerTool(
    "get_finance_months",
    {
      title: "Read monthly totals",
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read each month's money, the same numbers the Months page shows: what came in, what went out, what was kept, spending by category and shop, paychecks, bills, and how net worth changed (saving against markets) for this month and up to six before it, plus an average month. Use it for questions such as how much the person makes, spends or saves a month, what a month cost, or why a category went up. Amounts are cents. Only months with state finished count in average; say so when a month is current, settling, partial, gap or unreadable, and never fill in a null. notes holds what stood out. For the charges behind a number use list_finance_spending_transactions with the month's from and through. Requires finances:read.",
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getFinanceMonths()),
  );
  server.registerTool(
    "list_finance_spending_transactions",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read transactions from an exact Spending reference revision and bounded group/date filter. Follow its returned cursor; stale references require a fresh Spending read. This POST-backed read does not mutate records.",
      inputSchema: z
        .object({
          filter: financeSpendingReferenceFilterSchema,
          cursor: z.string().max(100).optional(),
          limit: z.number().int().min(1).max(100).default(50),
        })
        .strict(),
      title: "Read Spending source transactions",
    },
    async ({ filter, cursor, limit }) =>
      apiResult(() =>
        api.listFinanceSpendingTransactions(
          financeSpendingReferenceFilterSchema.parse(filter),
          cursor,
          limit,
        ),
      ),
  );

  server.registerTool(
    "get_finance_budget_baseline_qualification",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the exact qualified monthly Finance budget baseline or why qualification is unavailable. Candidates are context for an exact approval under the current review policy; this read never confirms a baseline or approves a budget.",
      inputSchema: financeBudgetBaselineQualificationQuerySchema,
      title: "Read monthly baseline qualification",
    },
    async ({ month }) => apiResult(() => api.getFinanceBudgetBaselineQualification(month)),
  );
  server.registerTool(
    "prepare_finance_budget_baseline_qualification",
    {
      annotations: {
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: false,
        destructiveHint: false,
      },
      description:
        "Prepare a durable, exact monthly baseline review for the selected budget version, accounts, currency and timezone. Reuse the idempotency key only for the same selection. Return the exact server snapshot and fingerprint for confirmation by the owner or an execution agent under enabled review bypass; preparation alone never qualifies a baseline or activates a budget.",
      inputSchema: prepareFinanceBudgetBaselineQualificationInputSchema,
      title: "Prepare monthly baseline review",
    },
    async (input) =>
      apiResult(() =>
        api.prepareFinanceBudgetBaselineQualification(
          prepareFinanceBudgetBaselineQualificationInputSchema.parse(input),
        ),
      ),
  );

  server.registerTool(
    "get_finance_continuations",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the current host schedule version, observed health, and accepted Finance answer continuations bound to this exact active host schedule and authorization connection. Use the returned schedule version and state for observe_finance_host_schedule. Follow nextCursor while hasMore is true to read every page. Continue each pending item with maintain_finances operation continue and the returned continuation ID; retain the run ID through challenge, approval and verification.",
      inputSchema: z.object({ scheduleId: id, cursor: id.optional() }),
      title: "Read Finance continuations",
    },
    async (input) => apiResult(() => api.getFinanceContinuations(input.scheduleId, input.cursor)),
  );
  server.registerTool(
    "load_finance_host_instructions",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Load current code-controlled Finance host instructions every invocation and persist an immutable served receipt under the original live credential. Retry one operationId only for the same invocation. Loading does not prove adoption, Chat capability or financial completion. Fail closed if unavailable.",
      inputSchema: z.object({ scheduleId: id, operationId: id }).strict(),
      title: "Load current Finance host instructions",
    },
    async ({ scheduleId, operationId }) =>
      apiResult(() => api.loadFinanceHostInstructions(scheduleId, { operationId })),
  );
  server.registerTool(
    "acknowledge_finance_host_instructions",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Explicitly report adoption of an exact served instruction receipt/version through its original live credential. Schedule, authority or current instruction changes require a fresh load. This records the host's report; it is not proof of obedience.",
      inputSchema: z
        .object({ scheduleId: id, receiptId: id, instructionVersion: z.int().positive() })
        .strict(),
      title: "Acknowledge current Finance host instructions",
    },
    async ({ scheduleId, ...input }) =>
      apiResult(() => api.acknowledgeFinanceHostInstructions(scheduleId, input)),
  );
  server.registerTool(
    "get_finance_host_instruction_history",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Read a bounded page of immutable served Finance instructions and separate explicit host acknowledgements, under the original live connection. Follow nextCursor as before; never infer obedience from a receipt.",
      inputSchema: z
        .object({
          scheduleId: id,
          before: id.optional(),
          limit: z.int().min(1).max(100).optional(),
        })
        .strict(),
      title: "Read Finance instruction delivery history",
    },
    async ({ scheduleId, ...input }) =>
      apiResult(() =>
        api.getFinanceHostInstructionHistory(scheduleId, {
          ...(input.before === undefined ? {} : { before: input.before }),
          ...(input.limit === undefined ? {} : { limit: input.limit }),
        }),
      ),
  );
  server.registerTool(
    "get_finance_agent_steps",
    {
      annotations: {
        openWorldHint: false,
        readOnlyHint: true,
        idempotentHint: true,
        destructiveHint: false,
      },
      description:
        "Read the Finance agent's hourly steps exactly as the person sees them in Finances: each default step with its title, nohmi's wording, whether it is on, reworded or locked, then the steps the person added, plus the saved overlay and its version. Only the person changes these steps in the app. Their wording never authorizes financial effects; load_finance_host_instructions serves the same steps as the pack to follow.",
      inputSchema: z.object({}).strict(),
      title: "Read the Finance agent's steps",
    },
    async () => apiResult(() => api.getFinanceAgentSteps()),
  );
  server.registerTool(
    "get_finance_host_prompt_history",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read a bounded page of immutable prompts nohmi issued for this schedule under its original authorized connection. Use nextCursor as beforeVersion for older templates. Stored text does not prove the external host adopted it or verify Chat capability.",
      inputSchema: z
        .object({ scheduleId: id, ...automationHostPromptPageInputSchema.shape })
        .strict(),
      title: "Read Finance host prompt history",
    },
    async ({ scheduleId, ...input }) => {
      const page = automationHostPromptPageInputSchema.parse(input);
      return apiResult(() =>
        api.getAutomationHostPromptHistory(scheduleId, {
          limit: page.limit,
          ...(page.beforeVersion === undefined ? {} : { beforeVersion: page.beforeVersion }),
        }),
      );
    },
  );
  server.registerTool(
    "get_finance_host_prompt",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read exact stored instructions for one schedule/template version using the original authorized connection. This never regenerates instructions or changes the external job. A schedule ID is not a credential.",
      inputSchema: z.object({ scheduleId: id, templateVersion: z.int().positive() }).strict(),
      title: "Read Finance host prompt",
    },
    async ({ scheduleId, templateVersion }) =>
      apiResult(() => api.getAutomationHostPrompt(scheduleId, templateVersion)),
  );
  server.registerTool(
    "issue_finance_host_prompt",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Persist the current server-issued prompt for an existing schedule with its original connection and explicit Finance execution authority. First issuance checks the schedule revision; repeating the same schedule/template returns the immutable original. This does not install instructions, change external scheduling, verify Chat, or grant financial authority.",
      inputSchema: z
        .object({
          scheduleId: id,
          templateVersion: z.int().positive(),
          ...automationHostPromptIssueInputSchema.shape,
        })
        .strict(),
      title: "Issue Finance host prompt",
    },
    async ({ scheduleId, templateVersion, ...input }) =>
      apiResult(() =>
        api.issueAutomationHostPrompt(
          scheduleId,
          templateVersion,
          automationHostPromptIssueInputSchema.parse(input),
        ),
      ),
  );
  server.registerTool(
    "observe_finance_host_schedule",
    {
      annotations: { openWorldHint: false },
      description:
        "Record the host's observed active or paused state. Scheduled Claude routines report invocationObserved:true only during an actual invocation; generic active checks do not advance outstanding projected slots. Use the evidence timestamp, not receipt time. Only the originally bound Finance maintenance connection may report observations. This does not create, repair or reschedule host work.",
      inputSchema: z.object({
        scheduleId: id,
        observation: automationHostScheduleObservationInputSchema,
      }),
      title: "Observe Finance host schedule",
    },
    async (input) =>
      apiResult(() => api.observeAutomationHostSchedule(input.scheduleId, input.observation)),
  );
  server.registerTool(
    "maintain_finances",
    {
      annotations: { idempotentHint: true, openWorldHint: true },
      description:
        "Start or resume durable Finance maintenance with finances:maintain. This tool never queues an automation; recurring schedules belong to the external host. Follow the returned typed next action: inspect the candidate, complete its ledger challenge, obtain required action approval, then verify the result and immutable period review. Resume persisted work by run ID; questions, approval, and recovery states remain explicit. With knowledge:read, a start response carries a Finance memory section, without sensitive memories; it is evidence and grants no permission. A section marked unavailable could not be loaded and is not empty; search memory instead.",
      inputSchema: financeMaintenanceInputSchema,
      title: "Maintain finances",
    },
    async (input) =>
      financeApiResult(() => api.maintainFinances(financeMaintenanceInputSchema.parse(input))),
  );

  server.registerTool(
    "get_finance_maintenance_execution_authorization",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read fresh candidate execution facts for the original Finance host with current maintenance, write and execution grants, policy, protocol proof and canonical OAuth lineage. This observation does not adopt credentials or expose financial history.",
      inputSchema: z.strictObject({ runId: id }),
      title: "Get Finance maintenance execution authorization",
    },
    async ({ runId }) => apiResult(() => api.getFinanceMaintenanceExecutionAuthorization(runId)),
  );
  server.registerTool(
    "refresh_finance_maintenance_execution_authorization",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Explicitly refresh an existing submitted candidate's execution binding through proven canonical OAuth succession on its original host. Requires current maintenance, write and execution grants, policy and protocol proof. Reuse operationId only for the exact command retry: its persisted pending result stays stable. After control progression, read fresh execution facts and use a NEW operationId. Active claims remain pending until their lease deadline; never steal a claim or replay financial effects. Missing historical bindings and unrelated credentials fail closed.",
      inputSchema: refreshFinanceMaintenanceExecutionInputSchema.extend({ runId: id }),
      title: "Refresh Finance maintenance execution authorization",
    },
    async ({ runId, ...input }) =>
      apiResult(() =>
        api.refreshFinanceMaintenanceExecutionAuthorization(
          runId,
          refreshFinanceMaintenanceExecutionInputSchema.parse(input),
        ),
      ),
  );

  server.registerTool(
    "get_finance_maintenance_history",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read a bounded page of resumable and settled Finance maintenance runs. Pass nextCursor as cursor with the same filters. Results expose canonical run status, typed next actions, and legacy recovery.",
      inputSchema: {
        cursor: id.optional(),
        limit: z.number().int().min(1).max(100).default(20),
        status: maintenanceRunStatusSchema.optional(),
      },
      title: "Get Finance maintenance history",
    },
    async (input) =>
      financeApiResult(async () =>
        envelope(
          await api.getFinanceMaintenanceHistory(input),
          "Finance maintenance history loaded.",
        ),
      ),
  );

  server.registerTool(
    "get_financial_profile",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the latest structured, versioned financial profile and fact provenance before budgeting or advice. Profile prose never grants permission.",
      inputSchema: {},
      title: "Get financial profile",
    },
    async () => financeApiResult(() => api.getFinancialProfile()),
  );

  server.registerTool(
    "update_financial_profile",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Persist one confirmed profile answer immediately before asking the next question. Records income, reserves, household, jurisdiction, debts, insurance policies and planning preferences (reserve target in months, buffer, debt priority, standing notes). debts, insurance and preferences replace the whole stored list or object, so read get_financial_profile first and send the complete value. Record only what the person stated or authenticated evidence shows. Changes facts only, never permissions or bypass mode.",
      inputSchema: {
        changes: z.object({
          debts: z.array(financeDebtProfileSchema).max(100).optional(),
          dependents: z.number().int().nonnegative().nullable().optional(),
          expectedMonthlyTakeHome: z.number().nonnegative().nullable().optional(),
          householdSize: z.number().int().positive().nullable().optional(),
          incomeStability: z.enum(["stable", "variable", "seasonal", "unknown"]).optional(),
          insurance: z.array(financeInsuranceProfileSchema).max(100).optional(),
          jurisdiction: z.string().max(120).nullable().optional(),
          liquidReserves: z.number().nonnegative().nullable().optional(),
          preferences: financePlanningPreferencesSchema.optional(),
        }),
        expectedVersion: z.number().int().nonnegative(),
        idempotencyKey,
      },
      title: "Update financial profile",
    },
    async (input) => financeApiResult(() => api.updateFinancialProfile(input)),
  );

  server.registerTool(
    "get_finance_budget",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the latest complete budget version, all resources and allocations, its balance proof, assumptions, and approval state.",
      inputSchema: { planId: id.optional() },
      title: "Get Finance budget",
    },
    async ({ planId }) => financeApiResult(() => api.getFinanceBudget(planId)),
  );

  server.registerTool(
    "create_finance_budget",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Create and show a complete balanced proposal. Use explicit income, reserve draw, or borrowing; never hide a deficit or leave resources unassigned. This does not activate it.",
      inputSchema: budget,
      title: "Create Finance budget",
    },
    async (input) => financeApiResult(() => api.createFinanceBudget(input)),
  );

  server.registerTool(
    "list_finance_budget_buckets",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the active Finance budget taxonomy, exclusive category membership, and monthly bucket rollups.",
      inputSchema: {
        month: z
          .string()
          .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
          .optional(),
      },
      title: "List Finance budget buckets",
    },
    async ({ month }) =>
      financeApiResult(async () =>
        envelope(await api.listFinanceBudgetBuckets(month), "Loaded Finance budget buckets."),
      ),
  );

  server.registerTool(
    "manage_finance_budget_bucket",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Create or update a planning bucket and its category membership. Icons are assigned automatically from meaning; do not ask about or narrate cosmetic icon choices unless the user requests them. Categories remain granular ledger labels; membership is exclusive within the active taxonomy.",
      inputSchema: z.discriminatedUnion("operation", [
        z
          .object({
            description: z.string().max(240).nullable().optional(),
            idempotencyKey,
            name: z.string().min(1).max(80),
            operation: z.literal("create"),
          })
          .strict(),
        z
          .object({
            bucketId: id,
            categoryIds: z.array(id).max(200).optional(),
            description: z.string().max(240).nullable().optional(),
            expectedVersion: z.number().int().positive(),
            idempotencyKey,
            name: z.string().min(1).max(80).optional(),
            operation: z.literal("update"),
            position: z.number().int().nonnegative().optional(),
          })
          .strict(),
      ]),
      title: "Manage Finance budget bucket",
    },
    async (input) => {
      if (input.operation === "create") {
        return apiResult(() =>
          api.createFinanceBudgetBucket({
            description: input.description ?? null,
            idempotencyKey: input.idempotencyKey,
            name: input.name,
          }),
        );
      }
      return apiResult(() =>
        api.updateFinanceBudgetBucket(input.bucketId, {
          categoryIds: input.categoryIds,
          description: input.description,
          expectedVersion: input.expectedVersion,
          idempotencyKey: input.idempotencyKey,
          name: input.name,
          position: input.position,
        }),
      );
    },
  );

  server.registerTool(
    "revise_finance_budget",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Create a balanced successor budget version after priorities or evidence change. Never overwrite the prior version.",
      inputSchema: { ...budget, expectedVersion: z.number().int().positive(), planId: id },
      title: "Revise Finance budget",
    },
    async (input) => financeApiResult(() => api.reviseFinanceBudget(input)),
  );

  server.registerTool(
    "approve_finance_budget",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Activate the exact inspected budget version. Agents use agent_self_approval and require finances:write, finances:execute and persisted review bypass; otherwise direct the owner to review the proposal in nohmi.",
      inputSchema: {
        approvalSource: z.enum(["user_instruction", "agent_self_approval"]),
        budgetVersionId: id,
        expectedProfileVersionId: id.nullable().optional(),
        expectedVersion: z.number().int().positive(),
        idempotencyKey,
      },
      title: "Approve Finance budget",
    },
    async (input) => financeApiResult(() => api.approveFinanceBudget(input)),
  );

  server.registerTool(
    "get_finance_budget_status",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the active budget and disclose resources, allocations, buffer or deficit, and material assumptions before spending advice. A category's remaining amount includes money its lines carried over from earlier months under the owner's rollover settings; carried money is room on that line, not extra cash.",
      inputSchema: {},
      title: "Get Finance budget status",
    },
    async () => financeApiResult(() => api.getCanonicalFinanceBudgetStatus()),
  );

  server.registerTool(
    "list_finance_goals",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "List versioned financial goals used by budget allocations and advice. A null currentAmount means nobody has confirmed how much is saved. It does not mean zero, so ask before working out what is left.",
      inputSchema: {},
      title: "List Finance goals",
    },
    async () =>
      financeApiResult(async () => {
        const goals = await api.listFinanceGoals();
        return {
          ...goals,
          data: goals.data.map((goal) => ({
            ...goal,
            currentAmount:
              goal.currentAmount === 0 && goal.progress?.state !== "applicable"
                ? null
                : goal.currentAmount,
          })),
        };
      }),
  );

  server.registerTool(
    "manage_finance_goal",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Create, revise, pause, resume, complete, or remove a financial goal. These are separate from general nohmi goals.",
      inputSchema: manageFinanceGoalInputSchema,
      title: "Manage Finance goal",
    },
    async (input) =>
      financeApiResult(() => api.manageFinanceGoal(manageFinanceGoalInputSchema.parse(input))),
  );

  server.registerTool(
    "get_finance_inbox",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read highlighted transaction-backed review rows: up to three, one per merchant, after pending Finance questions. remainingWork.count is every open case; page get_finance_review_queue to list them all. Ask only communication.nextQuestion.prompt, one question at a time. Do not recite every case or invent a text question list.",
      inputSchema: {},
      title: "Get Finance Inbox",
    },
    async () => financeApiResult(() => api.getFinanceInbox()),
  );

  server.registerTool(
    "answer_finance_review",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Record the user's answer against its exact case. Copy revision and context.revision from get_finance_inbox into expectedRevision and expectedTransactionRevision. For a link, include expectedEdits for both IDs, copying editRevision and updatedAt from get_finance_transaction as expectedEditRevision and expectedTransactionUpdatedAt for each transactionId. A classify or link resolution applies the change and resolves the row atomically. A clarify resolution saves a durable note for the next maintenance pass and keeps the case open. Inspect context for the transaction date, account, direction, and posting status before asking a question; provide supporting context rather than an unexplained amount.",
      inputSchema: answerFinanceReviewToolInputSchema,
      title: "Answer Finance review",
    },
    async (input) => {
      const { reviewId, ...answer } = answerFinanceReviewToolInputSchema.parse(input);
      return financeApiResult(() => api.answerFinanceReview(reviewId, answer));
    },
  );

  server.registerTool(
    "undo_finance_review_answer",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Undo an answer you gave with answer_finance_review, within two minutes of it: a decline reopens the case; a category answer puts back the transaction's earlier category, breakdown and classification and reopens the case with its earlier note. Read get_finance_review_history_item first: only a resolved case whose resolutionProvenance.undo.until is still ahead can be undone, and only by whoever answered. Pass that case's revision as expectedRevision. Refused when the transaction or case changed since; maintenance-issued questions and link or profile answers have no undo.",
      inputSchema: undoFinanceReviewAnswerToolInputSchema,
      title: "Undo a Finance review answer",
    },
    async (input) => {
      const { reviewId, ...undo } = undoFinanceReviewAnswerToolInputSchema.parse(input);
      return apiResult(() => api.undoFinanceReviewAnswer(reviewId, undo));
    },
  );

  server.registerTool(
    "get_finance_snapshot",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the concise current Finance state. Lead with material issues, not internal identifiers.",
      inputSchema: {},
      title: "Get Finance snapshot",
    },
    async () => financeApiResult(() => api.getFinanceSnapshot()),
  );

  const reads: Array<[string, string, () => Promise<unknown>]> = [
    [
      "get_finance_wealth_summary",
      "Read net worth, cash, investments, debt, income basis, and plan capacity.",
      () => api.getFinanceWealthSummary(),
    ],
    [
      "get_finance_ledger_health",
      "Read whether ledger totals are trustworthy, including stale sources, duplicates, transfers, missing provenance, whether posted transactions explain each bank balance, and how past Safe to spend forecasts held up.",
      () => api.getFinanceLedgerHealth(),
    ],
    [
      "get_finance_categories",
      "List stable Finance categories before classifying or budgeting.",
      () => api.getFinanceCategories(),
    ],
    [
      "export_finance_data",
      "Export the user's nohmi-owned Finance ledger, accounts, categories, and projections.",
      () => api.exportFinanceData(),
    ],
  ];
  for (const [name, description, read] of reads) {
    server.registerTool(
      name,
      {
        annotations: { openWorldHint: false, readOnlyHint: true },
        description,
        inputSchema: {},
        title: name.replaceAll("_", " "),
      },
      async () =>
        financeApiResult(async () =>
          envelope(await read(), `${name.replaceAll("_", " ")} loaded.`),
        ),
    );
  }

  server.registerTool(
    "get_finance_cashflow",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read legacy forecast income, obligations and alerts in their existing owner-wide scope. For qualified near-term advice, supply an explicit window to read the canonical occurrence/match evidence and qualified payday projection; preserve unavailable reasons and unknown amounts. Raw supporting context is separate from that qualified projection: current schedules and balance statements are account-scoped, and balance-statement sources cover capped all-known account history rather than only the calendar window. Preserve returned coverage/truncation flags; these independently read context records are not an atomic projection snapshot. Schedule/match, goal-progress and balance confirmations require the owner or an execution agent with enabled review bypass; preserve the actual confirming actor and never fabricate evidence.",
      inputSchema: z.object({ window: financeCashflowProjectionQuerySchema.optional() }).strict(),
      title: "Get Finance cash flow",
    },
    async ({ window }) =>
      financeApiResult(async () => {
        const [alerts, forecast, incomeStreams, recurringItems] = await Promise.all([
          api.listFinanceAlerts(),
          api.getFinanceForecast(),
          api.listFinanceIncomeStreams(),
          api.listFinanceRecurringObligations(),
        ]);
        if (!window)
          return envelope(
            { alerts, forecast, incomeStreams, recurringItems },
            "Cash-flow evidence loaded.",
          );
        const { selectedIncomeStreamId: _selectedIncome, ...sourceWindow } = window;
        const [
          qualifiedCashflow,
          schedules,
          balanceBases,
          balanceStatementSources,
          cashflowSources,
        ] = await Promise.all([
          api.getFinanceCashflowProjection(window),
          api.listFinanceRecurringSchedules(),
          api.listFinanceBalanceBases(window.accountIds),
          api.listFinanceBalanceBasisSources(
            window.accountIds === undefined ? {} : { accountIds: window.accountIds },
          ),
          api.listFinanceCashflowSources(sourceWindow),
        ]);
        const recurringSchedules =
          window.accountIds === undefined
            ? schedules
            : schedules.filter(
                (schedule) =>
                  schedule.accountId !== null && window.accountIds?.includes(schedule.accountId),
              );
        return envelope(
          {
            alerts,
            forecast,
            incomeStreams,
            recurringItems,
            qualifiedCashflow,
            rawCashflowContext: {
              recurringSchedules,
              balanceBases,
              balanceStatementSources,
              cashflowSources,
            },
          },
          "Qualified cash-flow window and separate supporting context loaded.",
        );
      }),
  );

  server.registerTool(
    "list_finance_accounts",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Search connected or manual Finance accounts with planning totals, ownership gaps, exclusions, and duplicate warnings. Use before sync, connection, account-specific investigation, or wealth advice.",
      inputSchema: {
        includeExcluded: z.boolean().default(true),
        kind: z.enum(["cash", "investment", "debt", "other"]).optional(),
        query: z.string().trim().min(1).max(160).optional(),
        status: z.enum(["connected", "needs_reauth", "manual"]).optional(),
      },
      title: "List Finance accounts",
    },
    async (input) =>
      financeApiResult(async () => {
        const accounts = await api.listFinanceAccounts(input);
        return envelope(accounts, `Found ${accounts.accounts.length} Finance accounts.`);
      }),
  );

  server.registerTool(
    "complete_finance_account_connection",
    {
      title: "Complete Finance account connection",
      description:
        "Check provider-confirmed consent for a hosted bank connection and persist connected accounts. Returns pending until the owner finishes consent at the URL from start_finance_account_connection. Never accepts or returns provider credentials. Safe to poll; uncertain token exchanges require fresh authorization. Requires finances:write, finances:execute and enabled review bypass for agents.",
      inputSchema: { connectionId: id },
    },
    async ({ connectionId }) =>
      financeApiResult(() => api.completeFinanceAccountConnection(connectionId)),
  );

  server.registerTool(
    "start_finance_account_connection",
    {
      annotations: { openWorldHint: true },
      description:
        "Start a secure external bank connection when the user asks to connect an account. Return the hosted HTTPS provider authorization URL directly in chat, then call complete_finance_account_connection after consent; never send the user to the nohmi web application. The external provider may still require the user to authenticate and consent. Requires finances:write, finances:execute and enabled review bypass for agents.",
      inputSchema: { idempotencyKey, provider: z.literal("plaid").default("plaid") },
      title: "Start Finance account connection",
    },
    async (input) => financeApiResult(() => api.startFinanceAccountConnection(input)),
  );

  server.registerTool(
    "sync_finance_accounts",
    {
      annotations: { idempotentHint: true, openWorldHint: true },
      description:
        "Synchronize the requested accounts now. Continue healthy accounts when one source fails and return each failure as an account-scoped diagnostic with the precise remedy.",
      inputSchema: { accountIds: z.array(id).min(1).max(100) },
      title: "Sync Finance accounts",
    },
    async ({ accountIds }) => {
      const syncedAccountIds: string[] = [];
      const issues: NonNullable<FinanceToolResult<unknown>["diagnostics"]>["issues"] = [];
      for (const accountId of accountIds) {
        try {
          await api.syncFinanceAccount(accountId);
          syncedAccountIds.push(accountId);
        } catch (error) {
          issues.push({
            affectedWork: [accountId],
            code: error instanceof ApiClientError ? error.code : "account_sync_failed",
            plainLanguage: error instanceof Error ? error.message : "This account did not sync.",
            remedy:
              error instanceof ApiClientError && (error.status === 401 || error.status === 403)
                ? "Use a valid credential with finances:write and finances:execute, and have the owner enable review bypass. Reconnecting the bank does not grant agent permission."
                : "Inspect this account's connection diagnostic, resolve its reported cause, then retry only this account.",
            retryable: !(
              error instanceof ApiClientError &&
              (error.status === 401 || error.status === 403)
            ),
            scope: "account",
            unaffectedWork: accountIds.filter((id) => id !== accountId),
          });
        }
      }
      return financeResult({
        ...envelope(
          { syncedAccountIds },
          `Synchronized ${syncedAccountIds.length} of ${accountIds.length} accounts.`,
        ),
        ...(issues.length
          ? {
              diagnostics: { issues },
              outcome: syncedAccountIds.length ? ("work_remaining" as const) : ("failed" as const),
              remainingWork: { categories: ["account_sync"], count: issues.length },
            }
          : {}),
      });
    },
  );

  server.registerTool(
    "get_finance_account_connection",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Inspect bank-connection status and redacted errors. This read never returns the bearer authorization URL. To recover that URL, replay start_finance_account_connection with the original idempotency key and current Finance execution authority plus bypass.",
      inputSchema: { connectionId: id },
      title: "Get Finance account connection",
    },
    async ({ connectionId }) =>
      financeApiResult(() => api.getFinanceAccountConnection(connectionId)),
  );

  server.registerTool(
    "update_finance_account",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Correct an account's name, kind, institution, manual balance, ownership, or planning inclusion, or record what it is: its role (a confirmed role sets the matching kind; null returns it to nohmi's guess), the account a vault lives inside, a card's purpose category, and the person's notes. Pass its observed updatedAt as expectedUpdatedAt to reject stale edits. This never changes provider credentials or ledger history.",
      inputSchema: {
        accountId: id,
        balance: z.number().finite().nullable().optional(),
        expectedUpdatedAt: utcIsoDateTimeSchema.optional(),
        expectedVersion: z.number().int().nonnegative().optional(),
        idempotencyKey,
        includeInPlanning: z.boolean().optional(),
        institution: z.string().min(1).max(160).optional(),
        kind: z.enum(["cash", "investment", "debt", "other"]).optional(),
        name: z.string().min(1).max(160).optional(),
        ownershipShare: z.number().finite().gt(0).max(1).nullable().optional(),
        ownershipType: z.enum(["individual", "joint", "unknown"]).optional(),
        role: financeAccountRoleSchema.nullable().optional(),
        parentAccountId: id.nullable().optional(),
        purposeCategoryId: id.nullable().optional(),
        notes: z.string().max(2000).nullable().optional(),
      },
      title: "Update Finance account",
    },
    async ({ accountId, ...input }) =>
      financeApiResult(() => api.updateFinanceAccount(accountId, input)),
  );

  server.registerTool(
    "list_finance_transactions",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "List ledger transactions for investigation, accounting, or audit. Treat cursor as opaque and pass it back unchanged.",
      inputSchema: {
        accountId: id.optional(),
        accountIds: transactionIdsSchema.optional(),
        budgetId: id.optional(),
        categoryId: id.optional(),
        categoryIds: transactionIdsSchema.optional(),
        merchantIds: transactionIdsSchema.optional(),
        uncategorized: z
          .boolean()
          .optional()
          .describe("Include uncategorized rows alongside any categoryIds."),
        flow: financeTransactionFlowSchema.optional(),
        amountCurrency: financeTransactionQuerySchema.shape.amountCurrency.describe(
          "Restrict to a three-letter currency code such as USD. Omit to compare amounts across all source currencies without conversion.",
        ),
        minAmount: transactionAmountSchema
          .optional()
          .describe("Inclusive minimum magnitude in the source currency before splits."),
        maxAmount: transactionAmountSchema
          .optional()
          .describe("Inclusive maximum magnitude in the source currency before splits."),
        hasNotes: z.boolean().optional(),
        cursor: z.string().min(1).max(600).optional(),
        from: z.iso.date().optional(),
        limit: z.number().int().min(1).max(200).default(50),
        pending: z.boolean().optional(),
        review: z.enum(["all", "needs_review", "resolved"]).default("all"),
        sortBy: z.enum(["amount", "date", "merchant"]).default("date"),
        sortDirection: z.enum(["asc", "desc"]).default("desc"),
        search: z.string().trim().min(1).max(160).optional(),
        to: z.iso.date().optional(),
      },
      title: "List Finance transactions",
    },
    async (input) =>
      financeApiResult(async () =>
        envelope(await api.listFinanceTransactions(input), "Transactions loaded."),
      ),
  );

  server.registerTool(
    "add_finance_transaction",
    {
      annotations: { openWorldHint: false },
      description:
        "Add a manual ledger transaction. Leave category null only when genuinely uncertain so maintenance can reason about it.",
      inputSchema: createFinanceTransactionAgentInputSchema,
      title: "Add Finance transaction",
    },
    async (input) =>
      financeApiResult(async () =>
        envelope(
          await api.createFinanceTransaction({
            ...input,
            categoryConfidence: input.category ? 1 : null,
          }),
          "Transaction added.",
        ),
      ),
  );

  server.registerTool(
    "get_finance_transaction",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read one ledger transaction with its classification and reconciliation evidence before changing or explaining it. Copy editRevision to expectedEditRevision and updatedAt to expectedTransactionUpdatedAt for edits, including breakdowns and category reviews. Copy version into split_finance_transaction expectedVersion and updatedAt into category-review expectedTransactionUpdatedAt.",
      inputSchema: { transactionId: id },
      title: "Get Finance transaction",
    },
    async ({ transactionId }) => financeApiResult(() => api.getFinanceTransaction(transactionId)),
  );

  server.registerTool(
    "update_finance_transaction",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Correct a transaction category, note, or the date of a manually entered transaction with provenance. Copy both editRevision and updatedAt into expectedEditRevision and expectedTransactionUpdatedAt from get_finance_transaction. Requires finances:write, finances:execute and enabled bypass for agents. Every agent category change, including clearing with null, requires expectedTransactionUpdatedAt from get_finance_transaction. A date change also requires expectedTransactionUpdatedAt, is sent separately from an agent category change, and is rejected for a synced transaction. Non-null category decisions also require confidence and rationale. learnMerchant is an explicit reusable-rule decision. Use classify_finance_transactions for reasoned batch categorization.",
      inputSchema: updateFinanceTransactionInputSchema.safeExtend({
        idempotencyKey,
        transactionId: id,
      }),
      title: "Update Finance transaction",
    },
    async ({ transactionId, ...input }) =>
      financeApiResult(() => api.updateFinanceTransactionCanonical(transactionId, input)),
  );

  server.registerTool(
    "remove_finance_transaction",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Remove an erroneous manual ledger transaction with an audit record. Copy editRevision and updatedAt from the transaction the user reviewed into expectedEditRevision and expectedTransactionUpdatedAt. If it changed, get fresh confirmation before removing it. Provider evidence must be preserved.",
      inputSchema: removeFinanceTransactionInputSchema.extend({
        idempotencyKey,
        transactionId: id,
      }),
      title: "Remove Finance transaction",
    },
    async ({ transactionId, ...input }) =>
      financeApiResult(() => api.removeFinanceTransaction(transactionId, input)),
  );

  server.registerTool(
    "split_finance_transaction",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Split one posted transaction across multiple budget categories while preserving the original economic-event lineage. Part amounts must exactly equal the original amount. Include expectedEditRevision and expectedTransactionUpdatedAt from get_finance_transaction.",
      inputSchema: {
        expectedEditRevision: z.string().optional(),
        expectedTransactionUpdatedAt: z.string().optional(),
        expectedVersion: z.number().int().positive(),
        idempotencyKey,
        parts: z
          .array(
            z.object({
              amount: z.number().positive(),
              categoryId: id,
              meaning: z.string().min(1).max(500),
              notes: z.string().max(4000).nullable(),
            }),
          )
          .min(2)
          .max(100),
        transactionId: id,
      },
      title: "Split Finance transaction",
    },
    async (input) => financeApiResult(() => api.splitFinanceTransaction(input)),
  );

  server.registerTool(
    "classify_finance_transactions",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Apply reasoned categories to one or more transactions with confidence, meaning, rationale, and agent provenance. Include expectedEditRevision and expectedTransactionUpdatedAt for every entry. Low-confidence uncertainty belongs in the Inbox.",
      inputSchema: {
        classifications: z
          .array(
            z.object({
              categoryId: id,
              expectedEditRevision: z.string().optional(),
              expectedTransactionUpdatedAt: z.string().optional(),
              confidence: z.number().min(0).max(1),
              meaning: z.string().min(1).max(500),
              rationale: z.string().min(1).max(1000),
              transactionId: id,
            }),
          )
          .min(1)
          .max(100),
        idempotencyKey,
      },
      title: "Classify Finance transactions",
    },
    async (input) => financeApiResult(() => api.classifyFinanceTransactions(input)),
  );

  server.registerTool(
    "link_finance_transactions",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Link transactions that represent one transfer, refund, reimbursement, reversal, or duplicate economic event so totals are not double counted. Include expectedEdits for every transactionId, copying editRevision and updatedAt from get_finance_transaction as expectedEditRevision and expectedTransactionUpdatedAt. If any leg changes, review it again.",
      inputSchema: {
        expectedEdits: financeLinkEditsSchema,
        idempotencyKey,
        rationale: z.string().min(1).max(1000),
        relationship: z.enum(["transfer", "reimbursement", "refund", "reversal", "duplicate"]),
        transactionIds: z.array(id).min(2).max(100),
      },
      title: "Link Finance transactions",
    },
    async (input) => financeApiResult(() => api.linkFinanceTransactions(input)),
  );

  server.registerTool(
    "import_finance_transactions",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Import a PayPal, Venmo, or Zelle CSV into its matching account. Use previewOnly first to see unsupported, overlapping and duplicate rows. Send its revision as previewRevision to commit.",
      inputSchema: {
        accountId: id,
        csv: z.string().min(1).max(1_000_000),
        previewOnly: z.boolean().optional(),
        previewRevision: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
        idempotencyKey,
        provider: z.enum(["paypal", "venmo", "zelle"]),
      },
      title: "Import Finance transactions",
    },
    async ({ previewOnly, ...input }) =>
      previewOnly
        ? financeApiResult(async () =>
            envelope(await api.previewFinanceImport(input), "Import preview ready."),
          )
        : financeApiResult(() => api.importFinanceTransactions(input)),
  );

  server.registerTool(
    "list_finance_merchants",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "List canonical merchants and provider aliases before renaming or merging, most recently changed first. Returns at most limit and has no next page: when the headline says there may be more, raise limit (up to 200) before deciding a merchant does not exist.",
      inputSchema: { limit: z.number().int().min(1).max(200).default(50) },
      title: "List Finance merchants",
    },
    async ({ limit }) =>
      financeApiResult(async () => {
        const merchants = await api.listFinanceMerchants(limit);
        return envelope(
          merchants,
          merchants.length < limit
            ? "All merchants loaded."
            : `The ${limit} most recently changed merchants loaded. There may be more.`,
        );
      }),
  );
  server.registerTool(
    "update_finance_merchant",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description: "Set a clear merchant display name without altering historical amounts.",
      inputSchema: { displayName: z.string().min(1).max(240), idempotencyKey, merchantId: id },
      title: "Update Finance merchant",
    },
    async ({ merchantId, ...input }) =>
      financeApiResult(() => api.updateFinanceMerchantCanonical(merchantId, input)),
  );
  server.registerTool(
    "merge_finance_merchants",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Merge duplicate merchant identities after evidence shows they are the same real merchant. The source merchant is deleted, its aliases and transactions move to the target, and this cannot be undone.",
      inputSchema: {
        idempotencyKey,
        rationale: z.string().trim().min(1).max(2_000),
        sourceMerchantId: id,
        targetMerchantId: id,
      },
      title: "Merge Finance merchants",
    },
    async (input) => financeApiResult(() => api.mergeFinanceMerchantsCanonical(input)),
  );

  server.registerTool(
    "list_finance_rules",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "List deterministic merchant categorization rules. Supply preview with a proposed create, update or remove to inspect scope, conflicts and undo before confirming.",
      inputSchema: { preview: previewFinanceRuleInputSchema.optional() },
      title: "List Finance rules",
    },
    async ({ preview }) =>
      preview
        ? financeApiResult(async () =>
            envelope(await api.previewFinanceRule(preview), "Rule preview ready."),
          )
        : financeApiResult(() => api.listFinanceRules()),
  );
  server.registerTool(
    "manage_finance_rule",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Confirm an exact merchant categorization rule. Preview with list_finance_rules first, review the consequences, and pass its revision as rulePreviewRevision.",
      inputSchema: manageFinanceRuleInputSchema,
      title: "Manage Finance rule",
    },
    async (input) =>
      financeApiResult(() => api.manageFinanceRule(manageFinanceRuleInputSchema.parse(input))),
  );
  server.registerTool(
    "list_finance_recurring_items",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "List detected income and recurring obligations used for cash-flow planning and anomaly detection.",
      inputSchema: {},
      title: "List Finance recurring items",
    },
    async () => financeApiResult(() => api.listFinanceRecurringItems()),
  );
  server.registerTool(
    "manage_finance_recurring_item",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Pause, resume, cancel, or correct recurring income or an obligation using its reviewed revision from list_finance_recurring_items. Review changes before retrying.",
      inputSchema: manageFinanceRecurringItemAgentInputSchema,
      title: "Manage Finance recurring item",
    },
    async (input) =>
      financeApiResult(() =>
        api.manageFinanceRecurringItem(manageFinanceRecurringItemAgentInputSchema.parse(input)),
      ),
  );
}
