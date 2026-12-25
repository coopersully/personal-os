import { createHash, randomUUID } from "node:crypto";
import {
  auditEvents,
  type Database,
  executionPolicySettings,
  financeAccounts,
  financeAgentActionReviews,
  financeAlerts,
  financeBudgetBuckets,
  financeBudgetPlans,
  financeBudgets,
  financeCategories,
  financeCategoryRules,
  financeClassificationDecisions,
  financeIncomeStreams,
  financeLedgerChallenges,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financeMaintenanceExecutionBindings,
  financeMerchants,
  financeProfiles,
  financeProfileVersions,
  financeRecurringObligations,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactions,
  goals,
  workspaceMaintenanceRuns,
  workspaceMaintenanceSteps,
} from "@personal-os/database";
import {
  applyFinanceCategorizationsInputSchema,
  createFinanceBudgetInputSchema,
  createFinanceTransactionInputSchema,
  type FinanceActionKind,
  type FinanceActionOutcome,
  type FinanceActionReview,
  type FinanceMaintenanceCandidateItemDraft,
  type FinancePendingActionReview,
  type FinanceQuestion,
  type FinanceRulePreview,
  type FinanceSafeChange,
  financeActionKindSchema,
  financeActionReviewSchema,
  financeConversationCausalClaimSchema,
  financeMaintenanceCandidateItemDraftSchema,
  financeProviderSourceActionInputSchema,
  financeReimbursementQuestionAnswerSchema,
  idSchema,
  isExpectedAnswerValue,
  type MaterialSourceReference,
  manageFinanceBudgetBucketInputSchema,
  mergeFinanceMerchantsInputSchema,
  reconcileFinanceReimbursementInputSchema,
  resolveFinanceAlertInputSchema,
  setFinanceBudgetPlanInputSchema,
  setFinanceTransactionBreakdownInputSchema,
  toCents,
  type UpdateFinanceIncomeStreamInput,
  updateFinanceIncomeStreamInputSchema,
  updateFinanceMerchantInputSchema,
  updateFinanceProfileInputSchema,
  updateFinanceRecurringObligationInputSchema,
  updateFinanceTransactionInputSchema,
} from "@personal-os/domain";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { AppError } from "./errors.js";
import {
  financeQuestionRevision,
  projectFinanceActionQuestion,
  type UnreadableFinanceQuestion,
  unreadableFinanceQuestion,
} from "./finance/action-question-projection.js";
import { isActiveBudgetAction } from "./finance/budget-authority.js";
import { monthlyBudgetImpact } from "./finance/budget-impact.js";
import { commitFinanceCandidateEffects } from "./finance/candidate-effect-receipt.js";
import { lockFinanceEffectOwner } from "./finance/conversation-causality.js";
import {
  type FinanceExecutionFence,
  loadCandidateExecutionPrincipal,
} from "./finance/execution-binding.js";
import {
  guardFinanceExecutionTransaction,
  requireFinanceExecutionGuard,
  withFinanceExecutionOwner,
} from "./finance/execution-owner-guard.js";
import { reservedLedgerTransactions } from "./finance/ledger-relationships.js";
import { createFinanceMaintenanceControlRecovery } from "./finance/maintenance-control-recovery.js";
import { normalizedMerchant as normalizedMerchantRuleKey } from "./finance/merchant-identity.js";
import { readFinancePlanningDate } from "./finance/posting-day.js";
import { financeQuestionLimit } from "./finance/question-limit.js";
import { findClaimReplay } from "./finance/reimbursement-create-replay.js";
import {
  directReviewManifest,
  reviewManifest,
  reviewManifestDigest,
} from "./finance/review-manifest.js";
import { loadRulePreviews, previewRule } from "./finance/rule-preview.js";
import {
  financeActionFingerprint,
  financeCandidateActionFingerprint,
  stableFinanceActionInput,
} from "./finance-action-identity.js";
import { evaluateMerchantEvidence } from "./finance-merchant-evidence.js";
import { profileMonthlyNet, reliableMonthlyCapacity } from "./finance-planning.js";
import {
  isPostedCredit,
  reimbursementTimezone,
  requireReceiptEligibility,
} from "./finance-reimbursement-eligibility.js";
import {
  lockReimbursementCases,
  lockReimbursementMatches,
  lockReimbursementTopology,
} from "./finance-reimbursement-locks.js";
import { deriveReimbursementStatus } from "./finance-reimbursement-service.js";
import type { createFinanceService } from "./finance-service.js";
import type { Principal } from "./types.js";
import { requireWorkspaceExecution } from "./workspace-execution.js";

type SourceAcquisition = Parameters<
  ReturnType<typeof createFinanceService>["applyProviderSourceFacts"]
>[0];
type MutationContext = {
  sourceFactsSessionHash?: string;
  sourceFactsAcquisition?: SourceAcquisition;
  sourceFactsHash?: string;
  financeExecution?: FinanceExecutionFence;
  principal: Principal;
  requestId: string;
};

export type SupportedActionKind = Extract<
  FinanceActionKind,
  | "alert"
  | "budget_plan"
  | "categorization"
  | "income_stream"
  | "merchant"
  | "profile"
  | "recurring_obligation"
  | "reimbursement"
  | "transaction"
  | "transaction_breakdown"
>;

// The execution owner/token guard, when required, comes first. Ledger writers
// then serialize on the owner's topology before policy rows, review rows,
// semantic keys or any account/transaction locks. Maintenance can mix action
// kinds, so it must take the same lock before it reads the first item.
async function lockActionLedger(executor: FinanceExecutor, userId: string, kind: unknown) {
  if (
    kind === "transaction" ||
    kind === "transaction_breakdown" ||
    kind === "categorization" ||
    kind === "reimbursement" ||
    kind === "alert" ||
    kind === "maintenance_turn"
  )
    await lockReimbursementTopology(executor, userId);
}

type PreparedAction = {
  actionKind: SupportedActionKind;
  expectedRevision: string | null;
  fingerprint: string;
  input: Record<string, unknown>;
  rationale: string;
  safeChanges: FinanceSafeChange[];
  assumptions: string[];
  sourceRefs: MaterialSourceReference[];
  semanticTargetKeys: string[];
};

type StoredPayload = {
  input: Record<string, unknown>;
  rationale: string;
  result?: unknown;
  assumptions?: string[];
};

type FinanceActionServiceOptions = {
  reviewSigningKey?: string;
  db: Database;
  finances: ReturnType<typeof createFinanceService>;
  now: () => Date;
};

type FinanceExecutor = Pick<Database, "delete" | "execute" | "insert" | "select" | "update">;
type TransactionalWriter = (...args: unknown[]) => Promise<unknown>;

function snapshotRevision(value: unknown): string {
  return createHash("sha256").update(stableFinanceActionInput(value)).digest("hex");
}

function localSource(id: string, revision: string | null): MaterialSourceReference {
  return { accountId: null, provider: "local", remoteId: id, revision, sourceType: "local" };
}

export { normalizedMerchantRuleKey };

function transactionSource(
  transaction: typeof financeTransactions.$inferSelect,
  account: typeof financeAccounts.$inferSelect,
): MaterialSourceReference {
  const provider = account.provider === "manual" ? "local" : account.provider;
  return {
    accountId: account.id,
    provider,
    remoteId: provider === "local" ? transaction.id : transaction.providerTransactionId,
    revision: transaction.updatedAt.toISOString(),
    sourceType: "finance_transaction",
  };
}

export function profileProjection(
  existing: typeof financeProfiles.$inferSelect | undefined,
  input: Record<string, unknown>,
): string {
  const before = existing ?? null;
  const changes: string[] = [];
  const field = (name: string, label: string, format = (value: unknown) => String(value)) => {
    const oldValue = before?.[name as keyof typeof before];
    const newValue = input[name];
    if (newValue === undefined || (oldValue ?? null) === (newValue ?? null)) return;
    changes.push(
      `${label} ${oldValue == null ? "unset" : format(oldValue)} → ${newValue == null ? "unset" : format(newValue)}`,
    );
  };
  const privateField = (name: string, label: string) => {
    if (
      input[name] !== undefined &&
      (input[name] ?? null) !== (before?.[name as keyof typeof before] ?? null)
    )
      changes.push(`${label} updated.`);
  };
  privateField("employer", "employer");
  privateField("role", "role");
  field("employmentType", "employment", (value) => String(value).replaceAll("_", " "));
  field("payFrequency", "pay frequency", (value) => String(value));
  field("nextPayday", "next payday");
  field("payAccountId", "pay account", (value) => (value == null ? "unset" : "selected account"));
  field("housingStatus", "housing status", (value) => String(value).replaceAll("_", " "));
  field("investmentRiskCapacity", "risk capacity", (value) => String(value).replaceAll("_", " "));
  field("investmentRiskWillingness", "risk willingness", (value) =>
    String(value).replaceAll("_", " "),
  );
  field("reserveTargetMonths", "reserve target", (value) =>
    value == null ? "unset" : `${String(value)} months`,
  );
  const moneyField = (name: string, label: string, beforeCents: number | null | undefined) => {
    const newValue = input[name];
    const oldValue = beforeCents == null ? null : beforeCents / 100;
    if (newValue === undefined || (oldValue ?? null) === (newValue ?? null)) return;
    const format = (value: number | null) => (value == null ? "unset" : `$${value.toFixed(2)}`);
    changes.push(`${label} ${format(oldValue)} → ${format(newValue as number | null)}`);
  };
  moneyField("expectedNetPay", "net pay", before?.expectedNetPay);
  moneyField("grossAnnualIncome", "annual income", before?.grossAnnualIncome);
  moneyField("monthlyHousingCost", "housing cost", before?.monthlyHousingCost);
  field("householdSize", "household size");
  field("dependents", "dependents");
  return `Update profile effective ${String(input.effectiveDate)}${changes.length ? `: ${changes.join("; ")}.` : "."}`;
}

function assertNever(value: never): never {
  throw new AppError("invalid_request", `Unsupported Finance action kind: ${String(value)}.`);
}

export function supportedActionKind(value: unknown): SupportedActionKind {
  const actionKind = financeActionKindSchema.parse(value);
  if (
    ![
      "alert",
      "budget_plan",
      "categorization",
      "income_stream",
      "merchant",
      "profile",
      "recurring_obligation",
      "reimbursement",
      "transaction",
      "transaction_breakdown",
    ].includes(actionKind)
  ) {
    throw new AppError("invalid_request", "The stored Finance action kind cannot be resumed.");
  }
  return actionKind as SupportedActionKind;
}
export function semanticTargetKeys(
  actionKind: SupportedActionKind,
  input: Record<string, unknown>,
) {
  const ids = (value: unknown) => (Array.isArray(value) ? value.map(String).sort() : []);
  switch (actionKind) {
    case "profile":
      return [`profile:${String(input.effectiveDate)}`];
    case "budget_plan":
      // A one-category budget changes the same monthly capacity and replacement
      // set as a complete plan. Keeping one key prevents cross-variant reviews
      // from being approved against stale budget-month state.
      return [
        "month" in input
          ? `budget-month:${String(input.month)}`
          : "bucketId" in input
            ? `budget-bucket:${String(input.bucketId)}`
            : `finance-budget-buckets:${String(input.userId ?? "")}`,
      ];
    case "categorization":
      return ids(
        (input.decisions as Array<Record<string, unknown>> | undefined)?.map(
          (item) => item.transactionId,
        ),
      );
    case "merchant":
      return "sourceMerchantId" in input
        ? ids([input.sourceMerchantId, input.targetMerchantId]).map((id) => `merchant:${id}`)
        : [`merchant:${String(input.id)}`];
    case "recurring_obligation":
      return [`recurring:${String(input.id)}`];
    case "alert":
      return [input.operation === "refresh" ? "alert:refresh" : `alert:${String(input.id)}`];
    case "transaction":
      if (input.operation === "admit_source_facts") {
        const parsed = financeProviderSourceActionInputSchema.safeParse(input);
        return parsed.success
          ? parsed.data.targets.map((target) => `transaction:${target.transactionId}`)
          : [];
      }
      return [
        "accountId" in input
          ? `transaction-create:${String(input.accountId)}:${String(input.date)}:${String(input.merchant)}`
          : `transaction:${String(input.id)}`,
      ];
    case "transaction_breakdown":
      return [`transaction:${String(input.id)}`];
    case "income_stream":
      return [`income:${String(input.id)}`];
    case "reimbursement":
      return [
        input.operation === "create"
          ? `allocation:${String(input.allocationId)}`
          : `reimbursement:${String(input.reimbursementId)}`,
        ...(input.operation === "match_credit"
          ? [`credit:${String(input.creditTransactionId)}`]
          : []),
      ];
  }
}

type ExpectedAnswer = FinanceQuestion["expectedAnswer"][number];

function expectedAnswer(
  name: string,
  type: ExpectedAnswer["type"],
  options: Partial<Pick<ExpectedAnswer, "choices" | "example" | "nullable">> = {},
): ExpectedAnswer {
  const { nullable = false, ...metadata } = options;
  return { name, nullable, required: true, type, ...metadata };
}

const profileValidationAnswers: Record<string, ExpectedAnswer> = {
  dependents: expectedAnswer("dependents", "number", { example: "0 to 20", nullable: true }),
  effectiveDate: expectedAnswer("effectiveDate", "string", { example: "YYYY-MM-DD" }),
  employer: expectedAnswer("employer", "string", {
    example: "Up to 160 characters",
    nullable: true,
  }),
  employmentType: expectedAnswer("employmentType", "string", {
    choices: ["contract", "full_time", "part_time", "self_employed", "unemployed"],
    nullable: true,
  }),
  expectedNetPay: expectedAnswer("expectedNetPay", "number", {
    example: "0 to 100000000",
    nullable: true,
  }),
  grossAnnualIncome: expectedAnswer("grossAnnualIncome", "number", {
    example: "0 to 100000000",
    nullable: true,
  }),
  householdSize: expectedAnswer("householdSize", "number", { example: "1 to 50", nullable: true }),
  housingStatus: expectedAnswer("housingStatus", "string", {
    choices: ["owning", "renting", "shared", "other"],
    nullable: true,
  }),
  investmentRiskCapacity: expectedAnswer("investmentRiskCapacity", "string", {
    choices: ["low", "moderate", "high"],
    nullable: true,
  }),
  investmentRiskWillingness: expectedAnswer("investmentRiskWillingness", "string", {
    choices: ["conservative", "balanced", "growth"],
    nullable: true,
  }),
  monthlyHousingCost: expectedAnswer("monthlyHousingCost", "number", {
    example: "0 to 100000000",
    nullable: true,
  }),
  nextPayday: expectedAnswer("nextPayday", "string", { example: "YYYY-MM-DD", nullable: true }),
  payAccountId: expectedAnswer("payAccountId", "string", { example: "Account ID", nullable: true }),
  payFrequency: expectedAnswer("payFrequency", "string", {
    choices: ["biweekly", "irregular", "monthly", "semimonthly", "weekly"],
    nullable: true,
  }),
  reserveTargetMonths: expectedAnswer("reserveTargetMonths", "number", {
    example: "More than 0 to 60",
    nullable: true,
  }),
  role: expectedAnswer("role", "string", { example: "Up to 160 characters", nullable: true }),
};

const bucketValidationAnswers: Record<string, ExpectedAnswer> = {
  bucketId: expectedAnswer("bucketId", "string"),
  categoryIds: expectedAnswer("categoryIds", "string_array"),
  description: expectedAnswer("description", "string", { nullable: true }),
  expectedVersion: expectedAnswer("expectedVersion", "number"),
  idempotencyKey: expectedAnswer("idempotencyKey", "string"),
  name: expectedAnswer("name", "string"),
  position: expectedAnswer("position", "number"),
};

function bucketValidationAnswerFields(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey> }>,
): ExpectedAnswer[] {
  const fields = new Set(
    issues
      .map((issue) => issue.path[0])
      .filter((field): field is string => typeof field === "string" && field !== "operation"),
  );
  return [...fields].map((field) => bucketValidationAnswers[field] as ExpectedAnswer);
}

function profileValidationAnswer(input: Record<string, unknown>): ExpectedAnswer {
  const parsed = updateFinanceProfileInputSchema.safeParse(input);
  const field = parsed.success
    ? null
    : parsed.error.issues.find((issue) => typeof issue.path[0] === "string")?.path[0];
  const fallback = profileValidationAnswers.effectiveDate;
  if (!fallback) throw new Error("Finance profile validation descriptors are incomplete.");
  return (typeof field === "string" ? profileValidationAnswers[field] : undefined) ?? fallback;
}

export { isExpectedAnswerValue };

function question(
  actionKind: SupportedActionKind,
  why: string,
  expectedAnswer: ExpectedAnswer[],
): FinanceQuestion {
  return {
    actionKind,
    choices: [],
    expectedAnswer,
    id: randomUUID(),
    prompt: "Please provide the missing Finance evidence before this change is applied.",
    sourceRefs: [],
    why,
  };
}

/** Both categorization entry points can replace the same persistent rule. */
function futureCategoryRule(
  merchant: string,
  category: string,
  scope: FinanceRulePreview,
): FinanceSafeChange {
  return {
    entityId: scope.prior?.id ?? null,
    entityType: "finance_category_rule",
    summary: scope.prior
      ? `Replace the rule for ${merchant} from ${scope.prior.category} to ${category} for future transactions. Clear prior rationale and evidence.`
      : `Create a rule for future transactions at ${merchant} using ${category}.`,
  };
}

function reviewFromRow(row: typeof financeAgentActionReviews.$inferSelect): FinanceActionReview {
  const payload = row.privatePayload as StoredPayload;
  return financeActionReviewSchema.parse({
    actionKind: row.actionKind,
    assumptions: payload.assumptions ?? [],
    changes: row.safeChanges.slice(0, 100),
    expectedRevision: row.expectedRevision,
    fingerprint: row.fingerprint,
    id: row.id,
    rationale: payload.rationale,
    requestedAt: row.createdAt.toISOString(),
    requestingAgentId: row.requestingAgentId,
    runId: row.maintenanceRunId,
    sourceRefs: row.sourceRefs.slice(0, 100),
    status: row.status,
  });
}

/**
 * Separates Finance semantic preparation from its eventual disposition. The
 * only source of bypass authority is the persisted Finance settings row.
 */
/** "twice a month on days 15 and 31, next on 2026-12-31", for the person who reviews it. */
function payScheduleWords(schedule: NonNullable<UpdateFinanceIncomeStreamInput["schedule"]>) {
  const every = {
    weekly: "every week",
    biweekly: "every two weeks",
    monthly: "once a month",
    semimonthly: `twice a month on days ${schedule.semimonthlyDays?.join(" and ")}`,
  }[schedule.cadence];
  return `${every}, next on ${schedule.nextDate}`;
}

