import type { Database } from "@personal-os/database";
import {
  answerFinanceReviewInputSchema,
  applyFinanceCategorizationsInputSchema,
  approveFinanceBudgetInputSchema,
  cancelFinanceReimbursementInputSchema,
  classifyFinanceTransactionsInputSchema,
  confirmFinanceBalanceBasisInputSchema,
  confirmFinanceRecurringScheduleInputSchema,
  createFinanceAccountInputSchema,
  createFinanceBudgetBucketInputSchema,
  createFinanceBudgetInputSchema,
  createFinanceBudgetPolicySchema,
  createFinanceBudgetRevisionProposalSchema,
  createFinanceBudgetVersionInputSchema,
  createFinanceCategoryInputSchema,
  createFinanceContextualQuestionInputSchema,
  createFinanceTransactionInputSchema,
  designateFinanceBudgetBaselineSchema,
  disconnectFinanceAccountInputSchema,
  exchangePlaidTokenInputSchema,
  type FinancePositionLeftToSpend,
  financeAccountQuerySchema,
  financeAnswerSchema,
  financeBalanceBasisSourcesQuerySchema,
  financeBudgetBucketQuerySchema,
  financeBudgetPaceQuerySchema,
  financeBudgetPolicyLifecycleSchema,
  financeBudgetPolicyListSchema,
  financeBudgetRolloverQuerySchema,
  financeBudgetStatusQuerySchema,
  financeCashflowProjectionQuerySchema,
  financeCreationIntentSchema,
  financeCsvImportInputSchema,
  financeMaintenanceHistoryQuerySchema,
  financeMaintenanceInputSchema,
  financeMerchantQuerySchema,
  financePositionReadScopeSchema,
  financeProviderSourceAdmissionInputSchema,
  financeProviderTransactionEvidenceInputSchema,
  financeReceiptReviewInputSchema,
  financeRecurringOccurrencesQuerySchema,
  financeReviewDecisionInputSchema,
  financeReviewHistoryQuerySchema,
  financeScenarioInputSchema,
  financeSetupBudgetIntentSchema,
  financeSetupInputSchema,
  financeTransactionQuerySchema,
  idSchema,
  linkFinanceTransactionsInputSchema,
  maintenanceScopeQuerySchema,
  manageFinanceGoalInputSchema,
  manageFinanceOccurrenceMatchInputSchema,
  manageFinanceRecurringItemInputSchema,
  manageFinanceRuleInputSchema,
  mergeFinanceMerchantsInputSchema,
  previewFinanceBudgetPolicySchema,
  previewFinanceRuleInputSchema,
  reconcileFinanceReimbursementInputSchema,
  removeFinanceTransactionInputSchema,
  resolveFinanceAccountDuplicateInputSchema,
  resolveFinanceAlertInputSchema,
  reviseFinanceBudgetInputSchema,
  reviseFinanceBudgetPolicySchema,
  saveFinanceBudgetPolicyPreviewSchema,
  setFinanceBudgetPlanInputSchema,
  setFinanceTransactionBreakdownInputSchema,
  splitFinanceTransactionInputSchema,
  startFinanceAccountConnectionInputSchema,
  submitFinanceLedgerChallengeInputSchema,
  undoFinanceReviewAnswerInputSchema,
  updateFinanceAccountInputSchema,
  updateFinanceBudgetBucketInputSchema,
  updateFinanceIncomeStreamInputSchema,
  updateFinanceMerchantInputSchema,
  updateFinanceProfileInputSchema,
  updateFinanceRecurringObligationInputSchema,
  updateFinanceTransactionInputSchema,
  updateFinancialProfileInputSchema,
  upsertFinanceAttentionItemInputSchema,
} from "@personal-os/domain";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import { AppError } from "../errors.js";
import type { createFinanceBudgetBaselineQualificationService } from "../finance/baseline-qualification-service.js";
import type { createFinanceBudgetPolicyService } from "../finance/budget-policy-service.js";
import { loadFinanceAuthorization } from "../finance/context.js";
import type { createFinanceContextualQuestionService } from "../finance/contextual-question-service.js";
import type { createFinanceDiagnosticsService } from "../finance/diagnostics-service.js";
import type { createFinanceMaintenanceIntentService } from "../finance/maintenance-intent-service.js";
import type { createFinancePositionService } from "../finance/position-service.js";
import {
  buildFinancePeriodReviewResult,
  buildFinanceSnapshotResult,
} from "../finance/presentation-service.js";
import type { createFinanceReviewBacklogService } from "../finance/review-backlog-service.js";
import type { createFinanceReviewBatchService } from "../finance/review-batch-service.js";
import type { createFinanceSpendingService } from "../finance/spending-service.js";
import { requireEditRevision } from "../finance/transaction-edit.js";
import type { createFinanceActionService, SupportedActionKind } from "../finance-action-service.js";
import type { FinanceChallengeService } from "../finance-challenge-service.js";
import type { FinanceMaintenanceService } from "../finance-maintenance-service.js";
import type { FinancePeriodReviewService } from "../finance-period-review-service.js";
import type { createFinancePlaybookService } from "../finance-playbook-service.js";
import { compareFinanceScenarios } from "../finance-scenario-service.js";
import type { createFinanceService } from "../finance-service.js";
import type { FinanceStatusService } from "../finance-status-service.js";
import type { KnowledgeWorkflowMemory } from "../knowledge/workflow-memory.js";
import { hashToken } from "../security.js";
import type { AppEnv, Principal } from "../types.js";
import { requireWorkspaceExecutionRoute } from "../workspace-execution.js";
import { registerFinanceBaselineQualificationRoutes } from "./finance-baseline-qualification.js";
import { registerFinanceRepairRoutes } from "./finance-repair.js";
import { registerFinanceReviewBacklogRoutes } from "./finance-review-backlog.js";
import { registerFinanceSpendingRoute } from "./finance-spending.js";
import {
  parseBody,
  parseOptionalBody,
  requireFeatureAccess,
  requireHuman,
  requireScope,
} from "./support.js";

type MutationContext = {
  principal: Principal;
  requestId: string;
};

type FinanceRouteOptions = {
  reviewBacklog?: ReturnType<typeof createFinanceReviewBacklogService>;
  reviewBatches?: ReturnType<typeof createFinanceReviewBatchService>;
  financeSpending?: ReturnType<typeof createFinanceSpendingService>;
  app: Hono<AppEnv>;
  db?: Database;
  actions?: ReturnType<typeof createFinanceActionService>;
  financeChallenges?: FinanceChallengeService;
  contextualQuestions?: ReturnType<typeof createFinanceContextualQuestionService>;
  baselineQualification?: ReturnType<typeof createFinanceBudgetBaselineQualificationService>;
  financeBudgetPolicies?: ReturnType<typeof createFinanceBudgetPolicyService>;
  financeMaintenance: FinanceMaintenanceService;
  canonicalFinanceMaintenance?: ReturnType<typeof createFinanceMaintenanceIntentService>;
  financePeriodReviews?: FinancePeriodReviewService;
  financePlaybook?: ReturnType<typeof createFinancePlaybookService>;
  financePosition?: ReturnType<typeof createFinancePositionService>;
  financeStatus: FinanceStatusService;
  finances: ReturnType<typeof createFinanceService>;
  mutationContext: (context: Context<AppEnv>) => MutationContext;
  diagnostics?: ReturnType<typeof createFinanceDiagnosticsService>;
  /** Loads Finance memory into `start` responses; absent, the section reads as null. */
  workflowMemory?: KnowledgeWorkflowMemory;
};

