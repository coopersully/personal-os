import type {
  AddFinanceSetupBillInput,
  AddFinanceSetupBillResult,
  AnswerFinanceMailAccountInput,
  AnswerFinanceReviewInput,
  ApplyFinanceAccountRepairInput,
  ApplyFinanceCategorizationsInput,
  ApproveFinanceBudgetInput,
  AttentionItem,
  ClassifyFinanceTransactionsInput,
  ConfirmFinanceBalanceBasisInput,
  ConfirmFinanceBudgetBaselineQualificationInput,
  ConfirmFinanceRecurringScheduleInput,
  ConfirmFinanceSetupDraftInput,
  ConfirmFinanceSetupDraftResult,
  CreateFinanceAccountInput,
  CreateFinanceBudgetBucketInput,
  CreateFinanceBudgetInput,
  CreateFinanceBudgetPolicyInput,
  CreateFinanceBudgetRevisionProposalInput,
  CreateFinanceBudgetVersionInput,
  CreateFinanceCategoryInput,
  CreateFinanceContextualQuestionInput,
  CreateFinanceTransactionInput,
  DesignateFinanceBudgetBaselineInput,
  DisconnectFinanceAccountInput,
  ExchangePlaidTokenInput,
  FinanceAccount,
  FinanceAccountConnection,
  FinanceAccountDuplicatePreview,
  FinanceAccountList,
  FinanceAccountQuery,
  FinanceAccountRepair,
  FinanceActionOutcome,
  FinanceActionReview,
  FinanceAgentSteps,
  FinanceAlert,
  FinanceAnswer,
  FinanceBalanceBasis,
  FinanceBalanceBasisSourceSnapshots,
  FinanceBalanceBasisSourcesQuery,
  FinanceBudget,
  FinanceBudgetBaselineQualificationRead,
  FinanceBudgetBaselineReview,
  FinanceBudgetBucketList,
  FinanceBudgetPace,
  FinanceBudgetPacePeriod,
  FinanceBudgetPeriodBaselineRecord,
  FinanceBudgetPlan,
  FinanceBudgetPolicyEvaluation,
  FinanceBudgetPolicyLifecycleInput,
  FinanceBudgetPolicyListInput,
  FinanceBudgetPolicyPreviewRecord,
  FinanceBudgetPolicyRecord,
  FinanceBudgetReadResult,
  FinanceBudgetRevisionProposalRecord,
  FinanceBudgetRolloverResponse,
  FinanceBudgetStatus,
  FinanceBudgetVersion,
  FinanceCashflowProjectionQuery,
  FinanceCashflowProjectionView,
  FinanceCashflowSourceSnapshots,
  FinanceCategorizationApplyResult,
  FinanceCategorizationProposal,
  FinanceCategorizationProposalPage,
  FinanceCategory,
  FinanceConfiguration,
  FinanceConnectionHealth,
  FinanceContextualQuestionResult,
  FinanceCreationIntent,
  FinanceCsvImportInput,
  FinanceDomainOutcome,
  FinanceExport,
  FinanceForecast,
  FinanceGlance,
  FinanceGlanceNeedsYou,
  FinanceGoal,
  FinanceGuidedSetupContext,
  FinanceInboxCase,
  FinanceIncomeStream,
  FinanceLedgerChallenge,
  FinanceLedgerChallengePage,
  FinanceLedgerHealth,
  FinanceLeftoverAccounts,
  FinanceMailAccountFind,
  FinanceMailAccounts,
  FinanceMaintenanceHistoryQuery,
  FinanceMaintenanceInput,
  FinanceMaintenancePayload,
  FinanceMerchant,
  FinanceMissingSourceFacts,
  FinanceOccurrenceMatchEvent,
  FinanceOnboardingCompleteInput,
  FinanceOnboardingSaveInput,
  FinanceOnboardingSnapshot,
  FinanceOverview,
  FinancePeriodReview,
  FinancePlaybookResponse,
  FinancePositionEvidence,
  FinancePositionLeftToSpend,
  FinancePositionRead,
  FinancePositionReadScope,
  FinanceProfile,
  FinanceProfileVersion,
  FinanceQuestion,
  FinanceReceiptReview,
  FinanceReceiptReviewInput,
  FinanceRecurringObligation,
  FinanceRecurringOccurrencesQuery,
  FinanceRecurringOccurrencesView,
  FinanceRecurringSchedule,
  FinanceReimbursement,
  FinanceReimbursementQuestionAnswer,
  FinanceReviewAnswerUndo,
  FinanceReviewCase,
  FinanceReviewDecisionInput,
  FinanceReviewHistoryItem,
  FinanceReviewHistoryPage,
  FinanceReviewHistoryQuery,
  FinanceReviewManifestPage,
  FinanceRule,
  FinanceRulePreview,
  FinanceScenarioInput,
  FinanceScenarioResult,
  FinanceSetupDraft,
  FinanceSetupInput,
  FinanceSetupPayload,
  FinanceSnapshot,
  FinanceSpendingDashboard,
  FinanceSpendingQuery,
  FinanceSpendingReferenceFilter,
  FinanceSpendingReferencePage,
  FinanceStaleBalances,
  FinanceStatementAction,
  FinanceStatementResult,
  FinanceStatus,
  FinanceToolResult,
  FinanceTransaction,
  FinanceTransactionQuery,
  FinanceTransactionRelationship,
  FinanceUpkeepExplanation,
  FinanceWealthSummary,
  LinkFinanceTransactionsInput,
  MaintenanceScope,
  ManageFinanceGoalInput,
  ManageFinanceOccurrenceMatchInput,
  ManageFinanceRecurringItemInput,
  ManageFinanceRuleInput,
  MergeFinanceMerchantsInput,
  PrepareFinanceBudgetBaselineQualificationInput,
  PreviewFinanceBudgetPolicyInput,
  PreviewFinanceRuleInput,
  ReconcileFinanceReimbursementInput,
  RemoveFinanceTransactionInput,
  RequestFinanceAccountRepairInput,
  ResolveFinanceAccountDuplicateInput,
  ResolveFinanceAlertInput,
  ReviseFinanceBudgetInput,
  ReviseFinanceBudgetPolicyInput,
  SaveFinanceBudgetPolicyPreviewInput,
  SetFinanceBudgetPlanInput,
  SetFinanceTransactionBreakdownInput,
  SplitFinanceTransactionInput,
  StartFinanceAccountConnectionInput,
  SubmitFinanceLedgerChallengeInput,
  UndoFinanceReviewAnswerInput,
  UpdateFinanceAccountInput,
  UpdateFinanceAgentStepsInput,
  UpdateFinanceBudgetBucketInput,
  UpdateFinanceIncomeStreamInput,
  UpdateFinanceMerchantInput,
  UpdateFinanceProfileInput,
  UpdateFinanceRecurringObligationInput,
  UpdateFinanceTransactionInput,
  UpdateFinancialProfileInput,
  UpsertFinanceAttentionItemInput,
} from "@personal-os/domain";
import {
  addFinanceSetupBillInputSchema,
  addFinanceSetupBillResultSchema,
  answerFinanceMailAccountInputSchema,
  answerFinanceMailAccountResultSchema,
  confirmFinanceSetupDraftInputSchema,
  confirmFinanceSetupDraftResultSchema,
  type FinancePlaidLink,
  type FinanceProviderSourceAdmissionInput,
  type FinanceProviderTransactionEvidenceInput,
  type FinanceSetupBudgetIntent,
  type FinanceSyncRequestResult,
  financeBudgetBaselineQualificationReadSchema,
  financeBudgetBaselineReviewSchema,
  financeCreationReceiptSchema,
  financeGlanceNeedsYouSchema,
  financeGlanceResponseSchema,
  financeLedgerChallengePageSchema,
  financeLedgerChallengeSchema,
  financeMailAccountsSchema,
  financeOnboardingSnapshotSchema,
  financePeriodReviewSchema,
  financePlaidLinkSchema,
  financeProviderSourceAdmissionInputSchema,
  financeProviderSourceAdmissionResultSchema,
  financeProviderTransactionEvidenceInputSchema,
  financeProviderTransactionEvidenceSchema,
  financeSetupBudgetIntentSchema,
  financeSetupBudgetRecoverySchema,
  financeSetupDraftResponseSchema,
  financeSpendingDashboardSchema,
  financeSpendingReferencePageSchema,
  financeStatusSchema,
  financeSyncRequestResultSchema,
} from "@personal-os/domain";