export function createFinanceActionService({
  db,
  finances,
  now,
  reviewSigningKey = randomUUID(),
}: FinanceActionServiceOptions) {
  const controlRecovery = createFinanceMaintenanceControlRecovery({ db });
  type ActionTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
  function actionTransaction<T>(
    executor: ActionTransaction | undefined,
    context: MutationContext,
    reviewId: string,
    run: (tx: ActionTransaction) => Promise<T>,
  ): Promise<T> {
    return withFinanceExecutionOwner(
      db,
      context.principal.userId,
      {
        reviewIds: [reviewId],
        actorIds: context.principal.actorType === "agent" ? [context.principal.actorId] : [],
      },
      run,
      executor,
    );
  }
  async function prepare(
    actionKind: SupportedActionKind,
    rawInput: Record<string, unknown>,
    userId: string,
    executor: Pick<Database, "execute" | "select"> = db,
    lockTargets = false,
    actorType: Principal["actorType"] = "agent",
    staleDisposition: "conflict" | "needs_input" = "conflict",
  ): Promise<PreparedAction | { status: "needs_input"; question: FinanceQuestion }> {
    const missing = (
      why: string,
      expected: ExpectedAnswer[],
      sourceRefs: MaterialSourceReference[] = [],
    ) => ({
      question: { ...question(actionKind, why, expected), sourceRefs },
      status: "needs_input" as const,
    });
    const parse = <T>(schema: {
      safeParse: (value: unknown) => { success: boolean; data?: T };
    }) => {
      const parsed = schema.safeParse(rawInput);
      return parsed.success ? parsed.data : null;
    };
    // Revalidation runs in the terminal transaction. Lock every owned record
    // that contributes to the prepared decision before its revision is
    // compared, and retain those locks through the writer and review update.
    // The cast keeps preparation usable with the root read executor, where a
    // lock is deliberately never requested.
    const lockRead = <T>(query: T): T =>
      lockTargets ? (query as { for: (strength: "update") => T }).for("update") : query;
    const lockAccounts = async (accountIds: string[]) => {
      const ids = [...new Set(accountIds)].sort();
      if (!ids.length) return [] as Array<typeof financeAccounts.$inferSelect>;
      return lockRead(
        executor
          .select()
          .from(financeAccounts)
          .where(and(eq(financeAccounts.userId, userId), inArray(financeAccounts.id, ids)))
          .orderBy(financeAccounts.id),
      );
    };
    const row = async <T>(query: PromiseLike<T[]>, why: string, expected: ExpectedAnswer[]) => {
      const item = (await query)[0];
      return item ?? missing(why, expected);
    };
    const prepared = (
      input: Record<string, unknown>,
      expectedRevision: string | null,
      safeChanges: FinanceSafeChange[],
      sourceRefs: MaterialSourceReference[],
      assumptions: string[] = [],
    ): PreparedAction => ({
      actionKind,
      assumptions,
      expectedRevision,
      fingerprint: financeActionFingerprint(actionKind, input),
      input,
      rationale:
        typeof input.rationale === "string" && input.rationale.trim()
          ? input.rationale
          : `Requested ${actionKind.replaceAll("_", " ")} change.`,
      safeChanges,
      semanticTargetKeys: semanticTargetKeys(
        actionKind,
        actionKind === "budget_plan" ? { ...input, userId } : input,
      ),
      sourceRefs,
    });

    switch (actionKind) {
      case "profile": {
        const parsed = parse<Record<string, unknown>>(updateFinanceProfileInputSchema);
        if (!parsed)
          return missing("Provide a complete valid Finance profile.", [
            profileValidationAnswer(rawInput),
          ]);
        // Fix the day now, so an approval tomorrow still applies the profile that was reviewed.
        const input: Record<string, unknown> = {
          ...parsed,
          effectiveDate:
            parsed.effectiveDate ?? (await readFinancePlanningDate(executor, userId, now())),
        };
        const account = input.payAccountId
          ? await row(
              lockRead(
                executor
                  .select()
                  .from(financeAccounts)
                  .where(
                    and(
                      eq(financeAccounts.id, String(input.payAccountId)),
                      eq(financeAccounts.userId, userId),
                    ),
                  )
                  .orderBy(financeAccounts.id)
                  .limit(1),
              ),
              "Choose one of your Finance accounts for pay deposits.",
              [expectedAnswer("payAccountId", "string")],
            )
          : null;
        if (account && "question" in account) return account;
        const existing = await lockRead(
          executor
            .select()
            .from(financeProfiles)
            .where(
              and(
                eq(financeProfiles.userId, userId),
                eq(financeProfiles.effectiveDate, String(input.effectiveDate)),
              ),
            )
            .orderBy(financeProfiles.id)
            .limit(1),
        );
        const revision = existing[0]?.updatedAt.toISOString() ?? "absent";
        return prepared(
          input,
          revision,
          [
            {
              entityId: existing[0]?.id ?? null,
              entityType: "finance_profile",
              summary: profileProjection(existing[0], input),
            },
          ],
          [
            localSource(`profile:${String(input.effectiveDate)}`, revision),
            ...(account ? [localSource(account.id, account.updatedAt.toISOString())] : []),
          ],
        );
      }
      case "budget_plan": {
        const parsedBucketInput = manageFinanceBudgetBucketInputSchema.safeParse(rawInput);
        const bucketInput = parsedBucketInput.success ? parsedBucketInput.data : null;
        const invalidBucketFields = parsedBucketInput.success
          ? []
          : bucketValidationAnswerFields(parsedBucketInput.error.issues);
        if (!bucketInput && rawInput.operation === "update")
          return missing(
            rawInput.expectedVersion === undefined
              ? "Provide the budget bucket version before updating it."
              : "Provide a complete budget bucket update.",
            rawInput.expectedVersion === undefined
              ? [bucketValidationAnswers.bucketId, bucketValidationAnswers.expectedVersion].filter(
                  (field): field is ExpectedAnswer => field !== undefined,
                )
              : invalidBucketFields,
          );
        if (!bucketInput && rawInput.operation === "create")
          return missing("Provide a complete budget bucket to create.", invalidBucketFields);
        if (bucketInput) {
          const existing =
            bucketInput.operation === "update"
              ? await lockRead(
                  executor
                    .select()
                    .from(financeBudgetBuckets)
                    .where(
                      and(
                        eq(financeBudgetBuckets.id, String(bucketInput.bucketId)),
                        eq(financeBudgetBuckets.userId, userId),
                      ),
                    )
                    .limit(1),
                )
              : [];
          const row = existing[0];
          if (bucketInput.operation === "update" && !row)
            return missing("The budget bucket was not found.", [
              expectedAnswer("bucketId", "string"),
              expectedAnswer("expectedVersion", "number"),
            ]);
          return prepared(
            bucketInput,
            row?.updatedAt.toISOString() ?? "absent",
            [
              {
                entityId: row?.id ?? null,
                entityType: "finance_budget_bucket",
                summary: `${bucketInput.operation === "create" ? "Create" : "Update"} budget bucket.`,
              },
            ],
            row ? [localSource(row.id, row.updatedAt.toISOString())] : [],
          );
        }
        const plan = parse<Record<string, unknown>>(setFinanceBudgetPlanInputSchema);
        if (plan) {
          const allocations = plan.allocations as Array<{ categoryId: string; limit: number }>;
          const categoryIds = allocations.map((item) => item.categoryId);
          const categories = await lockRead(
            executor
              .select()
              .from(financeCategories)
              .where(
                and(
                  eq(financeCategories.userId, userId),
                  inArray(financeCategories.id, categoryIds),
                ),
              )
              .orderBy(financeCategories.id),
          );
          if (categories.length !== categoryIds.length)
            return missing("Every budget allocation must reference one of your categories.", [
              expectedAnswer("allocations", "object_array", { example: "[...]" }),
            ]);
          const goalIds = plan.goalIds as string[];
          const ownedGoals = goalIds.length
            ? await lockRead(
                executor
                  .select()
                  .from(goals)
                  .where(and(eq(goals.userId, userId), inArray(goals.id, goalIds)))
                  .orderBy(goals.id),
              )
            : [];
          if (ownedGoals.length !== goalIds.length)
            return missing("Every budget-plan goal must belong to you.", [
              expectedAnswer("goalIds", "string_array", { example: "[...]" }),
            ]);
          const planRows = await lockRead(
            executor
              .select()
              .from(financeBudgetPlans)
              .where(
                and(
                  eq(financeBudgetPlans.userId, userId),
                  eq(financeBudgetPlans.month, String(plan.month)),
                ),
              )
              .orderBy(financeBudgetPlans.id)
              .limit(1),
          );
          const currentBudgets = await lockRead(
            executor
              .select()
              .from(financeBudgets)
              .where(
                and(
                  eq(financeBudgets.userId, userId),
                  eq(financeBudgets.month, String(plan.month)),
                ),
              )
              .orderBy(financeBudgets.id),
          );
          const [effectiveProfile] = await lockRead(
            executor
              .select()
              .from(financeProfiles)
              .where(
                and(
                  eq(financeProfiles.userId, userId),
                  sql`${financeProfiles.effectiveDate} <= ${`${String(plan.month)}-31`}`,
                ),
              )
              .orderBy(desc(financeProfiles.effectiveDate), financeProfiles.id)
              .limit(1),
          );
          const payAccountId =
            typeof rawInput.payAccountId === "string"
              ? rawInput.payAccountId
              : effectiveProfile?.payAccountId;
          const payAccount = payAccountId
            ? await row(
                lockRead(
                  executor
                    .select()
                    .from(financeAccounts)
                    .where(
                      and(eq(financeAccounts.id, payAccountId), eq(financeAccounts.userId, userId)),
                    )
                    .orderBy(financeAccounts.id)
                    .limit(1),
                ),
                "The effective Finance profile pay account is unavailable.",
                [expectedAnswer("payAccountId", "string")],
              )
            : null;
          if (payAccount && "question" in payAccount) return payAccount;
          const obligations = await lockRead(
            executor
              .select()
              .from(financeRecurringObligations)
              .where(
                and(
                  eq(financeRecurringObligations.userId, userId),
                  eq(financeRecurringObligations.status, "active"),
                ),
              )
              .orderBy(financeRecurringObligations.id),
          );
          const [canonicalIncome] = await lockRead(
            executor
              .select()
              .from(financeProfileVersions)
              .where(eq(financeProfileVersions.userId, userId))
              .orderBy(desc(financeProfileVersions.version))
              .limit(1),
          );
          const capacity = reliableMonthlyCapacity({
            expectedNetPay: profileMonthlyNet(canonicalIncome, effectiveProfile),
            expectedNetPayFrequency: "monthly",
            grossAnnualIncome: null,
            observedMonthlyIncome: null,
            recurring: obligations.map((item) => ({
              amount: item.expectedAmount / 100,
              cadence: item.cadence,
            })),
          });
          const { changes, total } = monthlyBudgetImpact(
            String(plan.month),
            plan.replace === true,
            allocations,
            categories,
            currentBudgets,
          );
          if (capacity !== null && total > capacity && !plan.acknowledgeOverAllocation)
            return missing(
              "Budget allocations exceed reliable monthly income. Acknowledge the intentional over-allocation to continue.",
              [expectedAnswer("acknowledgeOverAllocation", "boolean")],
            );
          const revision = snapshotRevision({
            plan: planRows.map((item) => [item.id, item.version, item.updatedAt.toISOString()]),
            budgets: currentBudgets.map((item) => [
              item.id,
              item.category,
              item.limit,
              item.updatedAt.toISOString(),
            ]),
            categories: categories.map((item) => [item.id, item.updatedAt.toISOString()]).sort(),
            goals: ownedGoals.map((item) => [item.id, item.updatedAt.toISOString()]).sort(),
            canonicalIncome: canonicalIncome ? [canonicalIncome.id, canonicalIncome.version] : null,
            profile: effectiveProfile
              ? [effectiveProfile.id, effectiveProfile.updatedAt.toISOString()]
              : null,
            payAccount: payAccount ? [payAccount.id, payAccount.updatedAt.toISOString()] : null,
            obligations: obligations.map((item) => [item.id, item.updatedAt.toISOString()]),
          });
          return prepared(
            {
              ...plan,
              ...(typeof rawInput.payAccountId === "string"
                ? { payAccountId: rawInput.payAccountId }
                : {}),
            },
            revision,
            changes,
            [
              ...categories.map((item) => localSource(item.id, item.updatedAt.toISOString())),
              ...ownedGoals.map((item) => localSource(item.id, item.updatedAt.toISOString())),
              ...currentBudgets.map((item) => localSource(item.id, item.updatedAt.toISOString())),
              ...(canonicalIncome
                ? [localSource(canonicalIncome.id, canonicalIncome.updatedAt.toISOString())]
                : []),
              ...(effectiveProfile
                ? [localSource(effectiveProfile.id, effectiveProfile.updatedAt.toISOString())]
                : []),
              ...(payAccount
                ? [localSource(payAccount.id, payAccount.updatedAt.toISOString())]
                : []),
              ...obligations.map((item) => localSource(item.id, item.updatedAt.toISOString())),
            ],
            (plan.assumptions as string[]) ?? [],
          );
        }
        const input = parse<Record<string, unknown>>(createFinanceBudgetInputSchema);
        if (!input)
          return missing("Provide a complete Finance budget or complete monthly budget plan.", [
            expectedAnswer("category", "string"),
            expectedAnswer("limit", "number"),
            expectedAnswer("month", "string", { example: "2026-08" }),
          ]);
        const plans = await lockRead(
          executor
            .select()
            .from(financeBudgetPlans)
            .where(
              and(
                eq(financeBudgetPlans.userId, userId),
                eq(financeBudgetPlans.month, String(input.month)),
              ),
            )
            .orderBy(financeBudgetPlans.id),
        );
        const allocations = await lockRead(
          executor
            .select()
            .from(financeBudgets)
            .where(
              and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, String(input.month))),
            )
            .orderBy(financeBudgets.id),
        );
        const existing = allocations.find((item) => item.category === String(input.category));
        if (
          input.budgetId &&
          (!existing ||
            existing.id !== input.budgetId ||
            existing.updatedAt.toISOString() !== input.expectedBudgetUpdatedAt)
        ) {
          const message = "This budget changed. Reload it before editing the limit.";
          // Queued work must reach its normal supersede/rebuild path. A fresh
          // direct edit still reports a conflict rather than claiming submission.
          if (staleDisposition === "needs_input") return missing(message, []);
          throw new AppError("conflict", message);
        }
        // A complete replacement can remove this category and leave it absent.
        // Bind to the whole month so that absence cannot revive an old approval.
        const revision = snapshotRevision({
          plans: plans.map((item) => [item.id, item.version, item.updatedAt.toISOString()]),
          allocations: allocations.map((item) => [
            item.id,
            item.category,
            item.limit,
            item.bucketId,
            item.updatedAt.toISOString(),
          ]),
        });
        return prepared(
          input,
          revision,
          [
            {
              entityId: existing?.id ?? null,
              entityType: "finance_budget",
              summary: `Set ${String(input.category)} budget to $${Number(input.limit).toFixed(2)} for ${String(input.month)}.`,
            },
          ],
          [localSource(`budget:${String(input.month)}:${String(input.category)}`, revision)],
        );
      }
      case "categorization": {
        const input = parse<Record<string, unknown>>(applyFinanceCategorizationsInputSchema);
        if (!input)
          return missing(
            "Each categorization needs a valid transaction, category, rationale, confidence, and displayed revision.",
            [expectedAnswer("decisions", "object_array", { example: "[...]" })],
          );
        const decisions = input.decisions as Array<{
          transactionId: string;
          categoryId: string;
          learnMerchant: "always" | "never" | "suggest";
          rulePreviewRevision?: string;
          expectedTransactionUpdatedAt: string;
          rationale: string;
        }>;
        // Account deletion locks accounts before it locks their transactions.
        // Read the account references without locks, then retain account locks
        // in ID order before taking transaction locks. The second transaction
        // read below is the locked, authoritative snapshot used to decide.
        const transactionAccounts = await executor
          .select({ accountId: financeTransactions.accountId, id: financeTransactions.id })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              inArray(
                financeTransactions.id,
                decisions.map((item) => item.transactionId),
              ),
            ),
          )
          .orderBy(financeTransactions.id);
        if (transactionAccounts.length !== decisions.length)
          return missing("Every categorization must target one of your transactions.", [
            expectedAnswer("decisions", "object_array", { example: "[...]" }),
          ]);
        const accounts = await lockAccounts(transactionAccounts.map((item) => item.accountId));
        if (accounts.length !== new Set(transactionAccounts.map((item) => item.accountId)).size)
          return missing("A transaction account is unavailable.", [
            expectedAnswer("decisions", "object_array", { example: "[...]" }),
          ]);
        const transactions = await lockRead(
          executor
            .select()
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.userId, userId),
                inArray(
                  financeTransactions.id,
                  decisions.map((item) => item.transactionId),
                ),
              ),
            )
            .orderBy(financeTransactions.id),
        );
        if (transactions.length !== decisions.length)
          return missing("Every categorization must target one of your transactions.", [
            expectedAnswer("decisions", "object_array", { example: "[...]" }),
          ]);
        if (
          transactions.some(
            (item) =>
              item.updatedAt.toISOString() !==
              decisions.find((decision) => decision.transactionId === item.id)
                ?.expectedTransactionUpdatedAt,
          )
        )
          return missing(
            "A transaction changed; refresh the categorization evidence before applying it.",
            [expectedAnswer("decisions", "object_array", { example: "[...]" })],
          );
        const categories = await lockRead(
          executor
            .select()
            .from(financeCategories)
            .where(
              and(
                eq(financeCategories.userId, userId),
                inArray(
                  financeCategories.id,
                  decisions.map((item) => item.categoryId),
                ),
              ),
            )
            .orderBy(financeCategories.id),
        );
        if (categories.length !== new Set(decisions.map((item) => item.categoryId)).size)
          return missing("Every categorization must use one of your categories.", [
            expectedAnswer("decisions", "object_array", { example: "[...]" }),
          ]);
        const sourceRefs: MaterialSourceReference[] = [];
        for (const item of transactions) {
          const account = accounts.find((candidate) => candidate.id === item.accountId);
          if (!account)
            return missing("A transaction account is unavailable.", [
              expectedAnswer("decisions", "object_array", { example: "[...]" }),
            ]);
          sourceRefs.push(transactionSource(item, account));
        }
        if (!(await finances.validatePreparedCategorizations(input as never, userId, executor)))
          return missing(
            "The categorization evidence is incomplete, low-confidence, or protected as an ambiguous transfer.",
            [expectedAnswer("decisions", "object_array", { example: "[...]" })],
            sourceRefs,
          );
        const changes: FinanceSafeChange[] = [];
        const futureRules: FinanceSafeChange[] = [];
        const preview = decisions.some((decision) => decision.learnMerchant === "always")
          ? await loadRulePreviews(executor, userId)
          : null;
        const merchants = new Set<string>();
        for (const item of transactions) {
          const decision = decisions.find((row) => row.transactionId === item.id);
          const category = categories.find((row) => row.id === decision?.categoryId);
          if (!decision || !category)
            throw new AppError("conflict", "The category changed. Review these purchases again.");
          changes.push({
            entityId: item.id,
            entityType: "finance_transaction",
            summary: `Categorize ${item.merchant} as ${category.name}.`,
          });
          if (!preview || decision.learnMerchant !== "always") continue;
          const scope = preview({
            operation: "create",
            merchant: item.merchant,
            category: category.name,
          });
          if (
            item.pending ||
            scope.revision !== decision.rulePreviewRevision ||
            merchants.has(scope.merchant)
          )
            return missing(
              "Review the current merchant rule and matches. Choose one settled purchase per future rule.",
              [expectedAnswer("decisions", "object_array", { example: "[...]" })],
              sourceRefs,
            );
          merchants.add(scope.merchant);
          futureRules.push(futureCategoryRule(item.merchant, category.name, scope));
        }
        return prepared(
          input,
          snapshotRevision(
            transactions.map((item) => [item.id, item.updatedAt.toISOString()]).sort(),
          ),
          [...changes, ...futureRules],
          sourceRefs,
        );
      }
      case "merchant": {
        const merge = parse<Record<string, unknown>>(mergeFinanceMerchantsInputSchema);
        const input = merge ?? parse<Record<string, unknown>>(updateFinanceMerchantInputSchema);
        const ids = merge
          ? [String(merge.sourceMerchantId), String(merge.targetMerchantId)]
          : [String(rawInput.id ?? "")];
        if (!input || ids.some((id) => !id))
          return missing(
            "Provide a valid merchant change and merchant ID.",
            "sourceMerchantId" in rawInput || "targetMerchantId" in rawInput
              ? [
                  expectedAnswer("sourceMerchantId", "string"),
                  expectedAnswer("targetMerchantId", "string"),
                  expectedAnswer("rationale", "string"),
                ]
              : [expectedAnswer("id", "string"), expectedAnswer("displayName", "string")],
          );
        const merchants = await lockRead(
          executor
            .select()
            .from(financeMerchants)
            .where(and(eq(financeMerchants.userId, userId), inArray(financeMerchants.id, ids)))
            .orderBy(financeMerchants.id),
        );
        if (merchants.length !== ids.length)
          return missing(
            "Choose only merchants that belong to you.",
            merge
              ? [
                  expectedAnswer("sourceMerchantId", "string"),
                  expectedAnswer("targetMerchantId", "string"),
                ]
              : [expectedAnswer("id", "string")],
          );
        const revision = snapshotRevision(
          merchants.map((item) => [item.id, item.updatedAt.toISOString()]).sort(),
        );
        const sourceMerchant = merge
          ? merchants.find((merchant) => merchant.id === String(merge.sourceMerchantId))
          : null;
        const targetMerchant = merge
          ? merchants.find((merchant) => merchant.id === String(merge.targetMerchantId))
          : null;
        return prepared(
          { ...input, ...(merge ? {} : { id: ids[0] }) },
          revision,
          merge
            ? [
                {
                  entityId: ids[0] ?? null,
                  entityType: "finance_merchant",
                  summary: `Merge ${sourceMerchant?.displayName ?? "source merchant"} into ${targetMerchant?.displayName ?? "target merchant"}.`,
                },
              ]
            : [
                {
                  entityId: ids[0] ?? null,
                  entityType: "finance_merchant",
                  summary: `Rename ${merchants[0]?.displayName ?? "merchant"} to ${String(input.displayName)}.`,
                },
              ],
          merchants.map((item) => localSource(item.id, item.updatedAt.toISOString())),
        );
      }
      case "recurring_obligation": {
        const input = parse<Record<string, unknown>>(updateFinanceRecurringObligationInputSchema);
        const id = typeof rawInput.id === "string" ? rawInput.id : "";
        if (!input || !id)
          return missing(
            "Provide a valid recurring-obligation ID, displayed revision and status.",
            [
              expectedAnswer("expectedRevision", "number"),
              expectedAnswer("id", "string"),
              expectedAnswer("status", "string", { choices: ["active", "cancelled", "paused"] }),
            ],
          );
        const item = await row(
          lockRead(
            executor
              .select()
              .from(financeRecurringObligations)
              .where(
                and(
                  eq(financeRecurringObligations.id, id),
                  eq(financeRecurringObligations.userId, userId),
                ),
              )
              .orderBy(financeRecurringObligations.id)
              .limit(1),
          ),
          "Choose one of your recurring obligations.",
          [expectedAnswer("id", "string")],
        );
        if ("question" in item) return item;
        if (item.revision !== input.expectedRevision) {
          const message = "The recurring source changed. Refresh and review it again.";
          if (staleDisposition === "needs_input") return missing(message, []);
          throw new AppError("conflict", message);
        }
        return prepared(
          { ...input, id },
          item.updatedAt.toISOString(),
          [
            {
              entityId: item.id,
              entityType: "finance_recurring_obligation",
              summary: `Set ${item.displayName} to ${String(input.status)}.`,
            },
          ],
          [localSource(item.id, item.updatedAt.toISOString())],
        );
      }
      case "alert": {
        if (rawInput.operation === "refresh") {
          const alerts = await lockRead(
            executor
              .select()
              .from(financeAlerts)
              .where(eq(financeAlerts.userId, userId))
              .orderBy(financeAlerts.id),
          );
          return prepared(
            { operation: "refresh" },
            snapshotRevision(alerts.map((item) => [item.id, item.updatedAt.toISOString()]).sort()),
            [
              {
                entityId: null,
                entityType: "finance_alert",
                summary: "Refresh Finance cash-flow insights.",
              },
            ],
            alerts.map((item) => localSource(item.id, item.updatedAt.toISOString())),
          );
        }
        const input = parse<Record<string, unknown>>(resolveFinanceAlertInputSchema);
        const id = typeof rawInput.id === "string" ? rawInput.id : "";
        if (!input || !id)
          return missing("Provide a valid Finance alert ID and resolution.", [
            expectedAnswer("id", "string"),
            expectedAnswer("action", "string", { choices: ["dismiss", "resolve"] }),
          ]);
        const item = await row(
          lockRead(
            executor
              .select()
              .from(financeAlerts)
              .where(and(eq(financeAlerts.id, id), eq(financeAlerts.userId, userId)))
              .orderBy(financeAlerts.id)
              .limit(1),
          ),
          "Choose one of your Finance alerts.",
          [expectedAnswer("id", "string")],
        );
        if ("question" in item) return item;
        return prepared(
          { ...input, id },
          item.updatedAt.toISOString(),
          [
            {
              entityId: item.id,
              entityType: "finance_alert",
              summary: `${String(input.action) === "dismiss" ? "Dismiss" : "Resolve"} ${item.title}.`,
            },
          ],
          [localSource(item.id, item.updatedAt.toISOString())],
        );
      }
      case "transaction": {
        if (rawInput.operation === "admit_source_facts") {
          const source = financeProviderSourceActionInputSchema.parse(rawInput);
          const ids = source.targets.map((target) => target.transactionId).sort();
          const references = await executor
            .select({ id: financeTransactions.id, accountId: financeTransactions.accountId })
            .from(financeTransactions)
            .where(
              and(eq(financeTransactions.userId, userId), inArray(financeTransactions.id, ids)),
            )
            .orderBy(financeTransactions.id);
          const accounts = await lockAccounts(references.map((row) => row.accountId));
          const rows = await lockRead(
            executor
              .select()
              .from(financeTransactions)
              .where(
                and(eq(financeTransactions.userId, userId), inArray(financeTransactions.id, ids)),
              )
              .orderBy(financeTransactions.id),
          );
          if (
            rows.length !== ids.length ||
            rows.some((row) => {
              const account = accounts.find((entry) => entry.id === row.accountId);
              const expected = source.targets.find((entry) => entry.transactionId === row.id);
              return (
                !account ||
                !expected ||
                row.contextualRevision.toString() !== expected.expectedTransactionRevision ||
                account.contextualRevision.toString() !== expected.expectedAccountRevision
              );
            })
          )
            return missing("The native source selection changed; refresh it before admission.", []);
          return prepared(
            source,
            snapshotRevision(
              rows.map((row) => ({
                id: row.id,
                revision: row.contextualRevision.toString(),
                updatedAt: row.updatedAt.toISOString(),
                currencyCode: row.currencyCode,
                providerDirection: row.providerDirection,
              })),
            ),
            rows.map((row) => ({
              entityId: row.id,
              entityType: "finance_transaction",
              summary: "Admit only missing provider source facts; preserve economic decisions.",
            })),
            rows.flatMap((row) => {
              const account = accounts.find((entry) => entry.id === row.accountId);
              return account ? [transactionSource(row, account)] : [];
            }),
          );
        }
        const create = parse<Record<string, unknown>>(createFinanceTransactionInputSchema);
        if (create) {
          const account = await row(
            lockRead(
              executor
                .select()
                .from(financeAccounts)
                .where(
                  and(
                    eq(financeAccounts.id, String(create.accountId)),
                    eq(financeAccounts.userId, userId),
                  ),
                )
                .orderBy(financeAccounts.id)
                .limit(1),
            ),
            "Choose one of your Finance accounts.",
            [expectedAnswer("accountId", "string")],
          );
          if ("question" in account) return account;
          return prepared(
            create,
            account.updatedAt.toISOString(),
            [
              {
                entityId: null,
                entityType: "finance_transaction",
                summary: `Create ${String(create.direction)} transaction for ${account.currencyCode ?? "unspecified currency"} ${Number(create.amount).toFixed(2)} at ${String(create.merchant)} on ${String(create.date)}${create.category ? ` in ${create.category}` : ""}${create.notes ? " with a private note" : ""}.`,
              },
            ],
            [localSource(account.id, account.updatedAt.toISOString())],
          );
        }
        const input = parse<Record<string, unknown>>(updateFinanceTransactionInputSchema);
        const id = typeof rawInput.id === "string" ? rawInput.id : "";
        if (!id)
          return missing("Provide the transaction ID to update.", [expectedAnswer("id", "string")]);
        if (!input)
          return missing(
            "Provide a valid transaction category, note or date change.",
            "category" in rawInput
              ? [expectedAnswer("category", "string")]
              : "date" in rawInput
                ? [
                    expectedAnswer("date", "string"),
                    expectedAnswer("expectedTransactionUpdatedAt", "string"),
                  ]
                : [expectedAnswer("notes", "string")],
          );
        // Keep the same account-before-transaction order as account deletion.
        // This preliminary read never decides the action; it only determines
        // which stable account rows must be locked first.
        const transactionAccounts = await executor
          .select({ accountId: financeTransactions.accountId, id: financeTransactions.id })
          .from(financeTransactions)
          .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
          .orderBy(financeTransactions.id)
          .limit(1);
        if (!transactionAccounts[0])
          return missing("Choose one of your Finance transactions.", [
            expectedAnswer("id", "string"),
          ]);
        const accounts = await lockAccounts([transactionAccounts[0].accountId]);
        const account = accounts[0];
        if (!account)
          return missing("The transaction account is unavailable.", [
            expectedAnswer("id", "string"),
          ]);
        const item = await row(
          lockRead(
            executor
              .select()
              .from(financeTransactions)
              .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
              .orderBy(financeTransactions.id)
              .limit(1),
          ),
          "Choose one of your Finance transactions.",
          [expectedAnswer("id", "string")],
        );
        if ("question" in item) return item;
        if (item.accountId !== account.id)
          return missing("The transaction account is unavailable.", [
            expectedAnswer("id", "string"),
          ]);
        const changes: FinanceSafeChange[] = [];
        const describe = (summary: string) =>
          changes.push({
            entityId: item.id,
            entityType: "finance_transaction",
            summary,
          });
        if (input.category !== undefined) {
          describe(
            input.category === null
              ? `Clear the category for ${item.merchant}.`
              : `Set ${item.merchant} category to ${String(input.category)}.`,
          );
          if (input.learnMerchant && typeof input.category === "string") {
            const scope = await previewRule(executor, userId, {
              operation: "create",
              merchant: item.merchant,
              category: input.category,
            });
            if (item.pending || scope.revision !== input.rulePreviewRevision)
              return missing(
                "Preview the current rule using a settled purchase.",
                [expectedAnswer("rulePreviewRevision", "string")],
                [transactionSource(item, account)],
              );
            changes.push(futureCategoryRule(item.merchant, input.category, scope));
          }
        }
        if (input.date !== undefined)
          describe(`Change the date of ${item.merchant} to ${String(input.date)}.`);
        if (input.notes !== undefined)
          describe(`${input.notes ? "Set" : "Clear"} the private note for ${item.merchant}.`);
        if (actorType === "agent" && input.category !== undefined) {
          const categoryName = typeof input.category === "string" ? input.category : null;
          const confidence = typeof input.confidence === "number" ? input.confidence : null;
          const expectedTransactionUpdatedAt =
            typeof input.expectedTransactionUpdatedAt === "string"
              ? input.expectedTransactionUpdatedAt
              : null;
          const rationale = typeof input.rationale === "string" ? input.rationale : null;
          if (
            categoryName === null ||
            confidence === null ||
            expectedTransactionUpdatedAt === null ||
            rationale === null
          )
            return missing(
              "Agent transaction categorization needs a category, evidence confidence, displayed revision, and rationale.",
              [
                expectedAnswer("category", "string"),
                expectedAnswer("confidence", "number"),
                expectedAnswer("expectedTransactionUpdatedAt", "string"),
                expectedAnswer("rationale", "string"),
              ],
              [transactionSource(item, account)],
            );
          const [category] = await lockRead(
            executor
              .select()
              .from(financeCategories)
              .where(
                and(eq(financeCategories.userId, userId), eq(financeCategories.name, categoryName)),
              )
              .orderBy(financeCategories.id)
              .limit(1),
          );
          if (!category)
            return missing("Choose one of your Finance categories.", [
              expectedAnswer("category", "string"),
            ]);
          const learnMerchant: "always" | "suggest" =
            input.learnMerchant === true ? "always" : "suggest";
          const decision = {
            categoryId: category.id,
            confidence,
            expectedTransactionUpdatedAt,
            learnMerchant,
            rationale,
            transactionId: item.id,
          };
          const suggestionBasis = await finances.preparedCategorizationBasis(
            decision,
            userId,
            executor,
          );
          if (!suggestionBasis)
            return missing(
              "The transaction categorization evidence is incomplete, low-confidence, stale, or protected as an ambiguous transfer.",
              [
                expectedAnswer("category", "string"),
                expectedAnswer("confidence", "number"),
                expectedAnswer("expectedTransactionUpdatedAt", "string"),
                expectedAnswer("rationale", "string"),
              ],
              [transactionSource(item, account)],
            );
          return prepared(
            { ...input, id, suggestionBasis },
            item.updatedAt.toISOString(),
            changes,
            [transactionSource(item, account)],
          );
        }
        return prepared({ ...input, id }, item.updatedAt.toISOString(), changes, [
          transactionSource(item, account),
        ]);
      }
      case "transaction_breakdown": {
        const { id: rawId, ...body } = rawInput;
        const id = idSchema.safeParse(rawId);
        const input = setFinanceTransactionBreakdownInputSchema.safeParse(body);
        if (!id.success || !input.success)
          return missing("Provide a transaction ID and exact transaction allocations.", [
            expectedAnswer("id", "string"),
            expectedAnswer("allocations", "object_array", { example: "[...]" }),
            expectedAnswer("expectedTransactionUpdatedAt", "string"),
            expectedAnswer("rationale", "string"),
          ]);
        // Lock in the same account-before-transaction order as transaction
        // updates and account deletion. This is the authoritative snapshot for
        // both queueing and revalidation.
        const transactionAccounts = await executor
          .select({ accountId: financeTransactions.accountId })
          .from(financeTransactions)
          .where(and(eq(financeTransactions.id, id.data), eq(financeTransactions.userId, userId)))
          .limit(1);
        const accountId = transactionAccounts[0]?.accountId;
        if (!accountId)
          return missing("Choose one of your Finance transactions.", [
            expectedAnswer("id", "string"),
          ]);
        const [account] = await lockAccounts([accountId]);
        if (!account)
          return missing("The transaction account is unavailable.", [
            expectedAnswer("id", "string"),
          ]);
        const item = await row(
          lockRead(
            executor
              .select()
              .from(financeTransactions)
              .where(
                and(
                  eq(financeTransactions.id, id.data),
                  eq(financeTransactions.userId, userId),
                  eq(financeTransactions.accountId, account.id),
                ),
              )
              .orderBy(financeTransactions.id)
              .limit(1),
          ),
          "Choose one of your Finance transactions.",
          [expectedAnswer("id", "string")],
        );
        if ("question" in item) return item;
        if (item.pending)
          return missing("Pending transactions cannot receive a final breakdown.", [
            expectedAnswer("id", "string"),
          ]);
        if (item.updatedAt.toISOString() !== input.data.expectedTransactionUpdatedAt) {
          return missing(
            "The displayed transaction revision is stale. Refresh it before setting a breakdown.",
            [expectedAnswer("expectedTransactionUpdatedAt", "string")],
          );
        }
        const allocationCents = input.data.allocations.map((allocation) =>
          toCents(allocation.amount),
        );
        if (allocationCents.reduce((sum, amount) => sum + amount, 0) !== item.amount) {
          return missing(
            "Transaction allocation amounts must sum exactly to the transaction amount.",
            [expectedAnswer("allocations", "object_array", { example: "[...]" })],
            [transactionSource(item, account)],
          );
        }
        const allocationCategoryIds = [
          ...new Set(input.data.allocations.map((allocation) => allocation.categoryId)),
        ];
        const categories = await lockRead(
          executor
            .select({ id: financeCategories.id, name: financeCategories.name })
            .from(financeCategories)
            .where(
              and(
                eq(financeCategories.userId, userId),
                inArray(financeCategories.id, allocationCategoryIds),
              ),
            )
            .orderBy(financeCategories.id),
        );
        if (categories.length !== allocationCategoryIds.length) {
          return missing("Every transaction allocation category must belong to you.", [
            expectedAnswer("allocations", "object_array", { example: "[...]" }),
          ]);
        }
        const categoryById = new Map(categories.map((category) => [category.id, category]));
        const splits = input.data.allocations.map((allocation, index) => ({
          entityId: item.id,
          entityType: "finance_transaction",
          summary: `${item.merchant} · allocation ${index + 1} of ${input.data.allocations.length} · ${item.currencyCode ?? account.currencyCode ?? "currency unknown"} ${allocation.amount.toFixed(2)} · ${categoryById.get(allocation.categoryId)?.name} · ${allocation.treatment}.`,
        }));
        const futureRule = input.data.futureRule;
        if (futureRule) {
          const proposedCategoryIds = new Set(
            input.data.allocations.map((allocation) => allocation.categoryId),
          );
          if (proposedCategoryIds.size !== 1 || !proposedCategoryIds.has(futureRule.categoryId)) {
            return missing(
              "A reusable merchant rule requires a single-category breakdown; keep this mixed split one-off.",
              [expectedAnswer("futureRule", "string", { nullable: true })],
              [transactionSource(item, account)],
            );
          }
          if (!item.merchantId)
            return missing(
              "A reusable merchant rule needs an identified merchant; save this as a one-off breakdown instead.",
              [expectedAnswer("futureRule", "string", { nullable: true })],
              [transactionSource(item, account)],
            );
          const [merchant] = await lockRead(
            executor
              .select()
              .from(financeMerchants)
              .where(
                and(eq(financeMerchants.id, item.merchantId), eq(financeMerchants.userId, userId)),
              )
              .limit(1),
          );
          if (!merchant)
            return missing("The reusable-rule merchant is no longer available.", [
              expectedAnswer("futureRule", "string", { nullable: true }),
            ]);
          const decisions = await lockRead(
            executor
              .select({
                categoryName: financeClassificationDecisions.categoryName,
                outcome: financeClassificationDecisions.outcome,
              })
              .from(financeClassificationDecisions)
              .where(
                and(
                  isNull(financeClassificationDecisions.retractedAt),
                  eq(financeClassificationDecisions.userId, userId),
                  eq(financeClassificationDecisions.merchantId, merchant.id),
                  inArray(financeClassificationDecisions.outcome, ["confirmed", "corrected"]),
                ),
              )
              .orderBy(financeClassificationDecisions.id),
          );
          const evaluation = evaluateMerchantEvidence({
            behavior: merchant.behavior,
            merchantName: merchant.displayName,
            observations: decisions.map((decision) => ({
              category: decision.categoryName,
              outcome: decision.outcome as "confirmed" | "corrected",
            })),
          });
          const category = categoryById.get(futureRule.categoryId);
          if (
            !category ||
            !evaluation.merchantOnlyEligible ||
            evaluation.category !== category.name
          ) {
            return missing(
              "This merchant history is not eligible for a reusable rule. Keep the breakdown one-off or provide a separately reviewed merchant rule.",
              [expectedAnswer("futureRule", "string", { nullable: true })],
              [
                transactionSource(item, account),
                localSource(merchant.id, merchant.updatedAt.toISOString()),
              ],
            );
          }
          const merchantRuleKey = normalizedMerchantRuleKey(item.merchant);
          const [existingRule] = await lockRead(
            executor
              .select()
              .from(financeCategoryRules)
              .where(
                and(
                  eq(financeCategoryRules.userId, userId),
                  eq(financeCategoryRules.merchantNormalized, merchantRuleKey),
                ),
              )
              .limit(1),
          );
          const base = prepared(
            { ...input.data, id: id.data },
            snapshotRevision({
              merchant: [merchant.id, merchant.updatedAt.toISOString(), merchant.behavior],
              rule: existingRule
                ? [existingRule.id, existingRule.category, existingRule.updatedAt.toISOString()]
                : null,
              transaction: item.updatedAt.toISOString(),
            }),
            [
              ...splits,
              {
                entityId: existingRule?.id ?? null,
                entityType: "finance_category_rule",
                summary: existingRule
                  ? `Replace reusable ${merchant.displayName} rule from ${existingRule.category} to ${category.name}; future merchant transactions only, with stated rationale.`
                  : `Create reusable ${merchant.displayName} rule for ${category.name}; future merchant transactions only, with stated rationale.`,
              },
            ],
            [
              transactionSource(item, account),
              localSource(merchant.id, merchant.updatedAt.toISOString()),
            ],
            ["Future rule is limited to this normalized merchant and is evidence-backed."],
          );
          return {
            ...base,
            semanticTargetKeys: [...base.semanticTargetKeys, `merchant-rule:${merchantRuleKey}`],
          };
        }
        return prepared({ ...input.data, id: id.data }, item.updatedAt.toISOString(), splits, [
          transactionSource(item, account),
        ]);
      }
      case "reimbursement": {
        if (lockTargets) await lockReimbursementTopology(executor, userId);
        // Maintenance reimbursement questions are deliberately not a loose
        // continuation of the generic action input.  The only caller-supplied
        // value is the bounded typed answer; candidate identity and source
        // provenance remain in the private question payload.
        if (rawInput.operation === "answer_question") {
          const answer = financeReimbursementQuestionAnswerSchema.safeParse(rawInput.answer);
          const candidate = rawInput.candidate;
          const sourceRefs = rawInput.sourceRefs;
          if (
            !answer.success ||
            !candidate ||
            typeof candidate !== "object" ||
            Array.isArray(candidate) ||
            !Array.isArray(sourceRefs)
          )
            return missing("Provide one complete reimbursement answer.", [
              expectedAnswer("answer", "object"),
            ]);
          const privateCandidate = candidate as Record<string, unknown>;
          const transactionId =
            typeof privateCandidate.transactionId === "string"
              ? privateCandidate.transactionId
              : null;
          if (!transactionId)
            return missing("The reimbursement question no longer has a valid transaction.", []);
          const reimbursementIds = Array.isArray(privateCandidate.reimbursementIds)
            ? privateCandidate.reimbursementIds.filter((id): id is string => typeof id === "string")
            : [];
          // Shared lock order starts with the named reimbursement cases before
          // this question locks its account and transaction below.
          const prelockedCases = await lockReimbursementCases(
            executor,
            userId,
            reimbursementIds,
            lockTargets,
          );
          if (reimbursementIds.length && prelockedCases.length !== new Set(reimbursementIds).size)
            return missing("One of the reimbursement cases is no longer available.", [
              expectedAnswer("answer", "object"),
            ]);
          const [unlockedTransaction] = await executor
            .select({ accountId: financeTransactions.accountId })
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.id, transactionId),
                eq(financeTransactions.userId, userId),
              ),
            )
            .limit(1);
          if (!unlockedTransaction)
            return missing("The reimbursement transaction is no longer available.", []);
          const [account] = await lockAccounts([unlockedTransaction.accountId]);
          const [transaction] = await lockRead(
            executor
              .select()
              .from(financeTransactions)
              .where(
                and(
                  eq(financeTransactions.id, transactionId),
                  eq(financeTransactions.userId, userId),
                  eq(financeTransactions.accountId, unlockedTransaction.accountId),
                ),
              )
              .limit(1),
          );
          if (!transaction || !account)
            return missing("The reimbursement transaction account is no longer available.", []);
          const canonicalSource = transactionSource(transaction, account);
          const source = (sourceRefs as MaterialSourceReference[]).find(
            (item) =>
              item.accountId === canonicalSource.accountId &&
              item.provider === canonicalSource.provider &&
              item.remoteId === canonicalSource.remoteId &&
              item.revision === canonicalSource.revision &&
              item.sourceType === canonicalSource.sourceType,
          );
          if (!source)
            return missing(
              "The reimbursement evidence changed after this question was created. Refresh the evidence before answering.",
              [expectedAnswer("answer", "object")],
              [transactionSource(transaction, account)],
            );
          const commonInput = {
            answer: answer.data,
            candidate: privateCandidate,
            operation: "answer_question" as const,
            sourceRefs: [transactionSource(transaction, account)],
          };
          const allocationIds = Array.isArray(privateCandidate.allocationIds)
            ? privateCandidate.allocationIds.filter((id): id is string => typeof id === "string")
            : [];
          if (allocationIds.length > 0) {
            if (answer.data.kind === "not_sure")
              return missing(
                "The expense still needs a personal or reimbursement decision.",
                [expectedAnswer("answer", "object")],
                [transactionSource(transaction, account)],
              );
            if (answer.data.kind !== "entirely_personal" && answer.data.kind !== "reimbursable")
              return missing("Choose an expense reimbursement answer for this expense.", [
                expectedAnswer("answer", "object"),
              ]);
            const allocations = await lockRead(
              executor
                .select()
                .from(financeTransactionAllocations)
                .where(
                  and(
                    eq(financeTransactionAllocations.userId, userId),
                    eq(financeTransactionAllocations.transactionId, transaction.id),
                    eq(financeTransactionAllocations.state, "active"),
                    inArray(financeTransactionAllocations.id, [...new Set(allocationIds)].sort()),
                  ),
                )
                .orderBy(
                  financeTransactionAllocations.allocationOrder,
                  financeTransactionAllocations.id,
                ),
            );
            if (
              transaction.pending ||
              transaction.direction !== "expense" ||
              transaction.transferGroupId ||
              (await reservedLedgerTransactions(executor, userId, [transaction.id])).size
            )
              return missing(
                "This expense is linked or already has a reimbursement. Review the existing records before answering.",
                [expectedAnswer("answer", "object")],
                [canonicalSource],
              );
            if (
              allocations.length !== new Set(allocationIds).size ||
              allocations.some((item) => item.amount <= 0) ||
              allocations.reduce((sum, item) => sum + item.amount, 0) !== transaction.amount
            )
              return missing(
                "The original expense allocations changed; refresh before recording reimbursement evidence.",
                [expectedAnswer("answer", "object")],
                [transactionSource(transaction, account)],
              );
            const categories = await lockRead(
              executor
                .select()
                .from(financeCategories)
                .where(
                  and(
                    eq(financeCategories.userId, userId),
                    inArray(
                      financeCategories.id,
                      [...new Set(allocations.map((item) => item.categoryId))].sort(),
                    ),
                  ),
                )
                .orderBy(financeCategories.id),
            );
            if (categories.length !== new Set(allocations.map((item) => item.categoryId)).size)
              return missing("The expense allocation category is no longer available.", [
                expectedAnswer("answer", "object"),
              ]);
            if (allocations.length !== 1)
              return missing(
                "This expense has a multi-allocation breakdown. Confirm its reimbursement share with a fresh, explicit allocation breakdown.",
                [expectedAnswer("answer", "object")],
                [transactionSource(transaction, account)],
              );
            const amount = answer.data.kind === "reimbursable" ? toCents(answer.data.amount) : 0;
            if (amount > transaction.amount)
              return missing("The reimbursement cannot exceed the posted expense amount.", [
                expectedAnswer("answer", "object"),
              ]);
            const revision = snapshotRevision({
              allocations: allocations.map((item) => [
                item.id,
                item.revision,
                item.updatedAt.toISOString(),
              ]),
              categories: categories.map((item) => [item.id, item.name]),
              transaction: [transaction.id, transaction.updatedAt.toISOString()],
            });
            const plan = {
              allocationIds: allocations.map((item) => item.id),
              allocations: allocations.map((item) => ({
                allocationOrder: item.allocationOrder,
                categoryId: item.categoryId,
                rationale: item.rationale,
                treatment: item.treatment,
              })),
              amount,
              categoryId: allocations[0]?.categoryId,
              kind: answer.data.kind,
              transactionId: transaction.id,
            };
            const base = prepared(
              { ...commonInput, plan },
              revision,
              [
                {
                  entityId: transaction.id,
                  entityType: "finance_transaction",
                  summary:
                    answer.data.kind === "entirely_personal"
                      ? "Record that the expense is entirely personal."
                      : "Record the expense reimbursement and retain only its personal remainder.",
                },
              ],
              [transactionSource(transaction, account)],
              ["The answer is recorded as person-provided reimbursement evidence."],
            );
            return {
              ...base,
              semanticTargetKeys: [
                `account:${account.id}`,
                `transaction:${transaction.id}`,
                ...allocations.map((item) => `allocation:${item.id}`),
              ].sort(),
            };
          }
          if (reimbursementIds.length > 0) {
            if (answer.data.kind === "not_sure")
              return missing("The incoming credit still needs a reimbursement decision.", [
                expectedAnswer("answer", "object"),
              ]);
            if (answer.data.kind !== "not_reimbursement" && answer.data.kind !== "match")
              return missing("Choose a credit reimbursement answer for this incoming credit.", [
                expectedAnswer("answer", "object"),
              ]);
            if (transaction.pending || transaction.direction !== "income")
              return missing("The reimbursement credit must remain a posted income transaction.", [
                expectedAnswer("answer", "object"),
              ]);
            const cases = prelockedCases;
            const allMatches = await lockReimbursementMatches(
              executor,
              userId,
              {
                creditTransactionIds: [transaction.id],
                reimbursementIds: cases.map((item) => item.id),
              },
              lockTargets,
            );
            const matches = allMatches.filter((item) =>
              cases.some((entry) => entry.id === item.reimbursementId),
            );
            const creditMatches = allMatches.filter(
              (item) => item.creditTransactionId === transaction.id,
            );
            if (answer.data.kind === "match") {
              const requested = answer.data.matches;
              const uniqueIds = new Set(requested.map((item) => item.reimbursementId));
              if (
                uniqueIds.size !== requested.length ||
                requested.some(
                  (item) =>
                    !uniqueIds.has(item.reimbursementId) ||
                    !reimbursementIds.includes(item.reimbursementId),
                )
              )
                return missing(
                  "Match only the reimbursement cases named in this question, once each.",
                  [expectedAnswer("answer", "object")],
                );
              const caseById = new Map(cases.map((item) => [item.id, item]));
              const receivedByCase = new Map<string, number>();
              for (const match of matches)
                receivedByCase.set(
                  match.reimbursementId,
                  (receivedByCase.get(match.reimbursementId) ?? 0) + match.amount,
                );
              const requestedCents = requested.reduce((sum, item) => sum + toCents(item.amount), 0);
              const usedCredit = creditMatches.reduce((sum, item) => sum + item.amount, 0);
              if (
                requestedCents + usedCredit > transaction.amount ||
                requested.some((item) => {
                  const current = caseById.get(item.reimbursementId);
                  return (
                    !current ||
                    current.status === "cancelled" ||
                    creditMatches.some((match) => match.reimbursementId === current.id) ||
                    toCents(item.amount) >
                      current.expectedAmount - (receivedByCase.get(current.id) ?? 0)
                  );
                })
              )
                return missing(
                  "The credit or reimbursement case no longer has the requested remaining amount.",
                  [expectedAnswer("answer", "object")],
                );
            }
            const revision = snapshotRevision({
              cases: cases.map((item) => [item.id, item.revision, item.updatedAt.toISOString()]),
              credit: [transaction.id, transaction.updatedAt.toISOString()],
              matches: [...matches, ...creditMatches].map((item) => [
                item.id,
                item.reimbursementId,
                item.creditTransactionId,
                item.amount,
              ]),
            });
            const base = prepared(
              {
                ...commonInput,
                plan: {
                  creditTransactionId: transaction.id,
                  kind: answer.data.kind,
                  matches: answer.data.kind === "match" ? answer.data.matches : [],
                  reimbursementIds: cases.map((item) => item.id),
                },
              },
              revision,
              [
                {
                  entityId: transaction.id,
                  entityType: "finance_transaction",
                  summary:
                    answer.data.kind === "not_reimbursement"
                      ? "Record that this income credit is not a reimbursement."
                      : "Match this credit to the selected reimbursement cases.",
                },
              ],
              [transactionSource(transaction, account)],
              ["The answer is recorded as person-provided reimbursement evidence."],
            );
            return {
              ...base,
              semanticTargetKeys: [
                `account:${account.id}`,
                `transaction:${transaction.id}`,
                ...cases.map((item) => `reimbursement:${item.id}`),
              ].sort(),
            };
          }
          return missing("The reimbursement question no longer has a supported candidate.", []);
        }
        const input = reconcileFinanceReimbursementInputSchema.safeParse(rawInput);
        if (!input.success)
          return missing("Provide a valid reimbursement operation and its current revision.", [
            expectedAnswer("operation", "string", {
              choices: ["create", "match_credit", "cancel", "correct_expected", "unmatch_credit"],
            }),
          ]);
        if (
          input.data.operation === "create" &&
          actorType === "agent" &&
          input.data.evidence.sourceRefs.length === 0
        )
          return missing(
            "Provide bounded evidence for the expected reimbursement before proposing it.",
            [expectedAnswer("evidence", "object_array", { example: "[{ source: 'receipt' }]" })],
          );
        const allocationId =
          input.data.operation === "create" ? input.data.allocationId : undefined;
        const preliminary = allocationId
          ? (
              await executor
                .select()
                .from(financeTransactionAllocations)
                .where(
                  and(
                    eq(financeTransactionAllocations.id, allocationId),
                    eq(financeTransactionAllocations.userId, userId),
                  ),
                )
                .limit(1)
            )[0]
          : undefined;
        const existing =
          input.data.operation === "create"
            ? []
            : await executor
                .select()
                .from(financeReimbursements)
                .where(
                  and(
                    eq(financeReimbursements.id, input.data.reimbursementId),
                    eq(financeReimbursements.userId, userId),
                  ),
                )
                .limit(1);
        const reimbursement = existing[0];
        const resolvedAllocationId = allocationId ?? reimbursement?.allocationId;
        if (!resolvedAllocationId)
          return missing("Choose one of your owned reimbursements or reimbursable allocations.", [
            expectedAnswer("reimbursementId", "string"),
          ]);
        const allocation =
          preliminary ??
          (
            await lockRead(
              executor
                .select()
                .from(financeTransactionAllocations)
                .where(
                  and(
                    eq(financeTransactionAllocations.id, resolvedAllocationId),
                    eq(financeTransactionAllocations.userId, userId),
                  ),
                )
                .limit(1),
            )
          )[0];
        if (allocation?.state !== "active" || allocation.treatment !== "reimbursable")
          return missing("Choose an active reimbursable allocation that belongs to you.", [
            expectedAnswer("allocationId", "string"),
          ]);
        const [expense] = await executor
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.id, allocation.transactionId),
              eq(financeTransactions.userId, userId),
            ),
          )
          .limit(1);
        let credit: typeof financeTransactions.$inferSelect | undefined;
        if (input.data.operation === "match_credit") {
          [credit] = await executor
            .select()
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.id, input.data.creditTransactionId),
                eq(financeTransactions.userId, userId),
              ),
            )
            .limit(1);
        }
        if (!expense || (input.data.operation === "match_credit" && !credit))
          return missing("Choose owned posted transaction evidence for this reimbursement.", [
            expectedAnswer("creditTransactionId", "string"),
          ]);
        const accounts = await lockAccounts([
          expense.accountId,
          ...(credit ? [credit.accountId] : []),
        ]);
        const accountById = new Map(accounts.map((account) => [account.id, account]));
        const expenseAccount = accountById.get(expense.accountId);
        const creditAccount = credit ? accountById.get(credit.accountId) : undefined;
        if (!expenseAccount || (credit && !creditAccount))
          return missing("The reimbursement transaction account is unavailable.", []);
        const lockedExpense = (
          await lockRead(
            executor
              .select()
              .from(financeTransactions)
              .where(eq(financeTransactions.id, expense.id))
              .limit(1),
          )
        )[0];
        const lockedCredit = credit
          ? (
              await lockRead(
                executor
                  .select()
                  .from(financeTransactions)
                  .where(eq(financeTransactions.id, credit.id))
                  .limit(1),
              )
            )[0]
          : undefined;
        const lockedAllocation = (
          await lockRead(
            executor
              .select()
              .from(financeTransactionAllocations)
              .where(eq(financeTransactionAllocations.id, allocation.id))
              .limit(1),
          )
        )[0];
        if (!lockedExpense || !lockedAllocation || (credit && !lockedCredit))
          return missing("The reimbursement evidence changed; refresh before continuing.", []);
        const canonicalEvidence = {
          sourceRefs: [
            transactionSource(lockedExpense, expenseAccount),
            ...(lockedCredit && creditAccount
              ? [transactionSource(lockedCredit, creditAccount)]
              : []),
          ],
          summary: input.data.evidence.summary,
        };
        const cases = await lockRead(
          executor
            .select()
            .from(financeReimbursements)
            .where(
              and(
                eq(financeReimbursements.userId, userId),
                eq(financeReimbursements.allocationId, lockedAllocation.id),
              ),
            )
            .orderBy(financeReimbursements.id),
        );
        const current =
          input.data.operation === "create"
            ? undefined
            : cases.find((item) => item.id === reimbursement?.id);
        const matches = current
          ? await lockRead(
              executor
                .select()
                .from(financeReimbursementMatches)
                .where(eq(financeReimbursementMatches.reimbursementId, current.id))
                .orderBy(financeReimbursementMatches.id),
            )
          : [];
        const matchInput = input.data.operation === "match_credit" ? input.data : null;
        const idempotentMatch =
          matchInput !== null &&
          matches.some(
            (match) =>
              match.creditTransactionId === matchInput.creditTransactionId &&
              match.amount === toCents(matchInput.amount) &&
              match.rationale === matchInput.rationale &&
              stableFinanceActionInput(match.evidence) ===
                stableFinanceActionInput(canonicalEvidence),
          );
        const idempotentCancel =
          input.data.operation === "cancel" && current?.status === "cancelled";
        if (
          input.data.operation !== "create" &&
          (!current ||
            (current.revision !== input.data.expectedRevision &&
              !idempotentMatch &&
              !idempotentCancel))
        )
          return missing("The reimbursement changed; refresh its revision before continuing.", [
            expectedAnswer("expectedRevision", "number"),
          ]);
        if (input.data.operation === "create") {
          const createInput = input.data;
          const expected = toCents(input.data.expectedAmount);
          const replayedCreate = await findClaimReplay(executor, userId, cases, {
            ...createInput,
            evidence: canonicalEvidence,
          });
          if (
            !replayedCreate &&
            expected +
              cases.reduce(
                (sum, item) =>
                  sum + (item.status === "cancelled" ? item.receivedAmount : item.expectedAmount),
                0,
              ) >
              lockedAllocation.amount
          )
            return missing("The reimbursement exceeds the allocation's remaining capacity.", [
              expectedAnswer("expectedAmount", "number"),
            ]);
        }
        if (input.data.operation === "match_credit") {
          if (!lockedCredit || !isPostedCredit(lockedCredit))
            return missing("Choose a posted income credit to reconcile.", [
              expectedAnswer("creditTransactionId", "string"),
            ]);
          const creditMatches = await lockRead(
            executor
              .select()
              .from(financeReimbursementMatches)
              .where(eq(financeReimbursementMatches.creditTransactionId, lockedCredit.id))
              .orderBy(financeReimbursementMatches.id),
          );
          const amount = toCents(input.data.amount);
          if (
            !idempotentMatch &&
            (!current ||
              amount > current.expectedAmount - current.receivedAmount ||
              amount + creditMatches.reduce((sum, match) => sum + match.amount, 0) >
                lockedCredit.amount)
          )
            return missing(
              "The credit or reimbursement no longer has the requested remaining amount.",
              [expectedAnswer("amount", "number")],
            );
        }
        const revision = snapshotRevision({
          allocation: [
            lockedAllocation.id,
            lockedAllocation.revision,
            lockedAllocation.updatedAt.toISOString(),
          ],
          case: current ? [current.id, current.revision, current.updatedAt.toISOString()] : null,
          credit: lockedCredit ? [lockedCredit.id, lockedCredit.updatedAt.toISOString()] : null,
          expense: [lockedExpense.id, lockedExpense.updatedAt.toISOString()],
          matches: matches.map((match) => [match.id, match.amount, match.updatedAt.toISOString()]),
        });
        // Evidence references are capability-bearing provenance, never caller
        // assertions. Retain the bounded summary but replace every
        // supplied reference with the owned records just locked above.
        const canonicalInput = {
          ...input.data,
          evidence: canonicalEvidence,
        };
        const target = current?.id ?? lockedAllocation.id;
        const base = prepared(
          canonicalInput,
          revision,
          [
            {
              entityId: target,
              entityType: "finance_reimbursement",
              summary:
                input.data.operation === "cancel"
                  ? "Cancel the reimbursement and restore its unmatched share to personal spending."
                  : input.data.operation === "match_credit"
                    ? "Match an observed credit to a reimbursement."
                    : input.data.operation === "correct_expected"
                      ? "Correct the expected reimbursement amount and payer."
                      : input.data.operation === "unmatch_credit"
                        ? "Remove the incorrect reimbursement credit match."
                        : "Track an expected reimbursement against a reimbursable allocation.",
            },
          ],
          [
            transactionSource(lockedExpense, expenseAccount),
            ...(lockedCredit && creditAccount
              ? [transactionSource(lockedCredit, creditAccount)]
              : []),
          ],
        );
        return {
          ...base,
          semanticTargetKeys: [
            ...new Set([
              ...base.semanticTargetKeys,
              `allocation:${lockedAllocation.id}`,
              `transaction:${lockedExpense.id}`,
              `account:${expenseAccount.id}`,
              ...(lockedCredit && creditAccount
                ? [`transaction:${lockedCredit.id}`, `account:${creditAccount.id}`]
                : []),
            ]),
          ].sort(),
        };
      }
      case "income_stream": {
        const input = parse<UpdateFinanceIncomeStreamInput>(updateFinanceIncomeStreamInputSchema);
        const id = typeof rawInput.id === "string" ? rawInput.id : "";
        if (!input || !id)
          return missing("Provide a valid income-stream ID, displayed revision and status.", [
            expectedAnswer("expectedRevision", "number"),
            expectedAnswer("id", "string"),
            expectedAnswer("status", "string", { choices: ["active", "paused"] }),
          ]);
        const item = await row(
          lockRead(
            executor
              .select()
              .from(financeIncomeStreams)
              .where(and(eq(financeIncomeStreams.id, id), eq(financeIncomeStreams.userId, userId)))
              .orderBy(financeIncomeStreams.id)
              .limit(1),
          ),
          "Choose one of your income streams.",
          [expectedAnswer("id", "string")],
        );
        if ("question" in item) return item;
        if (item.revision !== input.expectedRevision) {
          const message = "The recurring source changed. Refresh and review it again.";
          if (staleDisposition === "needs_input") return missing(message, []);
          throw new AppError("conflict", message);
        }
        return prepared(
          { ...input, id },
          item.updatedAt.toISOString(),
          [
            {
              entityId: item.id,
              entityType: "finance_income_stream",
              summary: input.schedule
                ? `Set ${item.displayName} to arrive ${payScheduleWords(input.schedule)}.`
                : input.paycheck
                  ? `Record a changed paycheck from ${item.displayName}.`
                  : `Set ${item.displayName} to ${input.status}.`,
            },
          ],
          [localSource(item.id, item.updatedAt.toISOString())],
        );
      }
      default:
        return assertNever(actionKind);
    }
  }

  async function readBypass(executor: FinanceExecutor, userId: string, lock = false) {
    const query = executor
      .select({ reviewBypassEnabled: executionPolicySettings.reviewBypassEnabled })
      .from(executionPolicySettings)
      .where(eq(executionPolicySettings.userId, userId));
    const [settings] = lock ? await query.for("update").limit(1) : await query.limit(1);
    return settings?.reviewBypassEnabled === true;
  }

  async function applyReimbursementQuestion(
    input: Record<string, unknown>,
    context: MutationContext,
    executor: FinanceExecutor,
  ) {
    await lockReimbursementTopology(executor, context.principal.userId);
    const answer = financeReimbursementQuestionAnswerSchema.parse(input.answer);
    const plan = input.plan as Record<string, unknown>;
    const sourceRefs = input.sourceRefs as MaterialSourceReference[];
    const evidence = {
      sourceRefs,
      summary:
        answer.kind === "entirely_personal" || answer.kind === "reimbursable"
          ? answer.rationale
          : answer.kind === "not_reimbursement"
            ? "Person confirmed this credit is not a reimbursement."
            : "Person confirmed the reimbursement credit match.",
    };
    const userId = context.principal.userId;
    const recordedAt = now();
    if (typeof plan.transactionId === "string") {
      const transactionId = plan.transactionId;
      if ((await reservedLedgerTransactions(executor, userId, [transactionId])).size)
        throw new AppError("conflict", "This expense is linked or already has a reimbursement.");
      if (answer.kind === "entirely_personal") {
        const [transaction] = await executor
          .update(financeTransactions)
          .set({ needsReview: false, updatedAt: recordedAt })
          .where(
            and(eq(financeTransactions.id, transactionId), eq(financeTransactions.userId, userId)),
          )
          .returning();
        if (!transaction) throw new AppError("conflict", "The expense could not be classified.");
        const categoryId = typeof plan.categoryId === "string" ? plan.categoryId : null;
        const [category] = categoryId
          ? await executor
              .select()
              .from(financeCategories)
              .where(
                and(eq(financeCategories.id, categoryId), eq(financeCategories.userId, userId)),
              )
              .limit(1)
          : [];
        await executor.insert(financeClassificationDecisions).values({
          categoryId: category?.id ?? null,
          categoryName: category?.name ?? transaction.category ?? "Uncategorized",
          confidence: 10_000,
          merchantId: transaction.merchantId,
          outcome: "confirmed",
          rationale: answer.rationale,
          source: "user",
          transactionId: transaction.id,
          userId,
        });
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.reimbursement_question_resolved",
            after: { disposition: "entirely_personal" },
            before: null,
            entityId: transaction.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        return { disposition: "entirely_personal", transactionId: transaction.id };
      }
      if (answer.kind !== "reimbursable")
        throw new AppError(
          "invalid_request",
          "The stored reimbursement expense answer is invalid.",
        );
      const allocationPlan = Array.isArray(plan.allocations)
        ? (plan.allocations as Array<Record<string, unknown>>)
        : [];
      const oldAllocationIds = Array.isArray(plan.allocationIds)
        ? plan.allocationIds.filter((id): id is string => typeof id === "string")
        : [];
      const categoryId = typeof plan.categoryId === "string" ? plan.categoryId : null;
      const reimbursementCents = typeof plan.amount === "number" ? plan.amount : NaN;
      if (!categoryId || !Number.isSafeInteger(reimbursementCents) || reimbursementCents <= 0)
        throw new AppError("conflict", "The prepared reimbursement plan is invalid.");
      const [transaction] = await executor
        .update(financeTransactions)
        .set({ needsReview: false, updatedAt: recordedAt })
        .where(
          and(eq(financeTransactions.id, transactionId), eq(financeTransactions.userId, userId)),
        )
        .returning();
      if (!transaction) throw new AppError("conflict", "The expense could not be updated.");
      await executor
        .update(financeTransactionAllocations)
        .set({ invalidatedAt: recordedAt, state: "invalidated", updatedAt: recordedAt })
        .where(
          and(
            eq(financeTransactionAllocations.userId, userId),
            inArray(financeTransactionAllocations.id, oldAllocationIds),
            eq(financeTransactionAllocations.state, "active"),
          ),
        );
      const first = allocationPlan[0];
      const order = typeof first?.allocationOrder === "number" ? first.allocationOrder : 0;
      const rationale = typeof first?.rationale === "string" ? first.rationale : answer.rationale;
      const personalCents = transaction.amount - reimbursementCents;
      const allocationValues = [
        ...(personalCents > 0
          ? [
              {
                allocationOrder: order,
                amount: personalCents,
                categoryId,
                rationale,
                transactionId: transaction.id,
                treatment: "personal" as const,
                userId,
              },
            ]
          : []),
        {
          allocationOrder: personalCents > 0 ? order + 1 : order,
          amount: reimbursementCents,
          categoryId,
          rationale: answer.rationale,
          transactionId: transaction.id,
          treatment: "reimbursable" as const,
          userId,
        },
      ];
      const createdAllocations = await executor
        .insert(financeTransactionAllocations)
        .values(allocationValues)
        .returning();
      const reimbursable = createdAllocations.find((item) => item.treatment === "reimbursable");
      if (!reimbursable)
        throw new AppError("conflict", "The reimbursement allocation could not be created.");
      const [reimbursement] = await executor
        .insert(financeReimbursements)
        .values({
          allocationId: reimbursable.id,
          dueDate: answer.dueDate,
          evidence,
          expectedAmount: reimbursementCents,
          payer: answer.payer,
          rationale: answer.rationale,
          userId,
        })
        .returning();
      if (!reimbursement)
        throw new AppError("conflict", "The reimbursement case could not be created.");
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.reimbursement_question_resolved",
          after: { disposition: "reimbursable", reimbursementId: reimbursement.id },
          before: null,
          entityId: reimbursement.id,
          entityType: "finance_reimbursement",
          ...context,
        }),
      );
      return {
        disposition: "reimbursable",
        personalAmount: personalCents / 100,
        reimbursementId: reimbursement.id,
        reimbursementAmount: reimbursementCents / 100,
      };
    }
    const creditTransactionId =
      typeof plan.creditTransactionId === "string" ? plan.creditTransactionId : null;
    if (!creditTransactionId)
      throw new AppError("conflict", "The prepared reimbursement credit plan is invalid.");
    if (answer.kind === "not_reimbursement") {
      const [credit] = await executor
        .update(financeTransactions)
        .set({ needsReview: false, updatedAt: recordedAt })
        .where(
          and(
            eq(financeTransactions.id, creditTransactionId),
            eq(financeTransactions.userId, userId),
          ),
        )
        .returning();
      if (!credit) throw new AppError("conflict", "The credit could not be classified.");
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.reimbursement_question_resolved",
          after: { disposition: "not_reimbursement" },
          before: null,
          entityId: credit.id,
          entityType: "finance_transaction",
          ...context,
        }),
      );
      return { disposition: "not_reimbursement", transactionId: credit.id };
    }
    if (answer.kind !== "match")
      throw new AppError("invalid_request", "The stored reimbursement credit answer is invalid.");
    const updated = [] as string[];
    for (const requested of answer.matches) {
      const [current] = await executor
        .select()
        .from(financeReimbursements)
        .where(
          and(
            eq(financeReimbursements.id, requested.reimbursementId),
            eq(financeReimbursements.userId, userId),
          ),
        )
        .limit(1);
      if (!current) throw new AppError("conflict", "The reimbursement case no longer exists.");
      await requireReceiptEligibility(executor, userId, current.allocationId, creditTransactionId);
      const amount = toCents(requested.amount);
      const receivedAmount = current.receivedAmount + amount;
      const [match] = await executor
        .insert(financeReimbursementMatches)
        .values({
          amount,
          creditTransactionId,
          evidence,
          rationale: "Person confirmed this reimbursement credit match.",
          reimbursementId: current.id,
          userId,
        })
        .returning();
      const [next] = await executor
        .update(financeReimbursements)
        .set({
          receivedAmount,
          revision: current.revision + 1,
          status: deriveReimbursementStatus({
            timezone: await reimbursementTimezone(executor, userId),
            cancelledAt: current.cancelledAt,
            dueDate: current.dueDate,
            expectedCents: current.expectedAmount,
            now: recordedAt,
            receivedCents: receivedAmount,
          }),
          updatedAt: recordedAt,
        })
        .where(eq(financeReimbursements.id, current.id))
        .returning();
      if (!match || !next)
        throw new AppError("conflict", "The reimbursement match could not be saved.");
      updated.push(next.id);
    }
    await executor
      .update(financeTransactions)
      .set({ needsReview: false, updatedAt: recordedAt })
      .where(
        and(
          eq(financeTransactions.id, creditTransactionId),
          eq(financeTransactions.userId, userId),
        ),
      );
    await executor.insert(auditEvents).values(
      auditValues({
        action: "finance.reimbursement_question_resolved",
        after: { disposition: "match", reimbursementCount: updated.length },
        before: null,
        entityId: creditTransactionId,
        entityType: "finance_transaction",
        ...context,
      }),
    );
    return { disposition: "match", reimbursementIds: updated };
  }

  async function applyPrepared(
    prepared: PreparedAction,
    context: MutationContext,
    executor?: FinanceExecutor,
    humanApproval?: { principal: Principal; reviewId: string },
  ) {
    const input = prepared.input;
    const privilegedContext = { ...context, financePreparedAction: true };
    const writer = (method: unknown) => method as TransactionalWriter;
    const invoke = (method: unknown, ...args: unknown[]) => writer(method).call(finances, ...args);
    switch (prepared.actionKind) {
      case "profile":
        return invoke(
          finances.updateProfile,
          input as never,
          privilegedContext as never,
          executor as never,
        );
      case "budget_plan": {
        if (
          "operation" in input &&
          (input.operation === "create" || input.operation === "update")
        ) {
          return invoke(
            finances.mutateFinanceBudgetBucket,
            input as never,
            privilegedContext as never,
            executor as never,
          );
        }
        // `payAccountId` is a recovery-only preparation override. It keeps a
        // corrected owned account in the private revision snapshot without
        // widening the public budget-plan writer contract or result.
        const { payAccountId: _payAccountId, ...budgetInput } = input;
        const budgetContext = {
          ...privilegedContext,
          ...(humanApproval
            ? {
                financeBudgetApproval: {
                  ...humanApproval,
                  fingerprint: financeActionFingerprint("budget_plan", budgetInput),
                },
              }
            : {}),
        };
        return "allocations" in input
          ? invoke(
              finances.setBudgetPlan,
              budgetInput as never,
              budgetContext as never,
              executor as never,
            )
          : invoke(
              finances.createBudget,
              budgetInput as never,
              budgetContext as never,
              executor as never,
            );
      }
      case "categorization":
        return ensureApplied(
          await invoke(
            finances.applyCategorizations,
            input as never,
            privilegedContext as never,
            executor as never,
          ),
        );
      case "recurring_obligation":
        return invoke(
          finances.updateRecurringObligation,
          String(input.id),
          input as never,
          privilegedContext as never,
          executor as never,
        );
      case "alert":
        return input.operation === "refresh"
          ? invoke(
              finances.refreshCashflowInsights,
              context.principal.userId,
              privilegedContext as never,
              executor as never,
            )
          : invoke(
              finances.resolveAlert,
              String(input.id),
              input as never,
              privilegedContext as never,
              executor as never,
            );
      case "income_stream":
        return invoke(
          finances.updateIncomeStream,
          String(input.id),
          input as never,
          privilegedContext as never,
          executor as never,
        );
      case "merchant":
        return "sourceMerchantId" in input
          ? invoke(
              finances.mergeMerchants,
              input as never,
              privilegedContext as never,
              executor as never,
            )
          : invoke(
              finances.updateMerchant,
              String(input.id),
              input as never,
              privilegedContext as never,
              executor as never,
            );
      case "transaction":
        if (input.operation === "admit_source_facts") {
          const source = financeProviderSourceActionInputSchema.parse(input);
          if (!executor || !context.sourceFactsAcquisition || !context.sourceFactsHash)
            throw new AppError(
              "forbidden",
              "Source admission requires fresh acquisition outside all effect locks.",
            );
          return finances.applyProviderSourceFacts(
            context.sourceFactsAcquisition,
            context.sourceFactsHash,
            source,
            context,
            executor as ActionTransaction,
          );
        }
        return "accountId" in input
          ? invoke(
              finances.createTransaction,
              input as never,
              privilegedContext as never,
              executor as never,
            )
          : invoke(
              finances.updateTransaction,
              String(input.id),
              input as never,
              privilegedContext as never,
              executor as never,
            );
      case "transaction_breakdown":
        return invoke(
          finances.setTransactionBreakdown,
          String(input.id),
          input as never,
          privilegedContext as never,
          executor as never,
        );
      case "reimbursement":
        if (input.operation === "answer_question")
          return applyReimbursementQuestion(input, context, executor ?? (db as FinanceExecutor));
        return invoke(
          finances.reconcileReimbursement,
          input as never,
          privilegedContext as never,
          executor as never,
        );
    }
    return assertNever(prepared.actionKind);
  }

  function ensureApplied(result: unknown) {
    if (
      Array.isArray(result) &&
      result.some(
        (item) =>
          item && typeof item === "object" && (item as { status?: unknown }).status === "failed",
      )
    ) {
      throw new AppError("conflict", "A prepared Finance categorization no longer applies.");
    }
    return result;
  }

  async function revalidate(
    prepared: PreparedAction,
    userId: string,
    executor: FinanceExecutor,
    actorType: Principal["actorType"] = "agent",
    staleDisposition: "conflict" | "needs_input" = "needs_input",
  ) {
    // There is no row lock for an absent target. The target-key advisory lock
    // covers that case and gives queueing, approval, and bypass commits the
    // same deterministic serialization point.
    for (const key of [...prepared.semanticTargetKeys].sort()) {
      await executor.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
    }
    if (prepared.actionKind === "budget_plan" && "month" in prepared.input) {
      await executor.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`finance-budget-plan:${userId}:${String(prepared.input.month)}`}, 0))`,
      );
    }
    const current = await prepare(
      prepared.actionKind,
      prepared.input,
      userId,
      executor,
      true,
      actorType,
      staleDisposition,
    );
    if ("status" in current) return current;
    if (current.expectedRevision !== prepared.expectedRevision) {
      if (prepared.actionKind === "budget_plan" && staleDisposition === "conflict") {
        throw new AppError(
          "conflict",
          "The Finance records changed after this action was prepared. Refresh the evidence and submit a new action.",
        );
      }
      return {
        question: question(
          prepared.actionKind,
          "The Finance records changed after this action was prepared. Refresh the evidence and submit a new action.",
          [],
        ),
        status: "needs_input" as const,
      };
    }
    return current;
  }

  async function queue(
    prepared: PreparedAction,
    context: MutationContext,
    executor: FinanceExecutor,
  ) {
    for (const key of [...prepared.semanticTargetKeys].sort()) {
      await executor.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
    }
    const pending = await executor
      .select()
      .from(financeAgentActionReviews)
      .where(
        and(
          eq(financeAgentActionReviews.userId, context.principal.userId),
          eq(financeAgentActionReviews.status, "pending"),
        ),
      )
      .orderBy(desc(financeAgentActionReviews.updatedAt));
    const existing = pending.find((row) => row.fingerprint === prepared.fingerprint);
    if (
      existing &&
      existing.expectedRevision === prepared.expectedRevision &&
      stableFinanceActionInput(existing.safeChanges) ===
        stableFinanceActionInput(prepared.safeChanges) &&
      stableFinanceActionInput(existing.sourceRefs) ===
        stableFinanceActionInput(prepared.sourceRefs)
    )
      return reviewFromRow(existing);
    const keys = new Set(prepared.semanticTargetKeys);
    const stale = pending.filter(
      (row) =>
        row.actionKind === prepared.actionKind &&
        (row.semanticTargetKeys as string[]).some((key) => keys.has(key)),
    );
    if (stale.length) {
      await executor
        .update(financeAgentActionReviews)
        .set({ status: "superseded", updatedAt: now() })
        .where(
          inArray(
            financeAgentActionReviews.id,
            stale.map((row) => row.id),
          ),
        );
    }
    try {
      const [created] = await executor
        .insert(financeAgentActionReviews)
        .values({
          actionKind: prepared.actionKind,
          expectedRevision: prepared.expectedRevision,
          fingerprint: prepared.fingerprint,
          maintenanceRunId: null,
          privatePayload: {
            assumptions: prepared.assumptions,
            input: prepared.input,
            rationale: prepared.rationale,
          },
          requestingAgentId: context.principal.actorId,
          safeChanges: prepared.safeChanges,
          semanticTargetKeys: prepared.semanticTargetKeys,
          sourceRefs: prepared.sourceRefs,
          userId: context.principal.userId,
        })
        .returning();
      if (!created) throw new Error("The Finance action review could not be saved.");
      return reviewFromRow(created);
    } catch (error) {
      // The partial unique fingerprint index is also the concurrent replay
      // fence. A competing request returns the exact same pending review.
      const [replayed] = await executor
        .select()
        .from(financeAgentActionReviews)
        .where(
          and(
            eq(financeAgentActionReviews.userId, context.principal.userId),
            eq(financeAgentActionReviews.fingerprint, prepared.fingerprint),
            eq(financeAgentActionReviews.status, "pending"),
          ),
        )
        .limit(1);
      if (replayed) return reviewFromRow(replayed);
      throw error;
    }
  }

  function requestingAgentContext(
    context: MutationContext,
    requestingAgentId: string,
  ): MutationContext {
    return {
      ...context,
      principal: { ...context.principal, actorId: requestingAgentId, actorType: "agent" },
    };
  }

  async function settleMaintenanceCandidateInTransaction(input: {
    candidateId: string;
    context: MutationContext;
    manifest?: {
      review: typeof financeAgentActionReviews.$inferSelect;
      principal: Principal;
      proof?: string | undefined;
    };
    expectedItemFingerprints?: string[];
    expectedRevision: string;
    expectedRunId?: string;
    expectedState: "awaiting_approval" | "challenged";
    executor: FinanceExecutor;
    mode: "apply" | "queue";
    reviewId?: string;
    humanApproval?: { principal: Principal; reviewId: string };
    serverHandoff?: boolean;
  }) {
    const { candidateId, executor, expectedRevision } = input;
    let context = input.context;
    await lockFinanceEffectOwner(executor as ActionTransaction, context.principal.userId);
    const [candidate] = await executor
      .select()
      .from(financeMaintenanceCandidates)
      .where(
        and(
          eq(financeMaintenanceCandidates.id, candidateId),
          eq(financeMaintenanceCandidates.userId, context.principal.userId),
        ),
      )
      .for("update")
      .limit(1);
    if (!candidate)
      throw new AppError("not_found", "The Finance maintenance candidate is not available.");
    if (candidate.state === "committed") {
      if (
        candidate.revision !== expectedRevision ||
        (input.expectedRunId && input.expectedRunId !== candidate.runId)
      )
        throw new AppError("conflict", "The committed candidate has a different exact revision.");
      const [committedRun] = await executor
        .select()
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.id, candidate.runId),
            eq(workspaceMaintenanceRuns.userId, context.principal.userId),
          ),
        )
        .for("update");
      if (!committedRun)
        throw new AppError("conflict", "The committed Finance run is unavailable.");
      await loadCandidateExecutionPrincipal(
        executor as ActionTransaction,
        committedRun,
        candidate.id,
        expectedRevision,
        context.principal,
        {
          fence: context.financeExecution,
          humanApproval: input.humanApproval?.principal,
          serverHandoff: input.serverHandoff,
          requireExecution: input.mode === "apply",
          receiptOnly: true,
        },
      );
      return { candidateId, status: "committed" as const };
    }
    const acceptsState =
      candidate.state === input.expectedState ||
      (input.mode === "queue" && candidate.state === "awaiting_approval");
    if (
      !acceptsState ||
      candidate.revision !== expectedRevision ||
      (input.expectedRunId !== undefined && candidate.runId !== input.expectedRunId)
    ) {
      if (input.reviewId) {
        await executor
          .update(financeAgentActionReviews)
          .set({ status: "superseded", updatedAt: now() })
          .where(eq(financeAgentActionReviews.id, input.reviewId));
        return { candidateId, status: "superseded" as const };
      }
      throw new AppError(
        "conflict",
        "The Finance maintenance candidate changed before settlement.",
      );
    }
    const [run] = await executor
      .select()
      .from(workspaceMaintenanceRuns)
      .where(
        and(
          eq(workspaceMaintenanceRuns.id, candidate.runId),
          eq(workspaceMaintenanceRuns.userId, context.principal.userId),
        ),
      )
      .for("update")
      .limit(1);
    if (!run) throw new AppError("conflict", "The Finance maintenance run is no longer available.");
    context = {
      ...context,
      principal: await loadCandidateExecutionPrincipal(
        executor as ActionTransaction,
        run,
        candidate.id,
        expectedRevision,
        context.principal,
        {
          fence: context.financeExecution,
          humanApproval: input.humanApproval?.principal,
          serverHandoff: input.serverHandoff,
          requireExecution: input.mode === "apply",
        },
      ),
    };
    const checkpoint = run.checkpoint as {
      candidateId?: string;
      phase?: string;
      revision?: string;
    } | null;
    const settlingApproval = candidate.state === "awaiting_approval";
    const expectedRunStatus = settlingApproval ? "awaiting_approval" : "awaiting_agent_challenge";
    const expectedPhase = settlingApproval ? "approval" : "challenge";
    if (
      run.status !== expectedRunStatus ||
      checkpoint?.candidateId !== candidate.id ||
      checkpoint.phase !== expectedPhase ||
      checkpoint.revision !== expectedRevision
    ) {
      if (input.reviewId) {
        await executor
          .update(financeAgentActionReviews)
          .set({ status: "superseded", updatedAt: now() })
          .where(eq(financeAgentActionReviews.id, input.reviewId));
        return { candidateId, status: "superseded" as const };
      }
      throw new AppError("conflict", "The Finance maintenance run changed before settlement.");
    }
    const items = await executor
      .select()
      .from(financeMaintenanceCandidateItems)
      .where(eq(financeMaintenanceCandidateItems.candidateId, candidate.id))
      .orderBy(asc(financeMaintenanceCandidateItems.ordinal))
      .for("update");
    if (items.some((item) => item.disposition === "question"))
      return { candidateId, status: "needs_input" as const };
    const preparedItems = items.filter((item) => item.disposition === "prepared");
    const preparedFingerprints = preparedItems.map((item) => item.fingerprint);
    const hasExpectedItems = input.expectedItemFingerprints
      ? preparedFingerprints.length === input.expectedItemFingerprints.length &&
        preparedFingerprints.every(
          (fingerprint, index) => fingerprint === input.expectedItemFingerprints?.[index],
        )
      : true;
    const supersedeAndRebuild = async () => {
      await executor
        .update(financeMaintenanceCandidates)
        .set({ state: "superseded", updatedAt: now() })
        .where(eq(financeMaintenanceCandidates.id, candidate.id));
      await executor
        .update(workspaceMaintenanceRuns)
        .set({
          checkpoint: { candidateId: candidate.id, phase: "prepare", reason: "candidate_drift" },
          leaseClaimId: null,
          leaseExpiresAt: null,
          retryAt: null,
          status: "queued",
          updatedAt: now(),
        })
        .where(eq(workspaceMaintenanceRuns.id, candidate.runId));
      await executor
        .delete(workspaceMaintenanceSteps)
        .where(eq(workspaceMaintenanceSteps.runId, candidate.runId));
      if (input.reviewId)
        await executor
          .update(financeAgentActionReviews)
          .set({ status: "superseded", updatedAt: now() })
          .where(eq(financeAgentActionReviews.id, input.reviewId));
      return { candidateId, status: "superseded" as const };
    };
    if (!hasExpectedItems) return supersedeAndRebuild();
    if (input.mode === "queue") {
      const fingerprint = `sha256:${createHash("sha256")
        .update(
          JSON.stringify({
            candidateId,
            expectedRevision,
            items: preparedFingerprints,
          }),
        )
        .digest("hex")}`;
      const [created] = await executor
        .insert(financeAgentActionReviews)
        .values({
          actionKind: "maintenance_turn",
          expectedRevision,
          fingerprint,
          maintenanceRunId: candidate.runId,
          privatePayload: {
            candidateId,
            expectedRevision,
            itemFingerprints: preparedFingerprints,
            manifestDigest: reviewManifestDigest(preparedItems),
            rationale: "Review one prepared Finance maintenance turn.",
            runId: candidate.runId,
          },
          requestingAgentId: context.principal.actorId,
          safeChanges: preparedItems
            .flatMap((item) => item.safeChanges as FinanceSafeChange[])
            .slice(0, 100),
          semanticTargetKeys: [`finance-maintenance-candidate:${candidateId}`],
          sourceRefs: preparedItems.flatMap((item) => item.sourceRefs).slice(0, 100),
          userId: context.principal.userId,
        })
        .onConflictDoNothing()
        .returning();
      const review =
        created ??
        (
          await executor
            .select()
            .from(financeAgentActionReviews)
            .where(
              and(
                eq(financeAgentActionReviews.userId, context.principal.userId),
                eq(financeAgentActionReviews.fingerprint, fingerprint),
                eq(financeAgentActionReviews.status, "pending"),
              ),
            )
            .limit(1)
        )[0];
      if (!review) throw new Error("The Finance maintenance review could not be saved.");
      if (candidate.state !== "awaiting_approval")
        await executor
          .update(financeMaintenanceCandidates)
          .set({ state: "awaiting_approval", updatedAt: now() })
          .where(eq(financeMaintenanceCandidates.id, candidate.id));
      await executor
        .update(workspaceMaintenanceRuns)
        .set({
          checkpoint: { candidateId, phase: "approval", revision: expectedRevision },
          leaseClaimId: null,
          leaseExpiresAt: null,
          retryAt: null,
          status: "awaiting_approval",
          updatedAt: now(),
        })
        .where(eq(workspaceMaintenanceRuns.id, candidate.runId));
      return { review: reviewFromRow(review), status: "pending_review" as const };
    }
    if (input.manifest) {
      const { review, principal, proof } = input.manifest;
      reviewManifest(review, preparedItems, principal, reviewSigningKey, now()).requireComplete(
        proof,
      );
    }
    const currentItems: Array<{ item: (typeof items)[number]; prepared: PreparedAction }> = [];
    for (const item of preparedItems) {
      const payload = item.privatePayload as {
        actionKind?: string;
        input?: Record<string, unknown>;
      };
      if (!payload.actionKind || !payload.input)
        throw new AppError(
          "conflict",
          "A Finance maintenance item is missing its prepared action.",
        );
      const prepared = await prepare(
        supportedActionKind(payload.actionKind),
        payload.input,
        context.principal.userId,
        executor,
        true,
        context.principal.actorType,
        "needs_input",
      );
      if (
        "status" in prepared ||
        financeCandidateActionFingerprint(prepared.actionKind, prepared.input) !== item.fingerprint
      )
        return supersedeAndRebuild();
      const current = await revalidate(
        prepared,
        context.principal.userId,
        executor,
        context.principal.actorType,
      );
      if (
        "status" in current ||
        (input.manifest &&
          (stableFinanceActionInput(current.safeChanges) !==
            stableFinanceActionInput(item.safeChanges) ||
            stableFinanceActionInput(current.sourceRefs) !==
              stableFinanceActionInput(item.sourceRefs)))
      )
        return supersedeAndRebuild();
      currentItems.push({ item, prepared: current });
    }
    const currentSnapshot = await finances.maintenanceCandidateSnapshot(
      context.principal.userId,
      run.scope,
      items,
      candidate.discoveryRevision,
      executor,
    );
    if (currentSnapshot.revision !== candidate.revision) return supersedeAndRebuild();
    await executor
      .update(financeMaintenanceCandidates)
      .set({ state: "committing", updatedAt: now() })
      .where(
        and(
          eq(financeMaintenanceCandidates.id, candidate.id),
          eq(financeMaintenanceCandidates.state, input.expectedState),
          eq(financeMaintenanceCandidates.revision, expectedRevision),
        ),
      );
    const [sourceChallenge] = await executor
      .select({ coverage: financeLedgerChallenges.coverage })
      .from(financeLedgerChallenges)
      .where(
        and(
          eq(financeLedgerChallenges.userId, run.userId),
          eq(financeLedgerChallenges.candidateId, candidate.id),
        ),
      )
      .limit(1);
    const rawClaim = (sourceChallenge?.coverage as { conversationEvidence?: unknown } | undefined)
      ?.conversationEvidence;
    const claim =
      rawClaim === undefined ? undefined : financeConversationCausalClaimSchema.parse(rawClaim);
    await commitFinanceCandidateEffects({
      db,
      tx: executor as ActionTransaction,
      run,
      candidateId: candidate.id,
      candidateRevision: expectedRevision,
      principal: context.principal,
      requestId: context.requestId,
      items: currentItems.map(({ item }) => item),
      now: now(),
      ...(claim ? { claim } : {}),
      ...(input.humanApproval ? { humanApproval: input.humanApproval } : {}),
      applyEffects: async (effectRequestId) => {
        const effectContext = { ...context, requestId: effectRequestId };
        for (const { item, prepared } of currentItems) {
          await applyPrepared(prepared, effectContext, executor, input.humanApproval);
          await executor
            .update(financeMaintenanceCandidateItems)
            .set({ disposition: "committed", updatedAt: now() })
            .where(eq(financeMaintenanceCandidateItems.id, item.id));
        }
        // Expiry is wall-clock state: recheck after the whole loop so any loss rolls
        // back financial writes, audits and their immutable effect receipt together.
        await loadCandidateExecutionPrincipal(
          executor as ActionTransaction,
          run,
          candidate.id,
          expectedRevision,
          context.principal,
          {
            fence: context.financeExecution,
            humanApproval: input.humanApproval?.principal,
            serverHandoff: input.serverHandoff,
            requireExecution: input.mode === "apply",
          },
        );
      },
    });
    await executor
      .update(financeMaintenanceCandidates)
      .set({ state: "committed", updatedAt: now() })
      .where(
        and(
          eq(financeMaintenanceCandidates.id, candidate.id),
          eq(financeMaintenanceCandidates.state, "committing"),
        ),
      );
    await executor
      .update(workspaceMaintenanceRuns)
      .set({
        checkpoint: { candidateId, phase: "health_refresh" },
        leaseClaimId: null,
        leaseExpiresAt: null,
        retryAt: null,
        status: "queued",
        updatedAt: now(),
      })
      .where(
        and(
          eq(workspaceMaintenanceRuns.id, candidate.runId),
          eq(workspaceMaintenanceRuns.status, expectedRunStatus),
        ),
      );
    return { candidateId, status: "committed" as const };
  }

  // Keep the anchor even if another device resolved it. Compare both columns
  // in PostgreSQL so microsecond timestamps never round-trip through JS.
  function actionRows(
    userId: string,
    questions: boolean,
    limit: number,
    id?: string,
    after?: string,
    executor: Pick<Database, "select"> = db,
  ) {
    if (id && after)
      throw new AppError("invalid_request", "Request an exact Finance item or a page.");
    const rows = financeAgentActionReviews;
    return executor
      .select()
      .from(rows)
      .where(
        and(
          eq(rows.userId, userId),
          questions ? eq(rows.actionKind, "question") : ne(rows.actionKind, "question"),
          id ? eq(rows.id, id) : eq(rows.status, "pending"),
          // Questions read oldest first so the bounded queue keeps its order; reviews read newest
          // first. Pages honor the requested limit, so paging with `after` reaches the total.
          after && questions
            ? sql`(${rows.createdAt}, ${rows.id}) > (
        select anchor.created_at, anchor.id from finance_agent_action_reviews as anchor
        where anchor.id = ${after} and anchor.user_id = ${userId}
        and anchor.action_kind = 'question'
      )`
            : after
              ? sql`(${rows.createdAt}, ${rows.id}) < (
        select anchor.created_at, anchor.id from finance_agent_action_reviews as anchor
        where anchor.id = ${after} and anchor.user_id = ${userId}
        and anchor.action_kind <> 'question'
      )`
              : undefined,
        ),
      )
      .orderBy(
        ...(questions
          ? [asc(rows.createdAt), asc(rows.id)]
          : [desc(rows.createdAt), desc(rows.id)]),
      )
      .limit(limit);
  }

  function pendingPage(userId: string, questions: boolean, limit: number, after?: string) {
    return db.transaction(
      async (tx) => {
        const rows = await actionRows(userId, questions, limit, undefined, after, tx);
        const [count] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(financeAgentActionReviews)
          .where(
            and(
              eq(financeAgentActionReviews.userId, userId),
              questions
                ? eq(financeAgentActionReviews.actionKind, "question")
                : ne(financeAgentActionReviews.actionKind, "question"),
              eq(financeAgentActionReviews.status, "pending"),
            ),
          );
        return { rows, total: count?.total ?? 0 };
      },
      { accessMode: "read only", isolationLevel: "repeatable read" },
    );
  }

  return {
    prepare,
    async prepareMaintenanceCandidateDraft(
      actionKind: SupportedActionKind,
      input: Record<string, unknown>,
      userId: string,
      executor?: FinanceExecutor,
      actorType: Principal["actorType"] = "agent",
    ): Promise<FinanceMaintenanceCandidateItemDraft> {
      if (executor) await lockActionLedger(executor, userId, actionKind);
      const result = await prepare(
        actionKind,
        input,
        userId,
        executor ?? db,
        executor !== undefined,
        actorType,
      );
      if ("status" in result) {
        return financeMaintenanceCandidateItemDraftSchema.parse({
          actionKind: "question",
          assumptions: [],
          disposition: "question",
          evidence: { confidence: 0, rationale: result.question.why },
          expectedRevision: null,
          fingerprint: `sha256:${financeActionFingerprint("question", { actionKind, input })}`,
          privatePayload: {
            asOf: now().toISOString(),
            choices: result.question.choices,
            expectedAnswer: result.question.expectedAnswer,
            prompt: result.question.prompt,
            transactionId: null,
            underlyingAction: actionKind,
            why: result.question.why,
          },
          safeChanges: [],
          sourceRefs: result.question.sourceRefs,
        });
      }
      return financeMaintenanceCandidateItemDraftSchema.parse({
        actionKind: result.actionKind,
        assumptions: result.assumptions,
        disposition: "prepared",
        evidence: { confidence: 1, rationale: result.rationale },
        expectedRevision: result.expectedRevision,
        fingerprint: `sha256:${result.fingerprint}`,
        privatePayload: { actionKind: result.actionKind, input: result.input },
        safeChanges: result.safeChanges,
        sourceRefs: result.sourceRefs,
      });
    },
    /** Recover only the persisted, fully challenged handoff; this never creates new work. */
    async recoverFinanceMaintenanceHandoff(userId: string, runId: string) {
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, userId, { runIds: [runId] });
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`finance-maintenance:${userId}`}, 0))`,
        );
        await lockReimbursementTopology(tx, userId);
        const bypass = await readBypass(tx, userId, true);
        const [run] = await tx
          .select()
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.userId, userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
              eq(workspaceMaintenanceRuns.id, runId),
            ),
          );
        const checkpoint = run?.checkpoint as {
          candidateId?: string;
          revision?: string;
          phase?: string;
        } | null;
        if (
          run?.status !== "awaiting_agent_challenge" ||
          run.leaseClaimId ||
          run.leaseExpiresAt ||
          checkpoint?.phase !== "challenge" ||
          !checkpoint.candidateId ||
          !checkpoint.revision
        )
          return { recovered: false };
        const [candidate] = await tx
          .select()
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.userId, userId),
              eq(financeMaintenanceCandidates.runId, runId),
              eq(financeMaintenanceCandidates.id, checkpoint.candidateId),
              eq(financeMaintenanceCandidates.revision, checkpoint.revision),
              eq(financeMaintenanceCandidates.state, "challenged"),
            ),
          )
          .for("update");
        if (!candidate) return { recovered: false };
        // Keep the settlement lock order: bypass setting, candidate, then run.
        // The first run read only locates the candidate; authority is checked
        // again while holding the run lock before resetting any durable work.
        const [lockedRun] = await tx
          .select()
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.userId, userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
              eq(workspaceMaintenanceRuns.id, runId),
            ),
          )
          .for("update");
        const lockedCheckpoint = lockedRun?.checkpoint as typeof checkpoint;
        if (
          lockedRun?.status !== "awaiting_agent_challenge" ||
          lockedRun.leaseClaimId ||
          lockedRun.leaseExpiresAt ||
          lockedCheckpoint?.phase !== "challenge" ||
          lockedCheckpoint.candidateId !== candidate.id ||
          lockedCheckpoint.revision !== candidate.revision
        )
          return { recovered: false };

        const [challenge] = await tx
          .select()
          .from(financeLedgerChallenges)
          .where(
            and(
              eq(financeLedgerChallenges.userId, userId),
              eq(financeLedgerChallenges.runId, runId),
              eq(financeLedgerChallenges.candidateId, candidate.id),
              eq(financeLedgerChallenges.candidateRevision, candidate.revision),
              eq(financeLedgerChallenges.state, "resolved"),
            ),
          );
        if (!challenge?.submittingAgentId) return { recovered: false };
        const [resolved] = await tx
          .select()
          .from(workspaceMaintenanceSteps)
          .where(
            and(
              eq(workspaceMaintenanceSteps.runId, runId),
              eq(workspaceMaintenanceSteps.stepName, "challenge_resolve"),
              eq(workspaceMaintenanceSteps.status, "completed"),
            ),
          );
        const resolution = resolved?.safeResult as {
          candidateId?: string;
          candidateRevision?: string;
          questions?: number;
        } | null;
        if (
          resolution?.candidateId !== candidate.id ||
          resolution.candidateRevision !== candidate.revision ||
          resolution.questions !== 0
        )
          return { recovered: false };
        const items = await tx
          .select()
          .from(financeMaintenanceCandidateItems)
          .where(eq(financeMaintenanceCandidateItems.candidateId, candidate.id))
          .orderBy(asc(financeMaintenanceCandidateItems.ordinal))
          .for("update");
        if (items.some((item) => item.disposition === "committed")) return { recovered: false };
        const snapshot = await finances.maintenanceCandidateSnapshot(
          userId,
          lockedRun.scope,
          items,
          candidate.discoveryRevision,
          tx,
        );
        if (snapshot.revision !== candidate.revision) {
          await tx
            .update(financeMaintenanceCandidates)
            .set({ state: "superseded", updatedAt: now() })
            .where(
              and(
                eq(financeMaintenanceCandidates.id, candidate.id),
                eq(financeMaintenanceCandidates.userId, userId),
                eq(financeMaintenanceCandidates.runId, runId),
                eq(financeMaintenanceCandidates.state, "challenged"),
                eq(financeMaintenanceCandidates.revision, candidate.revision),
              ),
            );
          await tx
            .update(workspaceMaintenanceRuns)
            .set({
              checkpoint: {
                candidateId: candidate.id,
                phase: "prepare",
                reason: "candidate_drift",
              },
              leaseClaimId: null,
              leaseExpiresAt: null,
              retryAt: null,
              lastSafeError: null,
              status: "queued",
              updatedAt: now(),
            })
            .where(
              and(
                eq(workspaceMaintenanceRuns.id, runId),
                eq(workspaceMaintenanceRuns.userId, userId),
              ),
            );
          await tx
            .delete(workspaceMaintenanceSteps)
            .where(eq(workspaceMaintenanceSteps.runId, runId));
          return {
            recovered: true,
            outcome: { candidateId: candidate.id, status: "superseded" as const },
          };
        }
        const outcome = await settleMaintenanceCandidateInTransaction({
          candidateId: candidate.id,
          context: {
            principal: {
              actorId: challenge.submittingAgentId,
              actorType: "agent",
              scopes: new Set(["finances:maintain", "finances:write"]),
              userId,
            },
            requestId: `finance-handoff-recovery:${runId}:${challenge.id}`,
          },
          expectedRevision: candidate.revision,
          expectedRunId: runId,
          expectedState: "challenged",
          executor: tx,
          mode: bypass ? "apply" : "queue",
          serverHandoff: true,
        });
        return { recovered: true, outcome };
      });
    },
    resumeFinanceMaintenanceControl: controlRecovery.resumeFinanceMaintenanceControl,
    async getMaintenanceExecutionFence(
      userId: string,
      runId: string,
    ): Promise<
      (FinanceExecutionFence & { candidateId: string; candidateRevision: string }) | null
    > {
      const [binding] = await db
        .select({
          currentActorId: financeMaintenanceExecutionBindings.currentActorId,
          bindingRevision: financeMaintenanceExecutionBindings.bindingRevision,
          candidateId: financeMaintenanceExecutionBindings.candidateId,
          candidateRevision: financeMaintenanceExecutionBindings.candidateRevision,
        })
        .from(financeMaintenanceExecutionBindings)
        .innerJoin(
          financeMaintenanceCandidates,
          and(
            eq(financeMaintenanceCandidates.id, financeMaintenanceExecutionBindings.candidateId),
            eq(financeMaintenanceCandidates.userId, financeMaintenanceExecutionBindings.userId),
            eq(
              financeMaintenanceCandidates.revision,
              financeMaintenanceExecutionBindings.candidateRevision,
            ),
            sql`${financeMaintenanceCandidates.state}<>'superseded'`,
          ),
        )
        .where(
          and(
            eq(financeMaintenanceExecutionBindings.userId, userId),
            eq(financeMaintenanceExecutionBindings.runId, runId),
          ),
        )
        .orderBy(desc(financeMaintenanceExecutionBindings.createdAt))
        .limit(1);
      return binding
        ? {
            currentActorId: binding.currentActorId,
            bindingRevision: binding.bindingRevision.toString(),
            candidateId: binding.candidateId,
            candidateRevision: binding.candidateRevision,
          }
        : null;
    },
    async settleFinanceMaintenanceCandidate(
      candidateId: string,
      expectedRevision: string,
      context: MutationContext,
    ) {
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, context.principal.userId, {
          candidateIds: [candidateId],
          actorIds: context.principal.actorType === "agent" ? [context.principal.actorId] : [],
        });
        await lockFinanceEffectOwner(tx, context.principal.userId);
        await lockReimbursementTopology(tx, context.principal.userId);
        const bypass = await readBypass(tx, context.principal.userId, true);
        const outcome = await settleMaintenanceCandidateInTransaction({
          candidateId,
          context,
          expectedRevision,
          expectedState: "challenged",
          executor: tx,
          mode: bypass ? "apply" : "queue",
        });
        if (outcome.status === "needs_input")
          throw new AppError(
            "conflict",
            "Finance maintenance questions must be answered before settlement.",
          );
        return outcome;
      });
    },
    async performDirect<T>(
      actionKind: SupportedActionKind,
      input: Record<string, unknown>,
      context: MutationContext,
    ): Promise<FinanceActionOutcome<T>> {
      if (actionKind === "transaction" && input.operation === "admit_source_facts") {
        const source = financeProviderSourceActionInputSchema.parse(input);
        const result = await finances.runProviderSourceAdmission(
          source,
          context,
          async (tx, acquisition, sourceHash) => {
            const prepared = await prepare(
              "transaction",
              source,
              context.principal.userId,
              tx,
              false,
              context.principal.actorType,
            );
            if ("status" in prepared)
              throw new AppError(
                "conflict",
                "The native source selection changed; refresh it before admission.",
              );
            const current = await revalidate(
              prepared,
              context.principal.userId,
              tx,
              context.principal.actorType,
            );
            if ("status" in current)
              throw new AppError("conflict", "Source admission selection changed before apply.");
            return applyPrepared(
              current,
              { ...context, sourceFactsAcquisition: acquisition, sourceFactsHash: sourceHash },
              tx,
            );
          },
        );
        return { status: "applied", result: result as T };
      }
      const prepared = await prepare(
        actionKind,
        input,
        context.principal.userId,
        db,
        false,
        context.principal.actorType,
      );
      if ("status" in prepared) {
        const [stored] = await db
          .insert(financeAgentActionReviews)
          .values({
            actionKind: "question",
            expectedRevision: null,
            fingerprint: financeActionFingerprint("question", {
              actionKind,
              input,
              requestingAgentId: context.principal.actorId,
            }),
            maintenanceRunId: null,
            privatePayload: { original: { actionKind, input }, question: prepared.question },
            requestingAgentId: context.principal.actorId,
            safeChanges: [
              {
                entityId: null,
                entityType: `finance_${actionKind}`,
                summary: "Supply the requested Finance evidence.",
              },
            ],
            sourceRefs: prepared.question.sourceRefs,
            userId: context.principal.userId,
          })
          .onConflictDoNothing()
          .returning();
        if (stored)
          return {
            question: await projectFinanceActionQuestion(db, stored),
            status: "needs_input",
          };
        const [existing] = await db
          .select()
          .from(financeAgentActionReviews)
          .where(
            and(
              eq(financeAgentActionReviews.userId, context.principal.userId),
              eq(
                financeAgentActionReviews.fingerprint,
                financeActionFingerprint("question", {
                  actionKind,
                  input,
                  requestingAgentId: context.principal.actorId,
                }),
              ),
              eq(financeAgentActionReviews.status, "pending"),
            ),
          )
          .limit(1);
        if (!existing) throw new Error("The Finance question could not be saved.");
        return {
          question: await projectFinanceActionQuestion(db, existing),
          status: "needs_input",
        };
      }
      // Human legacy allocation submissions also need a durable review identity and
      // source revision; authentication alone cannot make a delayed PUT fresh.
      if (
        context.principal.actorType === "user" &&
        isActiveBudgetAction(prepared.actionKind, prepared.input) &&
        !(await readBypass(db, context.principal.userId))
      ) {
        return db.transaction(async (tx) => {
          const current = await revalidate(
            prepared,
            context.principal.userId,
            tx,
            "user",
            "conflict",
          );
          if ("status" in current) return current;
          return {
            review: (await queue(current, context, tx)) as FinancePendingActionReview,
            status: "pending_review",
          };
        });
      }
      // Lock and re-read immediately before the semantic writer. This closes
      // the setting TOCTOU window for agent actions without accepting token or
      // request-body bypass authority.
      if (
        context.principal.actorType === "agent" ||
        isActiveBudgetAction(prepared.actionKind, prepared.input)
      ) {
        return db.transaction(async (tx) => {
          await lockActionLedger(tx, context.principal.userId, prepared.actionKind);
          if (!(await readBypass(tx, context.principal.userId, true))) {
            const current = await revalidate(
              prepared,
              context.principal.userId,
              tx,
              "agent",
              "conflict",
            );
            if ("status" in current) return current;
            return {
              review: (await queue(current, context, tx)) as FinancePendingActionReview,
              status: "pending_review",
            };
          }
          const current = await revalidate(
            prepared,
            context.principal.userId,
            tx,
            "agent",
            "conflict",
          );
          if ("status" in current) return current;
          return {
            result: (await applyPrepared(current, context, tx)) as T,
            status: "applied",
          };
        });
      }
      return { result: (await applyPrepared(prepared, context)) as T, status: "applied" };
    },
    async readReviewManifest(id: string, principal: Principal, cursor?: string) {
      const [review] = await db
        .select()
        .from(financeAgentActionReviews)
        .where(
          and(
            eq(financeAgentActionReviews.userId, principal.userId),
            eq(financeAgentActionReviews.id, id),
          ),
        );
      if (review && review.actionKind !== "maintenance_turn")
        return directReviewManifest(review, principal, reviewSigningKey, now()).page(cursor);
      const candidateId = review?.privatePayload.candidateId;
      if (!review || review.actionKind !== "maintenance_turn" || typeof candidateId !== "string")
        throw new AppError("not_found", "Finance maintenance review not found.");
      const items = await db
        .select({
          ordinal: financeMaintenanceCandidateItems.ordinal,
          fingerprint: financeMaintenanceCandidateItems.fingerprint,
          safeChanges: financeMaintenanceCandidateItems.safeChanges,
          sourceRefs: financeMaintenanceCandidateItems.sourceRefs,
        })
        .from(financeMaintenanceCandidateItems)
        .innerJoin(
          financeMaintenanceCandidates,
          eq(financeMaintenanceCandidates.id, financeMaintenanceCandidateItems.candidateId),
        )
        .where(
          and(
            eq(financeMaintenanceCandidates.id, candidateId),
            eq(financeMaintenanceCandidates.userId, principal.userId),
            eq(financeMaintenanceCandidates.state, "awaiting_approval"),
            eq(financeMaintenanceCandidateItems.disposition, "prepared"),
          ),
        )
        .orderBy(asc(financeMaintenanceCandidateItems.ordinal));
      return reviewManifest(review, items, principal, reviewSigningKey, now()).page(cursor);
    },
    async listReviews(userId: string, limit = 50, id?: string, after?: string) {
      return (await actionRows(userId, false, limit, id, after)).map(reviewFromRow);
    },
    /**
     * Pending reviews plus the number pending, read in one snapshot so the total always
     * agrees with the page. Follow the last ID as after to the end.
     */
    async listReviewsPage(userId: string, limit = 50, after?: string) {
      const { rows, total } = await pendingPage(userId, false, limit, after);
      return { reviews: rows.map(reviewFromRow), total };
    },
    /**
     * Pending questions plus the number pending, as listReviewsPage. A question whose stored
     * form no longer parses is listed under `unreadable` with its failing field paths, so the
     * page never fails on it and `questions` plus `unreadable` add up to `total` by the end.
     * Follow `nextAfter`, the page's last row whether readable or not, until it is null.
     */
    async listQuestionsPage(userId: string, limit = 50, after?: string) {
      const { rows, total } = await pendingPage(userId, true, limit, after);
      const unreadable: UnreadableFinanceQuestion[] = [];
      const questions: FinanceQuestion[] = [];
      for (const row of rows) {
        const failed = unreadableFinanceQuestion(row);
        if (failed) unreadable.push(failed);
        else questions.push(await projectFinanceActionQuestion(db, row));
      }
      return {
        nextAfter: rows.length === limit ? (rows.at(-1)?.id ?? null) : null,
        questions,
        total,
        unreadable,
      };
    },
    /**
     * The bounded question queue, oldest first: at most three unless an exact ID is requested.
     * Agents page every pending question with listQuestionsPage, which reports the total.
     */
    async listQuestions(userId: string, limit = financeQuestionLimit, id?: string, after?: string) {
      const rows = await actionRows(
        userId,
        true,
        id ? limit : Math.min(limit, financeQuestionLimit),
        id,
        after,
      );
      return Promise.all(
        rows.map(async (row): Promise<FinanceQuestion> => {
          const question = await projectFinanceActionQuestion(db, row);
          return row.status === "pending"
            ? question
            : { ...question, resolution: row.privatePayload.outcome ? "answered" : row.status };
        }),
      );
    },
    async approve<T>(
      id: string,
      context: MutationContext & { manifestProof?: string | undefined },
      executor?: ActionTransaction,
    ): Promise<FinanceActionOutcome<T>> {
      if (executor) requireFinanceExecutionGuard(executor, context.principal.userId);
      await requireWorkspaceExecution(executor ?? db, context.principal, "finances", now());
      const approval = await actionTransaction(executor, context, id, async (tx) => {
        await lockFinanceEffectOwner(tx, context.principal.userId);
        const [preview] = await tx
          .select()
          .from(financeAgentActionReviews)
          .where(
            and(
              eq(financeAgentActionReviews.id, id),
              eq(financeAgentActionReviews.userId, context.principal.userId),
            ),
          )
          .limit(1);
        if (!preview) throw new AppError("not_found", "The Finance action review was not found.");
        await lockActionLedger(tx, context.principal.userId, preview.actionKind);
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
        const [review] = await tx
          .select()
          .from(financeAgentActionReviews)
          .where(
            and(
              eq(financeAgentActionReviews.id, id),
              eq(financeAgentActionReviews.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!review) throw new AppError("not_found", "The Finance action review was not found.");
        if (
          review.fingerprint !== preview.fingerprint ||
          review.updatedAt.getTime() !== preview.updatedAt.getTime()
        )
          throw new AppError("conflict", "The Finance action review changed before approval.");
        const payload = review.privatePayload as StoredPayload;
        if (review.status === "applied") {
          return { result: payload.result as T, status: "applied" };
        }
        if (review.status !== "pending") {
          throw new AppError("conflict", "This Finance action review is no longer pending.");
        }
        if (review.actionKind === "maintenance_turn") {
          const payload = review.privatePayload as {
            candidateId?: string;
            expectedRevision?: string;
            itemFingerprints?: string[];
            runId?: string;
            result?: unknown;
          };
          if (!payload.candidateId || !payload.expectedRevision || !payload.runId)
            throw new AppError("conflict", "The Finance maintenance review payload is incomplete.");
          const settlement = await settleMaintenanceCandidateInTransaction({
            candidateId: payload.candidateId,
            manifest: { review, principal: context.principal, proof: context.manifestProof },
            context: requestingAgentContext(context, review.requestingAgentId),
            ...(payload.itemFingerprints
              ? { expectedItemFingerprints: payload.itemFingerprints }
              : {}),
            expectedRevision: payload.expectedRevision,
            expectedRunId: payload.runId,
            expectedState: "awaiting_approval",
            executor: tx,
            mode: "apply",
            reviewId: review.id,
            ...(context.principal.actorType === "user"
              ? { humanApproval: { principal: context.principal, reviewId: review.id } }
              : {}),
          });
          if (settlement.status === "needs_input")
            return {
              candidateSuperseded: true as const,
              message: "Finance maintenance questions must be answered before approval.",
            };
          if (settlement.status === "superseded")
            return {
              candidateSuperseded: true as const,
              message: "The Finance maintenance candidate requires rebuilding.",
            };
          const result = { candidateId: settlement.candidateId, status: "committed" as const };
          await tx
            .update(financeAgentActionReviews)
            .set({ privatePayload: { ...payload, result }, status: "applied", updatedAt: now() })
            .where(eq(financeAgentActionReviews.id, review.id));
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.action_review_approved",
              after: {
                actionKind: review.actionKind,
                fingerprint: review.fingerprint,
                reviewId: review.id,
              },
              before: null,
              entityId: review.id,
              entityType: "finance_agent_action_review",
              ...context,
            }),
          );
          return { result: result as T, status: "applied" as const };
        }
        const prepared: PreparedAction = {
          actionKind: supportedActionKind(review.actionKind),
          expectedRevision: review.expectedRevision,
          fingerprint: review.fingerprint,
          input: payload.input,
          rationale: payload.rationale,
          safeChanges: review.safeChanges as FinanceSafeChange[],
          assumptions: payload.assumptions ?? [],
          sourceRefs: review.sourceRefs as MaterialSourceReference[],
          semanticTargetKeys: review.semanticTargetKeys as string[],
        };
        const actionContext =
          review.actionKind === "transaction" ||
          review.actionKind === "transaction_breakdown" ||
          review.actionKind === "reimbursement"
            ? requestingAgentContext(context, review.requestingAgentId)
            : context;
        const current = await revalidate(
          prepared,
          context.principal.userId,
          tx,
          actionContext.principal.actorType,
        );
        if ("status" in current) {
          await tx
            .update(financeAgentActionReviews)
            .set({ status: "superseded", updatedAt: now() })
            .where(eq(financeAgentActionReviews.id, review.id));
          return current;
        }
        if (
          stableFinanceActionInput(current.safeChanges) !==
            stableFinanceActionInput(review.safeChanges) ||
          stableFinanceActionInput(current.sourceRefs) !==
            stableFinanceActionInput(review.sourceRefs)
        ) {
          await tx
            .update(financeAgentActionReviews)
            .set({ status: "superseded", updatedAt: now() })
            .where(eq(financeAgentActionReviews.id, review.id));
          return {
            candidateSuperseded: true as const,
            message: "This preview has changed. Request a fresh review before approving.",
          };
        }
        directReviewManifest(review, context.principal, reviewSigningKey, now()).requireComplete(
          context.manifestProof,
        );
        const result = await applyPrepared(
          current,
          actionContext,
          tx,
          isActiveBudgetAction(current.actionKind, current.input)
            ? { principal: context.principal, reviewId: review.id }
            : undefined,
        );
        await tx
          .update(financeAgentActionReviews)
          .set({ privatePayload: { ...payload, result }, status: "applied", updatedAt: now() })
          .where(eq(financeAgentActionReviews.id, review.id));
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.action_review_approved",
            after: {
              actionKind: review.actionKind,
              fingerprint: review.fingerprint,
              reviewId: review.id,
            },
            before: null,
            entityId: review.id,
            entityType: "finance_agent_action_review",
            ...context,
          }),
        );
        return { result: result as T, status: "applied" };
      });
      if ("candidateSuperseded" in approval && approval.candidateSuperseded)
        throw new AppError("conflict", approval.message);
      return approval as FinanceActionOutcome<T>;
    },
    async dismiss(id: string, context: MutationContext, executor?: ActionTransaction) {
      if (executor) requireFinanceExecutionGuard(executor, context.principal.userId);
      await requireWorkspaceExecution(executor ?? db, context.principal, "finances", now());
      return actionTransaction(executor, context, id, async (tx) => {
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
        const [review] = await tx
          .select()
          .from(financeAgentActionReviews)
          .where(
            and(
              eq(financeAgentActionReviews.id, id),
              eq(financeAgentActionReviews.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!review) throw new AppError("not_found", "The Finance action review was not found.");
        if (review.status === "pending") {
          if (review.actionKind === "maintenance_turn") {
            const payload = review.privatePayload as {
              candidateId?: string;
              runId?: string;
            };
            if (!payload.candidateId || !payload.runId)
              throw new AppError(
                "conflict",
                "The Finance maintenance review payload is incomplete.",
              );
            const [candidate] = await tx
              .update(financeMaintenanceCandidates)
              .set({ state: "superseded", updatedAt: now() })
              .where(
                and(
                  eq(financeMaintenanceCandidates.id, payload.candidateId),
                  eq(financeMaintenanceCandidates.userId, context.principal.userId),
                  eq(financeMaintenanceCandidates.runId, payload.runId),
                  eq(financeMaintenanceCandidates.state, "awaiting_approval"),
                ),
              )
              .returning({ id: financeMaintenanceCandidates.id });
            if (!candidate)
              throw new AppError(
                "conflict",
                "The Finance maintenance candidate is no longer awaiting approval.",
              );
            const [run] = await tx
              .update(workspaceMaintenanceRuns)
              .set({
                checkpoint: {
                  candidateId: payload.candidateId,
                  phase: "approval_dismissed",
                  reviewId: review.id,
                },
                lastSafeError: {
                  code: "finance_maintenance_review_dismissed",
                  message: "The proposed Finance maintenance turn was dismissed.",
                },
                leaseClaimId: null,
                leaseExpiresAt: null,
                retryAt: null,
                status: "failed_terminal",
                updatedAt: now(),
              })
              .where(
                and(
                  eq(workspaceMaintenanceRuns.id, payload.runId),
                  eq(workspaceMaintenanceRuns.userId, context.principal.userId),
                  eq(workspaceMaintenanceRuns.domain, "finances"),
                  eq(workspaceMaintenanceRuns.status, "awaiting_approval"),
                ),
              )
              .returning({ id: workspaceMaintenanceRuns.id });
            if (!run)
              throw new AppError(
                "conflict",
                "The Finance maintenance run is no longer awaiting approval.",
              );
          }
          const [dismissed] = await tx
            .update(financeAgentActionReviews)
            .set({ status: "dismissed", updatedAt: now() })
            .where(eq(financeAgentActionReviews.id, review.id))
            .returning();
          if (!dismissed) throw new Error("The Finance action review could not be dismissed.");
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.action_review_dismissed",
              after: {
                actionKind: review.actionKind,
                fingerprint: review.fingerprint,
                reviewId: review.id,
              },
              before: null,
              entityId: review.id,
              entityType: "finance_agent_action_review",
              ...context,
            }),
          );
          return reviewFromRow(dismissed);
        }
        return reviewFromRow(review);
      });
    },
    async answerQuestion(
      id: string,
      answer: string,
      context: MutationContext & { expectedQuestionRevision?: string },
    ) {
      const answerValue = answer.trim();
      if (answerValue.length === 0 || answerValue.length > 4_000) {
        throw new AppError("invalid_request", "Provide a bounded Finance question answer.");
      }
      let suppliedAnswer: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(answerValue);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
        suppliedAnswer = parsed as Record<string, unknown>;
      } catch {
        // Keep malformed answers recoverable for an outstanding question.
      }
      const canonicalAnswer = suppliedAnswer
        ? stableFinanceActionInput(suppliedAnswer)
        : answerValue;
      return db.transaction(async (tx) => {
        const [preview] = await tx
          .select()
          .from(financeAgentActionReviews)
          .where(
            and(
              eq(financeAgentActionReviews.id, id),
              eq(financeAgentActionReviews.userId, context.principal.userId),
              eq(financeAgentActionReviews.actionKind, "question"),
            ),
          )
          .limit(1);
        if (!preview) throw new AppError("not_found", "The Finance question was not found.");
        const previewPayload = preview.privatePayload as { original?: { actionKind?: unknown } };
        await lockActionLedger(tx, context.principal.userId, previewPayload.original?.actionKind);
        const [review] = await tx
          .select()
          .from(financeAgentActionReviews)
          .where(
            and(
              eq(financeAgentActionReviews.id, id),
              eq(financeAgentActionReviews.userId, context.principal.userId),
              eq(financeAgentActionReviews.actionKind, "question"),
            ),
          )
          .for("update")
          .limit(1);
        if (!review) throw new AppError("not_found", "The Finance question was not found.");
        if (
          review.fingerprint !== preview.fingerprint ||
          review.updatedAt.getTime() !== preview.updatedAt.getTime()
        )
          throw new AppError("conflict", "The Finance question changed before it was answered.");
        const payload = review.privatePayload as {
          answer?: string;
          answerRevision?: string;
          candidate?: Record<string, unknown>;
          maintenanceAnswerAuthority?: "same_user_finances_write";
          original: { actionKind: unknown; input: Record<string, unknown> };
          outcome?: FinanceActionOutcome<unknown>;
          question: FinanceQuestion;
        };
        if (
          context.principal.actorType === "agent" &&
          review.requestingAgentId !== context.principal.actorId &&
          !(
            payload.maintenanceAnswerAuthority === "same_user_finances_write" &&
            context.principal.scopes.has("finances:write")
          )
        ) {
          throw new AppError(
            "forbidden",
            "Agents can answer only their own referenced Finance questions.",
          );
        }
        // Match the exact case choices and balances the person saw, under the
        // reimbursement topology lock. A completed retry uses its saved revision.
        const projected =
          review.status === "pending" && payload.original.actionKind === "reimbursement"
            ? await projectFinanceActionQuestion(tx, review)
            : undefined;
        const revision = projected?.revision ?? financeQuestionRevision(review);
        if (
          context.expectedQuestionRevision &&
          context.expectedQuestionRevision !==
            (review.status === "pending" ? revision : payload.answerRevision)
        )
          throw new AppError(
            "conflict",
            "This Finance question changed. Check the current fields before answering.",
          );
        if (review.status !== "pending") {
          if (payload.answer && payload.outcome) {
            try {
              if (stableFinanceActionInput(JSON.parse(payload.answer)) === canonicalAnswer)
                return payload.outcome;
            } catch {
              if (payload.answer === canonicalAnswer) return payload.outcome;
            }
          }
          throw new AppError("conflict", "This Finance question has already been answered.");
        }
        const originalActionKind = supportedActionKind(payload.original.actionKind);
        const actionContext = requestingAgentContext(context, review.requestingAgentId);
        const expected = payload.question.expectedAnswer;
        const retryQuestion = {
          ...(projected ?? payload.question),
          expectedAnswer: expected,
          id: review.id,
          revision,
        };
        if (!suppliedAnswer) {
          return { question: retryQuestion, status: "needs_input" as const };
        }
        const supplied = suppliedAnswer;
        if (
          expected.some(
            (field) =>
              (field.required && supplied[field.name] === undefined) ||
              (supplied[field.name] !== undefined &&
                !isExpectedAnswerValue(field, supplied[field.name])),
          ) ||
          Object.keys(supplied).some((key) => !expected.some((field) => field.name === key))
        )
          return { question: retryQuestion, status: "needs_input" as const };
        const reimbursementQuestion =
          originalActionKind === "reimbursement" &&
          payload.original.input.operation === "answer_question";
        const resumeInput = reimbursementQuestion
          ? {
              ...payload.original.input,
              answer: supplied.answer,
              candidate: payload.candidate,
              sourceRefs: review.sourceRefs,
            }
          : { ...payload.original.input, ...supplied };
        const prepared = await prepare(
          originalActionKind,
          resumeInput,
          context.principal.userId,
          tx,
          false,
          "agent",
        );
        let outcome: FinanceActionOutcome<unknown>;
        if ("status" in prepared) {
          const nextQuestion = { ...prepared.question, id: review.id };
          const [updated] = await tx
            .update(financeAgentActionReviews)
            .set({
              privatePayload: {
                ...payload,
                original: {
                  ...payload.original,
                  input: resumeInput,
                },
                question: nextQuestion,
              },
              updatedAt: new Date(Math.max(now().getTime(), review.updatedAt.getTime() + 1)),
            })
            .where(eq(financeAgentActionReviews.id, review.id))
            .returning();
          if (!updated) throw new AppError("conflict", "This Finance question changed.");
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.question_answered",
              after: { requestingAgentId: review.requestingAgentId, status: "needs_input" },
              before: null,
              entityId: review.id,
              entityType: "finance_agent_action_question",
              ...context,
            }),
          );
          return {
            question: await projectFinanceActionQuestion(tx, updated),
            status: "needs_input",
          };
        } else if (!(await readBypass(tx, context.principal.userId, true))) {
          outcome = {
            review: (await queue(prepared, actionContext, tx)) as FinancePendingActionReview,
            status: "pending_review",
          };
        } else {
          const current = await revalidate(prepared, context.principal.userId, tx, "agent");
          outcome =
            "status" in current
              ? current
              : { result: await applyPrepared(current, actionContext, tx), status: "applied" };
        }
        await tx
          .update(financeAgentActionReviews)
          .set({
            privatePayload: {
              ...payload,
              answer: canonicalAnswer,
              answerRevision: revision,
              outcome,
            },
            status: "superseded",
            updatedAt: now(),
          })
          .where(eq(financeAgentActionReviews.id, review.id));
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.question_answered",
            after: { requestingAgentId: review.requestingAgentId, status: outcome.status },
            before: null,
            entityId: review.id,
            entityType: "finance_agent_action_question",
            ...context,
          }),
        );
        return outcome;
      });
    },
  };
}