/** Register the Finance-owned HTTP surface without constructing shared services. */
export function registerFinanceRoutes({
  reviewBacklog,
  reviewBatches,
  app,
  actions,
  db,
  financeChallenges,
  contextualQuestions,
  financeBudgetPolicies,
  baselineQualification,
  canonicalFinanceMaintenance,
  financePeriodReviews,
  financePlaybook,
  financePosition,
  financeSpending,
  financeStatus,
  finances,
  mutationContext,
  workflowMemory,
  diagnostics,
}: FinanceRouteOptions) {
  const canonicalMaintenance = () => {
    if (!canonicalFinanceMaintenance)
      throw new Error("The canonical Finance maintenance service is required.");
    return canonicalFinanceMaintenance;
  };
  const requireFinanceScope = requireFeatureAccess("finances");
  const requireFinanceRead = requireScope("finances:read");
  app.post("/v1/finances/provider-transaction-evidence", requireFinanceRead, async (context) => {
    context.header("Cache-Control", "no-store");
    const principal = context.get("principal");
    const authorization = context.req.header("authorization");
    if (
      principal.actorType === "user" &&
      (!authorization?.startsWith("Session ") || authorization.length <= 8)
    )
      throw new AppError("forbidden", "This read requires the authenticated Session header.");
    const sessionTokenHash =
      principal.actorType === "user" && authorization?.startsWith("Session ")
        ? hashToken(authorization.slice(8))
        : undefined;
    const input = await parseBody(context, financeProviderTransactionEvidenceInputSchema);
    return context.json(
      await finances.readFinanceProviderTransactionEvidence(principal, input, sessionTokenHash),
    );
  });

  // This explicit effect route precedes the generic POST feature guard; execution remains API-owned.
  app.post(
    "/v1/finances/provider-transaction-evidence/admit",
    requireFinanceRead,
    requireScope("finances:write"),
    async (context) => {
      context.header("Cache-Control", "no-store");
      if (!actions) throw new AppError("conflict", "Finance action service is unavailable.");
      const principal = context.get("principal");
      const authorization = context.req.header("authorization");
      if (
        principal.actorType === "user" &&
        (!authorization?.startsWith("Session ") || authorization.length <= 8)
      )
        throw new AppError(
          "forbidden",
          "Source admission requires the authenticated Session header.",
        );
      const input = await parseBody(context, financeProviderSourceAdmissionInputSchema);
      return context.json(
        await actions.performDirect(
          "transaction",
          { ...input, operation: "admit_source_facts" },
          {
            ...mutationContext(context),
            ...(principal.actorType === "user" && authorization?.startsWith("Session ")
              ? { sourceFactsSessionHash: hashToken(authorization.slice(8)) }
              : {}),
          },
        ),
      );
    },
  );

  const requireFinanceMaintenance = requireScope("finances:maintain");
  const requireActions = () => {
    if (!actions) throw new Error("Finance action service is required for Finance mutations.");
    return actions;
  };
  const budgetPolicies = () => {
    if (!financeBudgetPolicies) throw new Error("Finance budget policy service is unavailable.");
    return financeBudgetPolicies;
  };
  const financeMutationContext = (context: Context<AppEnv>): MutationContext =>
    mutationContext(context);
  const financeContext = (context: Context<AppEnv>) =>
    db
      ? loadFinanceAuthorization({
          db,
          principal: context.get("principal"),
          requestId: context.get("requestId"),
        })
      : Promise.reject(new Error("Finance database access is unavailable."));
  const routeId = (context: Context<AppEnv>) => idSchema.parse(context.req.param("id"));
  const act = async (
    context: Context<AppEnv>,
    actionKind: SupportedActionKind,
    input: Record<string, unknown>,
    direct: () => Promise<Response>,
  ) => {
    if (context.get("principal").actorType !== "agent") return direct();
    const outcome = await requireActions().performDirect(
      actionKind,
      input,
      financeMutationContext(context),
    );
    return context.json(outcome, outcome.status === "pending_review" ? 202 : 200);
  };
  const requireFinanceAccess: MiddlewareHandler<AppEnv> = async (context, next) => {
    if (
      (context.req.method === "POST" && context.req.path === "/v1/finances/maintenance") ||
      context.req.path.includes("/v1/finances/maintenance/challenges/")
    ) {
      await requireFinanceMaintenance(context, next);
      return;
    }
    if (
      (context.req.method === "GET" && context.req.path === "/v1/finances/position") ||
      (context.req.method === "POST" &&
        /^\/v1\/finances\/transactions\/[^/]+\/receipt-review$/.test(context.req.path)) ||
      (context.req.method === "POST" &&
        [
          "/v1/finances/spending/transactions",
          "/v1/finances/setup/budget/recover",
          "/v1/finances/rules/preview",
          "/v1/finances/categorizations/propose",
          "/v1/finances/scenarios/compare",
          "/v1/finances/budget-policies/preview",
          "/v1/finances/review-batches/qualification",
        ].includes(context.req.path))
    ) {
      await requireFinanceRead(context, next);
      return;
    }
    await requireFinanceScope(context, next);
  };
  app.use("/v1/finances", requireFinanceAccess);
  app.use("/v1/finances/*", requireFinanceAccess);
  if (reviewBacklog && reviewBatches)
    registerFinanceReviewBacklogRoutes({ app, backlog: reviewBacklog, batches: reviewBatches });
  registerFinanceRepairRoutes({
    app,
    db,
    diagnostics,
    financeContext,
    repairs: finances.accountRepairs,
  });
  registerFinanceBaselineQualificationRoutes({
    app,
    service: baselineQualification,
    financeContext,
  });
  const questions = () => {
    if (!contextualQuestions)
      throw new Error("Finance contextual question service is unavailable.");
    return contextualQuestions;
  };
  const position = () => {
    if (!financePosition) throw new Error("Finance position service is unavailable.");
    return financePosition;
  };
  registerFinanceSpendingRoute({
    app,
    spending: financeSpending,
    readTransactions: finances.getSpendingTransactions,
  });
  app.get("/v1/finances/position", async (context) => {
    const accountIds = context.req.query("accountIds");
    const scope = financePositionReadScopeSchema.parse({
      ...context.req.query(),
      ...(accountIds === undefined ? {} : { accountIds: accountIds.split(",").filter(Boolean) }),
    });
    context.header("Cache-Control", "no-store");
    const { userId } = context.get("principal");
    const evidence = await position().readPosition(userId, scope);
    const { verdict } = (await finances.getSafeToSpendBasis(userId)).left;
    const leftToSpend: FinancePositionLeftToSpend =
      verdict.state === "unknown"
        ? { amountCents: null, untilDate: null, unavailableReason: verdict.reason }
        : {
            amountCents: verdict.amountCents,
            untilDate: verdict.untilDate,
            ...(verdict.waitingForPay ? { waitingForPay: true as const } : {}),
            unavailableReason: null,
          };
    return context.json({ position: evidence, leftToSpend });
  });
  app.post(
    "/v1/finances/transactions/:id/contextual-question",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json(
        await questions().createQuestion(
          routeId(context),
          await parseBody(context, createFinanceContextualQuestionInputSchema),
          financeMutationContext(context),
        ),
      ),
  );
  app.get("/v1/finances/contextual-questions/:id", async (context) =>
    context.json(await questions().getQuestion(routeId(context), financeMutationContext(context))),
  );
  app.post("/v1/finances/contextual-questions/answer", async (context) =>
    context.json(
      await questions().answerWork(
        await parseBody(context, financeAnswerSchema),
        financeMutationContext(context),
      ),
    ),
  );
  app.use("/v1/finances/budget-policies", async (c, next) =>
    c.req.method === "GET" ||
    (c.req.method === "POST" && c.req.path === "/v1/finances/budget-policies/preview")
      ? next()
      : requireWorkspaceExecutionRoute(db, "finances")(c, next),
  );
  app.use("/v1/finances/budget-policies/*", async (c, next) =>
    c.req.method === "GET" ||
    (c.req.method === "POST" && c.req.path === "/v1/finances/budget-policies/preview")
      ? next()
      : requireWorkspaceExecutionRoute(db, "finances")(c, next),
  );
  app.get("/v1/finances/budget-policies", async (context) => {
    const beforeId = context.req.query("beforeId");
    const limit = context.req.query("limit");
    return context.json({
      policies: await budgetPolicies().listPolicies(
        context.get("principal").userId,
        financeBudgetPolicyListSchema.parse({
          ...(beforeId ? { beforeId } : {}),
          limit: limit === undefined ? 50 : Number(limit),
        }),
      ),
    });
  });
  app.post("/v1/finances/budget-policies", async (context) =>
    context.json(
      {
        policy: await budgetPolicies().createPolicy(
          await financeContext(context),
          await parseBody(context, createFinanceBudgetPolicySchema),
        ),
      },
      201,
    ),
  );
  app.post("/v1/finances/budget-policies/preview", async (context) =>
    context.json({
      evaluation: await budgetPolicies().previewPolicy(
        context.get("principal").userId,
        await parseBody(context, previewFinanceBudgetPolicySchema),
      ),
    }),
  );
  app.post("/v1/finances/budget-policies/baselines", async (context) =>
    context.json(
      {
        baseline: await budgetPolicies().designateBaseline(
          await financeContext(context),
          await parseBody(context, designateFinanceBudgetBaselineSchema),
        ),
      },
      201,
    ),
  );
  app.post("/v1/finances/budget-policies/proposals", async (context) =>
    context.json(
      {
        proposal: await budgetPolicies().createProposal(
          await financeContext(context),
          await parseBody(context, createFinanceBudgetRevisionProposalSchema),
        ),
      },
      201,
    ),
  );
  app.get("/v1/finances/budget-policies/proposals/:id", async (context) =>
    context.json({
      proposal: await budgetPolicies().getProposal(
        context.get("principal").userId,
        routeId(context),
      ),
    }),
  );
  app.post("/v1/finances/budget-policies/proposals/:id/withdraw", async (context) =>
    context.json({
      proposal: await budgetPolicies().withdrawProposal(
        await financeContext(context),
        routeId(context),
        await parseBody(context, financeBudgetPolicyLifecycleSchema),
      ),
    }),
  );
  app.post("/v1/finances/budget-policies/proposals/:id/previews", async (context) =>
    context.json(
      {
        preview: await budgetPolicies().savePreview(
          await financeContext(context),
          routeId(context),
          await parseBody(context, saveFinanceBudgetPolicyPreviewSchema),
        ),
      },
      201,
    ),
  );
  app.get("/v1/finances/budget-policies/proposals/:id/previews/:previewId", async (context) =>
    context.json({
      preview: await budgetPolicies().getPreview(
        context.get("principal").userId,
        routeId(context),
        idSchema.parse(context.req.param("previewId")),
      ),
    }),
  );
  app.get("/v1/finances/budget-policies/:id", async (context) =>
    context.json({
      policy: await budgetPolicies().getPolicy(context.get("principal").userId, routeId(context)),
    }),
  );
  app.post("/v1/finances/budget-policies/:id/revisions", async (context) =>
    context.json(
      {
        policy: await budgetPolicies().revisePolicy(
          await financeContext(context),
          routeId(context),
          await parseBody(context, reviseFinanceBudgetPolicySchema),
        ),
      },
      201,
    ),
  );
  app.post("/v1/finances/budget-policies/:id/disable", async (context) =>
    context.json({
      policy: await budgetPolicies().disablePolicy(
        await financeContext(context),
        routeId(context),
        await parseBody(context, financeBudgetPolicyLifecycleSchema),
      ),
    }),
  );
  app.post("/v1/finances/maintenance", async (context) => {
    const input = await parseBody(context, financeMaintenanceInputSchema);
    const principal = context.get("principal");
    const result = await canonicalMaintenance().maintainFinances(input, principal);
    // Only a start loads memory; resume and continue keep their established responses.
    if (input.operation !== "start") return context.json(result);
    const memory =
      (await workflowMemory?.(principal, "finances", {
        requestId: context.get("requestId"),
        method: context.req.method,
        path: context.req.path,
        status: 200,
      })) ?? null;
    return context.json({ ...result, data: { ...result.data, memory } });
  });
  app.get("/v1/finances/maintenance/:id", async (context) =>
    context.json(
      await canonicalMaintenance().getRun(
        context.get("principal").userId,
        idSchema.parse(context.req.param("id")),
      ),
    ),
  );
  app.get("/v1/finances/maintenance/challenges/:id", async (context) => {
    if (!financeChallenges) throw new Error("Finance challenge service is unavailable.");
    return context.json({
      page: await financeChallenges.getPage(
        context.get("principal").userId,
        idSchema.parse(context.req.param("id")),
        context.req.query("cursor"),
      ),
    });
  });
  app.post("/v1/finances/maintenance/challenges/:id/submit", async (context) => {
    if (!financeChallenges) throw new Error("Finance challenge service is unavailable.");
    const input = await parseBody(context, submitFinanceLedgerChallengeInputSchema);
    const id = idSchema.parse(context.req.param("id"));
    if (input.challengeId !== id)
      throw new Error("The Finance challenge path and body do not match.");
    return context.json({
      challenge: await financeChallenges.submit(input, financeMutationContext(context)),
    });
  });
  app.get("/v1/finances/status", async (context) =>
    context.json({
      status: await financeStatus.getFinanceStatus(
        context.get("principal").userId,
        maintenanceScopeQuerySchema.parse(context.req.query()),
        undefined,
        context.get("principal").actorType === "user",
      ),
    }),
  );
  app.get("/v1/finances/snapshot", async (context) => {
    const userId = context.get("principal").userId;
    // Status observes balances, the applicable budget and expenses in one repeatable read.
    const status = await financeStatus.getFinanceStatus(userId, { type: "all_outstanding" });
    return context.json(buildFinanceSnapshotResult(status));
  });
  app.get("/v1/finances/period-reviews/:id/presentation", async (context) => {
    if (!financePeriodReviews) throw new Error("Finance period reviews are unavailable.");
    const review = await financePeriodReviews.getOwned(
      context.get("principal").userId,
      idSchema.parse(context.req.param("id")),
    );
    return context.json(buildFinancePeriodReviewResult(review));
  });
  app.get("/v1/finances/period-reviews/:id", async (context) => {
    if (!financePeriodReviews) throw new Error("Finance period reviews are unavailable.");
    return context.json({
      review: await financePeriodReviews.getOwned(
        context.get("principal").userId,
        idSchema.parse(context.req.param("id")),
      ),
    });
  });
  app.post("/v1/finances/scenarios/compare", async (context) =>
    context.json({
      scenario: compareFinanceScenarios(await parseBody(context, financeScenarioInputSchema)),
    }),
  );
  app.put("/v1/finances/budget-plan", async (context) => {
    const input = await parseBody(context, setFinanceBudgetPlanInputSchema);
    const outcome = await requireActions().performDirect(
      "budget_plan",
      input,
      financeMutationContext(context),
    );
    return context.json(outcome, outcome.status === "pending_review" ? 202 : 200);
  });
  app.get("/v1/finances", async (context) => {
    const query = financeBudgetStatusQuerySchema.parse(context.req.query());
    const accountIds = context.req.query("accountIds")?.split(",").filter(Boolean);
    return context.json({
      overview: await finances.listOverview(
        context.get("principal").userId,
        query.month,
        accountIds,
      ),
    });
  });
  app.get("/v1/finances/configuration", async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json(
      await finances.getFinanceConfiguration(
        context.get("principal").userId,
        context.get("requestId"),
      ),
    );
  });
  app.post("/v1/finances/setup", async (context) =>
    context.json(
      await finances.setupFinances(
        await parseBody(context, financeSetupInputSchema),
        await financeContext(context),
      ),
    ),
  );
  app.get("/v1/finances/wealth", async (context) =>
    context.json({ wealth: await finances.getWealthSummary(context.get("principal").userId) }),
  );
  app.get("/v1/finances/playbook", async (context) => {
    context.header("Cache-Control", "no-store");
    if (!financePlaybook) {
      return context.json({ error: "Finance playbook unavailable." }, 503);
    }
    return context.json(await financePlaybook.get(context.get("principal").userId));
  });
  app.get("/v1/finances/profile/current", async (context) =>
    context.json(await finances.getFinancialProfile(context.get("principal").userId)),
  );
  app.patch("/v1/finances/profile", async (context) =>
    context.json(
      await finances.updateFinancialProfile(
        await parseBody(context, updateFinancialProfileInputSchema),
        await financeContext(context),
      ),
    ),
  );
  app.get("/v1/finances/guided-setup", async (context) =>
    context.json({
      setup: await finances.getGuidedSetupContext(
        context.get("principal").userId,
        context.get("principal").actorType === "user",
      ),
    }),
  );
  app.get("/v1/finances/profile", async (context) =>
    context.json({ profile: await finances.getProfile(context.get("principal").userId) }),
  );
  app.put("/v1/finances/profile", async (context) => {
    const input = await parseBody(context, updateFinanceProfileInputSchema);
    return act(context, "profile", input, async () =>
      context.json({
        profile: await finances.updateProfile(input, financeMutationContext(context)),
      }),
    );
  });
  app.get("/v1/finances/income-streams", async (context) =>
    context.json({
      incomeStreams: await finances.listIncomeStreams(context.get("principal").userId),
    }),
  );
  app.patch("/v1/finances/income-streams/:id", async (context) => {
    const input = {
      id: routeId(context),
      ...(await parseBody(context, updateFinanceIncomeStreamInputSchema)),
    };
    return act(context, "income_stream", input, async () =>
      context.json({
        incomeStream: await finances.updateIncomeStream(
          input.id,
          input,
          financeMutationContext(context),
        ),
      }),
    );
  });
  app.get("/v1/finances/recurring", async (context) =>
    context.json({
      recurring: await finances.listRecurringObligations(context.get("principal").userId),
    }),
  );
  app.patch("/v1/finances/recurring/:id", async (context) => {
    const input = {
      id: routeId(context),
      ...(await parseBody(context, updateFinanceRecurringObligationInputSchema)),
    };
    return act(context, "recurring_obligation", input, async () =>
      context.json({
        recurring: await finances.updateRecurringObligation(
          input.id,
          input,
          financeMutationContext(context),
        ),
      }),
    );
  });
  app.get("/v1/finances/forecast", async (context) =>
    context.json({ forecast: await finances.getForecast(context.get("principal").userId) }),
  );
  app.get("/v1/finances/alerts", async (context) =>
    context.json({ alerts: await finances.listAlerts(context.get("principal").userId) }),
  );
  app.post("/v1/finances/alerts/:id", async (context) => {
    const input = {
      id: routeId(context),
      ...(await parseBody(context, resolveFinanceAlertInputSchema)),
    };
    return act(context, "alert", input, async () =>
      context.json({
        alert: await finances.resolveAlert(input.id, input, financeMutationContext(context)),
      }),
    );
  });
  app.post("/v1/finances/insights/refresh", async (context) =>
    act(context, "alert", { operation: "refresh" }, async () =>
      context.json({
        result: await finances.refreshCashflowInsights(
          context.get("principal").userId,
          financeMutationContext(context),
        ),
      }),
    ),
  );
  app.get("/v1/finances/health", async (context) =>
    context.json({ health: await finances.getLedgerHealth(context.get("principal").userId) }),
  );
  app.get("/v1/finances/export", async (context) =>
    context.json({ export: await finances.exportData(context.get("principal").userId) }),
  );
  app.get("/v1/finances/budgets/pace", async (context) =>
    context.json({
      pace: await finances.getBudgetPace(
        context.get("principal").userId,
        financeBudgetPaceQuerySchema.parse(context.req.query()).period,
      ),
    }),
  );
  app.post(
    "/v1/finances/categories",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json({
        category: await finances.createCategory(
          await parseBody(context, createFinanceCategoryInputSchema),
          financeMutationContext(context),
        ),
      }),
  );
  app.get("/v1/finances/categories", async (context) =>
    context.json({ categories: await finances.listCategories(context.get("principal").userId) }),
  );
  app.get("/v1/finances/budgets/status", async (context) =>
    context.json({
      budgets: await finances.getBudgetStatus(
        context.get("principal").userId,
        financeBudgetStatusQuerySchema.parse(context.req.query()).month,
      ),
    }),
  );
  app.get("/v1/finances/merchants", async (context) =>
    context.json({
      merchants: await finances.listMerchants(
        context.get("principal").userId,
        financeMerchantQuerySchema.parse(context.req.query()).limit,
      ),
    }),
  );
  app.get("/v1/finances/rules", async (context) =>
    context.json(await finances.listFinanceRules(context.get("principal").userId)),
  );
  app.post("/v1/finances/rules/preview", async (context) =>
    context.json(
      await finances.previewFinanceRule(
        context.get("principal").userId,
        await parseBody(context, previewFinanceRuleInputSchema),
      ),
    ),
  );
  app.post("/v1/finances/rules", async (context) =>
    context.json(
      await finances.manageFinanceRule(
        await parseBody(context, manageFinanceRuleInputSchema),
        await financeContext(context),
      ),
    ),
  );
  app.get("/v1/finances/recurring-schedules", async (context) =>
    context.json(await finances.listFinanceRecurringSchedules(context.get("principal").userId)),
  );
  app.post("/v1/finances/recurring-schedules", async (context) =>
    context.json(
      await finances.confirmFinanceRecurringSchedule(
        await parseBody(context, confirmFinanceRecurringScheduleInputSchema),
        await financeContext(context),
      ),
      201,
    ),
  );
  app.get("/v1/finances/recurring-occurrences", async (context) => {
    const accountIds = context.req.query("accountIds");
    const query = financeRecurringOccurrencesQuerySchema.parse({
      from: context.req.query("from"),
      to: context.req.query("to"),
      ...(accountIds !== undefined ? { accountIds: accountIds ? accountIds.split(",") : [] } : {}),
    });
    return context.json(
      await finances.listFinanceRecurringOccurrences(context.get("principal").userId, query),
    );
  });
  app.post("/v1/finances/recurring-occurrence-matches", async (context) =>
    context.json(
      await finances.manageFinanceOccurrenceMatch(
        await parseBody(context, manageFinanceOccurrenceMatchInputSchema),
        await financeContext(context),
      ),
      201,
    ),
  );
  app.get("/v1/finances/balance-bases", async (context) => {
    const value = context.req.query("accountIds");
    const accountIds =
      value === undefined
        ? undefined
        : z
            .array(z.uuid())
            .max(100)
            .parse(value ? value.split(",") : []);
    return context.json(
      await finances.listFinanceBalanceBases(context.get("principal").userId, accountIds),
    );
  });
  app.post("/v1/finances/balance-bases", async (context) =>
    context.json(
      await finances.confirmFinanceBalanceBasis(
        await parseBody(context, confirmFinanceBalanceBasisInputSchema),
        await financeContext(context),
      ),
      201,
    ),
  );
  app.get("/v1/finances/balance-basis-sources", async (context) => {
    const value = context.req.query("accountIds");
    const query = financeBalanceBasisSourcesQuerySchema.parse(
      value === undefined ? {} : { accountIds: value ? value.split(",") : [] },
    );
    return context.json(
      await finances.listFinanceBalanceBasisSources(context.get("principal").userId, query),
    );
  });
  app.get("/v1/finances/cashflow-sources", async (context) => {
    const value = context.req.query("accountIds");
    const query = financeRecurringOccurrencesQuerySchema.parse({
      from: context.req.query("from"),
      to: context.req.query("to"),
      ...(value !== undefined ? { accountIds: value ? value.split(",") : [] } : {}),
    });
    return context.json(
      await finances.listFinanceCashflowSources(context.get("principal").userId, query),
    );
  });
  app.get("/v1/finances/cashflow-projection", async (context) => {
    const value = context.req.query("accountIds");
    const query = financeCashflowProjectionQuerySchema.parse({
      from: context.req.query("from"),
      to: context.req.query("to"),
      selectedIncomeStreamId: context.req.query("selectedIncomeStreamId") ?? null,
      ...(value !== undefined ? { accountIds: value ? value.split(",") : [] } : {}),
    });
    return context.json(
      await finances.getFinanceCashflowProjection(context.get("principal").userId, query),
    );
  });
  app.get("/v1/finances/recurring-items", async (context) =>
    context.json(await finances.listFinanceRecurringItems(context.get("principal").userId)),
  );
  app.post("/v1/finances/recurring-items", async (context) =>
    context.json(
      await finances.manageFinanceRecurringItem(
        await parseBody(context, manageFinanceRecurringItemInputSchema),
        await financeContext(context),
      ),
    ),
  );
  app.patch("/v1/finances/merchants/:id", async (context) => {
    const input = await parseBody(context, updateFinanceMerchantInputSchema);
    const actionInput = { id: routeId(context), displayName: input.displayName };
    return act(context, "merchant", actionInput, async () =>
      context.json({
        merchant: await finances.updateMerchant(
          actionInput.id,
          { displayName: actionInput.displayName },
          financeMutationContext(context),
        ),
      }),
    );
  });
  app.patch("/v1/finances/merchants/:id/canonical", async (context) =>
    context.json(
      await finances.updateFinanceMerchant(
        routeId(context),
        await parseBody(
          context,
          updateFinanceMerchantInputSchema.extend({
            idempotencyKey: z.string().trim().min(1).max(200),
          }),
        ),
        await financeContext(context),
      ),
    ),
  );
  app.post("/v1/finances/merchants/merge", async (context) => {
    const input = await parseBody(context, mergeFinanceMerchantsInputSchema);
    return act(context, "merchant", input, async () =>
      context.json({
        merchant: await finances.mergeMerchants(input, financeMutationContext(context)),
      }),
    );
  });
  app.post("/v1/finances/merchants/merge/canonical", async (context) =>
    context.json(
      await finances.mergeFinanceMerchantRecords(
        await parseBody(
          context,
          mergeFinanceMerchantsInputSchema.and(
            z.object({ idempotencyKey: z.string().trim().min(1).max(200) }),
          ),
        ),
        await financeContext(context),
      ),
    ),
  );
  app.get("/v1/finances/transactions", async (context) =>
    context.json(
      await finances.listTransactions(
        context.get("principal").userId,
        financeTransactionQuerySchema.parse(context.req.query()),
      ),
    ),
  );
  app.get("/v1/finances/transactions/:id", async (context) =>
    context.json(
      await finances.getFinanceTransaction(
        context.get("principal").userId,
        context.req.param("id"),
      ),
    ),
  );
  app.post("/v1/finances/transactions/:id/receipt-review", async (context) => {
    context.header("Cache-Control", "no-store");
    const principal = context.get("principal");
    const input = await parseBody(context, financeReceiptReviewInputSchema);
    if (input.searchMail && !principal.scopes.has("mail:read"))
      throw new AppError("forbidden", "Mail read access is required.");
    return context.json({
      review: await finances.reviewReceipt(principal, routeId(context), input),
    });
  });
  app.post("/v1/finances/transactions/:id/remove", async (context) => {
    const input = await parseBody(context, removeFinanceTransactionInputSchema);
    return context.json(
      await finances.removeFinanceTransaction(
        routeId(context),
        input,
        await financeContext(context),
      ),
    );
  });
  app.post("/v1/finances/transactions/split", async (context) => {
    const input = await parseBody(context, splitFinanceTransactionInputSchema);
    requireEditRevision(input);
    return context.json(
      await finances.splitFinanceTransaction(input, await financeContext(context)),
    );
  });
  app.post("/v1/finances/transactions/classify", async (context) => {
    const input = await parseBody(context, classifyFinanceTransactionsInputSchema);
    for (const classification of input.classifications) requireEditRevision(classification);
    return context.json(
      await finances.classifyFinanceTransactions(
        input.classifications,
        input.idempotencyKey,
        await financeContext(context),
      ),
    );
  });
  app.post("/v1/finances/transactions/link", async (context) =>
    context.json(
      await finances.linkFinanceTransactions(
        await parseBody(context, linkFinanceTransactionsInputSchema),
        await financeContext(context),
      ),
    ),
  );
  const pageOffset = (context: Context<AppEnv>) =>
    z.coerce
      .number()
      .int()
      .min(0)
      .max(1_000_000)
      .parse(context.req.query("offset") ?? 0);
  app.get("/v1/finances/review", async (context) =>
    context.json(
      await finances.listReviewQueuePage(context.get("principal").userId, {
        id: idSchema.optional().parse(context.req.query("id")),
        limit: financeTransactionQuerySchema.shape.limit.parse(context.req.query("limit") ?? 50),
        offset: pageOffset(context),
      }),
    ),
  );
  app.get("/v1/finances/inbox", async (context) =>
    context.json(await finances.getFinanceInbox(context.get("principal").userId)),
  );
  app.get("/v1/finances/inbox/history", async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json(
      await finances.listFinanceReviewHistory(
        context.get("principal").userId,
        financeReviewHistoryQuerySchema.parse(context.req.query()),
      ),
    );
  });
  app.get("/v1/finances/inbox/history/:id", async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json(
      await finances.getFinanceReviewHistoryItem(context.get("principal").userId, routeId(context)),
    );
  });
  app.get("/v1/finances/maintenance", async (context) =>
    context.json(
      await canonicalMaintenance().history(
        context.get("principal").userId,
        financeMaintenanceHistoryQuerySchema.parse(context.req.query()),
      ),
    ),
  );
  app.post("/v1/finances/inbox/:id/answer", async (context) => {
    const input = await parseBody(context, answerFinanceReviewInputSchema);
    if (!input.expectedRevision || !input.expectedTransactionRevision)
      throw new AppError(
        "conflict",
        "Reload this Finance decision and its transaction before answering.",
      );
    return context.json(
      await finances.answerFinanceReview(
        context.req.param("id"),
        input,
        await financeContext(context),
      ),
    );
  });
  app.post("/v1/finances/inbox/:id/undo", async (context) =>
    context.json(
      await finances.undoFinanceReviewAnswer(
        routeId(context),
        await parseBody(context, undoFinanceReviewAnswerInputSchema),
        await financeContext(context),
      ),
    ),
  );
  // Proposal generation never mutates the ledger, so it remains available on both verbs.
  const proposeCategorizations = async (context: Context<AppEnv>) => {
    const page = await finances.proposeCategorizations(
      context.get("principal").userId,
      financeTransactionQuerySchema.parse(context.req.query()),
    );
    return context.json({ nextCursor: page.nextCursor, proposals: page.items });
  };
  app.post("/v1/finances/categorizations/propose", proposeCategorizations);
  app.get("/v1/finances/categorizations/propose", proposeCategorizations);
  app.post("/v1/finances/categorizations/apply", async (context) => {
    const input = await parseBody(context, applyFinanceCategorizationsInputSchema);
    for (const decision of input.decisions) requireEditRevision(decision);
    return act(context, "categorization", input, async () =>
      context.json({
        results: await finances.applyCategorizations(input, financeMutationContext(context)),
      }),
    );
  });
  app.post(
    "/v1/finances/review/:id",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) => {
      const body = await parseBody(context, financeReviewDecisionInputSchema);
      if (body.action !== "defer") requireEditRevision(body);
      return context.json({
        result: await finances.resolveReview(
          routeId(context),
          body,
          financeMutationContext(context),
        ),
      });
    },
  );
  // A page of pending items carries the pending total; an exact id lookup does not.
  app.get("/v1/finances/action-reviews", async (context) => {
    const userId = context.get("principal").userId;
    const limit = financeTransactionQuerySchema.shape.limit.parse(context.req.query("limit") ?? 50);
    const id = idSchema.optional().parse(context.req.query("id"));
    const after = idSchema.optional().parse(context.req.query("after"));
    return context.json(
      id
        ? { reviews: await requireActions().listReviews(userId, limit, id, after) }
        : await requireActions().listReviewsPage(userId, limit, after),
    );
  });
  app.get("/v1/finances/questions", async (context) => {
    const userId = context.get("principal").userId;
    const limit = financeTransactionQuerySchema.shape.limit.parse(context.req.query("limit") ?? 50);
    const id = idSchema.optional().parse(context.req.query("id"));
    const after = idSchema.optional().parse(context.req.query("after"));
    return context.json(
      id
        ? { questions: await requireActions().listQuestions(userId, limit, id, after) }
        : await requireActions().listQuestionsPage(userId, limit, after),
    );
  });
  app.get("/v1/finances/action-reviews/:id/manifest", async (context) =>
    context.json(
      await requireActions().readReviewManifest(
        routeId(context),
        context.get("principal"),
        z.string().max(256).optional().parse(context.req.query("cursor")),
      ),
    ),
  );
  app.post(
    "/v1/finances/action-reviews/:id/approve",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json({
        outcome: await requireActions().approve(routeId(context), {
          ...financeMutationContext(context),
          ...(await parseOptionalBody(
            context,
            z.object({ manifestProof: z.string().max(256).optional() }).strict(),
          )),
        }),
      }),
  );
  app.post(
    "/v1/finances/action-reviews/:id/dismiss",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json({
        review: await requireActions().dismiss(routeId(context), financeMutationContext(context)),
      }),
  );
  app.post("/v1/finances/questions/:id/answer", async (context) => {
    const { answer, expectedQuestionRevision } = await parseBody(
      context,
      z
        .object({
          expectedQuestionRevision: z.string().regex(/^[0-9a-f]{64}$/),
          answer: z
            .string()
            .trim()
            .min(1)
            .max(4_000)
            .refine((value) => value.length <= 4_000, "Answer exceeds the length limit."),
        })
        .strict(),
    );
    return context.json({
      outcome: await requireActions().answerQuestion(routeId(context), answer, {
        ...financeMutationContext(context),
        expectedQuestionRevision,
      }),
    });
  });
  app.post(
    "/v1/finances/accounts",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json(
        {
          account: await finances.createAccount(
            await parseBody(context, createFinanceAccountInputSchema),
            mutationContext(context),
          ),
        },
        201,
      ),
  );
  app.get("/v1/finances/accounts", async (context) =>
    context.json(
      await finances.listFinanceAccounts(
        context.get("principal").userId,
        financeAccountQuerySchema.parse(context.req.query()),
        context.get("principal").actorType === "user",
      ),
    ),
  );
  app.delete(
    "/v1/finances/accounts/:id",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) => {
      await finances.deleteAccount(routeId(context), mutationContext(context));
      return context.body(null, 204);
    },
  );
  app.post("/v1/finances/transactions", async (context) => {
    const input = await parseBody(context, createFinanceTransactionInputSchema);
    return act(context, "transaction", input, async () =>
      context.json(
        { transaction: await finances.createTransaction(input, financeMutationContext(context)) },
        201,
      ),
    );
  });
  app.put("/v1/finances/transactions/:id/attention", async (context) =>
    context.json({
      item: await finances.upsertAttentionItem(
        routeId(context),
        await parseBody(context, upsertFinanceAttentionItemInputSchema),
        mutationContext(context),
      ),
    }),
  );
  app.patch("/v1/finances/transactions/:id", async (context) => {
    const body = await parseBody(context, updateFinanceTransactionInputSchema);
    requireEditRevision(body);
    const input = { id: routeId(context), ...body };
    return act(context, "transaction", input, async () =>
      context.json({
        transaction: await finances.updateTransaction(
          input.id,
          body,
          financeMutationContext(context),
        ),
      }),
    );
  });
  app.patch("/v1/finances/transactions/:id/canonical", async (context) => {
    const body = await parseBody(
      context,
      updateFinanceTransactionInputSchema.and(
        z.object({ idempotencyKey: z.string().trim().min(1).max(200) }),
      ),
    );
    requireEditRevision(body);
    return context.json(
      await finances.updateFinanceTransaction(
        routeId(context),
        body,
        await financeContext(context),
      ),
    );
  });
  app.put("/v1/finances/transactions/:id/breakdown", async (context) => {
    const body = await parseBody(context, setFinanceTransactionBreakdownInputSchema);
    requireEditRevision(body);
    const input = { id: routeId(context), ...body };
    return act(context, "transaction_breakdown", input, async () =>
      context.json({
        transaction: await finances.setTransactionBreakdown(
          input.id,
          body,
          financeMutationContext(context),
        ),
      }),
    );
  });
  app.get("/v1/finances/reimbursements", async (context) =>
    context.json({
      reimbursements: await finances.listReimbursements(context.get("principal").userId),
    }),
  );
  app.post("/v1/finances/creations/recover", async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json(
      await finances.recoverFinanceCreation(
        await parseBody(context, financeCreationIntentSchema),
        await financeContext(context),
      ),
    );
  });
  app.post("/v1/finances/setup/budget/recover", async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json(
      await finances.recoverFinanceSetupBudget(
        await parseBody(context, financeSetupBudgetIntentSchema),
        await financeContext(context),
      ),
    );
  });
  app.get("/v1/finances/budget-plans", async (context) =>
    context.json(
      await finances.getFinanceBudget(context.get("principal").userId, context.req.query("planId")),
    ),
  );
  app.post("/v1/finances/budget-plans", async (context) =>
    context.json(
      await finances.createFinanceBudget(
        await parseBody(context, createFinanceBudgetVersionInputSchema),
        await financeContext(context),
      ),
      201,
    ),
  );
  app.post("/v1/finances/budget-plans/:id/revisions", async (context) => {
    const body = await parseBody(context, z.record(z.string(), z.unknown()));
    return context.json(
      await finances.reviseFinanceBudget(
        reviseFinanceBudgetInputSchema.parse({
          ...(body as Record<string, unknown>),
          planId: context.req.param("id"),
        }),
        await financeContext(context),
      ),
      201,
    );
  });
  app.post("/v1/finances/budget-versions/:id/approve", async (context) => {
    const body = await parseBody(context, z.record(z.string(), z.unknown()));
    return context.json(
      await finances.approveFinanceBudget(
        approveFinanceBudgetInputSchema.parse({
          ...(body as Record<string, unknown>),
          budgetVersionId: context.req.param("id"),
        }),
        await financeContext(context),
      ),
    );
  });
  app.get("/v1/finances/budget-status", async (context) =>
    context.json(await finances.getFinanceBudgetStatus(context.get("principal").userId)),
  );
  app.get("/v1/finances/budget/rollover", async (context) => {
    context.header("Cache-Control", "no-store");
    const query = financeBudgetRolloverQuerySchema.parse(context.req.query());
    return context.json(
      await finances.getFinanceBudgetRollover(context.get("principal").userId, query.month),
    );
  });
  app.get("/v1/finances/goals", async (context) =>
    context.json(await finances.listFinanceGoals(context.get("principal").userId)),
  );
  app.post("/v1/finances/goals", async (context) =>
    context.json(
      await finances.manageFinanceGoal(
        await parseBody(context, manageFinanceGoalInputSchema),
        await financeContext(context),
      ),
      201,
    ),
  );
  app.patch("/v1/finances/goals/:id", async (context) => {
    const body = await parseBody(context, z.record(z.string(), z.unknown()));
    return context.json(
      await finances.manageFinanceGoal(
        manageFinanceGoalInputSchema.parse({
          ...(body as Record<string, unknown>),
          goalId: context.req.param("id"),
          operation: "update",
        }),
        await financeContext(context),
      ),
    );
  });
  app.delete("/v1/finances/goals/:id", async (context) => {
    const body = await parseBody(context, z.record(z.string(), z.unknown()));
    return context.json(
      await finances.manageFinanceGoal(
        manageFinanceGoalInputSchema.parse({
          ...(body as Record<string, unknown>),
          goalId: context.req.param("id"),
          operation: "remove",
        }),
        await financeContext(context),
      ),
    );
  });
  app.post("/v1/finances/reimbursements/reconcile", async (context) => {
    const input = await parseBody(context, reconcileFinanceReimbursementInputSchema);
    return act(context, "reimbursement", input, async () =>
      context.json({
        reimbursement: await finances.reconcileReimbursement(
          input,
          financeMutationContext(context),
        ),
      }),
    );
  });
  app.post("/v1/finances/reimbursements/:id/cancel", async (context) => {
    const body = await parseBody(
      context,
      cancelFinanceReimbursementInputSchema.omit({
        reimbursementId: true,
        operation: true,
      }),
    );
    const input = { ...body, operation: "cancel" as const, reimbursementId: routeId(context) };
    return act(context, "reimbursement", input, async () =>
      context.json({
        reimbursement: await finances.reconcileReimbursement(
          input,
          financeMutationContext(context),
        ),
      }),
    );
  });
  app.post("/v1/finances/budgets", async (context) => {
    const input = await parseBody(context, createFinanceBudgetInputSchema);
    const outcome = await requireActions().performDirect(
      "budget_plan",
      input,
      financeMutationContext(context),
    );
    return context.json(outcome, outcome.status === "pending_review" ? 202 : 200);
  });
  app.get("/v1/finances/budget-buckets", async (context) =>
    context.json(
      await finances.listFinanceBudgetBuckets(
        context.get("principal").userId,
        financeBudgetBucketQuerySchema.parse(context.req.query()),
      ),
    ),
  );
  app.post("/v1/finances/budget-buckets", async (context) => {
    const input = await parseBody(context, createFinanceBudgetBucketInputSchema);
    return act(context, "budget_plan", { ...input, operation: "create" }, async () => {
      const authorization = await financeContext(context);
      return context.json(
        await finances.mutateFinanceBudgetBucket(input, {
          principal: {
            actorId: authorization.actorId,
            actorType: authorization.actorType,
            userId: context.get("principal").userId,
          },
          requestId: context.get("requestId"),
        }),
        201,
      );
    });
  });
  app.patch("/v1/finances/budget-buckets/:id", async (context) => {
    const body = await parseBody(context, z.record(z.string(), z.unknown()));
    const fullInput = updateFinanceBudgetBucketInputSchema.parse({
      ...body,
      bucketId: routeId(context),
    });
    return act(context, "budget_plan", { ...fullInput, operation: "update" }, async () => {
      const authorization = await financeContext(context);
      return context.json(
        await finances.mutateFinanceBudgetBucket(fullInput, {
          principal: {
            actorId: authorization.actorId,
            actorType: authorization.actorType,
            userId: context.get("principal").userId,
          },
          requestId: context.get("requestId"),
        }),
      );
    });
  });
  app.get("/v1/finances/plaid/status", async (context) =>
    context.json({
      available: finances.plaidAvailable(),
      environment: finances.plaidEnvironment(),
    }),
  );
  // Opening Finances asks the scheduler for /transactions/sync of stale Items. It never calls
  // Plaid inline, never uses the paid /transactions/refresh and cannot override backoff.
  app.post("/v1/finances/sync-requests", requireHuman, async (context) =>
    context.json(
      { result: await finances.requestFinanceSyncOnOpen(context.get("principal").userId) },
      202,
    ),
  );
  app.post("/v1/finances/plaid/link-token", requireHuman, async (context) => {
    const input = context.req.header("content-type")?.includes("application/json")
      ? await parseBody(
          context,
          z.object({ accountId: idSchema.optional(), client: z.literal("ios").optional() }),
        )
      : {};
    context.header("Cache-Control", "no-store");
    return context.json(
      await finances.createPlaidLinkToken(context.get("principal"), input.accountId, input.client),
    );
  });
  app.post(
    "/v1/finances/accounts/:id/reconnect",
    requireHuman,
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json(
        await finances.completePlaidReconnect(
          routeId(context),
          await parseBody(context, z.object({ idempotencyKey: z.string().trim().min(1).max(200) })),
          await financeContext(context),
        ),
      ),
  );
  app.post("/v1/finances/plaid/exchange", requireHuman, async (context) =>
    context.json(
      {
        accounts: await finances.exchangePlaidToken(
          await parseBody(context, exchangePlaidTokenInputSchema),
          mutationContext(context),
        ),
      },
      201,
    ),
  );
  app.post(
    "/v1/finances/accounts/:id/sync",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json({
        result: await finances.syncPlaidAccount(routeId(context), mutationContext(context)),
      }),
  );
  app.get("/v1/finances/account-connections", async (context) =>
    context.json(await finances.listRecoverableFinanceConnections(context.get("principal").userId)),
  );
  app.get("/v1/finances/account-connections/:id", async (context) =>
    context.json(
      await finances.getFinanceAccountConnection(
        context.get("principal").userId,
        context.req.param("id"),
      ),
    ),
  );
  app.post(
    "/v1/finances/account-connections/:id/complete",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json(
        await finances.completeFinanceAccountConnection(
          routeId(context),
          await financeContext(context),
        ),
      ),
  );
  app.post("/v1/finances/account-connections", async (context) =>
    context.json(
      await finances.startFinanceAccountConnection(
        await parseBody(context, startFinanceAccountConnectionInputSchema),
        await financeContext(context),
      ),
    ),
  );
  app.patch("/v1/finances/accounts/:id", async (context) =>
    context.json(
      await finances.updateFinanceAccount(
        context.req.param("id"),
        await parseBody(context, updateFinanceAccountInputSchema),
        await financeContext(context),
      ),
    ),
  );
  app.get("/v1/finances/accounts/:id/duplicate-preview", async (context) =>
    context.json(
      await finances.previewFinanceAccountDuplicate(
        routeId(context),
        idSchema.parse(context.req.query("keepAccountId")),
        await financeContext(context),
      ),
    ),
  );
  app.post(
    "/v1/finances/accounts/:id/resolve-duplicate",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json(
        await finances.resolveFinanceAccountDuplicate(
          routeId(context),
          await parseBody(context, resolveFinanceAccountDuplicateInputSchema),
          await financeContext(context),
        ),
      ),
  );
  app.post(
    "/v1/finances/accounts/:id/disconnect",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) => {
      const input = await parseBody(context, disconnectFinanceAccountInputSchema);
      return context.json(
        await finances.disconnectFinanceAccount(
          context.req.param("id"),
          input.idempotencyKey,
          await financeContext(context),
          input.closed ?? false,
        ),
      );
    },
  );
  app.post("/v1/finances/accounts/:id/import/preview", async (context) => {
    const input = await parseBody(context, financeCsvImportInputSchema);
    return context.json(
      await finances.previewCsv(context.get("principal").userId, {
        ...input,
        accountId: routeId(context),
      }),
    );
  });
  app.post("/v1/finances/accounts/:id/import", async (context) => {
    const input = await parseBody(context, financeCsvImportInputSchema);
    return context.json(
      {
        result: await finances.importCsv(
          { ...input, accountId: routeId(context) },
          mutationContext(context),
        ),
      },
      201,
    );
  });
  app.post("/v1/finances/accounts/:id/import/canonical", async (context) => {
    const input = await parseBody(
      context,
      financeCsvImportInputSchema.extend({
        idempotencyKey: z.string().trim().min(1).max(200),
      }),
    );
    return context.json(
      await finances.importFinanceTransactions(
        { ...input, accountId: routeId(context) },
        await financeContext(context),
      ),
      201,
    );
  });
}