export type FinanceRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

type FinanceActionResponse<T> = FinanceActionOutcome<T>;

/** Preserve a human result while honestly forwarding an agent action disposition. */
function actionResult<T, Key extends string>(
  response: FinanceActionResponse<T> | Record<Key, T>,
  legacyKey: Key,
): FinanceActionOutcome<T> | T {
  return "status" in response ? response : response[legacyKey];
}

type FinanceReviewQuery = {
  /** Only what a person is asked; matching their own transfers is done for them. */
  forPerson?: boolean;
  limit?: number;
  offset?: number;
  reviewId?: string | undefined;
  transactionId?: string | undefined;
};

function reviewQuery({
  forPerson,
  limit = 50,
  offset,
  reviewId,
  transactionId,
}: FinanceReviewQuery) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (offset !== undefined) query.set("offset", String(offset));
  if (forPerson) query.set("forPerson", "true");
  if (reviewId !== undefined) query.set("id", reviewId);
  if (transactionId !== undefined) query.set("transactionId", transactionId);
  return query.toString();
}

/** Typed Finance operations sharing the authenticated client transport. */
export function createFinanceApi(request: FinanceRequest) {
  function createFinanceBudget(
    input: CreateFinanceBudgetInput,
  ): Promise<FinanceActionOutcome<FinanceBudget> | FinanceBudget>;
  function createFinanceBudget(
    input: CreateFinanceBudgetVersionInput,
  ): Promise<FinanceToolResult<FinanceBudgetVersion>>;
  async function createFinanceBudget(
    input: CreateFinanceBudgetInput | CreateFinanceBudgetVersionInput,
  ): Promise<
    FinanceActionOutcome<FinanceBudget> | FinanceBudget | FinanceToolResult<FinanceBudgetVersion>
  > {
    if ("resources" in input) {
      return request<FinanceToolResult<FinanceBudgetVersion>>("/v1/finances/budget-plans", {
        body: JSON.stringify(input),
        method: "POST",
      });
    }
    const response = await request<
      FinanceActionResponse<FinanceBudget> | { budget: FinanceBudget }
    >("/v1/finances/budgets", {
      body: JSON.stringify(input),
      method: "POST",
    });
    return actionResult(response, "budget");
  }

  function cashflowQuery(query: FinanceRecurringOccurrencesQuery) {
    const params = new URLSearchParams({ from: query.from, to: query.to });
    if (query.accountIds !== undefined) params.set("accountIds", query.accountIds.join(","));
    return params;
  }
  return {
    async admitFinanceProviderSourceFacts(input: FinanceProviderSourceAdmissionInput) {
      const response = await request<{ status: string; result: unknown }>(
        "/v1/finances/provider-transaction-evidence/admit",
        {
          method: "POST",
          body: JSON.stringify(financeProviderSourceAdmissionInputSchema.parse(input)),
        },
      );
      if (response.status !== "applied") throw new Error("Source admission did not complete.");
      return financeProviderSourceAdmissionResultSchema.parse(response.result);
    },
    async readFinanceProviderTransactionEvidence(input: FinanceProviderTransactionEvidenceInput) {
      return financeProviderTransactionEvidenceSchema.parse(
        await request("/v1/finances/provider-transaction-evidence", {
          method: "POST",
          body: JSON.stringify(financeProviderTransactionEvidenceInputSchema.parse(input)),
        }),
      );
    },
    async getFinanceOnboarding(): Promise<FinanceOnboardingSnapshot> {
      return financeOnboardingSnapshotSchema.parse(await request("/v1/finances/onboarding"));
    },
    async saveFinanceOnboardingAnswers(
      input: FinanceOnboardingSaveInput,
    ): Promise<FinanceOnboardingSnapshot> {
      return financeOnboardingSnapshotSchema.parse(
        await request("/v1/finances/onboarding/answers", {
          method: "POST",
          body: JSON.stringify(input),
        }),
      );
    },
    async completeFinanceOnboarding(
      input: FinanceOnboardingCompleteInput,
    ): Promise<FinanceOnboardingSnapshot> {
      return financeOnboardingSnapshotSchema.parse(
        await request("/v1/finances/onboarding/complete", {
          method: "POST",
          body: JSON.stringify(input),
        }),
      );
    },
    /** The "Am I okay?" glance for widgets and Siri; never cached by the API. */
    async getFinanceGlance(): Promise<FinanceGlance> {
      return financeGlanceResponseSchema.parse(await request("/v1/finances/glance")).glance;
    },
    /** The next Finance question a yes or no settles, for the "Needs you" widget. */
    async getFinanceNeedsYou(): Promise<FinanceGlanceNeedsYou> {
      return financeGlanceNeedsYouSchema.parse(await request("/v1/finances/glance/needs-you"));
    },
    async getFinanceSetupDraft(): Promise<FinanceSetupDraft> {
      return financeSetupDraftResponseSchema.parse(await request("/v1/finances/setup/draft")).draft;
    },
    async confirmFinanceSetupDraft(
      input: ConfirmFinanceSetupDraftInput,
    ): Promise<ConfirmFinanceSetupDraftResult> {
      return confirmFinanceSetupDraftResultSchema.parse(
        await request("/v1/finances/setup/draft/confirm", {
          method: "POST",
          body: JSON.stringify(confirmFinanceSetupDraftInputSchema.parse(input)),
        }),
      );
    },
    async getFinanceMailAccounts(): Promise<FinanceMailAccounts> {
      return financeMailAccountsSchema.parse(await request("/v1/finances/setup/mail-accounts"));
    },
    async scanFinanceMailAccounts(): Promise<FinanceMailAccounts> {
      return financeMailAccountsSchema.parse(
        await request("/v1/finances/setup/mail-accounts/scan", { method: "POST", body: "{}" }),
      );
    },
    async answerFinanceMailAccount(
      id: string,
      input: AnswerFinanceMailAccountInput,
    ): Promise<{ find: FinanceMailAccountFind }> {
      return answerFinanceMailAccountResultSchema.parse(
        await request(`/v1/finances/setup/mail-accounts/${encodeURIComponent(id)}/answer`, {
          method: "POST",
          body: JSON.stringify(answerFinanceMailAccountInputSchema.parse(input)),
        }),
      );
    },
    async addFinanceSetupBill(input: AddFinanceSetupBillInput): Promise<AddFinanceSetupBillResult> {
      return addFinanceSetupBillResultSchema.parse(
        await request("/v1/finances/setup/draft/bills", {
          method: "POST",
          body: JSON.stringify(addFinanceSetupBillInputSchema.parse(input)),
        }),
      );
    },
    async listFinanceRecurringSchedules(): Promise<FinanceRecurringSchedule[]> {
      return request("/v1/finances/recurring-schedules");
    },
    async confirmFinanceRecurringSchedule(
      input: ConfirmFinanceRecurringScheduleInput,
    ): Promise<FinanceToolResult<FinanceRecurringSchedule>> {
      return request("/v1/finances/recurring-schedules", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async listFinanceRecurringOccurrences(
      query: FinanceRecurringOccurrencesQuery,
    ): Promise<FinanceRecurringOccurrencesView> {
      return request(`/v1/finances/recurring-occurrences?${cashflowQuery(query)}`);
    },
    async manageFinanceOccurrenceMatch(
      input: ManageFinanceOccurrenceMatchInput,
    ): Promise<FinanceToolResult<FinanceOccurrenceMatchEvent>> {
      return request("/v1/finances/recurring-occurrence-matches", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async listFinanceBalanceBases(accountIds?: string[]): Promise<FinanceBalanceBasis[]> {
      const params = new URLSearchParams();
      if (accountIds !== undefined) params.set("accountIds", accountIds.join(","));
      return request(`/v1/finances/balance-bases?${params}`);
    },
    async confirmFinanceBalanceBasis(
      input: ConfirmFinanceBalanceBasisInput,
    ): Promise<FinanceToolResult<FinanceBalanceBasis>> {
      return request("/v1/finances/balance-bases", { method: "POST", body: JSON.stringify(input) });
    },
    async listFinanceBalanceBasisSources(
      query: FinanceBalanceBasisSourcesQuery = {},
    ): Promise<FinanceBalanceBasisSourceSnapshots> {
      const params = new URLSearchParams();
      if (query.accountIds !== undefined) params.set("accountIds", query.accountIds.join(","));
      return request(`/v1/finances/balance-basis-sources?${params}`);
    },
    async listFinanceCashflowSources(
      query: FinanceRecurringOccurrencesQuery,
    ): Promise<FinanceCashflowSourceSnapshots> {
      return request(`/v1/finances/cashflow-sources?${cashflowQuery(query)}`);
    },
    async getFinanceCashflowProjection(
      query: FinanceCashflowProjectionQuery,
    ): Promise<FinanceCashflowProjectionView> {
      const params = cashflowQuery(query);
      if (query.selectedIncomeStreamId !== null)
        params.set("selectedIncomeStreamId", query.selectedIncomeStreamId);
      return request(`/v1/finances/cashflow-projection?${params}`);
    },

    async getFinanceBudgetBaselineQualification(
      month: string,
    ): Promise<FinanceBudgetBaselineQualificationRead> {
      return financeBudgetBaselineQualificationReadSchema.parse(
        await request(
          `/v1/finances/budget-baselines/qualification?${new URLSearchParams({ month })}`,
        ),
      );
    },
    async prepareFinanceBudgetBaselineQualification(
      input: PrepareFinanceBudgetBaselineQualificationInput,
    ): Promise<FinanceBudgetBaselineReview> {
      return financeBudgetBaselineReviewSchema.parse(
        await request("/v1/finances/budget-baselines/qualification/prepare", {
          method: "POST",
          body: JSON.stringify(input),
        }),
      );
    },
    async confirmFinanceBudgetBaselineQualification(
      input: ConfirmFinanceBudgetBaselineQualificationInput,
    ): Promise<FinanceBudgetBaselineQualificationRead> {
      return financeBudgetBaselineQualificationReadSchema.parse(
        await request("/v1/finances/budget-baselines/qualification/confirm", {
          method: "POST",
          body: JSON.stringify(input),
        }),
      );
    },
    async listFinanceSpendingTransactions(
      filter: FinanceSpendingReferenceFilter,
      cursor?: string,
      limit = 50,
    ): Promise<FinanceSpendingReferencePage> {
      return financeSpendingReferencePageSchema.parse(
        await request("/v1/finances/spending/transactions", {
          method: "POST",
          body: JSON.stringify({ filter, ...(cursor ? { cursor } : {}), limit }),
        }),
      );
    },
    async manageFinanceStatementCoverage(
      input: FinanceStatementAction,
    ): Promise<FinanceStatementResult> {
      return request("/v1/finances/spending/statements", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getFinanceSpending(query: FinanceSpendingQuery): Promise<FinanceSpendingDashboard> {
      const search = new URLSearchParams({
        from: query.scope.from,
        through: query.scope.through,
        timezone: query.scope.timezone,
        basis: query.scope.basis,
        includePending: String(query.scope.includePending),
        subtractRefunds: String(query.scope.subtractRefunds),
        grouping: query.grouping,
        includeUncategorized: String(query.includeUncategorized),
      });
      for (const key of ["accountIds", "categoryIds"] as const) {
        const values = query.scope[key];
        search.set(
          `${key}Selection`,
          values === null ? "all" : values.length ? "selected" : "none",
        );
        for (const id of values ?? []) search.append(key, id ?? "uncategorized");
      }
      const response = await request<{ spending: FinanceSpendingDashboard }>(
        `/v1/finances/spending?${search}`,
      );
      return financeSpendingDashboardSchema.parse(response.spending);
    },
    async getFinancePosition(scope: FinancePositionReadScope): Promise<FinancePositionRead> {
      const search = new URLSearchParams({ from: scope.from, through: scope.through });
      if (scope.accountIds !== undefined) search.set("accountIds", scope.accountIds.join(","));
      const response = await request<{
        position: FinancePositionEvidence;
        leftToSpend: FinancePositionLeftToSpend;
      }>(`/v1/finances/position?${search}`);
      return { ...response.position, leftToSpend: response.leftToSpend };
    },
    createFinanceContextualQuestion(
      transactionId: string,
      input: CreateFinanceContextualQuestionInput,
    ): Promise<FinanceContextualQuestionResult> {
      return request(
        `/v1/finances/transactions/${encodeURIComponent(transactionId)}/contextual-question`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    getFinanceAgentSteps(): Promise<FinanceAgentSteps> {
      return request("/v1/finances/agent-steps");
    },
    /** Human-only: agents read the steps but can never change them. */
    updateFinanceAgentSteps(input: UpdateFinanceAgentStepsInput): Promise<FinanceAgentSteps> {
      return request("/v1/finances/agent-steps", { method: "PUT", body: JSON.stringify(input) });
    },
    getFinanceContextualQuestion(id: string): Promise<FinanceContextualQuestionResult> {
      return request(`/v1/finances/contextual-questions/${encodeURIComponent(id)}`);
    },
    answerFinanceContextualQuestion(input: FinanceAnswer): Promise<FinanceDomainOutcome> {
      return request("/v1/finances/contextual-questions/answer", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async listFinanceBudgetPolicies(
      query: FinanceBudgetPolicyListInput = { limit: 50 },
    ): Promise<FinanceBudgetPolicyRecord[]> {
      const search = new URLSearchParams({ limit: String(query.limit) });
      if (query.beforeId) search.set("beforeId", query.beforeId);
      const response = await request<{ policies: FinanceBudgetPolicyRecord[] }>(
        `/v1/finances/budget-policies?${search}`,
      );
      return response.policies;
    },
    async getFinanceBudgetPolicy(id: string): Promise<FinanceBudgetPolicyRecord> {
      const response = await request<{ policy: FinanceBudgetPolicyRecord }>(
        `/v1/finances/budget-policies/${encodeURIComponent(id)}`,
      );
      return response.policy;
    },
    async createFinanceBudgetPolicy(
      input: CreateFinanceBudgetPolicyInput,
    ): Promise<FinanceBudgetPolicyRecord> {
      const response = await request<{ policy: FinanceBudgetPolicyRecord }>(
        "/v1/finances/budget-policies",
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.policy;
    },
    async reviseFinanceBudgetPolicy(
      id: string,
      input: ReviseFinanceBudgetPolicyInput,
    ): Promise<FinanceBudgetPolicyRecord> {
      const response = await request<{ policy: FinanceBudgetPolicyRecord }>(
        `/v1/finances/budget-policies/${encodeURIComponent(id)}/revisions`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.policy;
    },
    async disableFinanceBudgetPolicy(
      id: string,
      input: FinanceBudgetPolicyLifecycleInput,
    ): Promise<FinanceBudgetPolicyRecord> {
      const response = await request<{ policy: FinanceBudgetPolicyRecord }>(
        `/v1/finances/budget-policies/${encodeURIComponent(id)}/disable`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.policy;
    },
    async designateFinanceBudgetBaseline(
      input: DesignateFinanceBudgetBaselineInput,
    ): Promise<FinanceBudgetPeriodBaselineRecord> {
      const response = await request<{ baseline: FinanceBudgetPeriodBaselineRecord }>(
        "/v1/finances/budget-policies/baselines",
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.baseline;
    },
    async previewFinanceBudgetPolicy(
      input: PreviewFinanceBudgetPolicyInput,
    ): Promise<FinanceBudgetPolicyEvaluation> {
      const response = await request<{ evaluation: FinanceBudgetPolicyEvaluation }>(
        "/v1/finances/budget-policies/preview",
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.evaluation;
    },
    async createFinanceBudgetRevisionProposal(
      input: CreateFinanceBudgetRevisionProposalInput,
    ): Promise<FinanceBudgetRevisionProposalRecord> {
      const response = await request<{ proposal: FinanceBudgetRevisionProposalRecord }>(
        "/v1/finances/budget-policies/proposals",
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.proposal;
    },
    async getFinanceBudgetRevisionProposal(
      id: string,
    ): Promise<FinanceBudgetRevisionProposalRecord> {
      const response = await request<{ proposal: FinanceBudgetRevisionProposalRecord }>(
        `/v1/finances/budget-policies/proposals/${encodeURIComponent(id)}`,
      );
      return response.proposal;
    },
    async withdrawFinanceBudgetRevisionProposal(
      id: string,
      input: FinanceBudgetPolicyLifecycleInput,
    ): Promise<FinanceBudgetRevisionProposalRecord> {
      const response = await request<{ proposal: FinanceBudgetRevisionProposalRecord }>(
        `/v1/finances/budget-policies/proposals/${encodeURIComponent(id)}/withdraw`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.proposal;
    },
    async saveFinanceBudgetPolicyPreview(
      proposalId: string,
      input: SaveFinanceBudgetPolicyPreviewInput,
    ): Promise<FinanceBudgetPolicyPreviewRecord> {
      const response = await request<{ preview: FinanceBudgetPolicyPreviewRecord }>(
        `/v1/finances/budget-policies/proposals/${encodeURIComponent(proposalId)}/previews`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.preview;
    },
    async getFinanceBudgetPolicyPreview(
      proposalId: string,
      id: string,
    ): Promise<FinanceBudgetPolicyPreviewRecord> {
      const response = await request<{ preview: FinanceBudgetPolicyPreviewRecord }>(
        `/v1/finances/budget-policies/proposals/${encodeURIComponent(proposalId)}/previews/${encodeURIComponent(id)}`,
      );
      return response.preview;
    },
    async reviewFinanceReceipt(
      id: string,
      input: FinanceReceiptReviewInput,
    ): Promise<FinanceReceiptReview> {
      const response = await request<{ review: FinanceReceiptReview }>(
        `/v1/finances/transactions/${encodeURIComponent(id)}/receipt-review`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.review;
    },
    createFinanceBudget,
    async getFinanceConfiguration(): Promise<FinanceConfiguration> {
      return request("/v1/finances/configuration");
    },
    async setupFinances(input: FinanceSetupInput): Promise<FinanceToolResult<FinanceSetupPayload>> {
      return request("/v1/finances/setup", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async applyFinanceCategorizations(
      input: ApplyFinanceCategorizationsInput,
    ): Promise<
      FinanceActionOutcome<FinanceCategorizationApplyResult[]> | FinanceCategorizationApplyResult[]
    > {
      const response = await request<
        | FinanceActionResponse<FinanceCategorizationApplyResult[]>
        | {
            results: FinanceCategorizationApplyResult[];
          }
      >("/v1/finances/categorizations/apply", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return actionResult(response, "results");
    },
    async recoverFinanceCreation(input: FinanceCreationIntent) {
      return financeCreationReceiptSchema.parse(
        await request("/v1/finances/creations/recover", {
          body: JSON.stringify(input),
          method: "POST",
        }),
      );
    },
    async createFinanceAccount(input: CreateFinanceAccountInput): Promise<FinanceAccount> {
      const response = await request<{ account: FinanceAccount }>("/v1/finances/accounts", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.account;
    },
    async listFinanceAccounts(
      query: Partial<FinanceAccountQuery> = {},
    ): Promise<FinanceAccountList> {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) search.set(key, String(value));
      }
      return request(`/v1/finances/accounts${search.size ? `?${search}` : ""}`);
    },
    async approveFinanceBudget(
      input: ApproveFinanceBudgetInput,
    ): Promise<FinanceToolResult<FinanceBudgetVersion>> {
      return request(
        `/v1/finances/budget-versions/${encodeURIComponent(input.budgetVersionId)}/approve`,
        {
          body: JSON.stringify(input),
          method: "POST",
        },
      );
    },
    async createFinanceTransaction(
      input: CreateFinanceTransactionInput,
    ): Promise<FinanceActionOutcome<FinanceTransaction> | FinanceTransaction> {
      const response = await request<
        FinanceActionResponse<FinanceTransaction> | { transaction: FinanceTransaction }
      >("/v1/finances/transactions", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return actionResult(response, "transaction");
    },
    async deleteFinanceAccount(id: string): Promise<void> {
      await request<void>(`/v1/finances/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async exchangePlaidToken(input: ExchangePlaidTokenInput): Promise<FinanceAccount[]> {
      const response = await request<{ accounts: FinanceAccount[] }>(
        "/v1/finances/plaid/exchange",
        {
          body: JSON.stringify(input),
          method: "POST",
        },
      );
      return response.accounts;
    },
    async getFinanceOverview(): Promise<FinanceOverview> {
      const response = await request<{ overview: FinanceOverview }>("/v1/finances");
      return response.overview;
    },
    async getFinanceGuidedSetup(): Promise<FinanceGuidedSetupContext> {
      const response = await request<{ setup: FinanceGuidedSetupContext }>(
        "/v1/finances/guided-setup",
      );
      return response.setup;
    },
    async getFinanceStatus(scope?: MaintenanceScope): Promise<FinanceStatus> {
      const response = await request<{ status: unknown }>(
        `/v1/finances/status${financeMaintenanceScopeQuery(scope)}`,
      );
      return financeStatusSchema.parse(response.status);
    },
    async getFinanceSnapshot(): Promise<FinanceToolResult<FinanceSnapshot>> {
      return request("/v1/finances/snapshot");
    },
    async compareFinanceScenarios(input: FinanceScenarioInput): Promise<FinanceScenarioResult> {
      const response = await request<{ scenario: FinanceScenarioResult }>(
        "/v1/finances/scenarios/compare",
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.scenario;
    },
    async setFinanceBudgetPlan(
      input: SetFinanceBudgetPlanInput,
    ): Promise<FinanceActionOutcome<FinanceBudgetPlan> | FinanceBudgetPlan> {
      const response = await request<
        FinanceActionResponse<FinanceBudgetPlan> | { plan: FinanceBudgetPlan }
      >("/v1/finances/budget-plan", {
        body: JSON.stringify(input),
        method: "PUT",
      });
      return actionResult(response, "plan");
    },
    async setFinanceTransactionBreakdown(
      id: string,
      input: SetFinanceTransactionBreakdownInput,
    ): Promise<FinanceActionOutcome<FinanceTransaction> | FinanceTransaction> {
      const response = await request<
        FinanceActionResponse<FinanceTransaction> | { transaction: FinanceTransaction }
      >(`/v1/finances/transactions/${encodeURIComponent(id)}/breakdown`, {
        body: JSON.stringify(input),
        method: "PUT",
      });
      return actionResult(response, "transaction");
    },
    async listFinanceReimbursements(): Promise<{
      reimbursements: FinanceReimbursement[];
      unmatchedCredits: Array<{ amount: number; date: string; transactionId: string }>;
    }> {
      const response = await request<{
        reimbursements: {
          reimbursements: FinanceReimbursement[];
          unmatchedCredits: Array<{ amount: number; date: string; transactionId: string }>;
        };
      }>("/v1/finances/reimbursements");
      return response.reimbursements;
    },
    async reconcileFinanceReimbursement(
      input: ReconcileFinanceReimbursementInput,
    ): Promise<FinanceActionOutcome<FinanceReimbursement> | FinanceReimbursement> {
      const response = await request<
        FinanceActionResponse<FinanceReimbursement> | { reimbursement: FinanceReimbursement }
      >("/v1/finances/reimbursements/reconcile", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return actionResult(response, "reimbursement");
    },
    async getFinanceLedgerChallenge(
      id: string,
      cursor?: string,
    ): Promise<FinanceLedgerChallengePage> {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const response = await request<{ page: unknown }>(
        `/v1/finances/maintenance/challenges/${encodeURIComponent(id)}${query}`,
      );
      return financeLedgerChallengePageSchema.parse(response.page);
    },
    async submitFinanceLedgerChallenge(
      input: SubmitFinanceLedgerChallengeInput,
    ): Promise<FinanceLedgerChallenge> {
      const response = await request<{ challenge: unknown }>(
        `/v1/finances/maintenance/challenges/${encodeURIComponent(input.challengeId)}/submit`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return financeLedgerChallengeSchema.parse(response.challenge);
    },
    async getFinancePeriodReview(id: string): Promise<FinancePeriodReview> {
      const response = await request<{ review: unknown }>(
        `/v1/finances/period-reviews/${encodeURIComponent(id)}`,
      );
      return financePeriodReviewSchema.parse(response.review);
    },
    async getFinancePeriodReviewPresentation(
      id: string,
    ): Promise<FinanceToolResult<FinancePeriodReview>> {
      return request(`/v1/finances/period-reviews/${encodeURIComponent(id)}/presentation`);
    },
    async getFinanceOverviewForMonth(month: string): Promise<FinanceOverview> {
      const response = await request<{ overview: FinanceOverview }>(
        `/v1/finances?month=${encodeURIComponent(month)}`,
      );
      return response.overview;
    },
    async getFinanceOverviewForAccounts(
      month: string,
      accountIds: string[],
    ): Promise<FinanceOverview> {
      const params = new URLSearchParams({ accountIds: accountIds.join(","), month });
      const response = await request<{ overview: FinanceOverview }>(`/v1/finances?${params}`);
      return response.overview;
    },
    async getFinanceBudgetPace(period: FinanceBudgetPacePeriod): Promise<FinanceBudgetPace> {
      const response = await request<{ pace: FinanceBudgetPace }>(
        `/v1/finances/budgets/pace?period=${encodeURIComponent(period)}`,
      );
      return response.pace;
    },
    /** A closed month by the person's rollover settings; omit month for last month. */
    async getFinanceBudgetRollover(month?: string): Promise<FinanceBudgetRolloverResponse> {
      return request(
        `/v1/finances/budget/rollover${month ? `?month=${encodeURIComponent(month)}` : ""}`,
      );
    },
    async getFinanceWealthSummary(): Promise<FinanceWealthSummary> {
      const response = await request<{ wealth: FinanceWealthSummary }>("/v1/finances/wealth");
      return response.wealth;
    },
    async getFinancePlaybook(): Promise<FinancePlaybookResponse> {
      return request("/v1/finances/playbook");
    },
    async getFinanceProfile(): Promise<FinanceProfile | null> {
      const response = await request<{ profile: FinanceProfile | null }>("/v1/finances/profile");
      return response.profile;
    },
    async getFinancialProfile(): Promise<FinanceToolResult<FinanceProfileVersion | null>> {
      return request("/v1/finances/profile/current");
    },
    async updateFinancialProfile(
      input: UpdateFinancialProfileInput,
    ): Promise<FinanceToolResult<FinanceProfileVersion>> {
      return request("/v1/finances/profile", {
        body: JSON.stringify(input),
        method: "PATCH",
      });
    },
    async recoverFinanceSetupBudget(intent: FinanceSetupBudgetIntent) {
      return financeSetupBudgetRecoverySchema.parse(
        await request("/v1/finances/setup/budget/recover", {
          method: "POST",
          body: JSON.stringify(financeSetupBudgetIntentSchema.parse(intent)),
        }),
      );
    },
    async getFinanceBudget(planId?: string): Promise<FinanceBudgetReadResult> {
      return request(
        `/v1/finances/budget-plans${planId ? `?planId=${encodeURIComponent(planId)}` : ""}`,
      );
    },
    async reviseFinanceBudget(
      input: ReviseFinanceBudgetInput,
    ): Promise<FinanceToolResult<FinanceBudgetVersion>> {
      return request(`/v1/finances/budget-plans/${encodeURIComponent(input.planId)}/revisions`, {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async getCanonicalFinanceBudgetStatus(): Promise<
      FinanceToolResult<FinanceBudgetVersion | null>
    > {
      return request("/v1/finances/budget-status");
    },
    async listFinanceGoals(): Promise<FinanceToolResult<FinanceGoal[]>> {
      return request("/v1/finances/goals");
    },
    async manageFinanceGoal(
      input: ManageFinanceGoalInput,
    ): Promise<FinanceToolResult<FinanceGoal>> {
      return request("/v1/finances/goals", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async updateFinanceProfile(
      input: UpdateFinanceProfileInput,
    ): Promise<FinanceActionOutcome<FinanceProfile> | FinanceProfile> {
      const response = await request<
        FinanceActionResponse<FinanceProfile> | { profile: FinanceProfile }
      >("/v1/finances/profile", {
        body: JSON.stringify(input),
        method: "PUT",
      });
      return actionResult(response, "profile");
    },
    async listFinanceIncomeStreams(): Promise<FinanceIncomeStream[]> {
      const response = await request<{ incomeStreams: FinanceIncomeStream[] }>(
        "/v1/finances/income-streams",
      );
      return response.incomeStreams;
    },
    async updateFinanceIncomeStream(
      id: string,
      input: UpdateFinanceIncomeStreamInput,
    ): Promise<FinanceActionOutcome<FinanceIncomeStream> | FinanceIncomeStream> {
      const response = await request<
        FinanceActionResponse<FinanceIncomeStream> | { incomeStream: FinanceIncomeStream }
      >(`/v1/finances/income-streams/${encodeURIComponent(id)}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return actionResult(response, "incomeStream");
    },
    async listFinanceRecurringObligations(): Promise<FinanceRecurringObligation[]> {
      const response = await request<{ recurring: FinanceRecurringObligation[] }>(
        "/v1/finances/recurring",
      );
      return response.recurring;
    },
    async updateFinanceRecurringObligation(
      id: string,
      input: UpdateFinanceRecurringObligationInput,
    ): Promise<FinanceActionOutcome<FinanceRecurringObligation> | FinanceRecurringObligation> {
      const response = await request<
        | FinanceActionResponse<FinanceRecurringObligation>
        | {
            recurring: FinanceRecurringObligation;
          }
      >(`/v1/finances/recurring/${encodeURIComponent(id)}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return actionResult(response, "recurring");
    },
    async getFinanceForecast(): Promise<FinanceForecast> {
      const response = await request<{ forecast: FinanceForecast }>("/v1/finances/forecast");
      return response.forecast;
    },
    async listFinanceAlerts(): Promise<FinanceAlert[]> {
      const response = await request<{ alerts: FinanceAlert[] }>("/v1/finances/alerts");
      return response.alerts;
    },
    async resolveFinanceAlert(
      id: string,
      input: ResolveFinanceAlertInput,
    ): Promise<FinanceActionOutcome<FinanceAlert> | FinanceAlert> {
      const response = await request<FinanceActionResponse<FinanceAlert> | { alert: FinanceAlert }>(
        `/v1/finances/alerts/${encodeURIComponent(id)}`,
        {
          body: JSON.stringify(input),
          method: "POST",
        },
      );
      return actionResult(response, "alert");
    },
    async refreshFinanceInsights(): Promise<
      FinanceActionOutcome<{ refreshed: boolean }> | { refreshed: boolean }
    > {
      const response = await request<
        FinanceActionResponse<{ refreshed: boolean }> | { result: { refreshed: boolean } }
      >("/v1/finances/insights/refresh", {
        method: "POST",
      });
      return actionResult(response, "result");
    },
    async getFinanceLedgerHealth(): Promise<FinanceLedgerHealth> {
      const response = await request<{ health: FinanceLedgerHealth }>("/v1/finances/health");
      return response.health;
    },
    /** Start a background bank re-read for one account; poll the returned repair for its preview. */
    async requestFinanceAccountRepair(
      accountId: string,
      input: Partial<RequestFinanceAccountRepairInput> = {},
    ): Promise<FinanceAccountRepair> {
      const response = await request<{ repair: FinanceAccountRepair }>(
        `/v1/finances/accounts/${encodeURIComponent(accountId)}/repair`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.repair;
    },
    async getLatestFinanceAccountRepair(accountId: string): Promise<FinanceAccountRepair | null> {
      const response = await request<{ repair: FinanceAccountRepair | null }>(
        `/v1/finances/accounts/${encodeURIComponent(accountId)}/repair`,
      );
      return response.repair;
    },
    async getFinanceAccountRepair(id: string): Promise<FinanceAccountRepair> {
      const response = await request<{ repair: FinanceAccountRepair }>(
        `/v1/finances/repairs/${encodeURIComponent(id)}`,
      );
      return response.repair;
    },
    async applyFinanceAccountRepair(
      id: string,
      input: ApplyFinanceAccountRepairInput,
    ): Promise<FinanceAccountRepair> {
      const response = await request<{ repair: FinanceAccountRepair }>(
        `/v1/finances/repairs/${encodeURIComponent(id)}/apply`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.repair;
    },
    async explainFinanceUpkeep(): Promise<FinanceUpkeepExplanation> {
      const response = await request<{ diagnosis: FinanceUpkeepExplanation }>(
        "/v1/finances/diagnostics/upkeep",
      );
      return response.diagnosis;
    },
    async findFinanceLeftoverAccounts(): Promise<FinanceLeftoverAccounts> {
      const response = await request<{ diagnosis: FinanceLeftoverAccounts }>(
        "/v1/finances/diagnostics/leftover-accounts",
      );
      return response.diagnosis;
    },
    async findFinanceMissingSourceFacts(): Promise<FinanceMissingSourceFacts> {
      const response = await request<{ diagnosis: FinanceMissingSourceFacts }>(
        "/v1/finances/diagnostics/missing-source-facts",
      );
      return response.diagnosis;
    },
    async findFinanceStaleBalances(thresholdDays = 3): Promise<FinanceStaleBalances> {
      const response = await request<{ diagnosis: FinanceStaleBalances }>(
        `/v1/finances/diagnostics/stale-balances?thresholdDays=${thresholdDays}`,
      );
      return response.diagnosis;
    },
    async getFinanceConnectionHealth(): Promise<FinanceConnectionHealth> {
      const response = await request<{ diagnosis: FinanceConnectionHealth }>(
        "/v1/finances/diagnostics/connections",
      );
      return response.diagnosis;
    },
    async exportFinanceData(): Promise<FinanceExport> {
      const response = await request<{ export: FinanceExport }>("/v1/finances/export");
      return response.export;
    },
    async createFinanceCategory(input: CreateFinanceCategoryInput): Promise<FinanceCategory> {
      const response = await request<{ category: FinanceCategory }>("/v1/finances/categories", {
        method: "POST",
        body: JSON.stringify(input),
      });
      return response.category;
    },
    async getFinanceCategories(): Promise<FinanceCategory[]> {
      const response = await request<{ categories: FinanceCategory[] }>("/v1/finances/categories");
      return response.categories;
    },
    async listFinanceBudgetBuckets(month?: string): Promise<FinanceBudgetBucketList> {
      const query = month ? `?month=${encodeURIComponent(month)}` : "";
      return request(`/v1/finances/budget-buckets${query}`);
    },
    async createFinanceBudgetBucket(
      input: CreateFinanceBudgetBucketInput,
    ): Promise<
      | FinanceActionOutcome<NonNullable<FinanceBudgetBucketList["taxonomy"]>>
      | NonNullable<FinanceBudgetBucketList["taxonomy"]>
    > {
      return request(`/v1/finances/budget-buckets`, {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async updateFinanceBudgetBucket(
      id: string,
      input: Omit<UpdateFinanceBudgetBucketInput, "bucketId">,
    ): Promise<
      | FinanceActionOutcome<NonNullable<FinanceBudgetBucketList["taxonomy"]>>
      | NonNullable<FinanceBudgetBucketList["taxonomy"]>
    > {
      return request(`/v1/finances/budget-buckets/${encodeURIComponent(id)}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
    },
    async getFinanceBudgetStatus(month?: string): Promise<FinanceBudgetStatus[]> {
      const response = await request<{ budgets: FinanceBudgetStatus[] }>(
        `/v1/finances/budgets/status${month ? `?month=${encodeURIComponent(month)}` : ""}`,
      );
      return response.budgets;
    },
    async getFinanceReviewQueue(
      limit = 50,
      id?: string,
      transactionId?: string,
    ): Promise<FinanceReviewCase[]> {
      const response = await request<{ reviews: FinanceReviewCase[] }>(
        `/v1/finances/review?${reviewQuery({ limit, reviewId: id, transactionId })}`,
      );
      return response.reviews;
    },
    async getFinanceInbox(): Promise<FinanceToolResult<FinanceInboxCase[]>> {
      return request("/v1/finances/inbox");
    },
    async listFinanceReviewHistory(
      query: Partial<FinanceReviewHistoryQuery> = {},
    ): Promise<FinanceReviewHistoryPage> {
      const search = new URLSearchParams();
      if (query.limit !== undefined) search.set("limit", String(query.limit));
      if (query.cursor !== undefined) search.set("cursor", query.cursor);
      const suffix = search.size ? `?${search.toString()}` : "";
      return request(`/v1/finances/inbox/history${suffix}`);
    },
    async getFinanceReviewHistoryItem(id: string): Promise<FinanceReviewHistoryItem> {
      return request(`/v1/finances/inbox/history/${encodeURIComponent(id)}`);
    },
    async answerFinanceReview(
      id: string,
      input: AnswerFinanceReviewInput,
    ): Promise<FinanceToolResult<FinanceInboxCase[]>> {
      return request(`/v1/finances/inbox/${encodeURIComponent(id)}/answer`, {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async undoFinanceReviewAnswer(
      id: string,
      input: UndoFinanceReviewAnswerInput,
    ): Promise<FinanceReviewAnswerUndo> {
      return request(`/v1/finances/inbox/${encodeURIComponent(id)}/undo`, {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async maintainFinances(
      input: FinanceMaintenanceInput,
    ): Promise<FinanceToolResult<FinanceMaintenancePayload>> {
      return request("/v1/finances/maintenance", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async getFinanceMaintenanceHistory(
      query: Partial<FinanceMaintenanceHistoryQuery> = {},
    ): Promise<{
      items: FinanceMaintenancePayload[];
      nextCursor: string | null;
    }> {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) search.set(key, String(value));
      }
      return request(`/v1/finances/maintenance${search.size ? `?${search}` : ""}`);
    },
    async getFinanceMaintenanceRun(id: string): Promise<FinanceMaintenancePayload> {
      return request(`/v1/finances/maintenance/${encodeURIComponent(id)}`);
    },
    async listFinanceTransactions(query: Partial<FinanceTransactionQuery> = {}): Promise<{
      items: FinanceTransaction[];
      nextCursor: string | null;
    }> {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) search.set(key, String(value));
      }
      return request(`/v1/finances/transactions${search.size ? `?${search}` : ""}`);
    },
    async listRecoverableFinanceConnections(): Promise<
      Array<{ id: string; createdAt: string; expiresAt: string; busy: boolean }>
    > {
      return request("/v1/finances/account-connections");
    },
    async getFinanceAccountConnection(
      id: string,
    ): Promise<FinanceToolResult<FinanceAccountConnection>> {
      return request(`/v1/finances/account-connections/${encodeURIComponent(id)}`);
    },
    async completeFinanceAccountConnection(
      id: string,
    ): Promise<FinanceToolResult<FinanceAccountConnection>> {
      return request(`/v1/finances/account-connections/${encodeURIComponent(id)}/complete`, {
        method: "POST",
      });
    },
    async startFinanceAccountConnection(input: StartFinanceAccountConnectionInput): Promise<
      FinanceToolResult<{
        connectionId: string;
        status: FinanceAccountConnection["status"];
        externalHandoff: FinanceAccountConnection["externalHandoff"];
      }>
    > {
      return request("/v1/finances/account-connections", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async updateFinanceAccount(
      id: string,
      input: UpdateFinanceAccountInput,
    ): Promise<FinanceToolResult<FinanceAccount>> {
      return request(`/v1/finances/accounts/${encodeURIComponent(id)}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
    },
    async getFinanceAccountDuplicatePreview(
      redundantId: string,
      keepAccountId: string,
    ): Promise<FinanceToolResult<FinanceAccountDuplicatePreview>> {
      return request(
        `/v1/finances/accounts/${encodeURIComponent(redundantId)}/duplicate-preview?keepAccountId=${encodeURIComponent(keepAccountId)}`,
      );
    },
    async resolveFinanceAccountDuplicate(
      redundantId: string,
      input: ResolveFinanceAccountDuplicateInput,
    ): Promise<FinanceToolResult<FinanceAccount>> {
      return request(`/v1/finances/accounts/${encodeURIComponent(redundantId)}/resolve-duplicate`, {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async disconnectFinanceAccount(
      id: string,
      input: DisconnectFinanceAccountInput,
    ): Promise<FinanceToolResult<FinanceAccount>> {
      return request(`/v1/finances/accounts/${encodeURIComponent(id)}/disconnect`, {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async getFinanceTransaction(
      id: string,
    ): Promise<FinanceToolResult<FinanceTransaction & { version: number }>> {
      return request(`/v1/finances/transactions/${encodeURIComponent(id)}`);
    },
    async removeFinanceTransaction(
      id: string,
      input: RemoveFinanceTransactionInput,
    ): Promise<FinanceToolResult<{ id: string; removed: true }>> {
      return request(`/v1/finances/transactions/${encodeURIComponent(id)}/remove`, {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async splitFinanceTransaction(
      input: SplitFinanceTransactionInput,
    ): Promise<FinanceToolResult<FinanceTransaction[]>> {
      return request("/v1/finances/transactions/split", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async classifyFinanceTransactions(
      input: ClassifyFinanceTransactionsInput,
    ): Promise<FinanceToolResult<FinanceTransaction[]>> {
      return request("/v1/finances/transactions/classify", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async linkFinanceTransactions(
      input: LinkFinanceTransactionsInput,
    ): Promise<FinanceToolResult<FinanceTransactionRelationship>> {
      return request("/v1/finances/transactions/link", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async listFinanceRules(): Promise<FinanceToolResult<FinanceRule[]>> {
      return request("/v1/finances/rules");
    },
    async previewFinanceRule(input: PreviewFinanceRuleInput): Promise<FinanceRulePreview> {
      return request("/v1/finances/rules/preview", { method: "POST", body: JSON.stringify(input) });
    },
    async manageFinanceRule(
      input: ManageFinanceRuleInput,
    ): Promise<FinanceToolResult<FinanceRule | { id: string; removed: true }>> {
      return request("/v1/finances/rules", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async listFinanceRecurringItems(): Promise<
      FinanceToolResult<{
        income: FinanceIncomeStream[];
        obligations: FinanceRecurringObligation[];
      }>
    > {
      return request("/v1/finances/recurring-items");
    },
    async manageFinanceRecurringItem(
      input: ManageFinanceRecurringItemInput,
    ): Promise<FinanceToolResult<FinanceIncomeStream | FinanceRecurringObligation>> {
      return request("/v1/finances/recurring-items", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async listFinanceMerchants(limit = 50): Promise<FinanceMerchant[]> {
      const response = await request<{ merchants: FinanceMerchant[] }>(
        `/v1/finances/merchants?limit=${encodeURIComponent(limit)}`,
      );
      return response.merchants;
    },
    async mergeFinanceMerchants(
      input: MergeFinanceMerchantsInput,
    ): Promise<FinanceActionOutcome<FinanceMerchant> | FinanceMerchant> {
      const response = await request<
        FinanceActionResponse<FinanceMerchant> | { merchant: FinanceMerchant }
      >("/v1/finances/merchants/merge", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return actionResult(response, "merchant");
    },
    async mergeFinanceMerchantsCanonical(
      input: MergeFinanceMerchantsInput & { idempotencyKey: string },
    ): Promise<FinanceToolResult<unknown>> {
      return request("/v1/finances/merchants/merge/canonical", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async proposeFinanceCategorizations(
      query: Partial<FinanceTransactionQuery> = {},
    ): Promise<FinanceCategorizationProposalPage> {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) search.set(key, String(value));
      }
      const response = await request<{
        nextCursor: string | null;
        proposals: FinanceCategorizationProposal[];
      }>(`/v1/finances/categorizations/propose${search.size ? `?${search}` : ""}`);
      return { items: response.proposals, nextCursor: response.nextCursor };
    },
    async completePlaidReconnect(
      accountId: string,
      idempotencyKey: string,
    ): Promise<{ accountId: string; authorizationVerified: true; synchronizationScheduled: true }> {
      return request(`/v1/finances/accounts/${encodeURIComponent(accountId)}/reconnect`, {
        method: "POST",
        body: JSON.stringify({ idempotencyKey }),
      });
    },
    /** `client` names a native app whose bank sign-in needs a return address on the token. */
    async getPlaidLinkToken(accountId?: string, client?: "ios"): Promise<FinancePlaidLink> {
      const response = await request<unknown>("/v1/finances/plaid/link-token", {
        ...(accountId || client
          ? {
              body: JSON.stringify({
                ...(accountId ? { accountId } : {}),
                ...(client ? { client } : {}),
              }),
            }
          : {}),
        method: "POST",
      });
      const link = financePlaidLinkSchema.parse(response);
      if (Boolean(accountId) !== (link.intentId === null))
        throw new Error("Bank sign-in did not match this request. Start again.");
      return link;
    },
    /** Asks for a background sync of stale connected accounts; it never waits for Plaid. */
    async requestFinanceSync(): Promise<FinanceSyncRequestResult> {
      const response = await request<{ result: unknown }>("/v1/finances/sync-requests", {
        method: "POST",
      });
      return financeSyncRequestResultSchema.parse(response.result);
    },
    async getPlaidStatus(): Promise<{
      available: boolean;
      environment?: "sandbox" | "development" | "production" | null;
    }> {
      return request<{ available: boolean }>("/v1/finances/plaid/status");
    },
    async previewFinanceImport(input: FinanceCsvImportInput): Promise<{
      revision: string;
      importable: number;
      directionRepairs?: number;
      unsupported: number;
      duplicates: number;
      ambiguous: number;
    }> {
      return request(
        `/v1/finances/accounts/${encodeURIComponent(input.accountId)}/import/preview`,
        { body: JSON.stringify(input), method: "POST" },
      );
    },
    async importFinanceCsv(
      input: FinanceCsvImportInput,
    ): Promise<{ imported: number; skipped: number }> {
      const response = await request<{ result: { imported: number; skipped: number } }>(
        `/v1/finances/accounts/${encodeURIComponent(input.accountId)}/import`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.result;
    },
    async importFinanceTransactions(
      input: FinanceCsvImportInput & { idempotencyKey: string },
    ): Promise<FinanceToolResult<unknown>> {
      return request(
        `/v1/finances/accounts/${encodeURIComponent(input.accountId)}/import/canonical`,
        {
          body: JSON.stringify(input),
          method: "POST",
        },
      );
    },
    async syncFinanceAccount(id: string): Promise<number> {
      const response = await request<{ result: { changed: number } }>(
        `/v1/finances/accounts/${encodeURIComponent(id)}/sync`,
        { method: "POST" },
      );
      return response.result.changed;
    },
    async resolveFinanceReview(id: string, input: FinanceReviewDecisionInput) {
      const response = await request<{
        result:
          | { deferred: true }
          | { applied: boolean; threshold: number; transaction: FinanceTransaction };
      }>(`/v1/finances/review/${encodeURIComponent(id)}`, {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.result;
    },
    /** Answer a Finance question; this cannot change bypass or approve a queued action. */
    async answerFinanceQuestion(
      id: string,
      answer: string | FinanceReimbursementQuestionAnswer,
      expectedQuestionRevision: string,
    ): Promise<FinanceActionOutcome<unknown>> {
      const response = await request<{ outcome: FinanceActionOutcome<unknown> }>(
        `/v1/finances/questions/${encodeURIComponent(id)}/answer`,
        {
          // Existing question types use their established JSON string. Typed
          // reimbursement answers are nested under the generic bounded
          // `answer` field rather than flattened into a prior action input.
          body: JSON.stringify({
            expectedQuestionRevision,
            answer: typeof answer === "string" ? answer : JSON.stringify({ answer }),
          }),
          method: "POST",
        },
      );
      return response.outcome;
    },
    async listFinanceActionReviews(
      limit = 50,
      id?: string,
      after?: string,
    ): Promise<FinanceActionReview[]> {
      const response = await request<{ reviews: FinanceActionReview[] }>(
        `/v1/finances/action-reviews?limit=${encodeURIComponent(limit)}${id === undefined ? "" : `&id=${encodeURIComponent(id)}`}${after ? `&after=${encodeURIComponent(after)}` : ""}`,
      );
      return response.reviews;
    },
    /** A page of pending action reviews with the pending total; page with the last ID as after. */
    async listFinanceActionReviewsPage(
      input: { after?: string | undefined; limit?: number } = {},
    ): Promise<{ reviews: FinanceActionReview[]; total: number }> {
      return request(
        `/v1/finances/action-reviews?limit=${encodeURIComponent(input.limit ?? 50)}${input.after ? `&after=${encodeURIComponent(input.after)}` : ""}`,
      );
    },
    /** A page of pending questions with the pending total; page with the last ID as after. */
    async listFinanceQuestionsPage(
      input: { after?: string | undefined; limit?: number } = {},
    ): Promise<{
      nextAfter: string | null;
      questions: FinanceQuestion[];
      total: number;
      unreadable: Array<{ createdAt: string; id: string; invalidFields: string[] }>;
    }> {
      return request(
        `/v1/finances/questions?limit=${encodeURIComponent(input.limit ?? 50)}${input.after ? `&after=${encodeURIComponent(input.after)}` : ""}`,
      );
    },
    async getFinanceReviewQueuePage(
      input: FinanceReviewQuery = {},
    ): Promise<{ nextOffset: number | null; reviews: FinanceReviewCase[]; total: number }> {
      return request(`/v1/finances/review?${reviewQuery({ offset: 0, ...input })}`);
    },
    async listFinanceQuestions(
      limit = 50,
      id?: string,
      after?: string,
    ): Promise<FinanceQuestion[]> {
      const response = await request<{ questions: FinanceQuestion[] }>(
        `/v1/finances/questions?limit=${encodeURIComponent(limit)}${id === undefined ? "" : `&id=${encodeURIComponent(id)}`}${after ? `&after=${encodeURIComponent(after)}` : ""}`,
      );
      return response.questions;
    },
    async getFinanceReviewManifest(
      id: string,
      cursor?: string,
    ): Promise<FinanceReviewManifestPage> {
      return request(
        `/v1/finances/action-reviews/${encodeURIComponent(id)}/manifest${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
    },
    async approveFinanceActionReview(
      id: string,
      manifestProof?: string,
    ): Promise<FinanceActionOutcome<unknown>> {
      const response = await request<{ outcome: FinanceActionOutcome<unknown> }>(
        `/v1/finances/action-reviews/${encodeURIComponent(id)}/approve`,
        { method: "POST", ...(manifestProof ? { body: JSON.stringify({ manifestProof }) } : {}) },
      );
      return response.outcome;
    },
    async dismissFinanceActionReview(id: string): Promise<FinanceActionReview> {
      const response = await request<{ review: FinanceActionReview }>(
        `/v1/finances/action-reviews/${encodeURIComponent(id)}/dismiss`,
        { method: "POST" },
      );
      return response.review;
    },
    async updateFinanceTransaction(
      id: string,
      input: UpdateFinanceTransactionInput,
    ): Promise<FinanceActionOutcome<FinanceTransaction> | FinanceTransaction> {
      const response = await request<
        FinanceActionResponse<FinanceTransaction> | { transaction: FinanceTransaction }
      >(`/v1/finances/transactions/${encodeURIComponent(id)}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return actionResult(response, "transaction");
    },
    async upsertFinanceAttentionItem(
      transactionId: string,
      input: UpsertFinanceAttentionItemInput,
    ): Promise<AttentionItem> {
      const response = await request<{ item: AttentionItem }>(
        `/v1/finances/transactions/${encodeURIComponent(transactionId)}/attention`,
        { body: JSON.stringify(input), method: "PUT" },
      );
      return response.item;
    },
    async updateFinanceTransactionCanonical(
      id: string,
      input: UpdateFinanceTransactionInput & { idempotencyKey: string },
    ): Promise<FinanceToolResult<unknown>> {
      return request(`/v1/finances/transactions/${encodeURIComponent(id)}/canonical`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
    },
    async updateFinanceMerchant(
      id: string,
      input: UpdateFinanceMerchantInput,
    ): Promise<FinanceActionOutcome<FinanceMerchant> | FinanceMerchant> {
      const response = await request<
        FinanceActionResponse<FinanceMerchant> | { merchant: FinanceMerchant }
      >(`/v1/finances/merchants/${encodeURIComponent(id)}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return actionResult(response, "merchant");
    },
    async updateFinanceMerchantCanonical(
      id: string,
      input: UpdateFinanceMerchantInput & { idempotencyKey: string },
    ): Promise<FinanceToolResult<unknown>> {
      return request(`/v1/finances/merchants/${encodeURIComponent(id)}/canonical`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
    },
  };
}

function financeMaintenanceScopeQuery(scope?: MaintenanceScope): string {
  if (!scope || scope.type === "all_outstanding") return "";
  const parameters = new URLSearchParams();
  if (scope.type === "window") {
    parameters.set("start", scope.start);
    parameters.set("end", scope.end);
  } else {
    parameters.set("entityType", scope.entityType);
    parameters.set("targetId", scope.id);
  }
  return `?${parameters}`;
}
