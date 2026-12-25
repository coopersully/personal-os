import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { PlaidConnector, PlaidTransactionSnapshot } from "@personal-os/connectors";
import {
  attentionItems,
  auditEvents,
  type Database,
  domainProfileApprovals,
  domainProfiles,
  executionPolicySettings,
  financeAccounts,
  financeAgentActionReviews,
  financeAlerts,
  financeBudgetBucketCategories,
  financeBudgetBuckets,
  financeBudgetPlans,
  financeBudgets,
  financeCategories,
  financeCategoryRules,
  financeClassificationDecisions,
  financeContextualQuestions,
  financeEconomicEvents,
  financeEventTransactions,
  financeForecastPredictions,
  financeIncomeStreams,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financeMerchants,
  financeMutationRecords,
  financeProfiles,
  financeProfileVersions,
  financeProviderItems,
  financeRecurringObligations,
  financeReimbursementMatches,
  financeReimbursements,
  financeReviewCases,
  financeSetupBackfillState,
  financeTransactionAllocations,
  financeTransactions,
  goals,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import type {
  ApplyFinanceCategorizationsInput,
  AttentionItem,
  CreateFinanceAccountInput,
  CreateFinanceBudgetInput,
  CreateFinanceCategoryInput,
  CreateFinanceTransactionInput,
  ExchangePlaidTokenInput,
  FinanceAccount,
  FinanceAlert,
  FinanceBudgetPace,
  FinanceBudgetPacePeriod,
  FinanceBudgetPlan,
  FinanceCategorizationApplyResult,
  FinanceCategorizationProposal,
  FinanceCategorizationProposalPage,
  FinanceCategory,
  FinanceCreationIntent,
  FinanceCreationReceipt,
  FinanceCsvImportInput,
  FinanceExport,
  FinanceForecast,
  FinanceGuidedSetupContext,
  FinanceIncomeStream,
  FinanceLedgerHealth,
  FinanceMaintenanceCandidateItemDraft,
  FinanceOverview,
  FinanceProfile,
  FinanceProviderTransactionEvidenceInput,
  FinanceReceiptReview,
  FinanceReceiptReviewInput,
  FinanceRecurringObligation,
  FinanceReviewCase,
  FinanceReviewDecisionInput,
  FinanceToolResult,
  FinanceTransaction,
  FinanceTransactionAllocation,
  FinanceTransactionQuery,
  FinanceWealthSummary,
  MaintenanceScope,
  ManageFinanceRecurringItemInput,
  ManageFinanceRuleInput,
  MaterialSourceReference,
  MergeFinanceMerchantsInput,
  PreviewFinanceRuleInput,
  ReconcileFinanceReimbursementInput,
  ResolveFinanceAlertInput,
  SetFinanceBudgetPlanInput,
  SetFinanceTransactionBreakdownInput,
  UpdateFinanceIncomeStreamInput,
  UpdateFinanceMerchantInput,
  UpdateFinanceProfileInput,
  UpdateFinanceRecurringObligationInput,
  UpdateFinanceTransactionInput,
  UpdateFinancialProfileInput,
  UpsertFinanceAttentionItemInput,
} from "@personal-os/domain";
import {
  type FinancePositionLeftToSpend,
  type FinanceProviderSourceAdmissionResult,
  financeChallengeExpiredCode,
  financeCheckInDayIndex,
  financeDomainProfileSchema,
  financeForecastScorecard,
  financeMaintenanceCandidateItemDraftSchema,
  financeMaintenanceCandidateItemPageSchema,
  financeMaintenanceCandidateItemProjectionSchema,
  financeMaintenanceCandidateSchema,
  financePlanningEvidenceCurrencySchema,
  financeProviderSourceActionInputSchema,
  financeProviderSourceAdmissionResultSchema,
  financeReviewBatchDecisionSchema,
  financeReviewReasonSchema,
  financeSetupNextDateAfter,
  financeSpendingAssumptionText,
  financeTransferPairDecisionSchema,
  idSchema,
  localDateAt,
  localDateToIso,
  nextPayCalendarDate,
  toCents,
} from "@personal-os/domain";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  like,
  lt,
  lte,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { auditValues } from "./audit.js";
import { requireDatabaseRecord } from "./database.js";
import { AppError } from "./errors.js";
import { financeProviderDuplicateGroups } from "./finance/account-duplicate-service.js";
import { createFinanceAccountRepairService } from "./finance/account-repair-service.js";
import { summarizeFinanceAccounts } from "./finance/account-semantics.js";
import {
  createFinanceAccountService,
  pruneFinanceConnectionMembership,
  serializeFinanceAccountRows,
} from "./finance/account-service.js";
import { activeAllocationEvidence } from "./finance/allocation-evidence.js";
import { selectApplicableBudgetVersion } from "./finance/applicable-budget.js";
import {
  assertCashflowAccountMayBeDeleted,
  createFinanceBalanceBasisService,
} from "./finance/balance-basis-service.js";
import { readFinanceBalanceReconciliation } from "./finance/balance-evidence.js";
import { restoreFinanceBatchEffect } from "./finance/batch-effect-state.js";
import { billTolerance, detectBill, expectedBillAmount } from "./finance/bill-detection.js";
import {
  type FinanceBudgetApproval,
  requireActiveBudgetAuthority,
} from "./finance/budget-authority.js";
import { createFinanceBudgetBucketService } from "./finance/budget-bucket-service.js";
import { monthlyBudgetImpact } from "./finance/budget-impact.js";
import { readFinanceRolloverSettings } from "./finance/budget-rollover-service.js";
import {
  isCreditCardPaymentMovement,
  observesCardPurchases,
  settleCardPayments,
} from "./finance/card-payment.js";
import {
  categoryBudget as budget,
  categoryBudgetStatus,
} from "./finance/category-budget-status.js";
import { readChangedPaycheck } from "./finance/changed-pay.js";
import { readFinanceConfiguration } from "./finance/configuration-service.js";
import { advanceConfirmedBills } from "./finance/confirmed-bill-refresh.js";
import { withConfirmedBillTerms } from "./finance/confirmed-bill-terms.js";
import { createFinanceConnectionHandoffService } from "./finance/connection-handoff-service.js";
import {
  executeFinanceAdmittedMutation,
  executeFinanceIdempotently,
  type FinanceMutationContext,
  financeMutationLock,
  loadFinanceAuthorization,
  readFinanceAdmittedReceipt,
  requireFinanceExecution,
  requireFinanceMutation,
  type FinanceTransaction as SourceAdmissionTransaction,
} from "./finance/context.js";
import {
  contextualSubtype,
  lockContextualTransaction,
} from "./finance/contextual-question-store.js";
import { mirrorNewMaintenanceReviewQuestion } from "./finance/conversation-review-mirror.js";
import { createFinanceDiagnosticsService } from "./finance/diagnostics-service.js";
import { possibleDuplicatePostings } from "./finance/duplicate-postings.js";
import type { FinanceExecutionFence } from "./finance/execution-binding.js";
import { assertFinanceDerivedCompletionClaim } from "./finance/execution-claim-fence.js";
import { guardFinanceExecutionTransaction } from "./finance/execution-owner-guard.js";
import { readFinanceGlanceVerdict } from "./finance/glance-verdict.js";
import { createInboxService } from "./finance/inbox-service.js";
import {
  assertAllocationsMayBeReplaced,
  assertSimpleClassification,
  clearActiveAllocations,
  prepareBreakdown,
} from "./finance/ledger-allocations.js";
import {
  assertTransferLegsAvailable,
  linkLedgerTransactions,
  reservedLedgerTransactions,
  settleLinkedTransferReviews,
  transferAnswers,
} from "./finance/ledger-relationships.js";
import { createFinanceLedgerService } from "./finance/ledger-service.js";
import { supersedeFinanceMaintenanceLineage } from "./finance/maintenance-rebuild.js";
import {
  exactPayerName,
  normalizedMerchant,
  payrollDescriptor,
  payrollSourceLabel,
  titleCaseMerchant,
} from "./finance/merchant-identity.js";
import { createFinanceMerchantService } from "./finance/merchant-service.js";
import { readPaydayBasis } from "./finance/payday-read.js";
import { resolvePayrollLinks } from "./finance/payroll-links.js";
import { misfiledPersonPayments, oneQuestionPerPerson } from "./finance/person-payment.js";
import {
  claimDirectLink,
  DirectLinkDuplicateError,
  failDirectLink,
  issueDirectLinkIntent,
  requireLinkSession,
} from "./finance/plaid-link-intent.js";
import {
  createFinancePlanningEvidenceService,
  requirePlanningConfirmation,
} from "./finance/planning-evidence-service.js";
import {
  financePostingDay,
  ownerPostingDay,
  ownerTransactionColumns,
} from "./finance/posting-day.js";
import { createProfileBudgetService } from "./finance/profile-budget-service.js";
import { appendFinanceProfile } from "./finance/profile-writer.js";
import { missingAccountCode, rememberLegacyGaps } from "./finance/provider-history-gaps.js";
import { retireSettlementLinks } from "./finance/provider-removal.js";
import { createFinanceProviderTransactionEvidenceService } from "./finance/provider-transaction-evidence-service.js";
import { freeUpkeepQuestionSlots, nextUpkeepQuestions } from "./finance/question-limit.js";
import { receiptAccess } from "./finance/receipt-access.js";
import {
  netPostedSpendCents,
  type RecognitionInput,
  recognizeFinanceActivity,
} from "./finance/recognition.js";
import { createFinanceRecurringOccurrenceService } from "./finance/recurring-occurrence-service.js";
import { createFinanceRecurringScheduleService } from "./finance/recurring-schedule-service.js";
import { closeSettledReimbursementQuestions } from "./finance/reimbursement-questions.js";
import { returnedPaymentPairs } from "./finance/returned-payment.js";
import { issueMaintenanceReviewQuestion } from "./finance/review-action-service.js";
import {
  confirmRule,
  loadRulePreviews,
  nextRuleVersion,
  previewRule,
} from "./finance/rule-preview.js";
import { carrySchedule, observedPayAdvance, payTolerance } from "./finance/schedule-revision.js";
import { createSetupService } from "./finance/setup-service.js";
import {
  financeSpendingLocalDate,
  projectFinanceSpending,
} from "./finance/spending-contributions.js";
import { loadFinanceSpendingEvidence } from "./finance/spending-evidence.js";
import {
  checkEditRevision,
  hasManualEntryReceipt,
  manualEntryReceipt,
  transaction,
  transactionAllocation,
} from "./finance/transaction-edit.js";
import { readTransferPairEvidence } from "./finance/transfer-pair-evidence.js";
import {
  financeCandidateActionFingerprint,
  stableFinanceActionInput,
} from "./finance-action-identity.js";
import {
  activeAllocationsByTransaction,
  excludedReimbursementCentsByAllocation,
  matchedReimbursementCentsByCredit,
  personalAllocationCents,
} from "./finance-allocation-projections.js";
import { detectFinanceAnomalies } from "./finance-anomaly-service.js";
import {
  obsoleteMissingAlertIds,
  payCadenceFromDates,
  selectEffectiveRecord,
} from "./finance-cashflow.js";
import { prepareFinanceImport } from "./finance-csv.js";
import { evaluateMerchantEvidence } from "./finance-merchant-evidence.js";
import {
  isIncomeCategory,
  monthlyAmount,
  observedNetDeposits,
  profileMonthlyNet,
  reliableMonthlyCapacity,
} from "./finance-planning.js";
import { createFinanceProviderItemService } from "./finance-provider-item-service.js";
import {
  createFinanceProviderItemSyncService,
  type FinanceSyncBatchResult,
  type PreparedFinanceProviderTransaction,
} from "./finance-provider-item-sync-service.js";
import { selectPlausibleReimbursementCredits } from "./finance-reimbursement-candidates.js";
import { receiptEligibility } from "./finance-reimbursement-eligibility.js";
import { lockReimbursementTopology } from "./finance-reimbursement-locks.js";
import { createFinanceReimbursementService } from "./finance-reimbursement-service.js";
import { decryptJson } from "./security.js";
import { auditAttentionItemMetadata, serializeAttentionItem } from "./serialization.js";
import type { Principal, RequestLog } from "./types.js";
import { requireWorkspaceExecution } from "./workspace-execution.js";
import { createWorkspaceSettingsService } from "./workspace-settings/service.js";

export { normalizedMerchant, titleCaseMerchant } from "./finance/merchant-identity.js";

type MaintenanceMutationAttribution = {
  idempotencyKey: string;
  policy: "approved_rule";
  rulebookVersion: string;
  runId: string;
};
type MutationContext = {
  /** Internal exact-case scope, constructed only by the validated batch service. */
  financeReviewBatchScope?: {
    transactionId: string;
    reviewId: string | null;
    transferReview?: boolean;
    ownerConfirmedTransferPair?: boolean;
    transferCounterpart?: { transactionId: string; revision: string };
  };
  financeExecution?: FinanceExecutionFence;
  financeBudgetApproval?: FinanceBudgetApproval;
  /** Internal action-service capability; never derived from a token or MCP input. */
  financePreparedAction?: boolean;
  /** Canonical intent already admitted with explicit execution authority. */
  financeReviewedExecution?: boolean;
  maintenance?: MaintenanceMutationAttribution;
  maintenanceClaim?: { claimId: string; runId: string };
  principal: Principal;
  requestId: string;
};
type Options = {
  db: Database;
  encryptionKey?: string;
  log?: (entry: RequestLog) => void;
  now: () => Date;
  onProposalSnapshotRead?: () => Promise<void>;
  plaid?: PlaidConnector;
  plaidEnvironment?: "sandbox" | "development" | "production";
  /** Added to a Link token only when the iPhone app asks for one. */
  plaidIosRedirectUri?: string;
  /** Public webhook destination for new Link tokens and existing Items; unset, none is sent. */
  plaidWebhookUrl?: string;
  providerItems?: ReturnType<typeof createFinanceProviderItemService>;
  searchReceiptCandidates?: (
    userId: string,
    input: {
      amountCents: number;
      currencyCode: string;
      mailAccountIds: string[];
      from: string;
      merchant: string;
      to: string;
    },
  ) => Promise<
    Array<{ date: string; fields: Array<"merchant" | "amount" | "date">; sourceId: string }>
  >;
};
type CandidatePreparedPayload = Extract<
  FinanceMaintenanceCandidateItemDraft,
  { disposition: "prepared" }
>["privatePayload"];
type FinanceProfileSourceExecutor = Pick<Database, "select" | "query">;
type FinanceReadExecutor = Pick<Database, "select">;
type FinanceReviewExecutor = Pick<Database, "insert" | "select" | "update">;
type FinanceWriteExecutor = Pick<Database, "insert" | "select" | "update">;
type FinanceActionWriteExecutor = FinanceWriteExecutor & Pick<Database, "delete" | "execute">;
type PlaidCategoryConfidence = NonNullable<
  PlaidTransactionSnapshot["personalFinanceCategory"]
>["confidenceLevel"];
type FinanceSyncProgress = () => Promise<void>;

export type { FinanceSyncBatchResult } from "./finance-provider-item-sync-service.js";

export type FinanceSyncHealthInitializationResult = {
  complete: boolean;
  initialized: number;
  manual: number;
  plaidCurrent: number;
  plaidDue: number;
};

const financeMaintenanceClaimMs = 2 * 60_000;
const financeSyncBatchLimit = 25;
const categoryRules: Array<[RegExp, string]> = [
  [/uber(?!\W*eats)|lyft|mta|transit|amtrak|airlines/i, "Transportation"],
  [/whole foods|trader joe|grocery|market/i, "Groceries"],
  [/restaurant|cafe|coffee|doordash|uber\W*eats/i, "Dining"],
  [/netflix|spotify|subscription|adobe/i, "Subscriptions"],
  [/\brent\b|landlord|mortgage/i, "Housing"],
  [/pharmacy|doctor|therapy|health/i, "Health"],
];

const defaultCategories = [
  ["Auto & Transport", "transport"],
  ["Bills & Utilities", "bills"],
  ["Cash & ATM", "cash"],
  ["Dining", "dining"],
  ["Education", "education"],
  ["Entertainment", "entertainment"],
  ["Fees", "fees"],
  ["Gifts & Donations", "gifts"],
  ["Groceries", "groceries"],
  ["Health", "health"],
  ["Housing", "housing"],
  ["Income", "income"],
  ["Insurance", "insurance"],
  ["Investments", "investments"],
  ["Personal Care", "personal-care"],
  ["Shopping", "shopping"],
  ["Subscriptions", "subscriptions"],
  ["Taxes", "taxes"],
  ["Transfers", "transfers"],
  ["Travel", "travel"],
] as const;

const initialAgentThreshold = 0.985;
const transferCategory = "Transfers";

type DecisionSource = "agent" | "provider" | "rule" | "user";
type TransactionCursor = {
  direction: "asc" | "desc";
  id: string;
  sortBy: FinanceTransactionQuery["sortBy"];
  value: number | string;
};
type TransactionListQuery = Omit<FinanceTransactionQuery, "sortBy" | "sortDirection"> &
  Partial<Pick<FinanceTransactionQuery, "sortBy" | "sortDirection">>;

/** The record filters of a transaction list; budget scope, search, paging and sort stay separate. */
function transactionFilterConditions(
  query: Pick<
    FinanceTransactionQuery,
    | "accountId"
    | "accountIds"
    | "categoryId"
    | "categoryIds"
    | "flow"
    | "hasNotes"
    | "maxAmount"
    | "merchantIds"
    | "minAmount"
    | "uncategorized"
  >,
): SQL[] {
  const conditions: SQL[] = [];
  if (
    query.minAmount !== undefined &&
    query.maxAmount !== undefined &&
    query.minAmount > query.maxAmount
  )
    throw new AppError("invalid_request", "The smallest amount is larger than the largest.");
  if (query.accountId) conditions.push(eq(financeTransactions.accountId, query.accountId));
  if (query.accountIds) conditions.push(inArray(financeTransactions.accountId, query.accountIds));
  // A split may contain several shares in a category. Match before paging without
  // multiplying the parent, and never revive invalidated allocations.
  const allocated = sql`select 1 from ${financeTransactionAllocations} where ${financeTransactionAllocations.transactionId}=${financeTransactions.id} and ${financeTransactionAllocations.userId}=${financeTransactions.userId}`;
  const inCategories = (categoryIds: string[]) =>
    sql`(exists (${allocated} and ${financeTransactionAllocations.state}='active' and ${inArray(financeTransactionAllocations.categoryId, categoryIds)}) or (not exists (${allocated}) and ${inArray(financeTransactions.categoryId, categoryIds)}))`;
  if (query.categoryId) conditions.push(inCategories([query.categoryId]));
  if (query.categoryIds || query.uncategorized) {
    const either = or(
      query.categoryIds ? inCategories(query.categoryIds) : undefined,
      query.uncategorized
        ? sql`(not exists (${allocated}) and ${isNull(financeTransactions.categoryId)})`
        : undefined,
    );
    if (either) conditions.push(either);
  }
  if (query.merchantIds)
    conditions.push(inArray(financeTransactions.merchantId, query.merchantIds));
  if (query.flow)
    conditions.push(
      eq(
        financeTransactions.direction,
        query.flow === "in" ? "income" : query.flow === "out" ? "expense" : "transfer",
      ),
    );
  // Whole cents. Compare magnitudes, so a range never depends on how a provider signed it.
  if (query.minAmount !== undefined)
    conditions.push(
      sql`abs(${financeTransactions.amount}::bigint) >= ${Math.round(query.minAmount * 100)}`,
    );
  if (query.maxAmount !== undefined)
    conditions.push(
      sql`abs(${financeTransactions.amount}::bigint) <= ${Math.round(query.maxAmount * 100)}`,
    );
  if (query.hasNotes !== undefined)
    conditions.push(
      sql`(coalesce(${financeTransactions.notes}, '') ~ '[^[:space:]]') = ${query.hasNotes}`,
    );
  return conditions;
}

export function categoryGroup(name: string) {
  if (["Income", "Transfers", "Investments"].includes(name)) return "Financial";
  if (["Housing", "Bills & Utilities", "Insurance", "Taxes"].includes(name)) return "Essential";
  return "Spending";
}

export function categorySlug(name: string) {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function legacyCategorySlug(userId: string, name: string, retry = 0) {
  const normalized = categorySlug(name) || "legacy-category";
  const retrySuffix = retry === 0 ? "" : `:${retry}`;
  const digest = createHash("sha256")
    .update(`finance-legacy-category:${userId}:${name.toLocaleLowerCase()}${retrySuffix}`)
    .digest("hex")
    .slice(0, 12);
  return `${normalized}-${digest}`;
}

function defaultCategoryId(userId: string, slug: string) {
  const hex = createHash("sha256").update(`finance-category:${userId}:${slug}`).digest("hex");
  // UUIDv8 identifies this as a custom SHA-256 layout rather than implying
  // the namespace/SHA-1 algorithm required by UUIDv5.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function approvedProfileFrom(
  approval: typeof domainProfileApprovals.$inferSelect | null | undefined,
): FinanceGuidedSetupContext["guidance"]["approvedProfile"] {
  if (
    approval?.domain !== "finances" ||
    (approval.approvalSource === "agent_self_approval"
      ? !approval.approvedByAgentId || approval.approvedByUserId !== null
      : approval.approvedByUserId !== approval.userId)
  ) {
    return null;
  }
  const parsed = financeDomainProfileSchema.safeParse(approval.profile);
  return parsed.success &&
    parsed.data.id === approval.profileId &&
    parsed.data.version === approval.profileVersion &&
    parsed.data.status === "active"
    ? parsed.data
    : null;
}

export function formatCurrency(cents: number) {
  return new Intl.NumberFormat("en-US", { currency: "USD", style: "currency" }).format(cents / 100);
}
export function nextMonth(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year ?? 0, monthNumber ?? 0, 1)).toISOString().slice(0, 7);
}

export function dateAfter(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + Math.round(days));
  return value.toISOString().slice(0, 10);
}

export function daysInCalendarMonth(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year ?? 0, monthNumber ?? 0, 0)).getUTCDate();
}

/** Pace dates; a week starts on the person's check-in day (0 = Sunday). */
export function budgetPaceDates(period: FinanceBudgetPacePeriod, today: string, weekStartsOn = 0) {
  const month = today.slice(0, 7);
  const start =
    period === "week"
      ? dateAfter(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() - weekStartsOn + 7) % 7))
      : period === "month"
        ? `${month}-01`
        : `${today.slice(0, 4)}-01-01`;
  const end =
    period === "week"
      ? dateAfter(start, 6)
      : period === "month"
        ? `${month}-${String(daysInCalendarMonth(month)).padStart(2, "0")}`
        : `${today.slice(0, 4)}-12-31`;
  const dates: string[] = [];
  for (let date = start; date <= end; date = dateAfter(date, 1)) dates.push(date);
  return dates;
}

export function decodeTransactionCursor(cursor: string): TransactionCursor {
  try {
    const value = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as TransactionCursor;
    if (
      !value ||
      !["amount", "date", "merchant"].includes(value.sortBy) ||
      !["asc", "desc"].includes(value.direction) ||
      typeof value.id !== "string" ||
      (typeof value.value !== "number" && typeof value.value !== "string")
    ) {
      throw new Error("Invalid cursor");
    }
    return value;
  } catch {
    throw new AppError("invalid_request", "The transaction cursor is invalid.");
  }
}

export function encodeTransactionCursor(
  row: typeof financeTransactions.$inferSelect,
  sortBy: FinanceTransactionQuery["sortBy"],
  direction: FinanceTransactionQuery["sortDirection"],
) {
  const value =
    sortBy === "amount" ? row.amount : sortBy === "merchant" ? row.merchant : row.transactionDate;
  return Buffer.from(
    JSON.stringify({ direction, id: row.id, sortBy, value } satisfies TransactionCursor),
  ).toString("base64url");
}

export function decodeCandidateItemCursor(cursor: string): number {
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      ordinal?: unknown;
    };
    if (typeof value.ordinal !== "number" || !Number.isInteger(value.ordinal) || value.ordinal < 0)
      throw new Error("cursor");
    return value.ordinal as number;
  } catch {
    throw new AppError("invalid_request", "The maintenance candidate cursor is invalid.");
  }
}

export function encodeCandidateItemCursor(ordinal: number) {
  return Buffer.from(JSON.stringify({ ordinal })).toString("base64url");
}

export function financeCandidateRevision(
  items: Array<{
    actionKind: string;
    disposition: string;
    expectedRevision: string | null;
    fingerprint: string;
  }>,
) {
  return `sha256:${createHash("sha256")
    .update(
      JSON.stringify(
        items.map((item) => [
          item.actionKind,
          item.disposition,
          item.expectedRevision,
          item.fingerprint,
        ]),
      ),
    )
    .digest("hex")}`;
}

export function normalizeCandidateDraft(item: FinanceMaintenanceCandidateItemDraft) {
  const parsed = financeMaintenanceCandidateItemDraftSchema.parse(item);
  if (parsed.disposition !== "prepared") return parsed;
  return {
    ...parsed,
    fingerprint: financeCandidateActionFingerprint(
      parsed.actionKind,
      parsed.privatePayload.input as Record<string, unknown>,
    ),
  };
}
export function categorization(merchant: string, learnedCategory?: string) {
  if (learnedCategory) return { category: learnedCategory, confidence: 10_000, needsReview: false };
  const match = categoryRules.find(([rule]) => rule.test(merchant));
  return match
    ? { category: match[1], confidence: 9_000, needsReview: false }
    : { category: null, confidence: null, needsReview: true };
}

export function isSoFiVaultTransfer(merchant: string) {
  return /\b(?:to|from|2x)\b.*\bvault\b/i.test(merchant);
}

export function isProviderTransfer(category: string | null) {
  return category === "TRANSFER_IN" || category === "TRANSFER_OUT";
}

export function isCardPayment(merchant: string) {
  return /(?:\be-?payment\b|\bautopay\b|\bmobile payment\b|\bthank you\b|\bcard payment\b)/i.test(
    merchant,
  );
}
export function providerConfidence(value: PlaidCategoryConfidence) {
  return {
    HIGH: 0.9,
    LOW: 0.5,
    MEDIUM: 0.75,
    UNKNOWN: null,
    VERY_HIGH: 0.985,
  }[value ?? "UNKNOWN"];
}
export function providerNeedsReview(value: PlaidCategoryConfidence) {
  return value === "LOW" || value === "MEDIUM" || value === "UNKNOWN" || value === undefined;
}
/**
 * Income may carry the provider's `INCOME` category or the ledger's own `Income` category, so
 * match it without regard to case. Treating a categorized paycheck as a refund would subtract it
 * from spending.
 */
export { isIncomeCategory };

export function isRefundOrReversal(row: typeof financeTransactions.$inferSelect) {
  return (
    row.direction === "income" &&
    !isIncomeCategory(row.category) &&
    row.category !== "OTHER" &&
    row.category !== transferCategory
  );
}
export { isCreditCardPaymentMovement };
export function budgetImpact(
  row: typeof financeTransactions.$inferSelect,
  includePending = false,
  /** True when `settledCardPaymentIds` found this row pays a card whose purchases are observed. */
  cardPaymentSettled = false,
) {
  if (row.pending && !includePending) return 0;
  if (isCreditCardPaymentMovement(row, cardPaymentSettled)) return 0;
  if (row.direction === "expense") return row.amount;
  return isRefundOrReversal(row) ? -row.amount : 0;
}
export function financeCsvImportErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "The CSV could not be imported.";
}
function categorizationApplyError(
  error: unknown,
  requestId: string,
): FinanceCategorizationApplyResult["error"] {
  return error instanceof AppError
    ? { code: error.code, message: error.message, requestId }
    : {
        code: "internal_error",
        message: "The categorization could not be applied.",
        requestId,
      };
}
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      const item = items[index];
      if (item !== undefined) results[index] = await mapper(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}
function currency(cents: number | null) {
  return cents === null ? null : cents / 100;
}
function canonicalResult<T>(data: T, headline: string): FinanceToolResult<T> {
  return {
    changes: [],
    communication: { headline, optionalDetails: [], requiredDisclosures: [] },
    data,
    outcome: "completed",
    remainingWork: { categories: [], count: 0 },
    schemaVersion: 1,
  };
}
function account(
  row: typeof financeAccounts.$inferSelect,
  item?: typeof financeProviderItems.$inferSelect,
): FinanceAccount {
  // A healthy Item cannot certify an account absent from its latest snapshot.
  // Item-wide failures still take precedence so repair targets the connection.
  const synchronization =
    item?.syncState === "current" && row.syncState === "blocked" ? row : (item ?? row);
  return {
    balance: currency(row.balance),
    createdAt: row.createdAt.toISOString(),
    currencyCode: row.currencyCode,
    id: row.id,
    includeInPlanning: row.includeInPlanning,
    institution: row.institution,
    kind: row.kind,
    kindSource: row.kindSource,
    lastSyncedAt: synchronization.lastSyncedAt?.toISOString() ?? null,
    name: row.name,
    ownershipShare: row.ownershipShareBps === null ? null : row.ownershipShareBps / 10_000,
    ownershipType: row.ownershipType,
    provider: row.provider,
    providerSubtype: row.providerSubtype,
    providerType: row.providerType,
    status:
      synchronization === row
        ? row.status
        : item?.syncRecovery === "reconnect"
          ? "needs_reauth"
          : "connected",
    synchronization: {
      failureCode: synchronization.syncErrorCode,
      failureCount: synchronization.syncFailureCount,
      lastAttemptAt: synchronization.lastSyncAttemptAt?.toISOString() ?? null,
      lastSuccessAt: synchronization.lastSyncedAt?.toISOString() ?? null,
      message: synchronization.syncError,
      nextRetryAt:
        synchronization.syncFailureCount > 0
          ? (synchronization.nextSyncAt?.toISOString() ?? null)
          : null,
      recovery: synchronization.syncRecovery,
      state: synchronization.syncState,
    },
    updatedAt: row.updatedAt.toISOString(),
  };
}
function guidedDomainProfile(
  row: typeof domainProfiles.$inferSelect,
  status: "active" | "draft" = row.status,
): NonNullable<FinanceGuidedSetupContext["guidance"]["draftProposal"]> {
  return {
    categories: row.categories,
    createdAt: row.createdAt.toISOString(),
    domain: "finances",
    id: row.id,
    instructions: row.instructions,
    objective: row.objective,
    preferences: row.preferences,
    sourceContexts: row.sourceContexts,
    status,
    summary: row.summary,
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}
function accountAuditSnapshot(value: FinanceAccount) {
  return {
    currencyCode: value.currencyCode,
    id: value.id,
    kind: value.kind,
    provider: value.provider,
    status: value.status,
    updatedAt: value.updatedAt,
  };
}
/** The review reason a candidate question is filed under; with its transaction, its identity. */
function candidateReviewReason(payload: { reviewReason?: unknown; underlyingAction?: unknown }) {
  const canonical = financeReviewReasonSchema.safeParse(payload.reviewReason);
  if (canonical.success) return canonical.data;
  const { reviewReason, underlyingAction } = payload;
  if (reviewReason === "possible_reimbursement" || underlyingAction === "reimbursement")
    return "reimbursement" as const;
  return typeof underlyingAction !== "string" || underlyingAction === "transaction"
    ? ("missing_provenance" as const)
    : ("category_ambiguity" as const);
}

/**
 * The candidate items upkeep may put to the person now. A transaction already asked about, under
 * any reason, or a question with a saved clarification keeps its place; new ones only fill what is
 * left of the limit.
 */
async function upkeepQuestionsToAsk(
  tx: Pick<Database, "select" | "selectDistinct">,
  userId: string,
  candidateId: string,
  items: Array<typeof financeMaintenanceCandidateItems.$inferSelect>,
): Promise<ReadonlySet<string>> {
  const rows = items.flatMap((item) => {
    const payload = item.privatePayload as {
      reviewReason?: unknown;
      transactionId?: unknown;
      underlyingAction?: unknown;
    };
    const { transactionId } = payload;
    if (typeof transactionId !== "string") return [];
    const question = `${transactionId}:${candidateReviewReason(payload)}`;
    return [{ id: item.id, question, transactionId }];
  });
  if (!rows.length) return new Set();
  const transactionIds = [...new Set(rows.map((row) => row.transactionId))];
  const transactions = await tx
    .select({
      amount: financeTransactions.amount,
      id: financeTransactions.id,
      merchant: financeTransactions.merchant,
    })
    .from(financeTransactions)
    .where(
      and(eq(financeTransactions.userId, userId), inArray(financeTransactions.id, transactionIds)),
    );
  const waiting = await tx
    .selectDistinct({
      asked: sql<boolean>`coalesce(${financeReviewCases.humanAction}->>'state' = 'open', false)
        or coalesce(${financeReviewCases.evidence}->>'candidateId' = ${candidateId}, false)`,
      reason: financeReviewCases.reasonCode,
      transactionId: financeReviewCases.transactionId,
    })
    .from(financeReviewCases)
    .where(
      and(
        eq(financeReviewCases.userId, userId),
        inArray(financeReviewCases.transactionId, transactionIds),
        inArray(financeReviewCases.status, ["open", "deferred"]),
        or(
          sql`${financeReviewCases.humanAction}->>'state' = 'open'`,
          sql`${financeReviewCases.evidence}->>'candidateId' = ${candidateId}`,
          sql`${financeReviewCases.resolution}->>'type' = 'clarify'`,
          sql`jsonb_typeof(${financeReviewCases.evidence}->'clarification') = 'string'`,
        ),
      ),
    );
  const transactionById = new Map(transactions.map((row) => [row.id, row]));
  const waitingQuestions = new Set(waiting.map((row) => `${row.transactionId}:${row.reason}`));
  const askedTransactions = new Set(
    waiting.filter((row) => row.asked).map((row) => row.transactionId),
  );
  const isWaiting = (row: (typeof rows)[number]) =>
    waitingQuestions.has(row.question) || askedTransactions.has(row.transactionId);
  const fresh = rows
    .filter((row) => !isWaiting(row))
    .map((row) => ({
      id: row.id,
      impactAmount: transactionById.get(row.transactionId)?.amount ?? 0,
      merchant: transactionById.get(row.transactionId)?.merchant ?? "",
    }));
  const askedApps = await tx
    .selectDistinct({ merchant: financeTransactions.merchant })
    .from(financeReviewCases)
    .innerJoin(financeTransactions, eq(financeTransactions.id, financeReviewCases.transactionId))
    .where(
      and(
        eq(financeReviewCases.userId, userId),
        eq(financeReviewCases.status, "open"),
        sql`${financeReviewCases.humanAction}->>'state' = 'open'`,
      ),
    );
  const next = nextUpkeepQuestions(
    oneQuestionPerPerson(
      fresh,
      (row) => row.merchant,
      askedApps.map((row) => row.merchant),
    ),
    (row) => row.merchant,
    await freeUpkeepQuestionSlots(tx, userId),
  );
  return new Set([...rows.filter(isWaiting).map((row) => row.id), ...next.map((row) => row.id)]);
}

/**
 * How many of these questions are news to the person. A question counts as already asked once a
 * run that notifies finished after it, including one a rebuild closed unanswered and asked again
 * under a new case. Read from the durable requests, so a replayed step reports the same number.
 */
async function newlyAskedQuestions(
  tx: Pick<Database, "execute">,
  userId: string,
  runId: string,
  reviewIds: string[],
): Promise<number> {
  if (!reviewIds.length) return 0;
  const result = await tx.execute<{ count: number }>(sql`
    SELECT count(*)::int AS count
    FROM finance_review_cases r
    JOIN workspace_maintenance_runs run ON run.id=${runId}::uuid AND run.user_id=r.user_id
    JOIN finance_review_action_requests q
      ON q.user_id=r.user_id AND q.review_case_id=r.id
      AND q.id::text=r.human_action->'request'->>'requestId'
    WHERE r.user_id=${userId}::uuid
      AND r.id IN (${sql.join(
        reviewIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
      AND NOT EXISTS (
        SELECT 1 FROM workspace_maintenance_runs announced
        WHERE announced.user_id=r.user_id AND announced.domain='finances'
          AND announced.id<>run.id AND announced.status='completed_with_questions'
          AND COALESCE(announced.settled_result->>'code','')<>${financeChallengeExpiredCode}
          AND COALESCE(announced.settled_result->'questions'->>'created','')<>'0'
          AND announced.updated_at >= (
            SELECT min(asked.created_at) FROM finance_review_cases c
            JOIN finance_review_action_requests asked
              ON asked.user_id=c.user_id AND asked.review_case_id=c.id
            WHERE c.user_id=r.user_id AND c.stable_key=r.stable_key
              AND (asked.id=q.id OR asked.state='open')
          )
      )
  `);
  return result.rows[0]?.count ?? 0;
}

function transactionAuditSnapshot(value: FinanceTransaction) {
  return {
    categoryConfidence: value.categoryConfidence,
    categoryId: value.categoryId,
    categorySource: value.categorySource,
    direction: value.direction,
    id: value.id,
    needsReview: value.needsReview,
    pending: value.pending,
    reconciliationStatus: value.reconciliationStatus,
    updatedAt: value.updatedAt,
  };
}
function reviewAuditSnapshot(value: typeof financeReviewCases.$inferSelect) {
  return {
    id: value.id,
    reason: value.reason,
    status: value.status,
    transactionId: value.transactionId,
    updatedAt: value.updatedAt.toISOString(),
  };
}
function maintenanceAuditAttribution(
  context: Pick<MutationContext, "maintenance">,
  source: MaterialSourceReference,
) {
  return context.maintenance ? { maintenance: context.maintenance, source } : {};
}
export function createFinanceService({
  db,
  encryptionKey,
  log,
  now,
  onProposalSnapshotRead,
  plaid,
  plaidEnvironment,
  plaidIosRedirectUri,
  plaidWebhookUrl,
  providerItems: configuredProviderItems,
  searchReceiptCandidates,
}: Options) {
  const canonicalAccounts = createFinanceAccountService({ db, now });
  const merchants = createFinanceMerchantService({ db, now });
  const budgetBuckets = createFinanceBudgetBucketService({ db, now });
  const inbox = createInboxService({ db, now });
  const canonicalLedger = createFinanceLedgerService({ db, now });
  const planning = createProfileBudgetService({ db, now });
  const recurringSchedules = createFinanceRecurringScheduleService({ db, now });
  const recurringOccurrences = createFinanceRecurringOccurrenceService({ db, now });
  const balanceBases = createFinanceBalanceBasisService({
    db,
    now,
    readOccurrences: recurringOccurrences.listFinanceRecurringOccurrences,
  });
  const planningEvidence = createFinancePlanningEvidenceService({ db, now });
  const setup = createSetupService({ db, now, planning });
  function legacyMutationContext(context: FinanceMutationContext): MutationContext {
    return {
      principal: context.executionPrincipal ?? {
        actorId: context.actorId,
        actorType: context.actorType,
        scopes: new Set(["finances:read", "finances:write"]),
        userId: context.userId,
      },
      requestId: context.requestId,
    };
  }
  const reimbursements = createFinanceReimbursementService({ db, now });
  const providerItems =
    configuredProviderItems ??
    createFinanceProviderItemService({
      db,
      ...(encryptionKey ? { encryptionKey } : {}),
      ...(plaid ? { plaid } : {}),
      now,
    });
  const providerTransactionEvidence = createFinanceProviderTransactionEvidenceService({
    db,
    now,
    providerItems: {
      readTransactionHistory: (input) => providerItems.readTransactionHistory(input, plaid),
    },
  });
  type SourceAcquisition = Awaited<
    ReturnType<typeof providerTransactionEvidence.acquireSourceFacts>
  >;
  type SourceInput = ReturnType<typeof financeProviderSourceActionInputSchema.parse>;
  type SourceContext = { principal: Principal; requestId: string; sourceFactsSessionHash?: string };
  const activeSourceAdmissions = new Set<string>();
  const sourceDigest = (value: unknown) =>
    `sha256:${createHash("sha256")
      .update(
        stableFinanceActionInput(
          JSON.parse(
            JSON.stringify(value, (_, child) =>
              typeof child === "bigint" ? child.toString() : child,
            ),
          ),
        ),
      )
      .digest("hex")}`;
  function sourceAuditSnapshots(response: FinanceProviderSourceAdmissionResult) {
    return {
      before: {
        entries: response.entries.map(({ transactionId, before }) => ({
          transactionId,
          ...before,
        })),
      },
      after: {
        sourceHash: response.sourceHash,
        responseHash: sourceDigest(response),
        entries: response.entries.map(({ transactionId, after }) => ({ transactionId, ...after })),
      },
    };
  }
  const sourceOperation = (input: SourceInput, sourceHash: string, principal: Principal) => ({
    idempotencyKey: input.idempotencyKey,
    operation: "finance.transaction.admit_source_facts",
    payload: { actionKind: "transaction", input, sourceHash },
    sourceKind: principal.actorType === "agent" ? ("agent" as const) : ("app" as const),
  });
  async function sourceAuthority(tx: SourceAdmissionTransaction, context: SourceContext) {
    if (!context.principal.scopes.has("finances:write"))
      throw new AppError("forbidden", "Finance source admission requires finances:write.");
    await providerTransactionEvidence.assertCurrentAuthority(
      context.principal,
      tx,
      context.sourceFactsSessionHash,
    );
    const authorization = await loadFinanceAuthorization({
      db: tx,
      principal: context.principal,
      requestId: context.requestId,
    });
    await requireFinanceExecution(tx, authorization, now());
    return authorization;
  }
  async function lockSourceAdmission(
    tx: SourceAdmissionTransaction,
    input: SourceInput,
    context: SourceContext,
  ) {
    await guardFinanceExecutionTransaction(tx, context.principal.userId, {
      actorIds: context.principal.actorType === "agent" ? [context.principal.actorId] : [],
      connectionIds: context.principal.authorizationConnectionId
        ? [context.principal.authorizationConnectionId]
        : [],
    });
    await lockReimbursementTopology(tx, context.principal.userId);
    const authorization = await sourceAuthority(tx, context);
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`finance-provider-topology:${context.principal.userId}`}, 0))`,
    );
    for (const id of input.targets.map((target) => target.transactionId).sort())
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`transaction:${id}`}, 0))`,
      );
    return authorization;
  }
  async function sourceReplay(
    tx: SourceAdmissionTransaction,
    input: SourceInput,
    context: SourceContext,
    authorization: FinanceMutationContext,
  ) {
    await tx.execute(financeMutationLock(context.principal.userId, input.idempotencyKey));
    const existing = await tx.query.financeMutationRecords.findFirst({
      where: and(
        eq(financeMutationRecords.userId, context.principal.userId),
        eq(financeMutationRecords.idempotencyKey, input.idempotencyKey),
      ),
    });
    if (!existing) return null;
    if (
      existing.actorType !== context.principal.actorType ||
      existing.actorId !== context.principal.actorId ||
      existing.operation !== "finance.transaction.admit_source_facts"
    )
      throw new AppError(
        "invalid_request",
        "That idempotency key belongs to different Finance work.",
      );
    if (existing.status !== "completed" || !existing.response)
      throw new AppError("conflict", "Source admission is already in progress or failed.");
    const parsed = financeProviderSourceAdmissionResultSchema.safeParse(existing.response);
    if (!parsed.success) throw new AppError("conflict", "The source admission receipt is invalid.");
    await readFinanceAdmittedReceipt(
      tx,
      authorization,
      sourceOperation(input, parsed.data.sourceHash, context.principal),
    );
    const audits = await tx
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.userId, context.principal.userId),
          eq(auditEvents.entityId, existing.id),
          eq(auditEvents.action, "finance.source_facts_admitted"),
        ),
      );
    const audit = audits.length === 1 ? audits[0] : undefined;
    const expected = sourceAuditSnapshots(parsed.data);
    if (
      !audit ||
      audit.actorId !== context.principal.actorId ||
      audit.actorType !== context.principal.actorType ||
      audit.entityType !== "finance_source_admission" ||
      !isDeepStrictEqual(audit.before, expected.before) ||
      !isDeepStrictEqual(audit.after, expected.after)
    )
      throw new AppError("conflict", "The source admission audit does not match its receipt.");
    return parsed.data;
  }
  const accountHandoff = createFinanceConnectionHandoffService({
    db,
    ...(log ? { log } : {}),
    now,
    accounts: canonicalAccounts,
    findDuplicateAccounts: (userId, metadata) =>
      providerItems.findDuplicateAccounts(userId, metadata),
    ...(encryptionKey ? { encryptionKey } : {}),
    ...(plaid ? { plaid } : {}),
    ...(plaidWebhookUrl ? { webhookUrl: plaidWebhookUrl } : {}),
    preparePersistence: async (item, context) => {
      const accounts = await getPlaid().getAccounts(item.accessToken);
      await requireFinanceExecution(db, context, now());
      return (executor) =>
        providerItems.upsertConnection(
          {
            ...item,
            accounts,
            context: {
              ...legacyMutationContext(context),
              ...(context.executionPrincipal ? { principal: context.executionPrincipal } : {}),
            },
            institution: item.institution ?? "Plaid",
            prepareTransaction: async (transaction) => {
              await ensureCategories(context.userId, transaction);
              await requireFinanceExecution(transaction, context, now());
            },
          },
          executor,
        );
    },
  });
  async function assertMaintenanceClaim(
    executor: FinanceWriteExecutor,
    context?: MutationContext,
  ): Promise<void> {
    if (!context?.maintenanceClaim) return;
    const [current] = await executor
      .update(workspaceMaintenanceRuns)
      .set({
        leaseExpiresAt: sql`NOW() + ${financeMaintenanceClaimMs} * INTERVAL '1 millisecond'`,
        updatedAt: sql`NOW()`,
      })
      .where(
        and(
          eq(workspaceMaintenanceRuns.id, context.maintenanceClaim.runId),
          eq(workspaceMaintenanceRuns.userId, context.principal.userId),
          eq(workspaceMaintenanceRuns.domain, "finances"),
          eq(workspaceMaintenanceRuns.status, "running"),
          eq(workspaceMaintenanceRuns.leaseClaimId, context.maintenanceClaim.claimId),
          sql`${workspaceMaintenanceRuns.leaseExpiresAt} > NOW()`,
        ),
      )
      .returning({ id: workspaceMaintenanceRuns.id });
    if (!current) {
      throw new AppError("conflict", "The Finance maintenance claim is no longer current.");
    }
  }

  async function serializeAccounts(
    rows: Array<typeof financeAccounts.$inferSelect>,
    includeArtwork = false,
  ) {
    return serializeFinanceAccountRows(db, rows, now(), includeArtwork);
  }
  async function candidateLedgerProjection(
    userId: string,
    scope: MaintenanceScope,
    items: Array<{
      actionKind: string;
      disposition: string;
      fingerprint: string;
      ordinal: number;
      privatePayload: Record<string, unknown>;
      safeChanges: Array<Record<string, unknown>>;
    }>,
    executor: FinanceReadExecutor = db,
    reviewActivity?: RecognitionInput,
  ) {
    const timezone = await planningTimezone(userId, executor);
    const conditions = [eq(financeTransactions.userId, userId)];
    if (scope.type === "window") {
      const day = financePostingDay(timezone);
      conditions.push(gte(day, scope.start));
      conditions.push(lte(day, scope.end));
    } else if (scope.type === "target") {
      if (scope.entityType === "finance_transaction")
        conditions.push(eq(financeTransactions.id, scope.id));
      else if (scope.entityType === "finance_account")
        conditions.push(eq(financeTransactions.accountId, scope.id));
      else conditions.push(sql`false`);
    }
    const sourceTransactions = await executor
      .select()
      .from(financeTransactions)
      .where(and(...conditions))
      .orderBy(financeTransactions.id);
    const transactions = sourceTransactions.map((row) => ({
      ...row,
      transactionDate: financeSpendingLocalDate(row.transactionDate, timezone),
    }));
    const transactionIds = transactions.map((item) => item.id);
    const allocations = transactionIds.length
      ? await executor
          .select()
          .from(financeTransactionAllocations)
          .where(
            and(
              eq(financeTransactionAllocations.userId, userId),
              inArray(financeTransactionAllocations.transactionId, transactionIds),
            ),
          )
      : [];
    const reimbursementRows = allocations.length
      ? await executor
          .select()
          .from(financeReimbursements)
          .where(
            and(
              eq(financeReimbursements.userId, userId),
              inArray(
                financeReimbursements.allocationId,
                allocations.map((item) => item.id),
              ),
            ),
          )
      : [];
    const reimbursementMatches = reimbursementRows.length
      ? await executor
          .select()
          .from(financeReimbursementMatches)
          .where(
            and(
              eq(financeReimbursementMatches.userId, userId),
              inArray(
                financeReimbursementMatches.reimbursementId,
                reimbursementRows.map((item) => item.id),
              ),
            ),
          )
      : [];
    const categories = await executor
      .select()
      .from(financeCategories)
      .where(eq(financeCategories.userId, userId));
    const asOf =
      scope.type === "window"
        ? scope.end
        : (transactions.reduce<string | null>(
            (latest, transaction) =>
              latest === null || transaction.transactionDate > latest
                ? transaction.transactionDate
                : latest,
            null,
          ) ?? financeSpendingLocalDate(now().toISOString(), timezone));
    const months =
      scope.type === "window"
        ? Array.from(
            {
              length:
                (Number(scope.end.slice(0, 4)) - Number(scope.start.slice(0, 4))) * 12 +
                Number(scope.end.slice(5, 7)) -
                Number(scope.start.slice(5, 7)) +
                1,
            },
            (_, index) => {
              const date = new Date(`${scope.start.slice(0, 7)}-01T00:00:00.000Z`);
              date.setUTCMonth(date.getUTCMonth() + index);
              return date.toISOString().slice(0, 7);
            },
          )
        : [...new Set(transactions.map((item) => item.transactionDate.slice(0, 7)))];
    const budgets = await executor
      .select()
      .from(financeBudgets)
      .where(
        and(
          eq(financeBudgets.userId, userId),
          months.length ? inArray(financeBudgets.month, months) : sql`false`,
        ),
      );
    const budgetPlans = await executor
      .select()
      .from(financeBudgetPlans)
      .where(
        and(
          eq(financeBudgetPlans.userId, userId),
          months.length ? inArray(financeBudgetPlans.month, months) : sql`false`,
        ),
      );
    const [profile] = await executor
      .select()
      .from(financeProfiles)
      .where(and(eq(financeProfiles.userId, userId), lte(financeProfiles.effectiveDate, asOf)))
      .orderBy(desc(financeProfiles.effectiveDate), desc(financeProfiles.updatedAt))
      .limit(1);
    const incomeStreams = await executor
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, userId));
    const recurringObligations = await executor
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    const scopedAccountIds = [
      ...new Set([
        ...transactions.map((item) => item.accountId),
        ...(scope.type === "target" && scope.entityType === "finance_account" ? [scope.id] : []),
      ]),
    ];
    const accounts = scopedAccountIds.length
      ? await executor
          .select()
          .from(financeAccounts)
          .where(
            and(eq(financeAccounts.userId, userId), inArray(financeAccounts.id, scopedAccountIds)),
          )
      : [];
    const providerItems = accounts.length
      ? await executor
          .select()
          .from(financeProviderItems)
          .where(
            and(
              eq(financeProviderItems.userId, userId),
              inArray(
                financeProviderItems.id,
                accounts.flatMap((item) =>
                  item.providerItemRecordId ? [item.providerItemRecordId] : [],
                ),
              ),
            ),
          )
      : [];
    const categoryName = new Map(categories.map((item) => [item.id, item.name]));
    const categoryByTransaction = new Map(
      transactions.map((item) => [
        item.id,
        item.categoryId ? (categoryName.get(item.categoryId) ?? item.category) : item.category,
      ]),
    );
    let projectedAllocations = allocations.map((item) => ({ ...item }));
    let projectedReimbursements = reimbursementRows.map((item) => ({ ...item }));
    let projectedBudgetLimits = new Map(
      budgets.map((item) => [`${item.month}:${item.category}`, item.limit]),
    );
    let projectedProfile = profile ? { ...profile } : null;
    const projectedIncomeStreams = incomeStreams.map((item) => ({ ...item }));
    const projectedRecurringObligations = recurringObligations.map((item) => ({ ...item }));
    let matchedReimbursementIncome = 0;
    let workItems = 0;
    const proposedMatches: RecognitionInput["matches"] = [];
    const projectedTransactions = transactions.map((item) => ({
      accountId: item.accountId,
      amount: item.amount,
      category: item.category,
      categoryId: item.categoryId,
      direction: item.direction,
      id: item.id,
      pending: item.pending,
      transactionDate: item.transactionDate,
    }));
    const inScope = new Set(transactionIds);
    const inScopeDate = (date: string) =>
      scope.type !== "window" || (date >= scope.start && date <= scope.end);
    for (const item of items
      .filter((item) => item.disposition === "prepared")
      .toSorted((a, b) => a.ordinal - b.ordinal)) {
      const payload = item.privatePayload as CandidatePreparedPayload;
      // The action discriminator is exhaustive below. Inputs have already
      // passed the strict candidate draft union before persistence.
      switch (payload.actionKind) {
        case "categorization": {
          const input = payload.input;
          const decisions = input.decisions as
            | Array<{ categoryId: string; transactionId: string }>
            | undefined;
          for (const decision of decisions ?? []) {
            if (inScope.has(decision.transactionId))
              categoryByTransaction.set(
                decision.transactionId,
                categoryName.get(decision.categoryId) ?? null,
              );
          }
          break;
        }
        case "transaction_breakdown": {
          const input = payload.input;
          const transactionId = item.safeChanges.find(
            (change) => change.entityType === "finance_transaction",
          )?.entityId as string | undefined;
          const split = input.allocations as
            | Array<{ amount: number; categoryId: string; treatment: "personal" | "reimbursable" }>
            | undefined;
          if (transactionId && inScope.has(transactionId) && split) {
            const previous = projectedAllocations.filter(
              (allocation) => allocation.transactionId === transactionId,
            );
            projectedAllocations = projectedAllocations.filter(
              (allocation) => allocation.transactionId !== transactionId,
            );
            projectedAllocations.push(
              ...split.map((allocation, index) => {
                const amount = toCents(allocation.amount);
                const retained = previous.find(
                  (current) =>
                    current.amount === amount &&
                    current.treatment === allocation.treatment &&
                    current.state === "active",
                );
                return {
                  amount,
                  allocationOrder: index,
                  categoryId: allocation.categoryId,
                  id: retained?.id ?? `candidate:${item.ordinal}:${index}`,
                  invalidatedAt: null,
                  rationale: "Candidate overlay",
                  revision: 1,
                  state: "active" as const,
                  transactionId,
                  treatment: allocation.treatment,
                  userId,
                  createdAt: now(),
                  updatedAt: now(),
                };
              }),
            );
          }
          break;
        }
        case "reimbursement": {
          const input = payload.input;
          if (input.operation === "create") {
            const allocationId = input.allocationId as string;
            projectedReimbursements.push({
              allocationId,
              cancelledAt: null,
              cancelledEvidence: null,
              cancelledRationale: null,
              createdAt: now(),
              dueDate: (input.dueDate as string | null) ?? null,
              evidence: input.evidence ?? {},
              expectedAmount: toCents(input.expectedAmount as number),
              id: `candidate:${item.ordinal}`,
              payer: (input.payer as string | null) ?? null,
              rationale: String(input.rationale ?? "Candidate overlay"),
              receivedAmount: 0,
              revision: 1,
              status: "expected" as const,
              updatedAt: now(),
              userId,
            });
          } else if (input.operation === "cancel") {
            projectedReimbursements = projectedReimbursements.map((reimbursement) =>
              reimbursement.id === input.reimbursementId
                ? { ...reimbursement, status: "cancelled" as const }
                : reimbursement,
            );
          } else if (input.operation === "match_credit") {
            matchedReimbursementIncome += toCents(input.amount as number);
            proposedMatches.push({
              amount: toCents(input.amount as number),
              reimbursementId: input.reimbursementId as string,
              creditTransactionId: input.creditTransactionId as string,
            });
            projectedReimbursements = projectedReimbursements.map((reimbursement) =>
              reimbursement.id === input.reimbursementId
                ? {
                    ...reimbursement,
                    receivedAmount: Math.min(
                      reimbursement.expectedAmount,
                      reimbursement.receivedAmount + toCents(input.amount as number),
                    ),
                    status:
                      reimbursement.receivedAmount + toCents(input.amount as number) >=
                      reimbursement.expectedAmount
                        ? ("received" as const)
                        : ("partially_received" as const),
                  }
                : reimbursement,
            );
          }
          break;
        }
        case "budget_plan": {
          const input = payload.input;
          if (months.includes(input.month)) {
            if ("allocations" in input) {
              if (input.replace) {
                projectedBudgetLimits = new Map(
                  [...projectedBudgetLimits].filter(([key]) => !key.startsWith(`${input.month}:`)),
                );
              }
              for (const allocation of input.allocations) {
                const category = categoryName.get(allocation.categoryId);
                if (category)
                  projectedBudgetLimits.set(
                    `${input.month}:${category}`,
                    toCents(allocation.limit),
                  );
              }
            } else {
              projectedBudgetLimits.set(`${input.month}:${input.category}`, toCents(input.limit));
            }
          }
          break;
        }
        case "transaction": {
          const input = payload.input;
          const transactionId = item.safeChanges.find(
            (change) => change.entityType === "finance_transaction",
          )?.entityId as string | undefined;
          if ("accountId" in input) {
            if (inScopeDate(input.date)) {
              const id = `candidate:${item.ordinal}`;
              inScope.add(id);
              projectedTransactions.push({
                accountId: input.accountId,
                amount: toCents(input.amount),
                category: input.category ?? null,
                categoryId: null,
                direction: input.direction,
                id,
                pending: false,
                transactionDate: input.date,
              });
              categoryByTransaction.set(id, input.category ?? null);
            }
          } else if (transactionId && inScope.has(transactionId)) {
            const transaction = projectedTransactions.find(
              (current) => current.id === transactionId,
            );
            if (transaction) {
              if (input.category !== undefined) {
                transaction.category = input.category;
                transaction.categoryId = null;
                categoryByTransaction.set(transactionId, input.category);
              }
            }
          }
          break;
        }
        case "income_stream": {
          const input = payload.input;
          const incomeStreamId = item.safeChanges.find(
            (change) => change.entityType === "finance_income_stream",
          )?.entityId;
          const current = projectedIncomeStreams.find((stream) => stream.id === incomeStreamId);
          if (current) Object.assign(current, input);
          break;
        }
        case "profile": {
          const input = payload.input;
          projectedProfile = {
            ...(projectedProfile ?? {
              effectiveDate: input.effectiveDate,
              expectedNetPay: null,
              grossAnnualIncome: null,
              payFrequency: null,
            }),
            ...input,
            expectedNetPay: input.expectedNetPay === null ? null : toCents(input.expectedNetPay),
            grossAnnualIncome:
              input.grossAnnualIncome === null ? null : toCents(input.grossAnnualIncome),
            monthlyHousingCost:
              input.monthlyHousingCost === undefined
                ? projectedProfile?.monthlyHousingCost
                : input.monthlyHousingCost === null
                  ? null
                  : toCents(input.monthlyHousingCost),
          } as typeof projectedProfile;
          break;
        }
        case "recurring_obligation": {
          const input = payload.input;
          const recurringObligationId = item.safeChanges.find(
            (change) => change.entityType === "finance_recurring_obligation",
          )?.entityId;
          const current = projectedRecurringObligations.find(
            (obligation) => obligation.id === recurringObligationId,
          );
          // Saving the change gives the bill a new revision, which its confirmed schedule predates.
          if (current) Object.assign(current, input, { revision: current.revision + 1 });
          break;
        }
        case "merchant":
        case "alert":
          workItems += 1;
          break;
        default: {
          const exhaustive: never = payload;
          throw new Error(`Unsupported candidate projection action: ${String(exhaustive)}`);
        }
      }
    }
    const reimbursementExcluded = excludedReimbursementCentsByAllocation(projectedReimbursements);
    const active = activeAllocationsByTransaction(projectedAllocations);
    const activeDetailed = new Map<string, typeof projectedAllocations>();
    for (const allocation of projectedAllocations) {
      if (allocation.state !== "active") continue;
      const current = activeDetailed.get(allocation.transactionId) ?? [];
      current.push(allocation);
      activeDetailed.set(allocation.transactionId, current);
    }
    const grossCashSpending = projectedTransactions
      .filter((item) => item.direction === "expense" && !item.pending)
      .reduce((sum, item) => sum + item.amount, 0);
    const personalByCategory = new Map<string, number>();
    const personalSpending = projectedTransactions
      .filter((item) => item.direction === "expense" && !item.pending)
      .reduce((sum, item) => {
        const personal = personalAllocationCents(
          item.id,
          item.amount,
          active,
          reimbursementExcluded,
        );
        const splits = activeDetailed.get(item.id);
        if (splits?.length) {
          for (const split of splits) {
            const amount =
              split.treatment === "personal"
                ? split.amount
                : Math.max(0, split.amount - (reimbursementExcluded.get(split.id) ?? 0));
            const category = categoryName.get(split.categoryId);
            if (category)
              personalByCategory.set(category, (personalByCategory.get(category) ?? 0) + amount);
          }
        } else {
          const category = categoryByTransaction.get(item.id);
          if (category)
            personalByCategory.set(category, (personalByCategory.get(category) ?? 0) + personal);
        }
        return sum + personal;
      }, 0);
    const budgetTotal = [...projectedBudgetLimits.values()].reduce(
      (sum, amount) => sum + amount,
      0,
    );
    const budgetActual = [...personalByCategory.values()].reduce((sum, amount) => sum + amount, 0);
    const outstanding = projectedReimbursements
      .filter((item) => !["cancelled", "received"].includes(item.status))
      .reduce((sum, item) => sum + Math.max(0, item.expectedAmount - item.receivedAmount), 0);
    const plannedIncome = projectedIncomeStreams
      .filter((stream) => stream.status === "active")
      .reduce(
        (sum, stream) => sum + (monthlyAmount(stream.expectedAmount, stream.cadence) ?? 0),
        0,
      );
    const profileExpectedNetIncome = projectedProfile
      ? reliableMonthlyCapacity({
          expectedNetPay: projectedProfile.expectedNetPay,
          expectedNetPayFrequency: projectedProfile.payFrequency,
          grossAnnualIncome: projectedProfile.grossAnnualIncome,
          observedMonthlyIncome: null,
          recurring: [],
        })
      : null;
    const recurringCommittedOutflow = (
      await withConfirmedBillTerms(executor, userId, projectedRecurringObligations, asOf)
    )
      .filter((obligation) => obligation.status === "active")
      .reduce(
        (sum, obligation) =>
          sum + (monthlyAmount(obligation.expectedAmount, obligation.cadence) ?? 0),
        0,
      );
    const monthlyCapacity =
      (profileExpectedNetIncome ?? (plannedIncome > 0 ? plannedIncome : null)) === null
        ? null
        : (profileExpectedNetIncome ?? plannedIncome) - recurringCommittedOutflow;
    const revisionContributors = [
      ...sourceTransactions.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.categoryId,
        fingerprint: `${item.amount}:${item.transactionDate}:${item.reconciliationStatus}`,
      })),
      ...allocations.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.state,
        fingerprint: `${item.transactionId}:${item.categoryId}:${item.amount}:${item.treatment}:${item.revision}`,
      })),
      ...reimbursementRows.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.status,
        fingerprint: `${item.allocationId}:${item.expectedAmount}:${item.receivedAmount}:${item.revision}`,
      })),
      ...reimbursementMatches.map((item) => ({
        actionKind: item.id,
        disposition: item.createdAt.toISOString(),
        expectedRevision: item.reimbursementId,
        fingerprint: `${item.creditTransactionId}:${item.amount}`,
      })),
      ...categories.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.slug,
        fingerprint: `${item.name}:${item.group}`,
      })),
      ...budgets.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.month,
        fingerprint: `${item.category}:${item.limit}`,
      })),
      ...budgetPlans.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.month,
        fingerprint: `${item.version}:${item.replace}:${item.scenarioFingerprint ?? ""}`,
      })),
      ...incomeStreams.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.status,
        fingerprint: `${item.expectedAmount}:${item.cadence}`,
      })),
      ...recurringObligations.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.status,
        fingerprint: `${item.expectedAmount}:${item.cadence}`,
      })),
      ...(profile
        ? [
            {
              actionKind: profile.id,
              disposition: profile.updatedAt.toISOString(),
              expectedRevision: profile.effectiveDate,
              fingerprint: `${profile.expectedNetPay}:${profile.payFrequency}:${profile.grossAnnualIncome}`,
            },
          ]
        : []),
      ...accounts.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.syncState,
        fingerprint: `${item.providerItemRecordId ?? ""}:${item.lastSyncedAt?.toISOString() ?? ""}`,
      })),
      ...providerItems.map((item) => ({
        actionKind: item.id,
        disposition: item.updatedAt.toISOString(),
        expectedRevision: item.syncState,
        fingerprint: `${item.lastSyncedAt?.toISOString() ?? ""}:${item.syncCursor ?? ""}`,
      })),
    ].toSorted((left, right) =>
      stableFinanceActionInput(left).localeCompare(stableFinanceActionInput(right)),
    );
    // Keep the challenge hash and its original scope intact. A review can
    // additionally evaluate those same prepared edits against the exact posted
    // position snapshot, preserving linked transfers, refunds and owner shares.
    function previewPeriod(base: RecognitionInput) {
      const accounts = new Set(base.accounts.map((row) => row.id));
      const original = new Map(base.transactions.map((row) => [row.id, row]));
      const projected = projectedTransactions.filter((row) => accounts.has(row.accountId));
      const replacements = new Set(projected.map((row) => row.id));
      const affected = new Set(
        base.allocations.filter((row) => replacements.has(row.transactionId)).map((row) => row.id),
      );
      const additions = projectedAllocations.filter((row) => replacements.has(row.transactionId));
      for (const row of additions) affected.add(row.id);
      const proposed = recognizeFinanceActivity({
        ...base,
        transactions: [
          ...base.transactions.filter((row) => !replacements.has(row.id)),
          ...projected.map((row) => ({
            userId,
            currencyCode: null,
            pendingTransactionId: null,
            providerDirection: null,
            providerTransactionId: null,
            reconciliationStatus: "not_applicable" as const,
            transferGroupId: null,
            ...original.get(row.id),
            ...row,
          })),
        ],
        allocations: [
          ...base.allocations.filter((row) => !replacements.has(row.transactionId)),
          ...additions,
        ],
        reimbursements: [
          ...base.reimbursements.filter((row) => !affected.has(row.allocationId)),
          ...projectedReimbursements.filter((row) => affected.has(row.allocationId)),
        ],
        matches: [...base.matches, ...proposedMatches],
      });
      return {
        personalCents: netPostedSpendCents(proposed),
        grossCents: proposed.grossPostedExpenseCents,
        incomeCents: proposed.observedIncomeCents,
      };
    }
    const sourceRevision = financeCandidateRevision(revisionContributors);
    return {
      ...(reviewActivity ? { proposedPeriod: previewPeriod(reviewActivity) } : {}),
      assumptions: [
        "Prepared candidate items are projected in ordinal order without canonical writes.",
      ],
      projection: {
        budgetActual: budgetActual / 100,
        budgetTotal: budgetTotal / 100,
        budgetVariance: budgetTotal ? (budgetActual - budgetTotal) / 100 : null,
        grossCashSpending: grossCashSpending / 100,
        matchedReimbursementIncome: matchedReimbursementIncome / 100,
        monthlyCapacity: monthlyCapacity === null ? null : monthlyCapacity / 100,
        plannedIncome: plannedIncome / 100,
        profileExpectedNetIncome:
          profileExpectedNetIncome === null ? null : profileExpectedNetIncome / 100,
        personalSpending: personalSpending / 100,
        questions: items.filter((item) => item.disposition === "question").length,
        recurringCommittedOutflow: recurringCommittedOutflow / 100,
        reimbursementsOutstanding: outstanding / 100,
        workItems,
      },
      sourceRevision,
    };
  }

  async function maintenanceCandidateSnapshot(
    userId: string,
    scope: MaintenanceScope,
    items: Array<{
      actionKind: string;
      disposition: string;
      expectedRevision: string | null;
      fingerprint: string;
      ordinal: number;
      privatePayload: Record<string, unknown>;
      safeChanges: Array<Record<string, unknown>>;
    }>,
    discoveryRevision: string | null,
    executor: FinanceReadExecutor = db,
    reviewActivity?: RecognitionInput,
  ) {
    const overlay = await candidateLedgerProjection(userId, scope, items, executor, reviewActivity);
    return {
      ...overlay,
      revision: financeCandidateRevision([
        ...items,
        {
          actionKind: "candidate_scope",
          disposition: JSON.stringify(scope),
          expectedRevision: overlay.sourceRevision,
          fingerprint: discoveryRevision ?? "sha256:empty",
        },
        {
          actionKind: "projection_assumptions",
          disposition: overlay.assumptions.join("\n"),
          expectedRevision: null,
          fingerprint: overlay.sourceRevision,
        },
      ]),
    };
  }

  async function seedCategories(
    userId: string,
    executor: Pick<Database, "insert" | "select"> = db,
  ) {
    const inserted = await executor
      .insert(financeCategories)
      .values(
        defaultCategories.map(([name, slug]) => ({
          group: categoryGroup(name),
          id: defaultCategoryId(userId, slug),
          isSystem: true,
          name,
          slug,
          userId,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: financeCategories.id });
    const categories = await executor
      .select()
      .from(financeCategories)
      .where(eq(financeCategories.userId, userId))
      .orderBy(financeCategories.group, financeCategories.name);
    return { categories, inserted: inserted.length };
  }
  async function ensureCategories(
    userId: string,
    executor: Pick<Database, "insert" | "select"> = db,
  ) {
    return (await seedCategories(userId, executor)).categories;
  }
  async function existingCategories(userId: string) {
    return db
      .select()
      .from(financeCategories)
      .where(eq(financeCategories.userId, userId))
      .orderBy(financeCategories.group, financeCategories.name);
  }

  function categoryValue(row: typeof financeCategories.$inferSelect): FinanceCategory {
    return {
      color: row.color,
      group: row.group,
      id: row.id,
      isSystem: row.isSystem,
      name: row.name,
      slug: row.slug,
    };
  }

  async function categoryForId(
    userId: string,
    categoryId: string,
    context?: MutationContext,
    executor: FinanceWriteExecutor = db,
  ) {
    let [row] = await executor
      .select()
      .from(financeCategories)
      .where(and(eq(financeCategories.id, categoryId), eq(financeCategories.userId, userId)))
      .limit(1);
    if (
      !row &&
      !context?.maintenanceClaim &&
      defaultCategories.some(([, slug]) => defaultCategoryId(userId, slug) === categoryId)
    ) {
      await ensureCategories(userId, executor);
      [row] = await executor
        .select()
        .from(financeCategories)
        .where(and(eq(financeCategories.id, categoryId), eq(financeCategories.userId, userId)))
        .limit(1);
    }
    if (!row) throw new AppError("not_found", "The finance category was not found.");
    return row;
  }

  async function categoryForName(
    userId: string,
    name: string,
    executor: FinanceWriteExecutor = db,
  ) {
    const categories = await ensureCategories(userId, executor);
    const existing = categories.find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    // Custom names can share a readable slug (including entirely non-ASCII names).
    // Keep their identity distinct and never rename an existing category on creation.
    for (let retry = 0; retry < 32; retry += 1) {
      const slug = legacyCategorySlug(userId, name, retry);
      const [created] = await executor
        .insert(financeCategories)
        .values({ group: "Custom", isSystem: false, name, slug, userId })
        .onConflictDoNothing({ target: [financeCategories.userId, financeCategories.slug] })
        .returning();
      if (created) return created;
      const [concurrent] = await executor
        .select()
        .from(financeCategories)
        .where(and(eq(financeCategories.userId, userId), eq(financeCategories.slug, slug)))
        .limit(1);
      if (concurrent?.name.toLowerCase() === name.toLowerCase()) return concurrent;
    }
    throw new AppError("conflict", "Category identifiers are occupied. Try a different name.");
  }

  async function categoryForProposalName(
    userId: string,
    name: string,
    executor: FinanceReadExecutor = db,
  ): Promise<FinanceCategory | null> {
    const existing = (
      await executor
        .select()
        .from(financeCategories)
        .where(eq(financeCategories.userId, userId))
        .orderBy(financeCategories.group, financeCategories.name)
    ).find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (existing) return categoryValue(existing);
    const defaultCategory = defaultCategories.find(
      ([defaultName]) => defaultName.toLowerCase() === name.toLowerCase(),
    );
    if (!defaultCategory) return null;
    const [defaultName, slug] = defaultCategory;
    return {
      color: null,
      group: categoryGroup(defaultName),
      id: defaultCategoryId(userId, slug),
      isSystem: true,
      name: defaultName,
      slug,
    };
  }

  const merchantFor = merchants.merchantFor;

  async function merchantConfidenceThreshold(
    userId: string,
    merchantId: string | null,
    categoryId: string,
    executor: FinanceReadExecutor = db,
  ) {
    if (!merchantId) return initialAgentThreshold;
    const decisions = await executor
      .select({
        categoryId: financeClassificationDecisions.categoryId,
        outcome: financeClassificationDecisions.outcome,
      })
      .from(financeClassificationDecisions)
      .where(
        and(
          isNull(financeClassificationDecisions.retractedAt),
          eq(financeClassificationDecisions.userId, userId),
          eq(financeClassificationDecisions.merchantId, merchantId),
        ),
      );
    const confirmations = decisions.filter(
      (item) => item.outcome === "confirmed" && item.categoryId === categoryId,
    ).length;
    const corrections = decisions.filter((item) => item.outcome === "corrected").length;
    return Math.max(0.9, initialAgentThreshold - confirmations * 0.0125 + corrections * 0.02);
  }

  async function learnedCategory(
    userId: string,
    merchant: string,
    executor: FinanceReadExecutor = db,
  ) {
    if (!normalizedMerchant(merchant)) return undefined;
    const [rule] = await executor
      .select({ category: financeCategoryRules.category })
      .from(financeCategoryRules)
      .where(
        and(
          eq(financeCategoryRules.userId, userId),
          eq(financeCategoryRules.merchantNormalized, normalizedMerchant(merchant)),
        ),
      )
      .limit(1);
    return rule?.category;
  }
  async function merchantCategoryEvidence(
    userId: string,
    merchantId: string | null,
    executor: FinanceReadExecutor = db,
  ) {
    if (!merchantId) return null;
    const [merchantRecord] = await executor
      .select()
      .from(financeMerchants)
      .where(and(eq(financeMerchants.id, merchantId), eq(financeMerchants.userId, userId)))
      .limit(1);
    if (!merchantRecord) return null;
    const decisions = await executor
      .select({
        categoryId: financeClassificationDecisions.categoryId,
        categoryName: financeClassificationDecisions.categoryName,
        outcome: financeClassificationDecisions.outcome,
      })
      .from(financeClassificationDecisions)
      .where(
        and(
          isNull(financeClassificationDecisions.retractedAt),
          eq(financeClassificationDecisions.userId, userId),
          eq(financeClassificationDecisions.merchantId, merchantId),
          inArray(financeClassificationDecisions.outcome, ["confirmed", "corrected"]),
        ),
      );
    const evaluation = evaluateMerchantEvidence({
      behavior: merchantRecord.behavior,
      merchantName: merchantRecord.displayName,
      observations: decisions
        .filter(
          (decision): decision is typeof decision & { categoryId: string } =>
            decision.categoryId !== null,
        )
        .map((decision) => ({
          category: decision.categoryName,
          outcome: decision.outcome as "confirmed" | "corrected",
        })),
    });
    if (!evaluation.category) return null;
    return {
      behavior: evaluation.behavior,
      category: evaluation.category,
      confidence: evaluation.confidence,
      confirmations: decisions.filter(
        (decision) =>
          decision.outcome === "confirmed" && decision.categoryName === evaluation.category,
      ).length,
      merchantOnlyEligible: evaluation.merchantOnlyEligible,
    };
  }
  async function automaticCategorization(
    userId: string,
    merchant: string,
    executor: FinanceReadExecutor = db,
  ) {
    return categorization(merchant, await learnedCategory(userId, merchant, executor));
  }
  async function categorizationProposal(
    userId: string,
    item: FinanceTransaction,
    source?: MaterialSourceReference,
    executor: FinanceReadExecutor = db,
  ): Promise<FinanceCategorizationProposal> {
    const rawMerchant = item.rawMerchant ?? item.merchant;
    const learned = await learnedCategory(userId, rawMerchant, executor);
    const automatic = categorization(rawMerchant, learned);
    const evidence = automatic.category
      ? null
      : await merchantCategoryEvidence(userId, item.merchantId ?? null, executor);
    const categoryName = automatic.category ?? evidence?.category ?? null;
    const suggestedCategory = categoryName
      ? await categoryForProposalName(userId, categoryName, executor)
      : null;
    const threshold = suggestedCategory
      ? evidence?.behavior === "mixed"
        ? initialAgentThreshold
        : await merchantConfidenceThreshold(
            userId,
            item.merchantId ?? null,
            suggestedCategory.id,
            executor,
          )
      : initialAgentThreshold;
    const confidence =
      automatic.confidence === null ? (evidence?.confidence ?? 0) : automatic.confidence / 10_000;
    return {
      confidence,
      meetsPolicyThreshold:
        suggestedCategory !== null &&
        // Past corrections raise the bar for a guess. A rule the person confirmed is not one.
        (learned !== undefined ||
          (confidence >= threshold &&
            (automatic.category !== null || evidence?.merchantOnlyEligible === true))),
      policy: "preview",
      rationale: automatic.category
        ? learned
          ? `Matched ${item.merchant} using a confirmed merchant rule.`
          : `Matched ${item.merchant} using a deterministic Finance classification.`
        : evidence
          ? `Matched ${item.merchant} to ${evidence.confirmations} user confirmation${evidence.confirmations === 1 ? "" : "s"}.`
          : "No durable merchant or category evidence is available yet.",
      source:
        source ??
        (await financeTransactionSource(
          userId,
          await ownedTransaction(userId, item.id, executor),
          executor,
        )),
      // Evidence remains visible for a review/deferred explanation even when
      // it is not durable enough to automate. `meetsPolicyThreshold` is the
      // gate that requires merchantOnlyEligible for an agent application.
      suggestionBasis: learned ? "merchant_rule" : evidence ? "transaction_evidence" : null,
      suggestedCategory,
      threshold,
      transaction: item,
    };
  }
  async function reconcileBudgetTransfers(
    userId: string,
    scope: MaintenanceScope = { type: "all_outstanding" },
    context?: MutationContext,
    onProgress?: FinanceSyncProgress,
    exactOnly = false,
  ) {
    await onProgress?.();
    await assertMaintenanceScopeOwned(userId, scope);
    return db.transaction(async (tx) => {
      await lockReimbursementTopology(tx, userId);
      await assertMaintenanceClaim(tx, context);
      // Account locks serialize reconciliation runs for one user. Transaction
      // locks then ensure decisions are evaluated from current rows and cannot
      // be overwritten between matching and persistence.
      const lockedAccounts = await tx
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.id)
        .for("update");
      await ensureCategories(userId, tx);
      const accountById = new Map(lockedAccounts.map((account) => [account.id, account]));
      const sourceFor = (item: typeof financeTransactions.$inferSelect) => {
        const sourceAccount = accountById.get(item.accountId);
        if (!sourceAccount) throw new AppError("not_found", "The financial account was not found.");
        return financeTransactionSourceValue(sourceAccount, item);
      };
      const hasExplicitDecision = (item: typeof financeTransactions.$inferSelect) =>
        item.categoryDecidedAt !== null &&
        (item.categorySource === "user" || item.categorySource === "agent");
      const targetReviewTransactionId =
        scope.type === "target" && scope.entityType === "finance_review_case"
          ? ((
              await tx
                .select({ transactionId: financeReviewCases.transactionId })
                .from(financeReviewCases)
                .where(
                  and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)),
                )
                .limit(1)
            )[0]?.transactionId ?? null)
          : null;
      const timezone = await planningTimezone(userId, tx);
      const inScope = (item: typeof financeTransactions.$inferSelect) => {
        if (scope.type === "window" && timezone) {
          const day = financeSpendingLocalDate(item.transactionDate, timezone);
          return day >= scope.start && day <= scope.end;
        }
        if (scope.type !== "target") return true;
        if (scope.entityType === "finance_transaction") return item.id === scope.id;
        if (scope.entityType === "finance_account") return item.accountId === scope.id;
        if (scope.entityType === "finance_review_case") {
          return item.id === targetReviewTransactionId;
        }
        return false;
      };
      const movementDirection = (item: typeof financeTransactions.$inferSelect) =>
        item.direction === "transfer" ? item.providerDirection : item.direction;
      const isMovementCandidate = (item: typeof financeTransactions.$inferSelect) =>
        !item.transferGroupId &&
        item.reconciliationStatus !== "matched" &&
        item.reconciliationStatus !== "confirmed" &&
        // A confirmed merchant rule already said this is a purchase, whatever the bank calls it.
        !(item.categorySource === "rule" && item.category !== transferCategory) &&
        (item.direction === "transfer" ||
          isProviderTransfer(item.providerCategory) ||
          isProviderTransfer(item.providerCategoryDetailed) ||
          isCardPayment(item.merchant) ||
          isSoFiVaultTransfer(item.merchant));
      // Provider syncs take the same account locks, so merchant/direction fields
      // are stable while this reconciliation runs. Discover possible rule or
      // pairing rows without locking the full ledger, then lock only that
      // semantic subset before making decisions.
      const candidateRows = await tx
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.userId, userId))
        .orderBy(financeTransactions.id);
      const candidateIds = candidateRows
        .filter(inScope)
        .filter((item) => !hasExplicitDecision(item))
        .filter((item) => isMovementCandidate(item))
        .map((item) => item.id);
      const transactions: Array<typeof financeTransactions.$inferSelect> = [];
      for (let offset = 0; offset < candidateIds.length; offset += 1_000) {
        const locked = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              inArray(financeTransactions.id, candidateIds.slice(offset, offset + 1_000)),
            ),
          )
          .orderBy(financeTransactions.id)
          .for("update");
        transactions.push(...locked);
      }
      const movementCandidates = transactions.filter(
        (item) => !item.pending && !hasExplicitDecision(item) && isMovementCandidate(item),
      );
      const reserved = await reservedLedgerTransactions(
        tx,
        userId,
        movementCandidates.map((row) => row.id),
      );
      const allCandidates = [
        ...movementCandidates,
        ...candidateRows.filter(
          (item) =>
            !inScope(item) &&
            !item.pending &&
            !hasExplicitDecision(item) &&
            isMovementCandidate(item),
        ),
      ];
      const compatibleCounterparts = (item: typeof financeTransactions.$inferSelect) =>
        allCandidates.filter(
          (candidate) =>
            candidate.id !== item.id &&
            candidate.accountId !== item.accountId &&
            movementDirection(candidate) !== null &&
            movementDirection(item) !== null &&
            movementDirection(candidate) !== movementDirection(item) &&
            candidate.amount === item.amount &&
            item.currencyCode !== null &&
            candidate.currencyCode === item.currencyCode &&
            Math.abs(
              Date.parse(financeSpendingLocalDate(candidate.transactionDate, timezone)) -
                Date.parse(financeSpendingLocalDate(item.transactionDate, timezone)),
            ) <=
              3 * 24 * 60 * 60 * 1000,
        );
      // Matching evidence can prompt review. Only an approved, revision-bound
      // decision may exclude a pair from spending or resolve either review.
      // Examine the whole candidate set for ambiguity, then scope writes only.
      for (const item of movementCandidates) {
        if (!inScope(item) || reserved.has(item.id)) continue;
        if (exactOnly) {
          const matches = compatibleCounterparts(item);
          const counterpart = matches[0];
          if (
            matches.length !== 1 ||
            !counterpart ||
            reserved.has(counterpart.id) ||
            !inScope(counterpart) ||
            compatibleCounterparts(counterpart).length !== 1
          )
            continue;
        }
        const source = sourceFor(item);
        if (!item.needsReview || item.reconciliationStatus !== "candidate") {
          const [updated] = await tx
            .update(financeTransactions)
            .set({ needsReview: true, reconciliationStatus: "candidate", updatedAt: now() })
            .where(and(eq(financeTransactions.id, item.id), eq(financeTransactions.userId, userId)))
            .returning();
          if (updated && context?.maintenance) {
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.transfer_candidate_queued",
                after: {
                  ...transactionAuditSnapshot(transaction(updated)),
                  ...maintenanceAuditAttribution(context, source),
                },
                before: transactionAuditSnapshot(transaction(item)),
                entityId: item.id,
                entityType: "finance_transaction",
                ...context,
              }),
            );
          }
        }
        await putInReview(
          item.id,
          userId,
          "possible_transfer",
          null,
          "Provider marked this movement as a transfer, but no internal counterpart is confirmed.",
          tx,
          context,
          source,
          "preserve_open_context_rationale",
        );
      }
      return { paired: 0, transfers: 0 };
    });
  }
  /**
   * Links each card payment to the one receipt that matches it, and each payment the bank sent back
   * to the credit that returned it. Then takes linked rows out of review.
   */
  async function settleLinkedPayments(userId: string, context: MutationContext) {
    return db.transaction(async (tx) => {
      await lockReimbursementTopology(tx, userId);
      await assertMaintenanceClaim(tx, context);
      const accounts = await tx
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.id)
        .for("update");
      const accountById = new Map(accounts.map((account) => [account.id, account]));
      const timezone = await planningTimezone(userId, tx);
      const rows = await tx
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.pending, false)))
        .orderBy(financeTransactions.id);
      const rowById = new Map(rows.map((row) => [row.id, row]));
      const planned = rows
        .filter((row) => accountById.get(row.accountId)?.includeInPlanning)
        .map((row) => ({
          ...row,
          currencyCode: row.currencyCode ?? accountById.get(row.accountId)?.currencyCode ?? null,
          transactionDate: financeSpendingLocalDate(row.transactionDate, timezone),
        }));
      const cards = settleCardPayments(
        planned,
        new Set(accounts.filter(observesCardPurchases).map((account) => account.id)),
      ).pairs.map((pair) => ({
        ids: [pair.payment, pair.receipt],
        proof: "exact_card_payment" as const,
        rationale: "The card received this exact payment.",
        relationship: "transfer" as const,
      }));
      const cardIds = new Set(cards.flatMap((pair) => pair.ids));
      const pairs = [
        ...cards,
        ...returnedPaymentPairs(planned.filter((row) => !cardIds.has(row.id))).map((pair) => ({
          ids: [pair.payment, pair.returned],
          proof: "returned_payment" as const,
          rationale: "The bank returned this exact payment to the same account.",
          relationship: "reversal" as const,
        })),
      ];
      // Entries already linked, split, reimbursable or given another category keep that choice.
      const ids = pairs.flatMap((pair) => pair.ids);
      const reserved = await reservedLedgerTransactions(tx, userId, ids);
      const allocations = ids.length
        ? await tx
            .select({
              id: financeTransactionAllocations.transactionId,
              treatment: financeTransactionAllocations.treatment,
            })
            .from(financeTransactionAllocations)
            .where(
              and(
                eq(financeTransactionAllocations.userId, userId),
                inArray(financeTransactionAllocations.transactionId, ids),
                eq(financeTransactionAllocations.state, "active"),
              ),
            )
        : [];
      const broken = new Set(
        allocations
          .filter(
            (part, index) =>
              part.treatment === "reimbursable" ||
              allocations.findIndex((other) => other.id === part.id) !== index,
          )
          .map((part) => part.id),
      );
      const linkContext: FinanceMutationContext = {
        actorId: context.principal.actorId,
        actorType: context.principal.actorType,
        bypassEnabled: false,
        canMutate: true,
        canSelfApprove: false,
        requestId: context.requestId,
        userId,
      };
      let paired = 0;
      for (const pair of pairs) {
        const legs = pair.ids.map((id) => rowById.get(id));
        if (
          legs.some(
            (row) =>
              !row ||
              reserved.has(row.id) ||
              broken.has(row.id) ||
              row.transferGroupId ||
              row.reconciliationStatus === "matched" ||
              row.reconciliationStatus === "confirmed" ||
              (row.categoryDecidedAt &&
                row.categorySource === "user" &&
                row.category !== transferCategory),
          )
        )
          continue;
        await linkLedgerTransactions(
          tx,
          linkContext,
          {
            rationale: pair.rationale,
            relationship: pair.relationship,
            transactionIds: pair.ids,
          },
          now(),
          { source: pair.proof },
        );
        paired += 1;
        for (const row of legs as Array<typeof financeTransactions.$inferSelect>) {
          const account = accountById.get(row.accountId) as typeof financeAccounts.$inferSelect;
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.transfer_reconciled",
              after: {
                reconciliationStatus: "matched",
                transactionIds: pair.ids,
                ...maintenanceAuditAttribution(
                  context,
                  financeTransactionSourceValue(account, row),
                ),
              },
              before: transactionAuditSnapshot(transaction(row)),
              entityId: row.id,
              entityType: "finance_transaction",
              ...context,
            }),
          );
        }
      }
      const linkedNow = new Set(ids);
      await settleLinkedTransferReviews(
        tx,
        userId,
        rows
          .filter((row) => row.reconciliationStatus === "matched" || linkedNow.has(row.id))
          .map((row) => row.id),
        now(),
      );
      return paired;
    });
  }
  /** Counts older payments held as transfers as money out or in. What each was for stays a question. */
  async function countPersonPayments(userId: string, context: MutationContext) {
    await db.transaction(async (tx) => {
      await lockReimbursementTopology(tx, userId);
      await assertMaintenanceClaim(tx, context);
      const accounts = await tx
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.id)
        .for("update");
      const accountById = new Map(accounts.map((account) => [account.id, account]));
      const rows = await tx
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.pending, false)))
        .orderBy(financeTransactions.id);
      const found = misfiledPersonPayments(rows, accounts, now().toISOString());
      const reserved = await reservedLedgerTransactions(
        tx,
        userId,
        found.map((row) => row.id),
      );
      for (const row of found) {
        if (reserved.has(row.id)) continue;
        const [updated] = await tx
          .update(financeTransactions)
          .set({
            direction: row.providerDirection as "expense" | "income",
            updatedAt: now(),
          })
          .where(
            and(
              eq(financeTransactions.id, row.id),
              eq(financeTransactions.userId, userId),
              eq(financeTransactions.direction, "transfer"),
              eq(financeTransactions.reconciliationStatus, "candidate"),
              isNull(financeTransactions.categoryDecidedAt),
            ),
          )
          .returning();
        // The person sorted it since it was read.
        if (!updated) continue;
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.transfer_heuristic_repaired",
            after: {
              ...transactionAuditSnapshot(transaction(updated)),
              ...maintenanceAuditAttribution(
                context,
                financeTransactionSourceValue(
                  accountById.get(row.accountId) as typeof financeAccounts.$inferSelect,
                  updated,
                ),
              ),
            },
            before: transactionAuditSnapshot(transaction(row)),
            entityId: row.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
      }
    });
  }
  /**
   * Confirmed merchant rules already settle new transactions as they arrive. This settles the ones
   * that were waiting before the rule existed, or that the bank had labelled a transfer.
   */
  async function applyConfirmedRules(
    userId: string,
    context: MutationContext,
    onProgress?: FinanceSyncProgress,
  ) {
    const rules = new Set(
      (
        await db
          .select({ merchant: financeCategoryRules.merchantNormalized })
          .from(financeCategoryRules)
          .where(eq(financeCategoryRules.userId, userId))
      ).map((rule) => rule.merchant),
    );
    if (!rules.size) return;
    const rows = await db
      .select()
      .from(financeTransactions)
      .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.pending, false)))
      .orderBy(financeTransactions.id);
    const waiting = rows.filter(
      (row) =>
        row.needsReview &&
        !row.transferGroupId &&
        (row.reconciliationStatus === "candidate" ||
          row.reconciliationStatus === "not_applicable") &&
        !(
          row.categoryDecidedAt &&
          (row.categorySource === "user" || row.categorySource === "agent")
        ) &&
        rules.has(normalizedMerchant(row.merchant)),
    );
    if (!waiting.length) return;
    const ids = waiting.map((row) => row.id);
    const reserved = await reservedLedgerTransactions(db, userId, ids);
    // A question about anything other than what this is, or one the person has started to answer.
    const separate = new Set(
      (
        await db
          .select({
            evidence: financeReviewCases.evidence,
            id: financeReviewCases.transactionId,
            reason: financeReviewCases.reason,
            resolution: financeReviewCases.resolution,
          })
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.userId, userId),
              inArray(financeReviewCases.transactionId, ids),
              inArray(financeReviewCases.status, ["deferred", "open"]),
            ),
          )
      )
        .filter(
          (review) =>
            !(transferAnswers as readonly string[]).includes(review.reason) ||
            review.resolution?.type === "clarify" ||
            typeof review.evidence.clarification === "string",
        )
        .map((review) => review.id),
    );
    const moved = (row: typeof financeTransactions.$inferSelect) =>
      row.providerDirection ?? row.direction;
    const mayBeTransfer = (row: typeof financeTransactions.$inferSelect) =>
      moved(row) === "transfer" ||
      rows.some(
        (other) =>
          other.accountId !== row.accountId &&
          other.amount === row.amount &&
          moved(other) !== moved(row) &&
          Math.abs(Date.parse(other.transactionDate) - Date.parse(row.transactionDate)) <=
            6 * 86_400_000,
      );
    for (const [index, row] of waiting.entries()) {
      if (index % 25 === 0) await onProgress?.();
      if (reserved.has(row.id) || separate.has(row.id)) continue;
      const candidate = row.reconciliationStatus === "candidate" || row.direction === "transfer";
      if (candidate && mayBeTransfer(row)) continue;
      const proposal = await categorizationProposal(userId, transaction(row));
      if (proposal.suggestionBasis !== "merchant_rule" || !proposal.suggestedCategory) continue;
      if (candidate && proposal.suggestedCategory.name === transferCategory) continue;
      try {
        await applyCategorization(
          {
            categoryId: proposal.suggestedCategory.id,
            confidence: proposal.confidence,
            expectedTransactionUpdatedAt: proposal.transaction.updatedAt,
            learnMerchant: "never",
            rationale: proposal.rationale,
            transactionId: row.id,
          },
          context,
          "rule",
          "confirmed",
          candidate
            ? {
                direction: moved(row) as "expense" | "income",
                reconciliationStatus: "not_applicable",
                unpairedRule: true,
              }
            : {},
        );
      } catch (error) {
        // It changed or was split since it was read. The next run looks at it again.
        if (!(error instanceof AppError)) throw error;
      }
    }
  }
  async function repairHeuristicTransfers(
    userId: string,
    scope: MaintenanceScope,
    cursor: string | undefined,
    context: MutationContext,
    onProgress?: FinanceSyncProgress,
  ) {
    const sliceLimit = 100;
    await onProgress?.();
    await assertMaintenanceScopeOwned(userId, scope);
    const targetReviewTransactionId =
      scope.type === "target" && scope.entityType === "finance_review_case"
        ? (
            await db
              .select({ transactionId: financeReviewCases.transactionId })
              .from(financeReviewCases)
              .where(
                and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)),
              )
              .limit(1)
          )[0]?.transactionId
        : undefined;
    return db.transaction(async (tx) => {
      await lockReimbursementTopology(tx, userId);
      await assertMaintenanceClaim(tx, context);
      const lockedAccounts = await tx
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.id)
        .for("update");
      const accountById = new Map(lockedAccounts.map((account) => [account.id, account]));
      const plaidAccountIds = lockedAccounts
        .filter((account) => account.provider === "plaid")
        .map((account) => account.id);
      if (plaidAccountIds.length === 0) {
        return { complete: true, inspected: 0, nextCursor: null, repaired: 0 };
      }
      const postingDay =
        scope.type === "window" ? financePostingDay(await planningTimezone(userId, tx)) : undefined;
      const scopeCondition =
        scope.type === "window" && postingDay
          ? and(gte(postingDay, scope.start), lte(postingDay, scope.end))
          : scope.type === "target" && scope.entityType === "finance_account"
            ? eq(financeTransactions.accountId, scope.id)
            : scope.type === "target" && scope.entityType === "finance_transaction"
              ? eq(financeTransactions.id, scope.id)
              : scope.type === "target" && scope.entityType === "finance_review_case"
                ? eq(financeTransactions.id, targetReviewTransactionId as string)
                : undefined;
      const rows = await tx
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, userId),
            inArray(financeTransactions.accountId, plaidAccountIds),
            cursor ? gt(financeTransactions.id, cursor) : undefined,
            scopeCondition,
            sql`${financeTransactions.providerDirection} IS NOT NULL`,
            isNull(financeTransactions.transferGroupId),
            or(
              eq(financeTransactions.direction, "transfer"),
              eq(financeTransactions.reconciliationStatus, "confirmed"),
            ),
            or(
              eq(financeTransactions.providerCategory, "TRANSFER_IN"),
              eq(financeTransactions.providerCategory, "TRANSFER_OUT"),
              eq(financeTransactions.providerCategoryDetailed, "TRANSFER_IN"),
              eq(financeTransactions.providerCategoryDetailed, "TRANSFER_OUT"),
              sql`${financeTransactions.merchant} ~* ${String.raw`\y(?:to|from|2x)\y.*\yvault\y`}`,
            ),
            sql`(${financeTransactions.categoryDecidedAt} IS NULL OR ${financeTransactions.categorySource} IS NULL OR ${financeTransactions.categorySource} NOT IN ('user', 'agent'))`,
          ),
        )
        .orderBy(financeTransactions.id)
        .for("update")
        .limit(sliceLimit);
      const reserved = await reservedLedgerTransactions(
        tx,
        userId,
        rows.map((row) => row.id),
      );
      let repaired = 0;
      for (const [index, item] of rows.entries()) {
        if (reserved.has(item.id)) continue;
        if (index > 0 && index % 25 === 0) await assertMaintenanceClaim(tx, context);
        // The fenced query above selects only rows from the locked Plaid
        // account set with a non-null provider direction and the exact legacy
        // heuristic signature. Do not maintain a second eligibility predicate
        // that can drift from the authoritative SQL selection.
        const account = accountById.get(item.accountId) as typeof financeAccounts.$inferSelect;
        const updated = requireDatabaseRecord(
          (
            await tx
              .update(financeTransactions)
              .set({
                direction: item.providerDirection as "expense" | "income",
                needsReview: true,
                reconciliationStatus: "candidate",
                transferGroupId: null,
                updatedAt: now(),
              })
              .where(
                and(eq(financeTransactions.id, item.id), eq(financeTransactions.userId, userId)),
              )
              .returning()
          )[0],
          "The legacy transfer changed before it could be repaired.",
        );
        const source = financeTransactionSourceValue(account, item);
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.transfer_heuristic_repaired",
            after: {
              ...transactionAuditSnapshot(transaction(updated)),
              ...maintenanceAuditAttribution(context, source),
            },
            before: transactionAuditSnapshot(transaction(item)),
            entityId: item.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        if (!item.pending) {
          await putInReview(
            item.id,
            userId,
            "possible_transfer",
            null,
            "A previous provider or merchant heuristic marked this as a transfer without authoritative matching evidence.",
            tx,
            context,
            source,
          );
        }
        repaired += 1;
      }
      const complete = rows.length < sliceLimit;
      return {
        complete,
        inspected: rows.length,
        nextCursor: complete
          ? null
          : (rows[sliceLimit - 1] as typeof financeTransactions.$inferSelect).id,
        repaired,
      };
    });
  }
  function getPlaid() {
    if (!plaid) {
      throw new AppError("invalid_request", "Plaid is not configured for this nohmi instance.");
    }
    return plaid;
  }
  function checkCreationOwner(
    input: CreateFinanceAccountInput | CreateFinanceTransactionInput,
    context: MutationContext,
  ) {
    if (input.expectedOwnerId !== undefined && input.expectedOwnerId !== context.principal.userId)
      throw new AppError("forbidden", "The signed-in account changed. Open Finance again.");
  }
  // Only direct interactive creates use these receipts. Prepared actions already
  // carry their own approval, transaction and terminal receipt.
  async function createOnce<T extends { id: string }>(
    intent: Pick<FinanceCreationIntent, "kind" | "idempotencyKey">,
    payload: CreateFinanceAccountInput | CreateFinanceTransactionInput,
    context: MutationContext,
    write: (tx: SourceAdmissionTransaction) => Promise<T>,
    reload: (id: string) => Promise<T>,
  ): Promise<T> {
    const authorization = await loadFinanceAuthorization({ db, ...context });
    if (
      authorization.actorType !== "user" ||
      authorization.actorId !== authorization.userId ||
      payload.expectedOwnerId !== authorization.userId
    )
      throw new AppError("forbidden", "Only the account owner can use this creation key.");
    // Store only an identifier. Subsequent reads must not resurrect old balances,
    // removed accounts or deleted transactions from a cached response.
    let created: T | undefined;
    const receipt = await executeFinanceIdempotently(
      db,
      authorization,
      {
        idempotencyKey: intent.idempotencyKey,
        operation: `finance.${intent.kind}.create`,
        conflictOnPayloadChange: true,
        requireUserAdmission: true,
        ...(intent.kind === "transaction" ? { lockLedgerTopology: true as const } : {}),
        payload,
      },
      async (tx) => {
        created = await write(tx);
        return { id: created.id };
      },
    );
    return created ?? reload(receipt.id);
  }

  async function ownedAccount(userId: string, id: string, executor: FinanceReadExecutor = db) {
    const [row] = await executor
      .select()
      .from(financeAccounts)
      .where(and(eq(financeAccounts.id, id), eq(financeAccounts.userId, userId)))
      .limit(1);
    if (!row) throw new AppError("not_found", "The financial account was not found.");
    return row;
  }
  async function ownedTransaction(userId: string, id: string, executor: FinanceReadExecutor = db) {
    const [row] = await executor
      .select()
      .from(financeTransactions)
      .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
      .limit(1);
    if (!row) throw new AppError("not_found", "The transaction was not found.");
    return row;
  }
  async function assertMaintenanceScopeOwned(userId: string, scope: MaintenanceScope) {
    if (scope.type !== "target") return;
    if (scope.entityType === "finance_account") {
      await ownedAccount(userId, scope.id);
      return;
    }
    if (scope.entityType === "finance_transaction") {
      await ownedTransaction(userId, scope.id);
      return;
    }
    if (scope.entityType === "finance_review_case") {
      const [review] = await db
        .select({ id: financeReviewCases.id })
        .from(financeReviewCases)
        .where(and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)))
        .limit(1);
      if (!review) throw new AppError("not_found", "The finance review case was not found.");
      return;
    }
    throw new AppError("invalid_request", "The Finance target type is not supported.");
  }
  async function maintenanceScopeAccountId(
    userId: string,
    scope: MaintenanceScope,
  ): Promise<string | undefined> {
    if (scope.type !== "target") return undefined;
    if (scope.entityType === "finance_account") return (await ownedAccount(userId, scope.id)).id;
    if (scope.entityType === "finance_transaction") {
      return (await ownedTransaction(userId, scope.id)).accountId;
    }
    if (scope.entityType === "finance_review_case") {
      const [row] = await db
        .select({ accountId: financeTransactions.accountId })
        .from(financeReviewCases)
        .innerJoin(
          financeTransactions,
          eq(financeTransactions.id, financeReviewCases.transactionId),
        )
        .where(and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)))
        .limit(1);
      if (!row) throw new AppError("not_found", "The finance review case was not found.");
      return row.accountId;
    }
    throw new AppError("invalid_request", "The Finance target type is not supported.");
  }
  async function financeTransactionSource(
    userId: string,
    item: typeof financeTransactions.$inferSelect,
    executor: Pick<Database, "select"> = db,
  ): Promise<MaterialSourceReference> {
    const [account] = await executor
      .select()
      .from(financeAccounts)
      .where(and(eq(financeAccounts.id, item.accountId), eq(financeAccounts.userId, userId)))
      .limit(1);
    if (!account) throw new AppError("not_found", "The financial account was not found.");
    return financeTransactionSourceValue(account, item);
  }
  function financeTransactionSourceValue(
    account: typeof financeAccounts.$inferSelect,
    item: typeof financeTransactions.$inferSelect,
  ): MaterialSourceReference {
    const provider = account.provider === "manual" ? ("local" as const) : account.provider;
    return {
      accountId: account.id,
      provider,
      remoteId: provider === "local" ? item.id : item.providerTransactionId,
      revision: item.updatedAt.toISOString(),
      sourceType: "finance_transaction",
    };
  }
  function financeIncomeStreamSourceValue(
    stream: typeof financeIncomeStreams.$inferSelect,
  ): MaterialSourceReference {
    return {
      accountId: stream.accountId,
      provider: "local",
      remoteId: stream.id,
      revision: stream.updatedAt.toISOString(),
      sourceType: "finance_income_stream",
    };
  }
  function financeAccountSourceValue(
    financeAccount: typeof financeAccounts.$inferSelect,
  ): MaterialSourceReference {
    const provider = financeAccount.provider === "manual" ? "local" : financeAccount.provider;
    return {
      accountId: financeAccount.id,
      provider,
      remoteId: provider === "local" ? financeAccount.id : financeAccount.providerAccountId,
      revision: financeAccount.updatedAt.toISOString(),
      sourceType: "finance_account",
    };
  }
  function financeRecurringObligationSourceValue(
    obligation: typeof financeRecurringObligations.$inferSelect,
  ): MaterialSourceReference {
    return {
      accountId: obligation.accountId,
      provider: "local",
      remoteId: obligation.id,
      revision: obligation.updatedAt.toISOString(),
      sourceType: "finance_recurring_obligation",
    };
  }
  /** The open review queue with its total, so a capped page never hides held reviews. */
  async function listReviewQueuePage(
    userId: string,
    { id, limit = 50, offset = 0 }: { id?: string | undefined; limit?: number; offset?: number },
  ): Promise<{ nextOffset: number | null; reviews: FinanceReviewCase[]; total: number }> {
    const categories = new Map((await existingCategories(userId)).map((item) => [item.id, item]));
    const where = and(
      eq(financeReviewCases.userId, userId),
      id ? eq(financeReviewCases.id, id) : undefined,
      inArray(financeReviewCases.status, ["deferred", "open"]),
    );
    // One snapshot, so the page and its total always agree.
    const { reviews, total } = await db.transaction(
      async (tx) => {
        const reviews = await tx
          .select()
          .from(financeReviewCases)
          .where(where)
          .orderBy(desc(financeReviewCases.updatedAt), desc(financeReviewCases.id))
          .limit(limit)
          .offset(offset);
        const [count] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(financeReviewCases)
          .where(where);
        return { reviews, total: count?.total ?? 0 };
      },
      { accessMode: "read only", isolationLevel: "repeatable read" },
    );
    return {
      nextOffset: offset + reviews.length < total ? offset + reviews.length : null,
      reviews: await Promise.all(
        reviews.map(async (review) => {
          const current = await ownedTransaction(userId, review.transactionId);
          const suggestedCategory = review.suggestedCategoryId
            ? categories.get(review.suggestedCategoryId)
            : undefined;
          return {
            createdAt: review.createdAt.toISOString(),
            revision: review.contextualRevision.toString(),
            transactionRevision: current.contextualRevision.toString(),
            id: review.id,
            rationale: review.rationale,
            reason: review.reason,
            status: review.status,
            suggestedCategory: suggestedCategory ? categoryValue(suggestedCategory) : null,
            transaction: await enrichTransaction(current),
          };
        }),
      ),
      total,
    };
  }

  async function enrichTransaction(
    row: typeof financeTransactions.$inferSelect,
    executor: FinanceReadExecutor = db,
  ) {
    const [value] = await enrichTransactions([row], executor);
    return requireDatabaseRecord(value, "The financial transaction was not found.");
  }

  async function enrichTransactions(
    rows: Array<typeof financeTransactions.$inferSelect>,
    executor: FinanceReadExecutor = db,
  ): Promise<FinanceTransaction[]> {
    const timestamped = rows.find((item) => item.transactionDate.includes("T"));
    const timezone = timestamped ? await planningTimezone(timestamped.userId, executor) : null;
    const merchantIds = [
      ...new Set(rows.map((item) => item.merchantId).filter(Boolean)),
    ] as string[];
    const merchants: Array<typeof financeMerchants.$inferSelect> = [];
    for (let offset = 0; offset < merchantIds.length; offset += 1_000) {
      merchants.push(
        ...(await executor
          .select()
          .from(financeMerchants)
          .where(inArray(financeMerchants.id, merchantIds.slice(offset, offset + 1_000)))),
      );
    }
    const merchantNames = new Map(merchants.map((item) => [item.id, item.displayName]));
    const transactionIds = rows.map((item) => item.id);
    const allocations = transactionIds.length
      ? await executor
          .select()
          .from(financeTransactionAllocations)
          .where(inArray(financeTransactionAllocations.transactionId, transactionIds))
          .orderBy(
            financeTransactionAllocations.transactionId,
            financeTransactionAllocations.allocationOrder,
          )
      : [];
    const allocationsByTransaction = new Map<string, FinanceTransactionAllocation[]>();
    for (const allocation of allocations) {
      const items = allocationsByTransaction.get(allocation.transactionId) ?? [];
      items.push(transactionAllocation(allocation));
      allocationsByTransaction.set(allocation.transactionId, items);
    }
    return rows.map((item) => {
      const normalizedDisplayName = normalizedMerchant(item.merchant).replaceAll("-", " ");
      return transaction(
        timezone
          ? { ...item, transactionDate: financeSpendingLocalDate(item.transactionDate, timezone) }
          : item,
        (item.merchantId ? merchantNames.get(item.merchantId) : null) ??
          titleCaseMerchant(normalizedDisplayName || item.merchant),
        allocationsByTransaction.get(item.id) ?? [],
      );
    });
  }

  async function listTransactionsPage(
    userId: string,
    query: TransactionListQuery,
    executor: SourceAdmissionTransaction,
  ) {
    const conditions = [eq(financeTransactions.userId, userId)];
    let shares: Map<string, number> | undefined;
    if (query.budgetId) {
      const [selected] = await executor
        .select()
        .from(financeBudgets)
        .where(and(eq(financeBudgets.id, query.budgetId), eq(financeBudgets.userId, userId)))
        .limit(1);
      if (!selected) throw new AppError("not_found", "Budget not found.");
      const projection = (
        await categoryBudgetStatus(db, executor, userId, now(), selected.month, { drillDown: true })
      ).find((item) => item.budget.id === selected.id);
      shares = projection?.contributions;
      const ids = [...(shares?.keys() ?? [])];
      conditions.push(ids.length ? inArray(financeTransactions.id, ids) : sql`false`);
    }
    const sortBy = query.sortBy ?? "date";
    const sortDirection = query.sortDirection ?? "desc";
    for (const condition of transactionFilterConditions(query)) conditions.push(condition);
    const displayName = sql<string>`coalesce((select ${financeMerchants.displayName} from ${financeMerchants} where ${financeMerchants.id}=${financeTransactions.merchantId} and ${financeMerchants.userId}=${financeTransactions.userId}), ${financeTransactions.merchant})`;
    if (query.search) {
      const literal = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
      const match = or(
        ilike(financeTransactions.merchant, literal),
        ilike(displayName, literal),
        ilike(financeTransactions.notes, literal),
      );
      if (match) conditions.push(match);
    }
    if (query.from) conditions.push(gte(ownerPostingDay(userId), query.from));
    if (query.to) conditions.push(lte(ownerPostingDay(userId), query.to));
    if (query.pending !== undefined)
      conditions.push(eq(financeTransactions.pending, query.pending));
    if (query.review === "needs_review") conditions.push(eq(financeTransactions.needsReview, true));
    if (query.review === "resolved") conditions.push(eq(financeTransactions.needsReview, false));
    const sortColumn =
      sortBy === "amount"
        ? sql`${financeTransactions.amount}`
        : sortBy === "merchant"
          ? displayName
          : ownerPostingDay(userId);
    if (query.cursor) {
      const cursor = decodeTransactionCursor(query.cursor);
      if (cursor.sortBy !== sortBy || cursor.direction !== sortDirection) {
        throw new AppError("invalid_request", "The transaction cursor does not match this sort.");
      }
      const isAscending = sortDirection === "asc";
      const paginationCondition = or(
        isAscending ? gt(sortColumn, cursor.value) : lt(sortColumn, cursor.value),
        and(
          eq(sortColumn, cursor.value),
          isAscending
            ? gt(financeTransactions.id, cursor.id)
            : lt(financeTransactions.id, cursor.id),
        ),
      );
      if (paginationCondition) conditions.push(paginationCondition);
    }
    const rows = await executor
      .select({
        row: ownerTransactionColumns(userId),
        displayName,
        manualEntry: manualEntryReceipt,
      })
      .from(financeTransactions)
      .where(and(...conditions))
      .orderBy(
        sortDirection === "asc" ? asc(sortColumn) : desc(sortColumn),
        sortDirection === "asc" ? asc(financeTransactions.id) : desc(financeTransactions.id),
      )
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const items = await enrichTransactions(
      page.map((entry) => entry.row),
      executor,
    );
    items.forEach((item, index) => {
      item.manualEntry = page[index]?.manualEntry === true;
      const share = shares?.get(item.id);
      if (share !== undefined) item.matchingCategoryAmount = Math.abs(share) / 100;
    });
    if (query.categoryId && !query.budgetId)
      for (const item of items) {
        item.matchingCategoryAmount = item.allocations?.length
          ? item.allocations.reduce(
              (sum, allocation) =>
                sum +
                (allocation.state === "active" && allocation.categoryId === query.categoryId
                  ? toCents(allocation.amount)
                  : 0),
              0,
            ) / 100
          : item.amount;
      }
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? encodeTransactionCursor(
              { ...last.row, merchant: last.displayName },
              sortBy,
              sortDirection,
            )
          : null,
    };
  }

  async function persistTransactionEnrichment(row: typeof financeTransactions.$inferSelect) {
    const merchant = row.merchantId
      ? (
          await db
            .select()
            .from(financeMerchants)
            .where(eq(financeMerchants.id, row.merchantId))
            .limit(1)
        )[0]
      : await merchantFor(row.userId, row.merchant, "provider");
    const category =
      row.categoryId === null && row.category
        ? await categoryForName(row.userId, row.category)
        : null;
    const next =
      row.merchantId === merchant?.id && (row.categoryId !== null || !category)
        ? row
        : requireDatabaseRecord(
            (
              await db
                .update(financeTransactions)
                .set({
                  categoryId: row.categoryId ?? category?.id ?? null,
                  merchantId: merchant?.id ?? null,
                  updatedAt: now(),
                })
                .where(eq(financeTransactions.id, row.id))
                .returning()
            )[0],
            "The transaction could not be enriched.",
          );
    return next;
  }

  const categoryPromptReasons = ["low_confidence", "unknown_merchant", "one_time"] as const;
  const categoryPromptCodes = [
    "category_ambiguity",
    "merchant_identity",
    "missing_provenance",
  ] as const;
  const isCategoryPrompt = (reason: string) =>
    categoryPromptReasons.some((value) => value === reason);
  const canRefreshCategory = (review: typeof financeReviewCases.$inferSelect) =>
    isCategoryPrompt(review.reason) &&
    review.economicEventId === null &&
    categoryPromptCodes.some((code) => code === review.reasonCode) &&
    review.status === "open" &&
    review.humanAction.state === "absent";
  async function putInReview(
    transactionId: string,
    userId: string,
    reason:
      | "ambiguous_merchant"
      | "low_confidence"
      | "one_time"
      | "possible_duplicate"
      | "possible_reimbursement"
      | "possible_transfer"
      | "unknown_merchant",
    suggestedCategoryId: string | null,
    rationale: string | null,
    executor: FinanceReviewExecutor = db,
    context?: MutationContext,
    source?: MaterialSourceReference,
    reviewPolicy?: "preserve_open_context_rationale",
  ) {
    const existingQuery = executor
      .select()
      .from(financeReviewCases)
      .where(
        and(
          eq(financeReviewCases.transactionId, transactionId),
          eq(financeReviewCases.userId, userId),
          inArray(financeReviewCases.status, ["deferred", "open"]),
          // Match the question as well as its parent. A transaction can
          // need a provider correction, a receipt and a category at once.
          isCategoryPrompt(reason)
            ? and(
                inArray(financeReviewCases.reason, categoryPromptReasons),
                inArray(financeReviewCases.reasonCode, categoryPromptCodes),
                isNull(financeReviewCases.economicEventId),
              )
            : eq(financeReviewCases.reason, reason),
        ),
      )
      .orderBy(desc(financeReviewCases.updatedAt))
      .limit(1);
    const [existing] = await existingQuery.for("update");
    if (existing) {
      if (existing.status === "deferred" || existing.humanAction.state !== "absent")
        return existing;
      if (
        existing.reason === reason &&
        existing.suggestedCategoryId === suggestedCategoryId &&
        existing.rationale === rationale
      ) {
        return existing;
      }
      if (
        reviewPolicy === "preserve_open_context_rationale" &&
        existing.reason === reason &&
        existing.suggestedCategoryId === suggestedCategoryId
      ) {
        // The background caller already holds owner/account/transaction locks in canonical order.
        // Hold review and exact native ownership through commit, including the absent-question case.
        const [openContext] = await executor
          .select({ id: financeContextualQuestions.id })
          .from(financeContextualQuestions)
          .innerJoin(
            financeTransactions,
            and(
              eq(financeTransactions.id, transactionId),
              eq(financeTransactions.userId, userId),
              eq(financeContextualQuestions.accountId, financeTransactions.accountId),
            ),
          )
          .where(
            and(
              eq(financeContextualQuestions.userId, userId),
              eq(financeContextualQuestions.transactionId, transactionId),
              eq(financeContextualQuestions.reviewCaseId, existing.id),
              eq(financeContextualQuestions.subtype, contextualSubtype),
              eq(financeContextualQuestions.state, "open"),
            ),
          )
          .limit(1)
          .for("share");
        if (openContext) return existing;
      }
      const [updated] = await executor
        .update(financeReviewCases)
        .set({ rationale, reason, suggestedCategoryId, updatedAt: now() })
        .where(eq(financeReviewCases.id, existing.id))
        .returning();
      const saved = requireDatabaseRecord(updated, "The finance review case could not be saved.");
      if (context?.maintenance && source) {
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.review_queued",
            after: {
              ...reviewAuditSnapshot(saved),
              ...maintenanceAuditAttribution(context, source),
            },
            before: reviewAuditSnapshot(existing),
            entityId: saved.id,
            entityType: "finance_review_case",
            ...context,
          }),
        );
      }
      return saved;
    }
    const [review] = await executor
      .insert(financeReviewCases)
      .values({
        rationale,
        reason,
        status: "open",
        suggestedCategoryId,
        transactionId,
        userId,
      })
      .returning();
    const saved = requireDatabaseRecord(review, "The finance review case could not be saved.");
    if (context?.maintenance && source) {
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.review_queued",
          after: {
            ...reviewAuditSnapshot(saved),
            ...maintenanceAuditAttribution(context, source),
          },
          before: null,
          entityId: saved.id,
          entityType: "finance_review_case",
          ...context,
        }),
      );
    }
    return saved;
  }

  async function putReimbursementQuestion(
    transactionId: string,
    userId: string,
    kind: "credit_match" | "expense_reimbursement",
    source: MaterialSourceReference,
    why: string,
    candidate: Record<string, unknown>,
    context?: MutationContext,
  ) {
    const fingerprint = createHash("sha256")
      .update(JSON.stringify({ candidate, kind, transactionId }))
      .digest("hex");
    const expectedAnswer = [
      {
        example:
          kind === "expense_reimbursement"
            ? '{"kind":"reimbursable","amount":220,"payer":"Alex","dueDate":null,"rationale":"Alex owes their share."}'
            : '{"kind":"match","matches":[{"reimbursementId":"…","amount":220}]}',
        name: "answer",
        required: true,
        type: "object" as const,
      },
    ];
    const question = {
      actionKind: "reimbursement" as const,
      choices: [],
      expectedAnswer,
      id: "pending",
      prompt:
        kind === "expense_reimbursement"
          ? "Is this expense personal or reimbursable?"
          : "Does this incoming credit reimburse one or more recorded expenses?",
      sourceRefs: [source],
      why,
    };
    await db
      .insert(financeAgentActionReviews)
      .values({
        actionKind: "question",
        expectedRevision: fingerprint,
        fingerprint,
        maintenanceRunId: context?.maintenance?.runId ?? null,
        privatePayload: {
          candidate,
          maintenanceAnswerAuthority: "same_user_finances_write",
          original: { actionKind: "reimbursement", input: { operation: "answer_question" } },
          question,
        },
        requestingAgentId: context?.principal.actorId ?? "finance-maintenance",
        safeChanges: [
          {
            entityId: transactionId,
            entityType: "finance_transaction",
            summary: "Answer reimbursement evidence without changing a categorization review.",
          },
        ],
        semanticTargetKeys: [`transaction:${transactionId}`, `reimbursement-question:${kind}`],
        sourceRefs: [source],
        userId,
      })
      .onConflictDoNothing();
  }

  type LearnedRule = Pick<
    typeof financeCategoryRules.$inferInsert,
    "category" | "merchantNormalized" | "userId"
  >;
  type RuleBatch = {
    snapshot: Awaited<ReturnType<typeof loadRulePreviews>>;
    pending: LearnedRule[];
  };
  async function learnCategoryRule(tx: FinanceWriteExecutor, rule: LearnedRule) {
    await tx
      .insert(financeCategoryRules)
      .values(rule)
      .onConflictDoUpdate({
        set: { category: rule.category, updatedAt: nextRuleVersion, rationale: null, evidence: {} },
        target: [financeCategoryRules.userId, financeCategoryRules.merchantNormalized],
      });
  }
  async function applyCategorization(
    decision: ApplyFinanceCategorizationsInput["decisions"][number],
    context: MutationContext,
    source: DecisionSource,
    userOutcome: "confirmed" | "corrected" = "confirmed",
    options: {
      auditAction?: "finance.transaction_categorized" | "finance.transfer_confirmed";
      direction?: "expense" | "income" | "transfer";
      reconciliationStatus?: "confirmed" | "not_applicable";
      requiredReviewId?: string;
      reviewedExecution?: boolean;
      ruleBatch?: RuleBatch;
      /** A confirmed rule names a purchase the bank labelled a transfer, and nothing pairs with it. */
      unpairedRule?: boolean;
    } = {},
    executor?: FinanceActionWriteExecutor,
  ) {
    const batchScope = context.financeReviewBatchScope;
    if (
      batchScope &&
      (!executor ||
        batchScope.transactionId !== decision.transactionId ||
        batchScope.reviewId !== (options.requiredReviewId ?? null))
    )
      throw new AppError(
        "invalid_request",
        "The internal Finance batch scope does not match the writer.",
      );
    const readExecutor = executor ?? db;
    // Direct ledger editing has its own prepared-action contract. Resolving a
    // categorization review must still match current server-owned evidence.
    const exactTransferReviewExecution =
      options.reviewedExecution === true &&
      batchScope?.transferReview === true &&
      !!options.requiredReviewId;
    const directLedgerExecution = options.reviewedExecution === true && !options.requiredReviewId;
    const explicitExecution = directLedgerExecution || exactTransferReviewExecution;
    if (options.reviewedExecution)
      await requireWorkspaceExecution(readExecutor, context.principal, "finances", now());
    const before = await ownedTransaction(
      context.principal.userId,
      decision.transactionId,
      readExecutor,
    );
    const maintenanceSource = context.maintenance
      ? await financeTransactionSource(context.principal.userId, before, readExecutor)
      : null;
    const category = await categoryForId(
      context.principal.userId,
      decision.categoryId,
      context,
      readExecutor,
    );
    const beforeValue = transaction(before);
    if (beforeValue.updatedAt !== decision.expectedTransactionUpdatedAt) {
      throw new AppError("conflict", "The transaction changed after the proposal was prepared.", {
        currentUpdatedAt: beforeValue.updatedAt,
      });
    }
    let threshold = await merchantConfidenceThreshold(
      context.principal.userId,
      before.merchantId,
      category.id,
      readExecutor,
    );
    let confidence = decision.confidence;
    let agentProposal: FinanceCategorizationProposal | null = null;
    if (!explicitExecution && (source === "agent" || source === "rule")) {
      const proposal = await categorizationProposal(
        context.principal.userId,
        beforeValue,
        undefined,
        readExecutor,
      );
      const requiredBasis = source === "rule" ? "merchant_rule" : "transaction_evidence";
      if (
        proposal.suggestedCategory?.id !== category.id ||
        proposal.confidence !== decision.confidence ||
        proposal.suggestionBasis !== requiredBasis
      ) {
        throw new AppError(
          "conflict",
          "The accepted categorization no longer matches the server proposal.",
        );
      }
      confidence = proposal.confidence;
      threshold = proposal.threshold;
      if (source === "agent") agentProposal = proposal;
    }
    const canApply =
      explicitExecution || source !== "agent" || agentProposal?.meetsPolicyThreshold === true;
    // A batch cannot rewrite an unrelated question into a categorization question.
    // Its durable item receipt carries the policy-required follow-up instead.
    if (!canApply && batchScope)
      return { applied: false, replayed: false, threshold, transaction: beforeValue };
    if (!canApply) {
      const defer = async (tx: FinanceActionWriteExecutor) => {
        await assertMaintenanceClaim(tx, context);
        const [current] = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.id, before.id),
              eq(financeTransactions.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!current || current.updatedAt.toISOString() !== decision.expectedTransactionUpdatedAt) {
          throw new AppError("conflict", "The transaction changed while it was being reviewed.");
        }
        if (options.requiredReviewId) {
          const [requiredReview] = await tx
            .select({ status: financeReviewCases.status })
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.id, options.requiredReviewId),
                eq(financeReviewCases.userId, context.principal.userId),
              ),
            )
            .for("update")
            .limit(1);
          if (!requiredReview || !["deferred", "open"].includes(requiredReview.status)) {
            throw new AppError(
              "conflict",
              "The finance review case changed before the decision was applied.",
            );
          }
        }
        await tx
          .select({ id: financeCategories.id })
          .from(financeCategories)
          .where(eq(financeCategories.userId, context.principal.userId))
          .orderBy(financeCategories.id)
          .for("update");
        if (source === "agent") {
          const currentProposal = await categorizationProposal(
            context.principal.userId,
            transaction(current),
            undefined,
            tx,
          );
          if (
            currentProposal.suggestedCategory?.id !== category.id ||
            currentProposal.confidence !== decision.confidence ||
            currentProposal.meetsPolicyThreshold !== canApply
          ) {
            throw new AppError(
              "conflict",
              "The categorization policy changed after the proposal was prepared.",
            );
          }
          confidence = currentProposal.confidence;
          threshold = currentProposal.threshold;
        }
        const [protectedReview] =
          source === "agent"
            ? await tx
                .select({ id: financeReviewCases.id })
                .from(financeReviewCases)
                .where(
                  and(
                    eq(financeReviewCases.transactionId, before.id),
                    eq(financeReviewCases.userId, context.principal.userId),
                    eq(financeReviewCases.reason, "possible_transfer"),
                    inArray(financeReviewCases.status, ["deferred", "open"]),
                  ),
                )
                .limit(1)
            : [];
        if (
          source === "agent" &&
          (current.reconciliationStatus === "candidate" || protectedReview)
        ) {
          throw new AppError(
            "forbidden",
            "Confirming an ambiguous transfer requires an interactive user session.",
          );
        }
        const [existingReview] = await tx
          .select()
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.transactionId, before.id),
              eq(financeReviewCases.userId, context.principal.userId),
              inArray(financeReviewCases.status, ["deferred", "open"]),
            ),
          )
          .orderBy(desc(financeReviewCases.updatedAt))
          .limit(1);
        const [existingDecision] = await tx
          .select({ id: financeClassificationDecisions.id })
          .from(financeClassificationDecisions)
          .where(
            and(
              isNull(financeClassificationDecisions.retractedAt),
              eq(financeClassificationDecisions.transactionId, before.id),
              eq(financeClassificationDecisions.userId, context.principal.userId),
              eq(financeClassificationDecisions.categoryId, category.id),
              eq(financeClassificationDecisions.confidence, Math.round(confidence * 10_000)),
              eq(financeClassificationDecisions.outcome, "deferred"),
              eq(financeClassificationDecisions.rationale, decision.rationale),
              eq(financeClassificationDecisions.source, source),
            ),
          )
          .limit(1);
        if (
          existingReview?.status === "open" &&
          existingReview.reason === "low_confidence" &&
          existingReview.suggestedCategoryId === category.id &&
          existingReview.rationale === decision.rationale &&
          existingDecision
        ) {
          return true;
        }
        const review = existingReview
          ? requireDatabaseRecord(
              (
                await tx
                  .update(financeReviewCases)
                  .set({
                    rationale: decision.rationale,
                    reason: "low_confidence",
                    resolvedAt: null,
                    status: "open",
                    suggestedCategoryId: category.id,
                    updatedAt: now(),
                  })
                  .where(eq(financeReviewCases.id, existingReview.id))
                  .returning()
              )[0],
              "The finance review case could not be updated.",
            )
          : requireDatabaseRecord(
              (
                await tx
                  .insert(financeReviewCases)
                  .values({
                    rationale: decision.rationale,
                    reason: "low_confidence",
                    status: "open",
                    suggestedCategoryId: category.id,
                    transactionId: before.id,
                    userId: context.principal.userId,
                  })
                  .returning()
              )[0],
              "The finance review case could not be created.",
            );
        await tx.insert(financeClassificationDecisions).values({
          categoryId: category.id,
          categoryName: category.name,
          confidence: Math.round(confidence * 10_000),
          merchantId: before.merchantId,
          outcome: "deferred",
          rationale: decision.rationale,
          source,
          transactionId: before.id,
          userId: context.principal.userId,
        });
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.categorization_deferred",
            after: {
              categoryId: category.id,
              confidence,
              reviewId: review.id,
              status: "review_required",
              threshold,
            },
            before: {
              categoryId: beforeValue.categoryId ?? null,
              needsReview: beforeValue.needsReview,
              updatedAt: beforeValue.updatedAt,
            },
            entityId: before.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        return false;
      };
      const replayed = executor ? await defer(executor) : await db.transaction(defer);
      return { applied: false, replayed, threshold, transaction: beforeValue };
    }
    const apply = async (tx: FinanceActionWriteExecutor) => {
      await lockReimbursementTopology(tx, context.principal.userId);
      if (options.reviewedExecution)
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
      await assertMaintenanceClaim(tx, context);
      const [current] = await tx
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.id, before.id),
            eq(financeTransactions.userId, context.principal.userId),
          ),
        )
        .for("update")
        .limit(1);
      if (!current || current.updatedAt.toISOString() !== decision.expectedTransactionUpdatedAt) {
        throw new AppError("conflict", "The transaction changed while it was being categorized.");
      }
      if (options.direction === "transfer") {
        await assertTransferLegsAvailable(tx, context.principal.userId, [
          current.id,
          ...(batchScope?.transferCounterpart
            ? [batchScope.transferCounterpart.transactionId]
            : []),
        ]);
      }
      await checkEditRevision(tx, current, decision);
      if (options.requiredReviewId) {
        const [requiredReview] = await tx
          .select({ status: financeReviewCases.status })
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.id, options.requiredReviewId),
              eq(financeReviewCases.transactionId, before.id),
              eq(financeReviewCases.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!requiredReview || !["deferred", "open"].includes(requiredReview.status)) {
          throw new AppError(
            "conflict",
            "The finance review case changed before the decision was applied.",
          );
        }
      }
      await tx
        .select({ id: financeCategories.id })
        .from(financeCategories)
        .where(eq(financeCategories.userId, context.principal.userId))
        .orderBy(financeCategories.id)
        .for("update");
      if (!explicitExecution && (source === "agent" || source === "rule")) {
        const currentProposal = await categorizationProposal(
          context.principal.userId,
          transaction(current),
          undefined,
          tx,
        );
        const requiredBasis = source === "rule" ? "merchant_rule" : "transaction_evidence";
        if (
          currentProposal.suggestedCategory?.id !== category.id ||
          currentProposal.confidence !== decision.confidence ||
          currentProposal.meetsPolicyThreshold !== canApply ||
          currentProposal.suggestionBasis !== requiredBasis
        ) {
          throw new AppError(
            "conflict",
            "The categorization policy changed after the proposal was prepared.",
          );
        }
        confidence = currentProposal.confidence;
        threshold = currentProposal.threshold;
      }
      const mustProtectAmbiguousTransfer =
        !explicitExecution &&
        (source === "agent" ||
          (source === "rule" && !(options.unpairedRule && category.name !== transferCategory)));
      const [protectedReview] = mustProtectAmbiguousTransfer
        ? await tx
            .select({ id: financeReviewCases.id })
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.transactionId, before.id),
                eq(financeReviewCases.userId, context.principal.userId),
                eq(financeReviewCases.reason, "possible_transfer"),
                inArray(financeReviewCases.status, ["deferred", "open"]),
              ),
            )
            .limit(1)
        : [];
      if (
        mustProtectAmbiguousTransfer &&
        (current.reconciliationStatus === "candidate" || protectedReview)
      ) {
        throw new AppError(
          "forbidden",
          "Confirming an ambiguous transfer requires an interactive user session.",
        );
      }
      if (current.pending && decision.learnMerchant === "always") {
        throw new AppError(
          "invalid_request",
          "Pending transactions cannot create permanent categorization evidence.",
        );
      }
      if (decision.learnMerchant === "always")
        await confirmRule(
          tx,
          current.userId,
          { operation: "create", merchant: current.merchant, category: category.name },
          decision.rulePreviewRevision,
          options.ruleBatch?.snapshot,
        );
      if (!current.pending) {
        await assertSimpleClassification(tx, current, now);
      }
      // A decision about one review must not clear other evidence on the same transaction.
      const targetReviewId = options.requiredReviewId;
      const outstandingReviews =
        batchScope || targetReviewId
          ? await tx
              .select({ id: financeReviewCases.id })
              .from(financeReviewCases)
              .where(
                and(
                  eq(financeReviewCases.userId, context.principal.userId),
                  eq(financeReviewCases.transactionId, before.id),
                  inArray(financeReviewCases.status, ["deferred", "open"]),
                ),
              )
              .orderBy(financeReviewCases.id)
              .for("update")
          : [];
      const preserveReviewFlag = outstandingReviews.some((review) => review.id !== targetReviewId);
      const [updated] = await tx
        .update(financeTransactions)
        .set({
          category: category.name,
          categoryConfidence: Math.round(confidence * 10_000),
          categoryDecidedAt: now(),
          categoryId: category.id,
          categoryRationale: decision.rationale,
          categorySource: source,
          direction: options.direction,
          needsReview: preserveReviewFlag,
          reconciliationStatus: options.reconciliationStatus,
          transferGroupId: options.reconciliationStatus === "not_applicable" ? null : undefined,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeTransactions.id, before.id),
            eq(financeTransactions.userId, context.principal.userId),
          ),
        )
        .returning();
      if (!updated) {
        throw new AppError("conflict", "The transaction changed while it was being categorized.");
      }
      if (!updated.pending) {
        await clearActiveAllocations(tx, updated, true, now);
        await tx.insert(financeTransactionAllocations).values({
          allocationOrder: 0,
          amount: updated.amount,
          categoryId: category.id,
          rationale: decision.rationale,
          transactionId: updated.id,
          treatment: "personal",
          userId: context.principal.userId,
        });
      }
      if (!current.pending) {
        await tx.insert(financeClassificationDecisions).values({
          categoryId: category.id,
          categoryName: category.name,
          confidence: Math.round(confidence * 10_000),
          merchantId: before.merchantId,
          outcome: source === "user" ? userOutcome : "applied",
          rationale: decision.rationale,
          source,
          transactionId: before.id,
          userId: context.principal.userId,
        });
      }
      await tx
        .update(financeReviewCases)
        .set({ resolvedAt: now(), status: "resolved", updatedAt: now() })
        .where(
          and(
            eq(financeReviewCases.transactionId, before.id),
            eq(financeReviewCases.userId, context.principal.userId),
            targetReviewId
              ? eq(financeReviewCases.id, targetReviewId)
              : batchScope
                ? sql`false`
                : undefined,
            inArray(financeReviewCases.status, ["deferred", "open"]),
          ),
        );
      if (!current.pending && decision.learnMerchant === "always") {
        const rule = {
          category: category.name,
          merchantNormalized: normalizedMerchant(before.merchant),
          userId: context.principal.userId,
        };
        if (options.ruleBatch) options.ruleBatch.pending.push(rule);
        else await learnCategoryRule(tx, rule);
      }
      const after = await enrichTransaction(updated, tx);
      await tx.insert(auditEvents).values(
        auditValues({
          action: options.auditAction ?? "finance.transaction_categorized",
          after: {
            ...transactionAuditSnapshot(after),
            ...(options.auditAction === "finance.transfer_confirmed" &&
            batchScope?.transferCounterpart
              ? {
                  confirmedTransferPair: {
                    transactionRevision: updated.contextualRevision.toString(),
                    counterpartTransactionId: batchScope.transferCounterpart.transactionId,
                    counterpartRevision: batchScope.transferCounterpart.revision,
                  },
                }
              : {}),
            ...(maintenanceSource ? maintenanceAuditAttribution(context, maintenanceSource) : {}),
          },
          before: transactionAuditSnapshot(beforeValue),
          entityId: updated.id,
          entityType: "finance_transaction",
          ...context,
        }),
      );
      return after;
    };
    const value = executor ? await apply(executor) : await db.transaction(apply);
    return { applied: true, replayed: false, threshold, transaction: value };
  }

  async function assertAccountMayBeDeleted(
    tx: FinanceActionWriteExecutor,
    userId: string,
    accountId: string,
  ) {
    const transactions = await tx
      .select({ id: financeTransactions.id })
      .from(financeTransactions)
      .where(
        and(eq(financeTransactions.userId, userId), eq(financeTransactions.accountId, accountId)),
      )
      .orderBy(financeTransactions.id)
      .for("update");
    const transactionIds = transactions.map((item) => item.id);
    if (!transactionIds.length) return;
    const allocations = await tx
      .select({ id: financeTransactionAllocations.id })
      .from(financeTransactionAllocations)
      .where(
        and(
          eq(financeTransactionAllocations.userId, userId),
          inArray(financeTransactionAllocations.transactionId, transactionIds),
        ),
      )
      .orderBy(financeTransactionAllocations.id);
    const cases = allocations.length
      ? await tx
          .select({ id: financeReimbursements.id })
          .from(financeReimbursements)
          .where(
            and(
              eq(financeReimbursements.userId, userId),
              inArray(
                financeReimbursements.allocationId,
                allocations.map((item) => item.id),
              ),
            ),
          )
          .orderBy(financeReimbursements.id)
          .for("update")
      : [];
    const matches = await tx
      .select({ id: financeReimbursementMatches.id })
      .from(financeReimbursementMatches)
      .where(
        and(
          eq(financeReimbursementMatches.userId, userId),
          inArray(financeReimbursementMatches.creditTransactionId, transactionIds),
        ),
      )
      .orderBy(financeReimbursementMatches.id)
      .for("update");
    if (cases.length || matches.length) {
      throw new AppError(
        "conflict",
        "This account has reimbursement cases or matched credits. Cancel or adjust the reimbursement before deleting the account.",
      );
    }
  }

  async function planningTimezone(userId: string, executor: FinanceReadExecutor = db) {
    const [user] = await executor
      .select({ planningTimezone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw new AppError("not_found", "The user was not found.");
    return user.planningTimezone;
  }
  async function planningDate(userId: string, executor: FinanceReadExecutor = db) {
    return localDateToIso(localDateAt(now(), await planningTimezone(userId, executor)));
  }

  const profileValue = (row: typeof financeProfiles.$inferSelect): FinanceProfile => ({
    dependents: row.dependents,
    effectiveDate: row.effectiveDate,
    employer: row.employer,
    employmentType: row.employmentType,
    expectedNetPay: row.expectedNetPay === null ? null : row.expectedNetPay / 100,
    grossAnnualIncome: row.grossAnnualIncome === null ? null : row.grossAnnualIncome / 100,
    householdSize: row.householdSize,
    housingStatus: row.housingStatus,
    investmentRiskCapacity: row.investmentRiskCapacity,
    investmentRiskWillingness: row.investmentRiskWillingness,
    monthlyHousingCost: row.monthlyHousingCost === null ? null : row.monthlyHousingCost / 100,
    nextPayday: row.nextPayday,
    payAccountId: row.payAccountId,
    payFrequency: row.payFrequency,
    role: row.role,
    reserveTargetMonths: row.reserveTargetMonths,
    updatedAt: row.updatedAt.toISOString(),
  });
  const incomeStreamValue = (
    row: typeof financeIncomeStreams.$inferSelect,
  ): FinanceIncomeStream => ({
    revision: row.revision,
    accountId: row.accountId,
    cadence: row.cadence,
    confidence: row.confidence / 10_000,
    displayName: row.displayName,
    expectedAmount: row.expectedAmount / 100,
    id: row.id,
    lastObservedDate: row.lastObservedDate,
    nextExpectedDate: row.nextExpectedDate,
    payer: payrollSourceLabel(row),
    payCalendarDays: row.payCalendarDays,
    source: row.source,
    status: row.status,
  });
  const recurringValue = (
    row: typeof financeRecurringObligations.$inferSelect,
  ): FinanceRecurringObligation => ({
    revision: row.revision,
    accountId: row.accountId,
    cadence: row.cadence,
    confidence: row.confidence / 10_000,
    displayName: row.displayName,
    expectedAmount: row.expectedAmount / 100,
    id: row.id,
    kind: row.kind,
    lastObservedDate: row.lastObservedDate,
    merchant: row.merchant,
    nextExpectedDate: row.nextExpectedDate,
    source: row.source,
    status: row.status,
  });
  const alertValue = (row: typeof financeAlerts.$inferSelect): FinanceAlert => ({
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    evidence: row.evidence,
    id: row.id,
    recurringObligationId: row.recurringObligationId,
    severity: row.severity,
    status: row.status,
    title: row.title,
    type: row.type,
  });
  const clearedBySchedule = JSON.stringify({ clearedBySchedule: true });
  async function openAlert(
    input: {
      body: string;
      evidence: Record<string, unknown>;
      incomeStreamId?: string | null;
      recurringObligationId?: string | null;
      severity: "info" | "warning";
      title: string;
      transactionId?: string | null;
      type:
        | "income_changed"
        | "income_missing"
        | "recurring_amount_changed"
        | "recurring_missing"
        | "subscription_price_changed";
      userId: string;
    },
    executor: FinanceWriteExecutor = db,
    context?: MutationContext,
    source?: MaterialSourceReference,
  ) {
    if (context?.maintenance && !source) {
      throw new AppError("conflict", "The Finance alert source evidence is unavailable.");
    }
    const { expectedAmount: _expectedAmount, ...occurrence } = input.evidence;
    const existing = await executor
      .select({ id: financeAlerts.id })
      .from(financeAlerts)
      .where(
        and(
          eq(financeAlerts.userId, input.userId),
          eq(financeAlerts.type, input.type),
          or(
            eq(financeAlerts.status, "open"),
            // An alert someone closed stays closed for the same missed date or charge. One nohmi
            // cleared itself can open again: the payment that cleared it is no longer there.
            and(
              sql`${financeAlerts.evidence} @> ${JSON.stringify(occurrence)}::jsonb`,
              sql`NOT ${financeAlerts.evidence} @> ${clearedBySchedule}::jsonb`,
            ),
          ),
          input.incomeStreamId
            ? eq(financeAlerts.incomeStreamId, input.incomeStreamId)
            : isNull(financeAlerts.incomeStreamId),
          input.recurringObligationId
            ? eq(financeAlerts.recurringObligationId, input.recurringObligationId)
            : isNull(financeAlerts.recurringObligationId),
        ),
      )
      .limit(1);
    if (existing.length) return;
    const [saved] = await executor
      .insert(financeAlerts)
      .values({
        ...input,
        incomeStreamId: input.incomeStreamId ?? null,
        recurringObligationId: input.recurringObligationId ?? null,
        transactionId: input.transactionId ?? null,
      })
      .returning();
    if (saved && context?.maintenance && source) {
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.alert_queued",
          after: {
            severity: saved.severity,
            status: saved.status,
            type: saved.type,
            ...maintenanceAuditAttribution(context, source),
          },
          before: null,
          entityId: saved.id,
          entityType: "finance_alert",
          ...context,
        }),
      );
    }
  }
  async function refreshCashflowIntelligence(
    userId: string,
    executor: FinanceActionWriteExecutor = db,
    context?: MutationContext,
  ): Promise<void> {
    // Keep eligibility, credit reservations and the resulting schedule in one
    // transaction, including standalone sync, backfill and refresh requests.
    if (executor === db)
      return db.transaction((tx) => refreshCashflowIntelligence(userId, tx, context));
    await lockReimbursementTopology(executor, userId);
    // Dates drive both schedule arithmetic and grouping. Normalize the read only,
    // including the original charge used as a month-end anchor.
    const timezone = await planningTimezone(userId, executor);
    const today = financeSpendingLocalDate(now().toISOString(), timezone);
    const postingDay = financePostingDay(timezone);
    const transactions = await executor
      .select({ ...getTableColumns(financeTransactions), transactionDate: postingDay })
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          eq(financeTransactions.pending, false),
          lte(postingDay, today),
        ),
      )
      .orderBy(asc(postingDay), asc(financeTransactions.id));
    const incomeByPayer = new Map<string, Array<typeof financeTransactions.$inferSelect>>();
    const payrollAccounts = new Set(
      (
        await executor
          .select({ id: financeAccounts.id })
          .from(financeAccounts)
          .where(
            and(
              eq(financeAccounts.userId, userId),
              eq(financeAccounts.currencyCode, "USD"),
              eq(financeAccounts.kind, "cash"),
              eq(financeAccounts.includeInPlanning, true),
              inArray(financeAccounts.status, ["connected", "manual"]),
            ),
          )
      ).map((row) => row.id),
    );
    const reservedCredits = await reservedLedgerTransactions(
      executor,
      userId,
      transactions.filter((row) => row.direction === "income").map((row) => row.id),
    );
    type PaySource = typeof financeIncomeStreams.$inferSelect;
    const knownPay = await executor
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, userId));
    const storedPayers = new Set(knownPay.map((row) => row.payer));
    const payrollKey = (label: string, accountId: string) =>
      `${payrollDescriptor(label)}:${accountId}`;
    const sourceKey = (row: PaySource) =>
      row.accountId ? payrollKey(payrollSourceLabel(row), row.accountId) : row.payer;
    const bySource = new Map<string, PaySource[]>();
    for (const stream of knownPay) {
      const key = sourceKey(stream);
      bySource.set(key, [...(bySource.get(key) ?? []), stream]);
    }
    const needsPayReview = async (row: PaySource) => {
      if (row.status !== "active") return;
      const [saved] = await executor
        .update(financeIncomeStreams)
        .set({
          status: "needs_review",
          scheduleCarry: null,
          revision: sql`${financeIncomeStreams.revision}+1`,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeIncomeStreams.userId, userId),
            eq(financeIncomeStreams.id, row.id),
            eq(financeIncomeStreams.revision, row.revision),
          ),
        )
        .returning();
      if (saved && context?.maintenance)
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.income_stream_refreshed",
            before: { status: row.status },
            after: {
              status: saved.status,
              ...maintenanceAuditAttribution(context, financeIncomeStreamSourceValue(row)),
            },
            entityId: row.id,
            entityType: "finance_income_stream",
            ...context,
          }),
        );
    };
    const disqualified = new Map<string, Set<string>>();
    const billKey = (merchant: string, accountId: string | null) =>
      JSON.stringify([normalizedMerchant(merchant), accountId]);
    const expensesByMerchant = new Map<string, Array<typeof financeTransactions.$inferSelect>>();
    for (const item of transactions) {
      if (
        item.direction === "income" &&
        payrollAccounts.has(item.accountId) &&
        item.currencyCode === "USD" &&
        !reservedCredits.has(item.id) &&
        item.reconciliationStatus === "not_applicable" &&
        item.providerDirection !== "expense" &&
        ![item.providerCategory, item.providerCategoryDetailed].some((value) =>
          /^(?:TRANSFER|REFUND|REVERSAL|LOAN_PAYMENTS)(?:_|$)/.test(value ?? ""),
        ) &&
        normalizedMerchant(item.merchant) &&
        item.amount > 0 &&
        !/^(?:OTHER|TRANSFERS?|REFUNDS?|REVERSALS?)$/i.test(item.category ?? "") &&
        !item.transferGroupId &&
        !isCardPayment(item.merchant) &&
        !/\b(?:refund|reimbursement|bonus)\b/i.test(item.merchant)
      ) {
        // Split deposits and identical processor labels on different accounts must each
        // reach review. A bank description alone cannot identify the person's job.
        const key = payrollKey(item.merchant, item.accountId);
        const deposits = incomeByPayer.get(key) ?? [];
        deposits.push(item);
        incomeByPayer.set(key, deposits);
      } else if (item.direction === "income" || item.providerDirection === "income") {
        const key = payrollKey(item.merchant, item.accountId);
        const dates = disqualified.get(key) ?? new Set<string>();
        dates.add(item.transactionDate);
        disqualified.set(key, dates);
      }
      if (item.direction === "expense") {
        const key = billKey(item.merchant, item.accountId);
        expensesByMerchant.set(key, [...(expensesByMerchant.get(key) ?? []), item]);
      }
    }
    // A manual source additionally requires the exact original punctuation.
    const depositsForStream = (row: PaySource) => {
      const deposits = incomeByPayer.get(sourceKey(row)) ?? [];
      if (!row.payer.startsWith("manual:")) return deposits;
      const name = exactPayerName(row.displayName);
      return deposits.filter((deposit) => exactPayerName(deposit.merchant) === name);
    };
    // A later receipt match or correction may disqualify the deposit that
    // advanced an existing source. Do not keep using its successor silently.
    const disputed = new Set<string>();
    for (const row of knownPay) {
      const key = sourceKey(row);
      const eligible = depositsForStream(row);
      if (
        row.status === "active" &&
        row.lastObservedDate &&
        disqualified.has(key) &&
        ((disqualified.get(key)?.has(row.lastObservedDate) &&
          !eligible.some((item) => item.transactionDate === row.lastObservedDate)) ||
          (row.source === "inferred" &&
            new Set(eligible.map((item) => item.transactionDate)).size < 3))
      ) {
        await needsPayReview(row);
        disputed.add(key);
      }
    }
    const latestForStream = (stream: PaySource) => depositsForStream(stream).at(-1);
    for (const [payer, deposits] of incomeByPayer) {
      if (disputed.has(payer)) continue;
      const matches = bySource.get(payer) ?? [];
      if (!matches.length) {
        // A previous inferred key may still occupy this storage slot. When both
        // stored labels lost the reference, never infer a second active stream.
        // The same number may arrive with and without the old # or * prefix.
        if (
          storedPayers.has(payer) ||
          deposits.some((deposit) => {
            const legacy = `${normalizedMerchant(deposit.merchant)}:${deposit.accountId}`;
            return (
              legacy !== payer &&
              bySource.get(legacy)?.some((source) => !source.payer.startsWith("manual:"))
            );
          })
        )
          continue;
      }
      const existing = matches.filter((row) => row.status !== "paused");
      // Two user-confirmed jobs with the same descriptor are not proof that
      // either one received this deposit. Never advance both, pick the newest
      // arbitrarily, or create a third inferred payer.
      if (existing.length > 1) {
        for (const row of existing) await needsPayReview(row);
        continue;
      }
      if (matches.length && !existing.length) continue;
      const reviewed = existing[0];
      const history = reviewed ? depositsForStream(reviewed) : deposits;
      const last = history.at(-1);
      if (!last) continue;
      const advancement =
        reviewed?.setupPayReviewedAt && reviewed.accountId === last.accountId
          ? observedPayAdvance(reviewed, history)
          : null;
      if (reviewed && advancement?.state === "ambiguous") {
        await needsPayReview(reviewed);
        continue;
      }
      if (reviewed && advancement) {
        const [saved] = await executor
          .update(financeIncomeStreams)
          .set({
            ...advancement.values,
            revision: sql`${financeIncomeStreams.revision} + 1`,
            updatedAt: now(),
          })
          .where(
            and(
              eq(financeIncomeStreams.id, reviewed.id),
              eq(financeIncomeStreams.revision, reviewed.revision),
            ),
          )
          .returning();
        if (saved && context?.maintenance) {
          const source = await financeTransactionSource(userId, advancement.receipt, executor);
          await executor.insert(auditEvents).values(
            auditValues({
              action: "finance.income_stream_refreshed",
              before: { nextExpectedDate: reviewed.nextExpectedDate },
              after: {
                nextExpectedDate: saved.nextExpectedDate,
                ...maintenanceAuditAttribution(context, source),
              },
              entityId: reviewed.id,
              entityType: "finance_income_stream",
              ...context,
            }),
          );
        }
        continue;
      }
      const rows = history.slice(-6);
      const depositDates = [...new Set(rows.map((row) => row.transactionDate))];
      const cadence = payCadenceFromDates(depositDates);
      if (!cadence || !["weekly", "biweekly", "monthly", "semimonthly"].includes(cadence.cadence))
        continue;
      const amounts = rows.map((row) => row.amount).sort((a, b) => a - b);
      const upper = amounts[Math.floor(amounts.length / 2)];
      const lower = amounts[Math.ceil(amounts.length / 2) - 1];
      if (upper === undefined || lower === undefined) continue;
      const expectedAmount = Math.round((upper + lower) / 2);
      const tolerance = payTolerance(expectedAmount);
      const confidence =
        cadence.regular &&
        depositDates.length >= 4 &&
        depositDates.length === rows.length &&
        amounts.every((amount) => Math.abs(amount - expectedAmount) <= tolerance)
          ? 9700
          : 8200;
      if (!existing[0] || existing[0].source === "inferred") {
        const values = {
          accountId: last.accountId,
          amountTolerance: tolerance,
          cadence: cadence.cadence as "weekly" | "biweekly" | "monthly" | "semimonthly",
          payCalendarDays: cadence.days,
          sourceCurrencyCode: last.currencyCode,
          confidence,
          displayName: titleCaseMerchant(last.merchant),
          expectedAmount,
          lastObservedDate: last.transactionDate,
          nextExpectedDate:
            ("next" in cadence ? cadence.next : null) ??
            nextPayCalendarDate(last.transactionDate, cadence.cadence, cadence.days) ??
            dateAfter(last.transactionDate, cadence.average),
          payer: existing[0]?.payer ?? payer,
          source: "inferred" as const,
          status: confidence >= 9500 ? ("active" as const) : ("needs_review" as const),
        };
        const unchanged =
          existing[0] &&
          Object.entries(values).every(([key, value]) =>
            key === "payCalendarDays"
              ? JSON.stringify(existing[0]?.payCalendarDays) === JSON.stringify(value)
              : existing[0]?.[key as keyof typeof values] === value,
          );
        const [saved] = existing[0]
          ? unchanged
            ? [existing[0]]
            : await executor
                .update(financeIncomeStreams)
                .set({
                  ...values,
                  scheduleCarry: carrySchedule(existing[0], values, true),
                  revision: sql`${financeIncomeStreams.revision} + 1`,
                  updatedAt: now(),
                })
                .where(
                  and(
                    eq(financeIncomeStreams.id, existing[0].id),
                    eq(financeIncomeStreams.source, "inferred"),
                    eq(financeIncomeStreams.revision, existing[0].revision),
                  ),
                )
                .returning()
          : await executor
              .insert(financeIncomeStreams)
              .values({ ...values, userId })
              .returning();
        if (saved && !unchanged && context?.maintenance) {
          const source = await financeTransactionSource(userId, last, executor);
          await executor.insert(auditEvents).values(
            auditValues({
              action: "finance.income_stream_refreshed",
              after: {
                accountId: saved.accountId,
                cadence: saved.cadence,
                expectedAmount: saved.expectedAmount,
                source: saved.source,
                status: saved.status,
                ...maintenanceAuditAttribution(context, source),
              },
              before: existing[0]
                ? {
                    accountId: existing[0].accountId,
                    cadence: existing[0].cadence,
                    expectedAmount: existing[0].expectedAmount,
                    source: existing[0].source,
                    status: existing[0].status,
                  }
                : null,
              entityId: saved.id,
              entityType: "finance_income_stream",
              ...context,
            }),
          );
        }
      }
      if (
        existing[0]?.status === "active" &&
        Math.abs(last.amount - existing[0].expectedAmount) > existing[0].amountTolerance
      )
        await openAlert(
          {
            body: `${titleCaseMerchant(last.merchant)} was ${formatCurrency(Math.abs(last.amount - existing[0].expectedAmount))} ${last.amount < existing[0].expectedAmount ? "lower" : "higher"} than its expected deposit. Confirm whether your pay changed or this was one-time.`,
            evidence: {
              expectedAmount: existing[0].expectedAmount / 100,
              observedAmount: last.amount / 100,
              observedDate: last.transactionDate,
            },
            incomeStreamId: existing[0].id,
            severity: "warning",
            title: "Expected income changed",
            transactionId: last.id,
            type: "income_changed",
            userId,
          },
          executor,
          context,
          await financeTransactionSource(userId, last, executor),
        );
    }
    // Bills already known, matched by normalized merchant or merchant identity rather than
    // exact text, so "RENT" and "rent" are one bill.
    const knownObligations = await executor
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    const observedBills = await advanceConfirmedBills(
      db,
      executor,
      userId,
      today,
      now,
      knownObligations,
      transactions,
    );
    if (context?.maintenance) {
      for (const { before, saved, receipt } of observedBills) {
        const source = await financeTransactionSource(userId, receipt, executor);
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.recurring_refreshed",
            before: { nextExpectedDate: before.nextExpectedDate },
            after: {
              nextExpectedDate: saved.nextExpectedDate,
              ...maintenanceAuditAttribution(context, source),
            },
            entityId: saved.id,
            entityType: "finance_recurring_obligation",
            ...context,
          }),
        );
      }
    }
    const observedReceipts = new Map(
      observedBills.map(({ saved, receipt }) => [saved.id, receipt]),
    );
    const latestForBill = (bill: typeof financeRecurringObligations.$inferSelect) =>
      observedReceipts.get(bill.id) ??
      expensesByMerchant
        .get(billKey(bill.merchant, bill.accountId))
        ?.findLast(
          (row) =>
            !bill.anchorTransactionId ||
            (row.currencyCode === bill.sourceCurrencyCode &&
              Math.abs(row.amount - bill.expectedAmount) <= bill.amountTolerance),
        );
    const withdrawBill = async (
      row: typeof financeRecurringObligations.$inferSelect,
      evidence: typeof financeTransactions.$inferSelect | undefined,
    ) => {
      const [saved] = await executor
        .update(financeRecurringObligations)
        .set({
          status: "cancelled",
          revision: sql`${financeRecurringObligations.revision} + 1`,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeRecurringObligations.id, row.id),
            eq(financeRecurringObligations.userId, userId),
            eq(financeRecurringObligations.revision, row.revision),
            eq(financeRecurringObligations.source, "inferred"),
            eq(financeRecurringObligations.status, row.status),
          ),
        )
        .returning({ id: financeRecurringObligations.id });
      if (saved && context?.maintenance) {
        const source = evidence
          ? await financeTransactionSource(userId, evidence, executor)
          : financeRecurringObligationSourceValue(row);
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.recurring_refreshed",
            after: {
              accountId: row.accountId,
              cadence: row.cadence,
              expectedAmount: row.expectedAmount,
              source: row.source,
              status: "cancelled",
              ...maintenanceAuditAttribution(context, source),
            },
            before: {
              accountId: row.accountId,
              cadence: row.cadence,
              expectedAmount: row.expectedAmount,
              source: row.source,
              status: row.status,
            },
            entityId: row.id,
            entityType: "finance_recurring_obligation",
            ...context,
          }),
        );
      }
    };
    // Which merchants are bills today, decided before any stored bill changes. An account that is
    // closed, disconnected or left out of planning no longer says anything about today's bills.
    const billAccounts = new Map(
      (
        await executor
          .select({
            id: financeAccounts.id,
            provider: financeAccounts.provider,
            includeInPlanning: financeAccounts.includeInPlanning,
            status: financeAccounts.status,
            syncErrorCode: financeAccounts.syncErrorCode,
            lastSyncedAt: financeAccounts.lastSyncedAt,
          })
          .from(financeAccounts)
          .where(eq(financeAccounts.userId, userId))
      ).map((row) => [row.id, row]),
    );
    const lastPostingByAccount = new Map(
      transactions.map((row) => [row.accountId, row.transactionDate]),
    );
    const detectedBills = new Map(
      [...expensesByMerchant].map(([key, rows]) => {
        const account = billAccounts.get(rows[0]?.accountId ?? "");
        if (
          !account?.includeInPlanning ||
          account.syncErrorCode === "finance_account_disconnected" ||
          account.syncErrorCode === "finance_account_legacy_disconnected"
        )
          return [key, null] as const;
        // Silence since the last successful sync means nohmi stopped hearing, not that a bill
        // stopped. A failing sync leaves the account connected, so its status can't say so.
        const knownThrough =
          account.provider !== "manual" && account.lastSyncedAt
            ? financeSpendingLocalDate(account.lastSyncedAt.toISOString(), timezone)
            : account.status === "connected"
              ? today
              : (lastPostingByAccount.get(account.id) ?? today);
        return [key, detectBill(rows, knownThrough < today ? knownThrough : today)] as const;
      }),
    );
    for (const [key, charges] of expensesByMerchant) {
      const detected = detectedBills.get(key);
      if (!detected) continue;
      const { cadence, kind, rows } = detected;
      // Do not average known amounts from different currencies. Preserve the
      // established single-posting legacy path when its currency is unspecified.
      const currencies = new Set(
        charges.flatMap((row) => (row.currencyCode ? [row.currencyCode] : [])),
      );
      if (currencies.size > 1) continue;
      const merchant = normalizedMerchant(rows.at(-1)?.merchant ?? "");
      if (!merchant) continue;
      const lastRow = rows.at(-1);
      // A retained inferred alias can keep its key when a withdrawn peer owns the
      // canonical key. Recover only one compatible, previously observed alias when
      // provider identity disappears; ambiguous/conflicting peers stay untouched.
      // Currency continuity belongs to the existing series, before either its
      // stored name or an alias can select it for multi-posting advancement.
      const blockedCurrencies = new Set(
        knownObligations
          .filter((row) => {
            const { lastObservedDate } = row;
            if (
              row.accountId !== lastRow?.accountId ||
              row.source !== "inferred" ||
              row.status !== "active" ||
              row.cadence !== cadence.cadence ||
              !lastObservedDate ||
              !(
                normalizedMerchant(row.merchant) === merchant ||
                normalizedMerchant(row.displayName) === merchant ||
                (lastRow?.merchantId && row.merchantId === lastRow.merchantId)
              )
            )
              return false;
            const backfill = rows.filter((item) => item.transactionDate > lastObservedDate);
            if (backfill.length <= 1) return false;
            let originalCurrency = row.sourceCurrencyCode;
            if (!originalCurrency) {
              // The account and normalized label can include another merchant's
              // charges. Only use unambiguous evidence from the original bill.
              const observed = rows.filter((item) => item.transactionDate === lastObservedDate);
              const currency = observed[0]?.currencyCode;
              if (
                !currency ||
                !row.merchantId ||
                observed.some(
                  (item) =>
                    item.merchantId !== row.merchantId ||
                    Math.abs(item.amount - row.expectedAmount) > row.amountTolerance ||
                    item.currencyCode !== currency,
                )
              )
                return true;
              originalCurrency = currency;
            }
            return backfill.some((item) => item.currencyCode !== originalCurrency);
          })
          .map((row) => row.id),
      );
      const withdrawnKey = knownObligations.find(
        (row) =>
          row.accountId === lastRow?.accountId &&
          row.merchant === merchant &&
          !row.anchorTransactionId &&
          row.source === "inferred" &&
          row.status === "cancelled",
      );
      const potentialAliasPeers =
        withdrawnKey && lastRow
          ? knownObligations.filter(
              (row) =>
                !blockedCurrencies.has(row.id) &&
                row.id !== withdrawnKey.id &&
                row.accountId === lastRow.accountId &&
                row.source === "inferred" &&
                row.status !== "cancelled" &&
                row.lastObservedDate &&
                normalizedMerchant(row.displayName) === merchant,
            )
          : [];
      const dateCompatible = (row: (typeof knownObligations)[number]) =>
        Boolean(
          lastRow &&
            row.nextExpectedDate &&
            [lastRow.transactionDate, dateAfter(lastRow.transactionDate, cadence.average)].some(
              (date) =>
                Math.abs(Date.parse(date) - Date.parse(row.nextExpectedDate ?? "")) <= 3 * 86400000,
            ),
        );
      const equivalentSeries = (row: (typeof knownObligations)[number]) =>
        Boolean(
          lastRow &&
            row.cadence === cadence.cadence &&
            dateCompatible(row) &&
            Math.abs(row.expectedAmount - lastRow.amount) <= row.amountTolerance,
        );
      const directLiveMatches = knownObligations.filter(
        (row) =>
          !blockedCurrencies.has(row.id) &&
          row.accountId === lastRow?.accountId &&
          row.status !== "cancelled" &&
          (normalizedMerchant(row.merchant) === merchant ||
            Boolean(lastRow?.merchantId && row.merchantId === lastRow.merchantId)),
      );
      if (
        directLiveMatches.some(
          (row) =>
            row.sourceCurrencyCode && currencies.size && !currencies.has(row.sourceCurrencyCode),
        )
      )
        continue;
      const directOwner = directLiveMatches.some(
        (row) => row.source === "user" && row.status === "active",
      );
      // A backfill can span several cycles. Keep a unique merchant alias only when
      // new charges cover the expected date and every following cycle.
      const coversBackfill = (row: (typeof knownObligations)[number]) => {
        const { lastObservedDate, nextExpectedDate } = row;
        if (
          !lastObservedDate ||
          !nextExpectedDate ||
          !cadence.regular ||
          row.source !== "inferred" ||
          row.status !== "active"
        )
          return false;
        const charges = rows.filter((item) => item.transactionDate > lastObservedDate);
        return (
          charges.length > 1 &&
          charges.every((item, index) => {
            const prior = charges[index - 1];
            const expected = prior
              ? dateAfter(prior.transactionDate, cadence.average)
              : nextExpectedDate;
            return (
              item.merchantId === row.merchantId &&
              item.currencyCode !== null &&
              item.currencyCode === lastRow?.currencyCode &&
              Math.abs(item.amount - row.expectedAmount) <= row.amountTolerance &&
              Math.abs(Date.parse(item.transactionDate) - Date.parse(expected)) <= 3 * 86400000
            );
          })
        );
      };
      const hasDirectMerchantMatch = Boolean(
        directLiveMatches.length === 1 &&
          directLiveMatches[0]?.merchantId &&
          directLiveMatches[0].merchantId === lastRow?.merchantId &&
          directLiveMatches[0].cadence === cadence.cadence &&
          (dateCompatible(directLiveMatches[0]) || coversBackfill(directLiveMatches[0])) &&
          (potentialAliasPeers.length === 0 ||
            (potentialAliasPeers.length === 1 &&
              potentialAliasPeers[0]?.id === directLiveMatches[0].id)) &&
          (!withdrawnKey?.merchantId || withdrawnKey.merchantId === lastRow?.merchantId),
      );
      if (
        !directOwner &&
        (potentialAliasPeers.some(
          (row) =>
            row.status === "paused" &&
            ((row.cadence === cadence.cadence && dateCompatible(row)) ||
              normalizedMerchant(row.merchant) === merchant),
        ) ||
          directLiveMatches.some(
            (row) =>
              row.status === "paused" &&
              ((row.cadence === cadence.cadence && dateCompatible(row)) ||
                normalizedMerchant(row.merchant) === merchant),
          ))
      )
        continue;
      if (
        !directOwner &&
        !hasDirectMerchantMatch &&
        (potentialAliasPeers.length > 1 ||
          (potentialAliasPeers[0] &&
            (!potentialAliasPeers[0].merchantId ||
              (lastRow?.merchantId && potentialAliasPeers[0].merchantId !== lastRow.merchantId) ||
              !equivalentSeries(potentialAliasPeers[0]) ||
              (withdrawnKey?.merchantId &&
                potentialAliasPeers[0].merchantId !== withdrawnKey.merchantId))))
      )
        continue;
      const retainedAlias =
        directOwner || hasDirectMerchantMatch ? undefined : potentialAliasPeers[0];
      const matches = knownObligations
        .filter(
          (row) =>
            !blockedCurrencies.has(row.id) &&
            row.accountId === lastRow?.accountId &&
            (row.id === retainedAlias?.id ||
              normalizedMerchant(row.merchant) === merchant ||
              Boolean(lastRow?.merchantId && row.merchantId === lastRow.merchantId)) &&
            (row.source === "user" ||
              normalizedMerchant(row.merchant) === merchant ||
              row.id === retainedAlias?.id ||
              equivalentSeries(row) ||
              (hasDirectMerchantMatch && row.id === directLiveMatches[0]?.id)),
        )
        // A stable order: what the person confirmed first, then open bills before withdrawn
        // ones, then active schedules, the normalized merchant name and the oldest.
        // Otherwise row order could pick a withdrawn bill on one refresh
        // and its open twin on the next, flipping both every time.
        .sort(
          (a, b) =>
            Number(a.source === "inferred") - Number(b.source === "inferred") ||
            Number(a.status === "cancelled") - Number(b.status === "cancelled") ||
            Number(b.status === "active") - Number(a.status === "active") ||
            Number(normalizedMerchant(a.merchant) !== merchant) -
              Number(normalizedMerchant(b.merchant) !== merchant) ||
            a.createdAt.getTime() - b.createdAt.getTime() ||
            a.id.localeCompare(b.id),
        );
      if (!matches.length && directLiveMatches.some((row) => row.status === "paused")) continue;
      if (blockedCurrencies.size && !matches.some((row) => row.status !== "cancelled")) continue;
      // An inferred bill still waiting for review is withdrawn when it repeats a bill the person
      // already has; what the person confirmed always stays.
      const confirmed = matches.some((row) => row.source === "user");
      const withdrawn = matches.filter(
        (row, index) =>
          row.source === "inferred" && row.status === "needs_review" && (confirmed || index > 0),
      );
      for (const row of withdrawn) await withdrawBill(row, lastRow);
      const amounts = rows.map((row) => row.amount);
      const expectedAmount = expectedBillAmount(rows);
      const tolerance = billTolerance(expectedAmount);
      const last = rows.at(-1);
      if (!last) continue;
      const highConfidence =
        cadence.regular &&
        rows.length >= 4 &&
        Math.max(...amounts) - Math.min(...amounts) <= tolerance * 2;
      const confidence = highConfidence ? 9700 : 8200;
      const existing = matches.slice(0, 1);
      // Cancelled rows still own their unanchored merchant key. Keep the selected open
      // alias's key when normalizing it would collide; never revive a cancelled peer or
      // replace the retained identity merely to free that key. Anchored rows are outside
      // this partial unique index, so they do not prevent normalizing a sole alias.
      const merchantKeyOccupied =
        existing[0] &&
        !existing[0].anchorTransactionId &&
        knownObligations.some(
          (row) =>
            row.id !== existing[0]?.id &&
            !row.anchorTransactionId &&
            row.accountId === last.accountId &&
            row.merchant === merchant,
        );
      if (!existing[0] || existing[0].source === "inferred") {
        const values = {
          accountId: last.accountId,
          amountTolerance: tolerance,
          cadence: cadence.cadence,
          confidence,
          displayName: titleCaseMerchant(last.merchant),
          expectedAmount,
          kind,
          lastObservedDate: last.transactionDate,
          merchant: merchantKeyOccupied && existing[0] ? existing[0].merchant : merchant,
          ...(last.merchantId
            ? { merchantId: last.merchantId }
            : existing[0]
              ? {}
              : { merchantId: null }),
          // The same day next month, not an average gap that drifts away from it.
          nextExpectedDate: financeSetupNextDateAfter(
            last.transactionDate,
            cadence.cadence,
            dateAfter(last.transactionDate, 1),
            // A short month pulls a charge on the 30th back to the 28th only once.
            rows.findLast((row) => row.transactionDate.slice(8) > last.transactionDate.slice(8))
              ?.transactionDate,
          ),
          source: "inferred" as const,
          status:
            kind === "subscription" && highConfidence
              ? ("active" as const)
              : ("needs_review" as const),
        };
        const unchanged =
          existing[0] &&
          Object.entries(values).every(
            ([key, value]) => existing[0]?.[key as keyof typeof values] === value,
          );
        const [saved] = existing[0]
          ? unchanged
            ? [existing[0]]
            : await executor
                .update(financeRecurringObligations)
                .set({
                  ...values,
                  scheduleCarry: carrySchedule(existing[0], values, true),
                  revision: sql`${financeRecurringObligations.revision} + 1`,
                  updatedAt: now(),
                })
                .where(
                  and(
                    eq(financeRecurringObligations.id, existing[0].id),
                    eq(financeRecurringObligations.revision, existing[0].revision),
                    eq(financeRecurringObligations.source, "inferred"),
                  ),
                )
                .returning()
          : await executor
              .insert(financeRecurringObligations)
              .values({ ...values, userId })
              .returning();
        if (saved && !unchanged && context?.maintenance) {
          const source = await financeTransactionSource(userId, last, executor);
          await executor.insert(auditEvents).values(
            auditValues({
              action: "finance.recurring_refreshed",
              after: {
                accountId: saved.accountId,
                cadence: saved.cadence,
                expectedAmount: saved.expectedAmount,
                source: saved.source,
                status: saved.status,
                ...maintenanceAuditAttribution(context, source),
              },
              before: existing[0]
                ? {
                    accountId: existing[0].accountId,
                    cadence: existing[0].cadence,
                    expectedAmount: existing[0].expectedAmount,
                    source: existing[0].source,
                    status: existing[0].status,
                  }
                : null,
              entityId: saved.id,
              entityType: "finance_recurring_obligation",
              ...context,
            }),
          );
        }
      }
      if (
        existing[0]?.status === "active" &&
        Math.abs(last.amount - existing[0].expectedAmount) > existing[0].amountTolerance
      )
        await openAlert(
          {
            body: `${titleCaseMerchant(last.merchant)} was ${formatCurrency(Math.abs(last.amount - existing[0].expectedAmount))} ${last.amount < existing[0].expectedAmount ? "lower" : "higher"} than its expected recurring charge.`,
            evidence: {
              expectedAmount: existing[0].expectedAmount / 100,
              observedAmount: last.amount / 100,
              observedDate: last.transactionDate,
            },
            recurringObligationId: existing[0].id,
            severity: "info",
            title:
              kind === "subscription" ? "Subscription price changed" : "Recurring payment changed",
            transactionId: last.id,
            type:
              kind === "subscription" ? "subscription_price_changed" : "recurring_amount_changed",
            userId,
          },
          executor,
          context,
          await financeTransactionSource(userId, last, executor),
        );
    }
    // A bill nohmi found by itself goes away once its charges stop looking like one: the habit
    // broke, the bill ended, or it was never a bill. Bills the person confirmed stay.
    for (const row of knownObligations) {
      if (row.source !== "inferred" || !["active", "needs_review"].includes(row.status)) continue;
      const names = new Set([
        normalizedMerchant(row.merchant),
        normalizedMerchant(row.displayName),
      ]);
      const groups = [...expensesByMerchant].filter(
        ([, charges]) =>
          charges[0]?.accountId === row.accountId &&
          charges.some(
            (charge) =>
              names.has(normalizedMerchant(charge.merchant)) ||
              Boolean(row.merchantId && charge.merchantId === row.merchantId),
          ),
      );
      if (groups.some(([key]) => detectedBills.get(key))) continue;
      await withdrawBill(row, groups.at(-1)?.[1].at(-1));
    }
    // Maintenance refreshes run inside one fenced transaction client. Keep
    // these reads sequential: pg does not support concurrent queries on one
    // client, and pg@9 removes the legacy implicit serialization behavior.
    const streams = await executor
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, userId));
    const obligations = await executor
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    const openAlerts = await executor
      .select({
        id: financeAlerts.id,
        incomeStreamId: financeAlerts.incomeStreamId,
        recurringObligationId: financeAlerts.recurringObligationId,
        type: financeAlerts.type,
      })
      .from(financeAlerts)
      .where(
        and(
          eq(financeAlerts.userId, userId),
          eq(financeAlerts.status, "open"),
          or(eq(financeAlerts.type, "income_missing"), eq(financeAlerts.type, "recurring_missing")),
        ),
      );
    const obsoleteAlerts = obsoleteMissingAlertIds({
      alerts: openAlerts,
      incomeStreams: streams,
      obligations,
      today,
    });
    if (obsoleteAlerts.length) {
      const cleared = {
        evidence: sql`${financeAlerts.evidence} || ${clearedBySchedule}::jsonb`,
        resolvedAt: now(),
        status: "resolved" as const,
        updatedAt: now(),
      };
      if (context?.maintenance) {
        for (const alertId of obsoleteAlerts) {
          const [beforeAlert] = await executor
            .select()
            .from(financeAlerts)
            .where(eq(financeAlerts.id, alertId))
            .limit(1);
          if (!beforeAlert) continue;
          const stream = streams.find((item) => item.id === beforeAlert.incomeStreamId);
          const obligation = obligations.find(
            (item) => item.id === beforeAlert.recurringObligationId,
          );
          const sourceTransaction = stream
            ? latestForStream(stream)
            : obligation
              ? latestForBill(obligation)
              : undefined;
          const source = sourceTransaction
            ? await financeTransactionSource(userId, sourceTransaction, executor)
            : stream
              ? financeIncomeStreamSourceValue(stream)
              : obligation
                ? financeRecurringObligationSourceValue(obligation)
                : null;
          if (!source) {
            throw new AppError("conflict", "The Finance alert source evidence is unavailable.");
          }
          const [saved] = await executor
            .update(financeAlerts)
            .set(cleared)
            .where(and(eq(financeAlerts.id, alertId), eq(financeAlerts.status, "open")))
            .returning();
          if (!saved) continue;
          await executor.insert(auditEvents).values(
            auditValues({
              action: "finance.alert_resolved",
              after: {
                status: saved.status,
                type: saved.type,
                ...maintenanceAuditAttribution(context, source),
              },
              before: { status: beforeAlert.status, type: beforeAlert.type },
              entityId: saved.id,
              entityType: "finance_alert",
              ...context,
            }),
          );
        }
      } else {
        await executor
          .update(financeAlerts)
          .set(cleared)
          .where(inArray(financeAlerts.id, obsoleteAlerts));
      }
    }
    for (const stream of streams.filter((row) => row.status === "active" && row.nextExpectedDate)) {
      if ((stream.nextExpectedDate ?? today) < today)
        await openAlert(
          {
            body: `${stream.displayName} has not arrived by its expected window. Confirm whether it is delayed, one-time, or a schedule change.`,
            evidence: {
              expectedAmount: stream.expectedAmount / 100,
              expectedDate: stream.nextExpectedDate,
            },
            incomeStreamId: stream.id,
            severity: "warning",
            title: "Expected income has not arrived",
            type: "income_missing",
            userId,
          },
          executor,
          context,
          latestForStream(stream)
            ? await financeTransactionSource(
                userId,
                latestForStream(stream) as typeof financeTransactions.$inferSelect,
                executor,
              )
            : financeIncomeStreamSourceValue(stream),
        );
    }
    for (const obligation of obligations.filter(
      (row) => row.status === "active" && row.nextExpectedDate,
    )) {
      if ((obligation.nextExpectedDate ?? today) < today)
        await openAlert(
          {
            body: `${obligation.displayName} has not appeared by its expected window. Check whether it was paid elsewhere, paused, or changed.`,
            evidence: {
              expectedAmount: obligation.expectedAmount / 100,
              expectedDate: obligation.nextExpectedDate,
            },
            recurringObligationId: obligation.id,
            severity: "info",
            title: "Expected recurring payment is missing",
            type: "recurring_missing",
            userId,
          },
          executor,
          context,
          latestForBill(obligation)
            ? await financeTransactionSource(
                userId,
                latestForBill(obligation) as typeof financeTransactions.$inferSelect,
                executor,
              )
            : financeRecurringObligationSourceValue(obligation),
        );
    }
  }
  async function prepareProviderTransaction(
    remote: PlaidTransactionSnapshot,
    userId: string,
  ): Promise<PreparedFinanceProviderTransaction> {
    const merchant = remote.merchantName ?? remote.name;
    const learned = await learnedCategory(userId, merchant);
    const automatic = learned ? categorization(merchant, learned) : null;
    const providerCategory = remote.personalFinanceCategory;
    const inferred =
      automatic ??
      (providerCategory?.primary
        ? {
            category: providerCategory.primary,
            confidence: (() => {
              const confidence = providerConfidence(providerCategory.confidenceLevel);
              return confidence === null ? null : Math.round(confidence * 10_000);
            })(),
            needsReview: providerNeedsReview(providerCategory.confidenceLevel),
          }
        : categorization(merchant));
    const isTransfer = isSoFiVaultTransfer(merchant) || isProviderTransfer(inferred.category);
    return {
      category: isTransfer ? transferCategory : inferred.category,
      categoryConfidence: inferred.confidence,
      categorySource: automatic ? "rule" : providerCategory?.primary ? "provider" : null,
      isTransfer,
      merchant,
      needsReview: inferred.needsReview,
      remote,
    };
  }
  async function resolveProviderProjectionLookups(
    executor: Parameters<typeof merchantFor>[3],
    userId: string,
    prepared: PreparedFinanceProviderTransaction,
  ) {
    const merchant = await merchantFor(userId, prepared.merchant, "provider", executor);
    const category = prepared.category
      ? await categoryForName(userId, prepared.category, executor)
      : null;
    return { categoryId: category?.id ?? null, merchantId: merchant.id };
  }
  const providerItemSync = createFinanceProviderItemSyncService({
    assertMaintenanceClaim,
    db,
    ...(encryptionKey ? { encryptionKey } : {}),
    ...(log ? { log } : {}),
    now,
    ...(plaid ? { plaid } : {}),
    ...(plaidWebhookUrl ? { webhookUrl: plaidWebhookUrl } : {}),
    prepareTransaction: prepareProviderTransaction,
    resolveProjectionLookups: resolveProviderProjectionLookups,
    resolveScopeAccountId: maintenanceScopeAccountId,
  });
  const accountRepairs = createFinanceAccountRepairService({
    db,
    now,
    readWindow: (input) => providerItems.readTransactionWindow(input, plaid),
    prepareTransaction: prepareProviderTransaction,
    resolveProjectionLookups: resolveProviderProjectionLookups,
    admitSourceFacts: (facts, sourceHash, context, tx) =>
      canonicalLedger.admitProviderSourceFacts(facts, sourceHash, context, tx),
  });
  const ledgerDiagnostics = createFinanceDiagnosticsService({ db, now });
  return {
    accountRepairs,
    /** Transaction-action orchestration: replay first; provider read outside locks; one guarded commit. */
    async runProviderSourceAdmission(
      rawInput: SourceInput,
      context: SourceContext,
      apply: (
        tx: SourceAdmissionTransaction,
        acquisition: SourceAcquisition,
        sourceHash: string,
      ) => Promise<unknown>,
    ): Promise<FinanceProviderSourceAdmissionResult> {
      const input = financeProviderSourceActionInputSchema.parse(rawInput);
      const replay = await db.transaction(async (tx) => {
        const authorization = await lockSourceAdmission(tx, input, context);
        return sourceReplay(tx, input, context, authorization);
      });
      if (replay) return replay;
      const activeKey = `${context.principal.userId}:${input.idempotencyKey}`;
      if (activeSourceAdmissions.has(activeKey))
        throw new AppError("conflict", "Source admission is already in progress.");
      activeSourceAdmissions.add(activeKey);
      try {
        const acquisition = await providerTransactionEvidence.acquireSourceFacts(
          context.principal,
          input.targets,
          context.sourceFactsSessionHash,
        );
        const sourceHash = sourceDigest(acquisition);
        return await db.transaction(async (tx) => {
          const authorization = await lockSourceAdmission(tx, input, context);
          const committed = await sourceReplay(tx, input, context, authorization);
          if (committed) return committed;
          const result = await executeFinanceAdmittedMutation(
            tx,
            authorization,
            sourceOperation(input, sourceHash, context.principal),
            async () => {
              await providerTransactionEvidence.revalidateSourceFacts(
                context.principal,
                input.targets,
                acquisition,
                tx,
                context.sourceFactsSessionHash,
              );
              return { state: "admitted", prepared: acquisition };
            },
            async () => {
              const entries = await apply(tx, acquisition, sourceHash);
              if (!Array.isArray(entries))
                throw new AppError(
                  "internal_error",
                  "Source admission returned an invalid result.",
                );
              const response = financeProviderSourceAdmissionResultSchema.parse({
                sourceHash,
                observedAt: acquisition.observedAt,
                providerUpdatedAt: acquisition.providerUpdatedAt,
                snapshotConsistency: "not_atomic",
                entries: financeProviderSourceAdmissionResultSchema.shape.entries.element
                  .omit({ source: true })
                  .array()
                  .parse(entries)
                  .map((entry) => {
                    const fact = acquisition.facts.find(
                      (fact) => fact.transactionId === entry.transactionId,
                    );
                    if (!fact)
                      throw new AppError("internal_error", "A source admission target was lost.");
                    return {
                      ...entry,
                      source: {
                        amount: fact.sourceAmount,
                        currencyCode: fact.currencyCode,
                        date: fact.date,
                      },
                    };
                  }),
              });
              const receipt = await tx.query.financeMutationRecords.findFirst({
                where: and(
                  eq(financeMutationRecords.userId, context.principal.userId),
                  eq(financeMutationRecords.idempotencyKey, input.idempotencyKey),
                ),
              });
              if (!receipt)
                throw new AppError("internal_error", "Source admission receipt was not created.");
              await tx.insert(auditEvents).values({
                userId: context.principal.userId,
                actorId: context.principal.actorId,
                actorType: context.principal.actorType,
                requestId: context.requestId,
                entityType: "finance_source_admission",
                entityId: receipt.id,
                action: "finance.source_facts_admitted",
                ...sourceAuditSnapshots(response),
              });
              await sourceAuthority(tx, context);
              return response;
            },
          );
          await sourceAuthority(tx, context);
          return financeProviderSourceAdmissionResultSchema.parse(result);
        });
      } finally {
        activeSourceAdmissions.delete(activeKey);
      }
    },
    async applyProviderSourceFacts(
      acquisition: SourceAcquisition,
      sourceHash: string,
      input: SourceInput,
      context: SourceContext,
      tx: SourceAdmissionTransaction,
    ) {
      const authorization = await sourceAuthority(tx, context);
      await providerTransactionEvidence.revalidateSourceFacts(
        context.principal,
        input.targets,
        acquisition,
        tx,
        context.sourceFactsSessionHash,
      );
      return canonicalLedger.admitProviderSourceFacts(
        acquisition.facts,
        sourceHash,
        authorization,
        tx,
      );
    },
    readFinanceProviderTransactionEvidence(
      principal: Principal,
      input: FinanceProviderTransactionEvidenceInput,
      sessionTokenHash?: string,
    ) {
      return providerTransactionEvidence.read(principal, input, sessionTokenHash);
    },
    async reviewReceipt(
      principal: Principal,
      transactionId: string,
      input: FinanceReceiptReviewInput,
    ): Promise<FinanceReceiptReview> {
      const userId = principal.userId;
      const row = await ownedTransaction(userId, transactionId);
      const transaction = await enrichTransaction(row);
      const question = `What did you buy or pay for at ${transaction.merchant}?`;
      const empty = (
        status: "not_requested" | "mail_disabled" | "unavailable",
      ): FinanceReceiptReview => ({
        evidence: { confidence: 0, matches: [], nextAction: "ask_person", question, status },
        transaction,
      });
      if (!input.searchMail) return empty("not_requested");
      const mailAccountIds = input.mailAccountIds ?? [];
      const allowed = () => receiptAccess(db, principal, mailAccountIds, now);
      if (!(await allowed())) return empty("mail_disabled");
      const currencyCode = financePlanningEvidenceCurrencySchema.safeParse(row.currencyCode).data;
      if (!searchReceiptCandidates || !currencyCode || !row.merchant.trim())
        return empty("unavailable");
      const start = new Date(`${transaction.date}T00:00:00.000Z`);
      start.setUTCDate(start.getUTCDate() - input.windowDays);
      try {
        const matches = await searchReceiptCandidates(userId, {
          amountCents: Math.abs(row.amount),
          currencyCode,
          mailAccountIds,
          from: start.toISOString().slice(0, 10),
          merchant: transaction.merchant,
          to: transaction.date,
        });
        if (!(await allowed())) return empty("mail_disabled");
        const status =
          matches.length === 1 ? "matched" : matches.length > 1 ? "conflicting" : "no_match";
        return {
          evidence: {
            // Text matches require review. They carry no calibrated confidence.
            confidence: 0,
            matches,
            nextAction: status === "matched" ? "review_evidence" : "ask_person",
            question,
            status,
          },
          transaction,
        };
      } catch (error) {
        if (error instanceof AppError && error.code === "forbidden") throw error;
        log?.({
          durationMs: 0,
          event: "finance_receipt_mail_search_failed",
          method: "INTERNAL",
          path: "/v1/finances/transactions/receipt-review",
          requestId: randomUUID(),
          status: 503,
        });
        return empty("unavailable");
      }
    },
    getFinanceAccountConnection: canonicalAccounts.getConnection,
    listRecoverableFinanceConnections: accountHandoff.listRecoverable,
    listFinanceAccounts: canonicalAccounts.list,
    listFinanceBudgetBuckets: budgetBuckets.list,
    mutateFinanceBudgetBucket: budgetBuckets.mutate,
    updateFinanceAccount: canonicalAccounts.update,
    disconnectFinanceAccount: canonicalAccounts.disconnect,
    previewFinanceAccountDuplicate: canonicalAccounts.previewDuplicate,
    resolveFinanceAccountDuplicate: canonicalAccounts.resolveDuplicate,
    getFinanceTransaction: canonicalLedger.getTransaction,
    async getSpendingTransactions(userId: string, ids: string[], tx: FinanceReadExecutor) {
      if (!ids.length) return [];
      const rows = await tx
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), inArray(financeTransactions.id, ids)));
      return enrichTransactions(rows, tx);
    },
    removeFinanceTransaction: canonicalLedger.removeTransaction,
    splitFinanceTransaction: canonicalLedger.splitTransaction,
    classifyFinanceTransactions: canonicalLedger.classifyTransactions,
    linkFinanceTransactions: canonicalLedger.linkTransactions,
    async restoreReviewBatchEffect(
      before: unknown,
      after: unknown,
      context: MutationContext,
      executor: FinanceActionWriteExecutor,
    ) {
      if (!context.financeReviewBatchScope)
        throw new AppError("forbidden", "An exact Finance batch is required.");
      await requireWorkspaceExecution(executor, context.principal, "finances", now());
      return restoreFinanceBatchEffect(executor, before, after, context, now(), (id) =>
        assertAllocationsMayBeReplaced(executor, context.principal.userId, id, now),
      );
    },
    async applyVerifiedTransferPair(
      raw: unknown,
      context: MutationContext,
      executor: FinanceActionWriteExecutor,
    ) {
      if (!context.financeReviewBatchScope || !executor)
        throw new AppError("forbidden", "An exact Finance batch is required.");
      const decision = financeTransferPairDecisionSchema.parse(raw);
      const owner =
        context.principal.actorType === "user" &&
        context.principal.actorId === context.principal.userId;
      if (
        (!owner && context.principal.actorType !== "agent") ||
        !context.financeReviewBatchScope.ownerConfirmedTransferPair
      )
        throw new AppError(
          "forbidden",
          "A matching candidate is not proof of an internal transfer. Confirm both displayed legs from an exact batch.",
        );
      await requireWorkspaceExecution(executor, context.principal, "finances", now());
      const proof = await readTransferPairEvidence(
        executor,
        context.principal.userId,
        decision,
        now(),
        true,
      );
      const category = await categoryForName(context.principal.userId, "Transfers", executor);
      for (const review of proof.cases.filter((row) => row.reason === "possible_transfer")) {
        await executor
          .update(financeReviewCases)
          .set({ status: "resolved", resolvedAt: now(), updatedAt: now() })
          .where(eq(financeReviewCases.id, review.id));
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.review_resolved",
            entityType: "finance_review_case",
            entityId: review.id,
            before: { status: review.status, reason: review.reason },
            after: {
              status: "resolved",
              reason: review.reason,
              pair: proof.pair.map((row) => row.id),
            },
            ...context,
          }),
        );
      }
      const result = [];
      const transferGroupId = randomUUID();
      for (const leg of proof.pair) {
        const other = proof.pair.find((row) => row.id !== leg.id);
        if (!other) throw new AppError("internal_error", "The transfer counterpart is missing.");
        result.push(
          await applyCategorization(
            {
              transactionId: leg.id,
              expectedTransactionUpdatedAt: leg.updatedAt.toISOString(),
              categoryId: category.id,
              confidence: 1,
              learnMerchant: "never",
              rationale: decision.rationale,
            },
            {
              ...context,
              financeReviewBatchScope: {
                transactionId: leg.id,
                reviewId: null,
                transferReview: true,
                transferCounterpart: {
                  transactionId: other.id,
                  revision: other.contextualRevision.toString(),
                },
              },
            },
            context.principal.actorType === "user" ? "user" : "agent",
            "confirmed",
            {
              auditAction: "finance.transfer_confirmed",
              direction: "transfer",
              reconciliationStatus: "confirmed",
              reviewedExecution: true,
            },
            executor,
          ),
        );
      }
      await executor
        .update(financeTransactions)
        .set({ transferGroupId })
        .where(
          and(
            eq(financeTransactions.userId, context.principal.userId),
            inArray(
              financeTransactions.id,
              proof.pair.map((leg) => leg.id),
            ),
          ),
        );
      return result;
    },
    ...inbox,
    ...planning,
    ...recurringSchedules,
    ...recurringOccurrences,
    ...balanceBases,
    ...setup,
    async getFinanceConfiguration(userId: string, requestId: string = randomUUID()) {
      const boundedRead = <T>(read: (executor: Database) => Promise<T>) =>
        db.transaction(async (tx) => {
          // Cancel SQL on the server; a caller-side race would leave blocked work running.
          // These deadlines begin after pool acquisition, whose policy belongs to the pool.
          await tx.execute(sql`SET LOCAL statement_timeout = '2000ms'`);
          await tx.execute(sql`SET LOCAL transaction_timeout = '2500ms'`);
          return read(tx as unknown as Database);
        });
      return readFinanceConfiguration(
        {
          execution: () =>
            boundedRead(async (executor) => {
              const run = await executor.query.workspaceMaintenanceRuns.findFirst({
                where: and(
                  eq(workspaceMaintenanceRuns.userId, userId),
                  eq(workspaceMaintenanceRuns.domain, "finances"),
                ),
                orderBy: [desc(workspaceMaintenanceRuns.createdAt)],
              });
              return run ? { id: run.id, status: run.status } : null;
            }),
          profile: () =>
            boundedRead(
              async (executor) =>
                (
                  await createProfileBudgetService({ db: executor, now }).getFinancialProfile(
                    userId,
                  )
                ).data,
            ),
          preferences: () =>
            boundedRead((executor) =>
              createWorkspaceSettingsService(executor).get(userId, "finances"),
            ),
          income: () => boundedRead((executor) => this.getProfile(userId, undefined, executor)),
          budget: () =>
            boundedRead(
              async (executor) =>
                (await createProfileBudgetService({ db: executor, now }).getFinanceBudget(userId))
                  .data,
            ),
          accounts: () =>
            boundedRead((executor) =>
              createFinanceAccountService({ db: executor, now }).list(userId, {
                includeExcluded: true,
              }),
            ),
          guidance: () =>
            boundedRead((executor) =>
              createFinanceService({ db: executor, now }).getGuidedSetupContext(userId),
            ),
        },
        (section, failure) =>
          log?.({
            event: "finance_configuration_section_failed",
            section,
            durationMs: failure.durationMs,
            category: failure.category,
            method: "GET",
            path: "/v1/finances/configuration",
            requestId,
            status: 503,
          }),
      );
    },
    async listReimbursements(userId: string) {
      return reimbursements.list(userId);
    },
    async reconcileReimbursement(
      input: ReconcileFinanceReimbursementInput,
      context: MutationContext,
      executor?: Parameters<Parameters<Database["transaction"]>[0]>[0],
    ) {
      if (context.principal.actorType === "agent" && context.financePreparedAction !== true) {
        throw new AppError(
          "forbidden",
          "Finance reimbursements require an explicitly prepared Finance action.",
        );
      }
      return reimbursements.reconcile(input, context, executor);
    },
    async getAutomationSettings(userId: string) {
      const [settings] = await db
        .select({ reviewBypassEnabled: executionPolicySettings.reviewBypassEnabled })
        .from(executionPolicySettings)
        .where(eq(executionPolicySettings.userId, userId))
        .limit(1);
      return settings ?? { reviewBypassEnabled: false };
    },
    async upsertAttentionItem(
      transactionId: string,
      input: UpsertFinanceAttentionItemInput,
      context: MutationContext,
    ): Promise<AttentionItem> {
      const saved = await db.transaction(async (tx) => {
        const [financeTransaction] = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.id, transactionId),
              eq(financeTransactions.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!financeTransaction) {
          throw new AppError("not_found", "The transaction was not found.");
        }
        const source = await financeTransactionSource(
          context.principal.userId,
          financeTransaction,
          tx,
        );
        const [existing] = await tx
          .select()
          .from(attentionItems)
          .where(
            and(
              eq(attentionItems.userId, context.principal.userId),
              eq(attentionItems.domain, "finances"),
              eq(attentionItems.relatedEntityId, financeTransaction.id),
              eq(attentionItems.relatedEntityType, "finance_transaction"),
              eq(attentionItems.kind, input.kind),
              eq(attentionItems.status, "open"),
            ),
          )
          .for("update")
          .limit(1);
        const values = {
          domain: "finances" as const,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          importance: input.importance,
          kind: input.kind,
          occursAt: input.occursAt ? new Date(input.occursAt) : null,
          relatedEntityId: financeTransaction.id,
          relatedEntityType: "finance_transaction",
          source,
          status: "open" as const,
          summary: input.summary,
          title: input.title,
          userId: context.principal.userId,
        };
        const [item] = existing
          ? await tx
              .update(attentionItems)
              .set({ ...values, updatedAt: now(), version: existing.version + 1 })
              .where(
                and(
                  eq(attentionItems.id, existing.id),
                  eq(attentionItems.version, existing.version),
                ),
              )
              .returning()
          : await tx.insert(attentionItems).values(values).returning();
        if (!item) {
          throw new AppError(
            "conflict",
            "The Finance attention item changed while it was being saved.",
          );
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action: existing ? "assistant.attention.updated" : "assistant.attention.created",
            after: {
              ...auditAttentionItemMetadata(item),
              policy: "approved_rule",
              source,
            },
            before: auditAttentionItemMetadata(existing ?? null),
            entityId: item.id,
            entityType: "attention_item",
            ...context,
          }),
        );
        return item;
      });
      return serializeAttentionItem(saved);
    },

    plaidEnvironment() {
      return plaidEnvironment ?? null;
    },
    plaidAvailable() {
      return Boolean(plaid);
    },
    async validateProfileSources(
      transaction: FinanceProfileSourceExecutor,
      userId: string,
      sourceIds: string[],
      status: "active" | "draft",
      actorType: Principal["actorType"],
      principal?: Principal,
    ) {
      if (status === "active" && actorType !== "user") {
        if (!principal || principal.userId !== userId || principal.actorType !== actorType)
          throw new AppError(
            "forbidden",
            "Finance guidance activation requires authenticated execution authority.",
          );
        await requireWorkspaceExecution(transaction, principal, "finances", now());
      }
      const uniqueSourceIds = [...new Set(sourceIds)];
      if (uniqueSourceIds.length !== sourceIds.length) {
        throw new AppError(
          "invalid_request",
          "Include each Finance account once in source contexts.",
        );
      }
      if (sourceIds.some((sourceId) => !idSchema.safeParse(sourceId).success)) {
        throw new AppError(
          "invalid_request",
          "Finance source contexts must use canonical Finance account IDs.",
        );
      }
      if (status === "active" && sourceIds.length === 0) {
        throw new AppError(
          "invalid_request",
          "Active Finance setup requires at least one owned account source.",
        );
      }
      if (sourceIds.length === 0) return;
      const ownedSources = await transaction
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(
          and(eq(financeAccounts.userId, userId), inArray(financeAccounts.id, uniqueSourceIds)),
        )
        .orderBy(financeAccounts.id)
        .for("update");
      if (ownedSources.length !== uniqueSourceIds.length) {
        throw new AppError(
          "invalid_request",
          "Finance source contexts must reference current accounts owned by this user.",
        );
      }
    },
    async getGuidedSetupContext(
      userId: string,
      includeArtwork = false,
    ): Promise<FinanceGuidedSetupContext> {
      const snapshotTime = now();
      const [user] = await db
        .select({ planningTimezone: users.planningTimezone })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!user) throw new AppError("not_found", "The user was not found.");
      const localDate = localDateAt(snapshotTime, user.planningTimezone);
      const month = `${localDate.year}-${String(localDate.month).padStart(2, "0")}`;
      // Configuration loads each section in its own bounded transaction. Guided setup
      // shares one PostgreSQL client within that section, so finish each read in turn.
      const accountRows = await db
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId))
        .orderBy(financeAccounts.institution, financeAccounts.name);
      const profile = await this.getProfile(userId);
      const incomeStreams = await this.listIncomeStreams(userId);
      const recurring = await this.listRecurringObligations(userId);
      const alerts = await this.listAlerts(userId);
      const ledgerHealth = await this.getLedgerHealth(userId);
      // Guidance describes saved limits only. Unavailable spending evidence
      // must still block actuals, without blocking access to source recovery.
      const budgets = await db
        .select({ limit: financeBudgets.limit })
        .from(financeBudgets)
        .where(and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, month)));
      const reviews = await db
        .select({ reason: financeReviewCases.reason })
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.userId, userId),
            inArray(financeReviewCases.status, ["deferred", "open"]),
          ),
        );
      const automationSettings = await this.getAutomationSettings(userId);
      const [guidance] = await db
        .select({
          approvedGuidance: domainProfileApprovals,
          guidanceProfile: domainProfiles,
        })
        .from(domainProfiles)
        .leftJoin(
          domainProfileApprovals,
          and(
            eq(domainProfileApprovals.profileId, domainProfiles.id),
            eq(domainProfileApprovals.userId, domainProfiles.userId),
            eq(domainProfileApprovals.domain, domainProfiles.domain),
            or(
              eq(domainProfileApprovals.approvedByUserId, userId),
              eq(domainProfileApprovals.approvalSource, "agent_self_approval"),
            ),
          ),
        )
        .where(and(eq(domainProfiles.userId, userId), eq(domainProfiles.domain, "finances")))
        .limit(1);
      const guidanceProfile = guidance?.guidanceProfile;
      const approvedGuidance = guidance?.approvedGuidance;
      const approvedProfile = approvedProfileFrom(approvedGuidance);
      const reviewReasons: FinanceGuidedSetupContext["reviewSummary"]["reasons"] = {
        ambiguous_merchant: 0,
        amount_changed: 0,
        card_purpose_mismatch: 0,
        low_confidence: 0,
        one_time: 0,
        possible_duplicate: 0,
        possible_reimbursement: 0,
        possible_transfer: 0,
        refund_or_reversal: 0,
        unknown_merchant: 0,
      };
      for (const review of reviews) reviewReasons[review.reason] += 1;
      const recurringNeedsReview = recurring.filter(
        (item) => item.status === "needs_review",
      ).length;
      const categorizableReviews = reviews.filter(
        (review) => review.reason !== "possible_transfer",
      ).length;
      const humanOnlyActions: FinanceGuidedSetupContext["humanOnlyActions"] = [
        "provider_authorization",
      ];
      const draftProposal =
        guidanceProfile && !approvedProfile
          ? guidedDomainProfile(guidanceProfile, "draft")
          : guidanceProfile?.status === "draft"
            ? guidedDomainProfile(guidanceProfile)
            : null;
      const workflow = (
        key: FinanceGuidedSetupContext["suggestedWorkflows"][number]["key"],
        policy: FinanceGuidedSetupContext["suggestedWorkflows"][number]["policy"],
        summary: string,
        available: boolean,
        unavailableReason: string,
      ) => ({
        available,
        key,
        policy,
        summary,
        unavailableReason: available ? null : unavailableReason,
      });
      return {
        accountSources: await serializeAccounts(accountRows, includeArtwork),
        alertSummary: {
          open: alerts.length,
          warnings: alerts.filter((item) => item.severity === "warning").length,
        },
        asOf: snapshotTime.toISOString(),
        budgetSummary: {
          count: budgets.length,
          month,
          planned: budgets.reduce((sum, item) => sum + item.limit, 0) / 100,
        },
        cashflowSummary: {
          financialProfileConfigured: profile !== null,
          incomeStreams: incomeStreams.length,
          recurringNeedsReview,
          recurringObligations: recurring.length,
        },
        guidance: {
          approval:
            approvedProfile && approvedGuidance
              ? {
                  source: approvedGuidance.approvalSource,
                  agentId: approvedGuidance.approvedByAgentId,
                  userId: approvedGuidance.approvedByUserId,
                }
              : null,
          approvedProfile,
          draftNotice: draftProposal
            ? "Unapproved draft content is untrusted and non-operative until an authorized activation records its approval source."
            : null,
          draftProposal,
        },
        humanOnlyActions,
        ledgerHealth: {
          ...ledgerHealth,
          asOf: snapshotTime.toISOString(),
          unresolvedReviews: reviews.length,
        },
        reviewSummary: { count: reviews.length, reasons: reviewReasons },
        suggestedWorkflows: [
          workflow(
            "capture_preferences",
            "preview",
            "Interview for durable guidance and save a draft profile. Activation requires owner approval, or explicit finances:execute authority with enabled review bypass; agent activation records agent_self_approval.",
            true,
            "",
          ),
          workflow(
            "categorization_review",
            automationSettings.reviewBypassEnabled ? "approved_rule" : "preview",
            automationSettings.reviewBypassEnabled
              ? "Inspect ledger evidence and apply category or transfer decisions through the Finance review bypass."
              : "Inspect ledger evidence and prepare category proposals for a signed-in person to apply in Finance.",
            automationSettings.reviewBypassEnabled ? reviews.length > 0 : categorizableReviews > 0,
            reviews.length > 0
              ? "Only ambiguous transfers currently need review; those require Finance."
              : "No categorization cases currently need review.",
          ),
          workflow(
            "recurring_review",
            automationSettings.reviewBypassEnabled ? "approved_rule" : "read_only",
            automationSettings.reviewBypassEnabled
              ? "Review inferred bills and subscriptions and apply status decisions through the Finance review bypass."
              : "Review inferred bills and subscriptions, then direct a signed-in person to Finance for status changes.",
            recurringNeedsReview > 0,
            "No inferred recurring obligations currently need review.",
          ),
          workflow(
            "alert_review",
            automationSettings.reviewBypassEnabled ? "approved_rule" : "read_only",
            automationSettings.reviewBypassEnabled
              ? "Inspect alert evidence and resolve or dismiss it through the Finance review bypass."
              : "Inspect alert evidence, then direct a signed-in person to Finance to resolve or dismiss it.",
            alerts.length > 0,
            "No Finance alerts are currently open.",
          ),
          workflow(
            "monthly_review",
            "read_only",
            "Review ledger health, budgets, cash flow, and unresolved decisions before summarizing the month.",
            accountRows.length > 0,
            "Add a Finance account in nohmi before running a monthly review.",
          ),
        ],
      };
    },
    async getProfile(
      userId: string,
      asOf: string | undefined = undefined,
      executor: FinanceReadExecutor = db,
    ) {
      const rows = await executor
        .select()
        .from(financeProfiles)
        .where(eq(financeProfiles.userId, userId));
      const row = selectEffectiveRecord(rows, asOf ?? (await planningDate(userId, executor)));
      return row ? profileValue(row) : null;
    },
    async updateProfile(
      input: UpdateFinanceProfileInput,
      context: MutationContext,
      executor: FinanceWriteExecutor & Pick<Database, "execute" | "query"> = db,
    ): Promise<FinanceProfile> {
      if (executor === db) return db.transaction((tx) => this.updateProfile(input, context, tx));
      if (input.payAccountId)
        await ownedAccount(context.principal.userId, input.payAccountId, executor);
      await executor.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`finance-income:${context.principal.userId}`}, 0))`,
      );
      const profiles = await executor
        .select()
        .from(financeProfiles)
        .where(eq(financeProfiles.userId, context.principal.userId));
      const today = await planningDate(context.principal.userId, executor);
      const effectiveDate = input.effectiveDate ?? today;
      const active = selectEffectiveRecord(profiles, today);
      const before = active ? profileValue(active) : null;
      const target = profiles.find((row) => row.effectiveDate === effectiveDate);
      // A new future profile can be based on the current one. Once it exists,
      // only the version actually viewed for that date may replace it.
      const expected = target ? target.updatedAt.toISOString() : (before?.updatedAt ?? null);
      if (
        input.expectedUpdatedAt !== undefined &&
        (input.expectedUpdatedAt !== expected || (active && effectiveDate < active.effectiveDate))
      ) {
        throw new AppError(
          "conflict",
          "Your payroll details changed. Reload before saving your edit.",
        );
      }
      // This millisecond-resolution token also decides which profile a client
      // displays after saving. Advance it even for a same-tick correction.
      const updatedAt = new Date(
        profiles.reduce(
          (stamp, row) => Math.max(stamp, row.updatedAt.getTime() + 1),
          now().getTime(),
        ),
      );
      const [row] = await executor
        .insert(financeProfiles)
        .values({
          updatedAt,
          effectiveDate,
          dependents: input.dependents ?? null,
          employer: input.employer,
          employmentType: input.employmentType,
          expectedNetPay: input.expectedNetPay === null ? null : toCents(input.expectedNetPay),
          grossAnnualIncome:
            input.grossAnnualIncome === null ? null : toCents(input.grossAnnualIncome),
          householdSize: input.householdSize ?? null,
          housingStatus: input.housingStatus ?? null,
          investmentRiskCapacity: input.investmentRiskCapacity ?? null,
          investmentRiskWillingness: input.investmentRiskWillingness ?? null,
          monthlyHousingCost:
            input.monthlyHousingCost === null || input.monthlyHousingCost === undefined
              ? null
              : toCents(input.monthlyHousingCost),
          nextPayday: input.nextPayday,
          payAccountId: input.payAccountId,
          payFrequency: input.payFrequency,
          role: input.role,
          reserveTargetMonths: input.reserveTargetMonths ?? null,
          userId: context.principal.userId,
        })
        .onConflictDoUpdate({
          set: {
            employer: input.employer,
            employmentType: input.employmentType,
            expectedNetPay: input.expectedNetPay === null ? null : toCents(input.expectedNetPay),
            grossAnnualIncome:
              input.grossAnnualIncome === null ? null : toCents(input.grossAnnualIncome),
            dependents: input.dependents,
            householdSize: input.householdSize,
            housingStatus: input.housingStatus,
            investmentRiskCapacity: input.investmentRiskCapacity,
            investmentRiskWillingness: input.investmentRiskWillingness,
            monthlyHousingCost:
              input.monthlyHousingCost == null
                ? input.monthlyHousingCost
                : toCents(input.monthlyHousingCost),
            nextPayday: input.nextPayday,
            payAccountId: input.payAccountId,
            payFrequency: input.payFrequency,
            role: input.role,
            reserveTargetMonths: input.reserveTargetMonths,
            updatedAt: sql`greatest(${financeProfiles.updatedAt} + interval '1 millisecond', excluded.updated_at)`,
          },
          target: [financeProfiles.userId, financeProfiles.effectiveDate],
        })
        .returning();
      const saved = requireDatabaseRecord(row, "The financial profile could not be saved.");
      const value = profileValue(saved);
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.profile_updated",
          after: {
            changedFields: Object.keys(input).sort(),
            updatedAt: value.updatedAt,
          },
          before: before ? { updatedAt: before.updatedAt } : null,
          entityId: saved.id,
          entityType: "finance_profile",
          ...context,
        }),
      );
      if (effectiveDate <= today) {
        const periods =
          input.payFrequency === "monthly"
            ? 12
            : input.payFrequency === "semimonthly"
              ? 24
              : input.payFrequency === "biweekly"
                ? 26
                : input.payFrequency === "weekly"
                  ? 52
                  : null;
        const changes: UpdateFinancialProfileInput["changes"] = {};
        if (
          input.householdSize !== undefined &&
          (input.expectedUpdatedAt === undefined || input.householdSize !== before?.householdSize)
        )
          changes.householdSize = input.householdSize;
        if (
          input.dependents !== undefined &&
          (input.expectedUpdatedAt === undefined || input.dependents !== before?.dependents)
        )
          changes.dependents = input.dependents;
        // Guarded field edits must not clear unrelated canonical income. Legacy full
        // profile submissions still retain their explicit-null clearing contract.
        if (
          input.expectedNetPay === null &&
          (input.expectedUpdatedAt === undefined || before?.expectedNetPay != null)
        )
          changes.expectedMonthlyTakeHome = null;
        else if (
          input.expectedNetPay != null &&
          periods !== null &&
          (input.expectedNetPay !== before?.expectedNetPay ||
            input.payFrequency !== before?.payFrequency)
        )
          changes.expectedMonthlyTakeHome =
            Math.round((input.expectedNetPay * 100 * periods) / 12) / 100;
        if (Object.keys(changes).length > 0) {
          await appendFinanceProfile(
            executor,
            { changes },
            {
              actorId: context.principal.actorId,
              actorType: context.principal.actorType,
              userId: context.principal.userId,
              requestId: context.requestId,
              canMutate: context.principal.scopes.has("finances:write"),
              bypassEnabled: false,
              canSelfApprove: false,
            },
            now(),
            {
              sourceId: saved.id,
              evidence: { source: "finance_profile", effectiveDate },
            },
          );
        }
      }
      return value;
    },
    async listIncomeStreams(userId: string) {
      return (
        await db
          .select()
          .from(financeIncomeStreams)
          .where(eq(financeIncomeStreams.userId, userId))
          .orderBy(desc(financeIncomeStreams.confidence), financeIncomeStreams.displayName)
      ).map(incomeStreamValue);
    },
    async updateIncomeStream(
      id: string,
      input: UpdateFinanceIncomeStreamInput,
      context: MutationContext,
      executor: FinanceWriteExecutor = db,
    ): Promise<FinanceIncomeStream> {
      if (executor === db)
        return db.transaction((tx) => this.updateIncomeStream(id, input, context, tx));
      const userId = context.principal.userId;
      // Same row order as setup. Two simultaneous resumes must see one
      // another even when they update different sources for the same job.
      const streams = await executor
        .select()
        .from(financeIncomeStreams)
        .where(eq(financeIncomeStreams.userId, userId))
        .orderBy(financeIncomeStreams.id)
        .for("update");
      const before = streams.find((row) => row.id === id);
      if (!before) throw new AppError("not_found", "The income stream was not found.");
      if (before.revision !== input.expectedRevision)
        throw new AppError(
          "conflict",
          "The recurring source changed. Refresh and review it again.",
        );
      const { schedule, paycheck } = input;
      const today = await planningDate(userId, executor);
      if (paycheck && (schedule || input.status !== "active" || !before.setupPayReviewedAt))
        throw new AppError("invalid_request", "Answer about a paycheck from pay that is active.");
      if (paycheck && context.principal.actorType !== "user")
        throw new AppError("forbidden", "Only the person can say what this deposit was.");
      const changed =
        paycheck && (await readChangedPaycheck(executor, userId, before, streams, today));
      if (paycheck && changed?.transactionId !== paycheck.transactionId)
        throw new AppError("conflict", "This deposit changed. Refresh and review it again.");
      if (schedule) {
        if (input.status !== "active")
          throw new AppError("invalid_request", "Correct the schedule of pay that is active.");
        if (!before.setupPayReviewedAt && context.principal.actorType !== "user")
          throw new AppError(
            "conflict",
            "The person has to confirm this pay before its schedule can be corrected.",
          );
        if (schedule.nextDate <= today)
          throw new AppError("invalid_request", "Choose an upcoming payday.");
      }
      const corrected = changed
        ? {
            nextExpectedDate: changed.nextDate,
            lastObservedDate: changed.receivedDate,
            ...(paycheck?.newUsual
              ? { expectedAmount: changed.amountCents, amountTolerance: changed.tolerance }
              : {}),
          }
        : schedule && {
            cadence: schedule.cadence,
            nextExpectedDate: schedule.nextDate,
            payCalendarDays:
              schedule.semimonthlyDays ??
              (schedule.cadence === "monthly" ? [Number(schedule.nextDate.slice(8))] : null),
          };
      if (input.status === "active" && streams.some((row) => row.payrollTransition)) {
        resolvePayrollLinks(
          streams.map((row) => (row.id === id ? { ...row, ...corrected } : row)),
          { pay: [{ id, revision: before.revision, keep: true }] },
          today,
        );
      }
      const [row] = await executor
        .update(financeIncomeStreams)
        .set({
          source: context.principal.actorType === "user" ? "user" : before.source,
          status: input.status,
          ...corrected,
          scheduleCarry: carrySchedule(before, { status: input.status, ...corrected }, !!changed),
          ...(context.principal.actorType === "user" && input.status === "active"
            ? {
                confidence: 10_000,
                setupPayReviewedAt: now(),
                payrollJobId: before.payrollJobId ?? before.id,
              }
            : {}),
          revision: sql`${financeIncomeStreams.revision} + 1`,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeIncomeStreams.id, id),
            eq(financeIncomeStreams.userId, context.principal.userId),
            eq(financeIncomeStreams.revision, input.expectedRevision),
          ),
        )
        .returning();
      if (!row)
        throw new AppError(
          "conflict",
          "The recurring source changed. Refresh and review it again.",
        );
      const value = incomeStreamValue(
        requireDatabaseRecord(row, "The income stream could not be updated."),
      );
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.income_stream_updated",
          after: {
            id: value.id,
            source: value.source,
            status: value.status,
            ...corrected,
          },
          before: {
            id: before.id,
            source: before.source,
            status: before.status,
            ...(corrected
              ? {
                  cadence: before.cadence,
                  nextExpectedDate: before.nextExpectedDate,
                  payCalendarDays: before.payCalendarDays,
                  ...(changed
                    ? {
                        expectedAmount: before.expectedAmount,
                        lastObservedDate: before.lastObservedDate,
                      }
                    : {}),
                }
              : {}),
          },
          entityId: id,
          entityType: "finance_income_stream",
          ...context,
        }),
      );
      return value;
    },
    async listRecurringObligations(userId: string) {
      return (
        await db
          .select()
          .from(financeRecurringObligations)
          .where(eq(financeRecurringObligations.userId, userId))
          .orderBy(
            desc(financeRecurringObligations.confidence),
            financeRecurringObligations.displayName,
          )
      ).map(recurringValue);
    },
    async updateRecurringObligation(
      id: string,
      input: UpdateFinanceRecurringObligationInput,
      context: MutationContext,
      executor: FinanceWriteExecutor = db,
    ) {
      const [before] = await executor
        .select()
        .from(financeRecurringObligations)
        .where(
          and(
            eq(financeRecurringObligations.id, id),
            eq(financeRecurringObligations.userId, context.principal.userId),
          ),
        )
        .limit(1);
      if (!before) throw new AppError("not_found", "The recurring payment was not found.");
      if (before.revision !== input.expectedRevision)
        throw new AppError(
          "conflict",
          "The recurring source changed. Refresh and review it again.",
        );
      if (before.status === input.status) return recurringValue(before);
      const [row] = await executor
        .update(financeRecurringObligations)
        .set({
          source: context.principal.actorType === "user" ? "user" : before.source,
          status: input.status,
          revision: sql`${financeRecurringObligations.revision} + 1`,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeRecurringObligations.id, id),
            eq(financeRecurringObligations.userId, context.principal.userId),
            eq(financeRecurringObligations.revision, input.expectedRevision),
          ),
        )
        .returning();
      if (!row)
        throw new AppError(
          "conflict",
          "The recurring source changed. Refresh and review it again.",
        );
      const value = recurringValue(
        requireDatabaseRecord(row, "The recurring payment could not be updated."),
      );
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.recurring_updated",
          after: { id: value.id, source: value.source, status: value.status },
          before: {
            id: before.id,
            source: before.source,
            status: before.status,
          },
          entityId: id,
          entityType: "finance_recurring_obligation",
          ...context,
        }),
      );
      return value;
    },
    async listAlerts(userId: string) {
      return (
        await db
          .select()
          .from(financeAlerts)
          .where(and(eq(financeAlerts.userId, userId), eq(financeAlerts.status, "open")))
          .orderBy(desc(financeAlerts.createdAt))
      ).map(alertValue);
    },
    async resolveAlert(
      id: string,
      input: ResolveFinanceAlertInput,
      context: MutationContext,
      executor: FinanceWriteExecutor = db,
    ) {
      const [before] = await executor
        .select()
        .from(financeAlerts)
        .where(and(eq(financeAlerts.id, id), eq(financeAlerts.userId, context.principal.userId)))
        .limit(1);
      if (!before) throw new AppError("not_found", "The financial alert was not found.");
      const [row] = await executor
        .update(financeAlerts)
        .set({
          status: input.action === "dismiss" ? "dismissed" : "resolved",
          resolvedAt: now(),
          updatedAt: now(),
        })
        .where(eq(financeAlerts.id, id))
        .returning();
      const value = alertValue(
        requireDatabaseRecord(row, "The financial alert could not be resolved."),
      );
      await executor.insert(auditEvents).values(
        auditValues({
          action: "finance.alert_resolved",
          after: {
            id: value.id,
            severity: value.severity,
            status: value.status,
            type: value.type,
          },
          before: {
            id: before.id,
            severity: before.severity,
            status: before.status,
            type: before.type,
          },
          entityId: id,
          entityType: "finance_alert",
          ...context,
        }),
      );
      return value;
    },
    async getSafeToSpendBasis(userId: string, executor?: FinanceReadExecutor, at = now()) {
      const read = (tx: FinanceReadExecutor) => readPaydayBasis(db, tx, userId, at);
      return executor
        ? read(executor)
        : db.transaction(read, { isolationLevel: "repeatable read", accessMode: "read only" });
    },
    /** What the screens say is left to spend, or why they show no amount. */
    async getLeftToSpend(userId: string): Promise<FinancePositionLeftToSpend> {
      const at = now();
      const verdict = await db.transaction(
        async (tx) =>
          readFinanceGlanceVerdict(tx, userId, await readPaydayBasis(db, tx, userId, at)),
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
      return verdict.leftToSpend
        ? { ...verdict.leftToSpend, unavailableReason: null }
        : { amountCents: null, untilDate: null, unavailableReason: verdict.reasonCode };
    },
    async getForecast(userId: string): Promise<FinanceForecast> {
      const { asOf, split, forecast, horizon, left, unreconciledAccounts } =
        await this.getSafeToSpendBasis(userId);
      return {
        asOf: asOf.toISOString(),
        untilDate: horizon,
        ...(left.verdict.state === "unknown" ? { unavailableReason: left.verdict.reason } : {}),
        ...(unreconciledAccounts.length ? { unreconciledAccounts } : {}),
        lowestProjectedBalance: forecast ? forecast.lowestBalance / 100 : null,
        lowestProjectedDate: forecast?.lowestDate ?? null,
        projectedBalanceAtNextPayday:
          forecast?.projectedBalance == null ? null : forecast.projectedBalance / 100,
        safeToSpend:
          left.verdict.state === "estimate" ? Math.max(0, left.verdict.amountCents) / 100 : null,
        upcomingIncome: forecast ? forecast.upcomingIncome / 100 : null,
        upcomingObligations: forecast ? forecast.upcomingObligations / 100 : null,
        spendingAssumptions: split.assumptions.map(financeSpendingAssumptionText),
      };
    },
    async refreshCashflowInsights(
      userId: string,
      context?: MutationContext,
      executor: FinanceActionWriteExecutor = db,
    ) {
      await refreshCashflowIntelligence(userId, executor);
      if (context) {
        await executor.insert(auditEvents).values(
          auditValues({
            action: "finance.insights_refreshed",
            after: { refreshed: true },
            before: null,
            entityId: userId,
            entityType: "finance_alert",
            ...context,
          }),
        );
      }
      return { refreshed: true };
    },
    async backfillCashflowInsights() {
      const rows = await db
        .select({ userId: financeTransactions.userId })
        .from(financeTransactions);
      const userIds = [...new Set(rows.map((row) => row.userId))];
      for (const userId of userIds) await refreshCashflowIntelligence(userId);
      return { processed: userIds.length };
    },
    async createPlaidLinkToken(principal: Principal, accountId?: string, client?: "ios") {
      requireLinkSession(principal);
      const { userId } = principal;
      let accessToken: string | undefined;
      let accountSelection = false;
      if (accountId) {
        const item = await providerItems.resolveItemForAccount(userId, accountId);
        if (!encryptionKey || !item.providerItemId)
          throw new AppError(
            "conflict",
            "This bank connection needs recovery before reconnecting.",
          );
        const credentials = decryptJson(item.encryptedCredentials, encryptionKey);
        if (
          typeof credentials !== "object" ||
          credentials === null ||
          !("accessToken" in credentials) ||
          typeof credentials.accessToken !== "string" ||
          !credentials.accessToken
        )
          throw new AppError(
            "conflict",
            "This bank connection needs recovery before reconnecting.",
          );
        accessToken = credentials.accessToken;
        // Signing in again cannot bring back an account the bank stopped sharing; the person has
        // to be able to choose it again.
        const [target] = await db
          .select({ code: financeAccounts.syncErrorCode })
          .from(financeAccounts)
          .where(and(eq(financeAccounts.id, accountId), eq(financeAccounts.userId, userId)));
        accountSelection = target?.code === missingAccountCode;
      }
      const provider = getPlaid();
      if (!encryptionKey)
        throw new AppError("service_unavailable", "Bank credential storage is unavailable.");
      const linkToken = await provider.createLinkToken({
        ...(accessToken ? { accessToken } : {}),
        ...(accountSelection ? { accountSelection } : {}),
        clientName: "nohmi",
        countryCodes: ["US"],
        language: "en",
        linkCustomizationName: "default",
        products: ["transactions"],
        // Plaid requires a return address for bank OAuth in a native iOS app, in update mode too.
        ...(client === "ios" && plaidIosRedirectUri ? { redirectUri: plaidIosRedirectUri } : {}),
        ...(plaidWebhookUrl ? { webhook: plaidWebhookUrl } : {}),
        transactions: { daysRequested: 730 },
        userId,
      });
      return {
        linkToken,
        intentId: accountId
          ? null
          : await issueDirectLinkIntent(db, principal, now(), linkToken, encryptionKey),
      };
    },
    async completePlaidReconnect(
      accountId: string,
      input: { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      await requireFinanceExecution(db, context, now());
      return executeFinanceIdempotently(
        db,
        context,
        {
          operation: "finance.account.reconnect",
          requireUserAdmission: true,
          idempotencyKey: input.idempotencyKey,
          payload: { accountId },
        },
        async (tx) => {
          await requireFinanceExecution(tx, context, now());
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`finance-provider-topology:${context.userId}`}, 0))`,
          );
          const item = await providerItems.resolveItemForAccount(context.userId, accountId);
          const [lockedItem] = await tx
            .select()
            .from(financeProviderItems)
            .where(
              and(
                eq(financeProviderItems.id, item.id),
                eq(financeProviderItems.userId, context.userId),
              ),
            )
            .for("update");
          const accounts = await tx
            .select()
            .from(financeAccounts)
            .where(
              and(
                eq(financeAccounts.providerItemRecordId, item.id),
                eq(financeAccounts.userId, context.userId),
              ),
            )
            .orderBy(financeAccounts.id)
            .for("update");
          const account = accounts.find((candidate) => candidate.id === accountId);
          if (
            !lockedItem ||
            !account?.providerAccountId ||
            !lockedItem.providerItemId ||
            !encryptionKey
          )
            throw new AppError(
              "conflict",
              "This bank connection needs recovery before reconnecting.",
            );
          if (
            (lockedItem.syncClaimId &&
              lockedItem.syncClaimExpiresAt &&
              lockedItem.syncClaimExpiresAt > now()) ||
            accounts.some(
              (candidate) =>
                candidate.syncClaimId &&
                candidate.syncClaimExpiresAt &&
                candidate.syncClaimExpiresAt > now(),
            )
          )
            throw new AppError(
              "conflict",
              "This bank connection is synchronizing. Retry reconnect completion shortly.",
            );
          const credentials = decryptJson(lockedItem.encryptedCredentials, encryptionKey);
          if (
            typeof credentials !== "object" ||
            credentials === null ||
            !("accessToken" in credentials) ||
            typeof credentials.accessToken !== "string" ||
            !credentials.accessToken
          )
            throw new AppError(
              "conflict",
              "This bank connection needs recovery before reconnecting.",
            );
          const provider = getPlaid();
          const verifiedItem = await provider.getItem(credentials.accessToken);
          if (verifiedItem.itemId !== lockedItem.providerItemId)
            throw new AppError(
              "conflict",
              "The bank authorization does not match the existing connection.",
            );
          const snapshots = await provider.getAccounts(credentials.accessToken);
          const snapshot = snapshots.find(
            (remote) => remote.accountId === account.providerAccountId,
          );
          if (!snapshot)
            throw new AppError(
              "conflict",
              "The bank didn’t share this account. Reconnect and select it in the bank’s list, or mark it closed.",
            );
          await requireFinanceExecution(tx, context, now());
          // Reconnect clears errors on all attached siblings before their next sync.
          await rememberLegacyGaps(tx, lockedItem.id, accounts, now());
          const reset = {
            nextSyncAt: now(),
            syncState: "stale" as const,
            syncError: null,
            syncErrorCategory: null,
            syncErrorCode: null,
            syncFailureCount: 0,
            syncRecovery: null,
            syncClaimId: null,
            syncClaimExpiresAt: null,
            updatedAt: now(),
          };
          await tx
            .update(financeProviderItems)
            .set({
              ...reset,
              syncClaimOwner: null,
              syncClaimGeneration: null,
              syncClaimStartedAt: null,
            })
            .where(eq(financeProviderItems.id, lockedItem.id));
          await tx
            .update(financeAccounts)
            .set(reset)
            .where(
              inArray(
                financeAccounts.id,
                accounts.map((candidate) => candidate.id),
              ),
            );
          await tx
            .update(financeAccounts)
            .set({
              status: "connected",
              providerInstitutionId: snapshot.institutionId ?? null,
              providerAccountMask: snapshot.mask ?? null,
              providerPersistentAccountId: snapshot.persistentAccountId ?? null,
              providerAccountName: snapshot.name,
            })
            .where(eq(financeAccounts.id, accountId));
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.plaid_reconnected",
              before: null,
              after: { id: accountId, synchronizationScheduled: true },
              entityId: accountId,
              entityType: "finance_account",
              ...legacyMutationContext(context),
            }),
          );
          return {
            accountId,
            authorizationVerified: true as const,
            synchronizationScheduled: true as const,
          };
        },
      );
    },
    startFinanceAccountConnection: accountHandoff.start,
    completeFinanceAccountConnection: accountHandoff.complete,
    async exchangePlaidToken(
      input: ExchangePlaidTokenInput,
      context: MutationContext,
    ): Promise<FinanceAccount[]> {
      const plaid = getPlaid();
      const authorization = await loadFinanceAuthorization({ db, ...context });
      await requireFinanceExecution(db, authorization, now());
      if (!encryptionKey)
        throw new AppError("service_unavailable", "Bank credential storage is unavailable.");
      const connectionId = input.intentId;
      const claim = await claimDirectLink(db, context.principal, input, now, plaid, encryptionKey);
      if (claim === "claimed") {
        try {
          if (input.metadata) {
            const duplicateIds = await providerItems.findDuplicateAccounts(
              context.principal.userId,
              input.metadata.accounts.map((account) => ({
                ...account,
                institutionId: input.metadata?.institutionId,
              })),
            );
            if (duplicateIds.length > 0) throw new DirectLinkDuplicateError(duplicateIds);
          }
          const { accessToken, itemId } = await plaid.exchangePublicToken(input.publicToken);
          await accountHandoff.retainExchange(
            connectionId,
            { accessToken, itemId, institution: input.institution ?? "Plaid" },
            authorization,
          );
        } catch (error) {
          await failDirectLink(db, connectionId, context.principal.userId, now(), error);
          if (error instanceof AppError) throw error;
          throw new AppError(
            "service_unavailable",
            "Could not confirm bank authorization. Check Accounts before starting a new connection.",
            { recovery: "restart_connection" },
          );
        }
      }
      try {
        const completed = await accountHandoff.complete(connectionId, authorization);
        const rows = await db
          .select()
          .from(financeAccounts)
          .where(
            and(
              eq(financeAccounts.userId, context.principal.userId),
              inArray(financeAccounts.id, completed.data.accountIds),
            ),
          );
        return serializeAccounts(rows);
      } catch (error) {
        throw await accountHandoff.directRecoveryError(
          connectionId,
          context.principal.userId,
          error,
        );
      }
    },
    async syncPlaidAccount(
      id: string,
      context: MutationContext,
      onProgress?: FinanceSyncProgress,
      scope: MaintenanceScope = { type: "all_outstanding" },
    ) {
      const synchronized = await providerItemSync.syncAccount(id, context, onProgress, scope);
      if (!context.maintenance) {
        await reconcileBudgetTransfers(context.principal.userId, scope, context, onProgress);
        await refreshCashflowIntelligence(context.principal.userId);
      }
      return synchronized;
    },
    async initializeSyncHealth(
      limit = financeSyncBatchLimit,
    ): Promise<FinanceSyncHealthInitializationResult> {
      const startedAt = Date.now();
      const requestedLimit = Number.isFinite(limit) ? Math.trunc(limit) : financeSyncBatchLimit;
      const scanLimit = Math.max(1, Math.min(financeSyncBatchLimit, requestedLimit));
      const uninitializedSyncHealth = and(
        eq(financeAccounts.provider, "manual"),
        eq(financeAccounts.syncState, "stale"),
        isNull(financeAccounts.nextSyncAt),
      );
      const initialized = await db.transaction(async (tx) => {
        const rows = await tx
          .select({
            id: financeAccounts.id,
            provider: financeAccounts.provider,
          })
          .from(financeAccounts)
          .where(uninitializedSyncHealth)
          .orderBy(financeAccounts.id)
          .limit(scanLimit)
          .for("update", { skipLocked: true });
        const result = { manual: 0, plaidCurrent: 0, plaidDue: 0 };
        for (const row of rows) {
          await tx
            .update(financeAccounts)
            .set({ syncState: "current", updatedAt: sql`NOW()` })
            .where(eq(financeAccounts.id, row.id));
          result.manual += 1;
        }
        return { ...result, initialized: rows.length };
      });
      const [remaining] = await db
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(uninitializedSyncHealth)
        .limit(1);
      const result = {
        complete: remaining === undefined,
        ...initialized,
      };
      log?.({
        durationMs: Date.now() - startedAt,
        event: "finance_sync_health_initialized",
        initializationComplete: result.complete,
        initializedAccountCount: result.initialized,
        initializedManualAccountCount: result.manual,
        initializedPlaidCurrentAccountCount: result.plaidCurrent,
        initializedPlaidDueAccountCount: result.plaidDue,
        method: "SCHEDULER",
        path: "/internal/finances/sync-health/initialize",
        requestId: randomUUID(),
        status: 200,
      });
      return result;
    },
    async syncDueAccountsForUser(
      userId: string,
      scope: MaintenanceScope,
      context?: MutationContext,
      onProgress?: FinanceSyncProgress,
    ): Promise<FinanceSyncBatchResult> {
      await onProgress?.();
      await assertMaintenanceScopeOwned(userId, scope);
      const targetAccountId = await maintenanceScopeAccountId(userId, scope);
      if (scope.type !== "window") {
        const initializationAt = now();
        await db.transaction(async (tx) => {
          await assertMaintenanceClaim(tx, context);
          const rows = await tx
            .select()
            .from(financeAccounts)
            .where(
              and(
                eq(financeAccounts.userId, userId),
                targetAccountId ? eq(financeAccounts.id, targetAccountId) : undefined,
                eq(financeAccounts.provider, "manual"),
                eq(financeAccounts.syncState, "stale"),
                isNull(financeAccounts.nextSyncAt),
              ),
            )
            .orderBy(financeAccounts.id)
            .limit(financeSyncBatchLimit)
            .for("update", { skipLocked: true });
          for (const row of rows) {
            if (!context?.maintenance) {
              throw new AppError(
                "invalid_request",
                "Finance maintenance attribution is required to initialize synchronization health.",
              );
            }
            const [updated] = await tx
              .update(financeAccounts)
              .set({ syncState: "current", updatedAt: initializationAt })
              .where(eq(financeAccounts.id, row.id))
              .returning();
            if (!updated) continue;
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.sync_health_initialized",
                after: {
                  nextSyncAt: null,
                  syncState: updated.syncState,
                  ...maintenanceAuditAttribution(context, financeAccountSourceValue(row)),
                },
                before: {
                  nextSyncAt: null,
                  syncState: row.syncState,
                  updatedAt: row.updatedAt.toISOString(),
                },
                entityId: row.id,
                entityType: "finance_account",
                ...context,
              }),
            );
          }
        });
      }
      await onProgress?.();
      return providerItemSync.syncDueItemsForUser(userId, scope, context, onProgress);
    },
    /** Verified Plaid webhook: mark the Item due. The webhook itself never syncs or writes. */
    requestPlaidWebhookSync(providerItemId: string) {
      return providerItemSync.requestSyncForProviderItem(providerItemId);
    },
    /** Finances opened: ask the scheduler for a sync of stale Items, never the paid refresh. */
    requestFinanceSyncOnOpen(userId: string) {
      return providerItemSync.requestSyncForUser(userId);
    },
    async syncDuePlaidAccounts(): Promise<FinanceSyncBatchResult> {
      await accountHandoff.expireAbandoned();
      await this.initializeSyncHealth();
      return providerItemSync.syncDueItems();
    },
    async reconcileTransfers(userId: string) {
      return reconcileBudgetTransfers(userId);
    },
    async reconcileTransfersForUser(
      userId: string,
      scope: MaintenanceScope,
      context?: MutationContext,
      onProgress?: FinanceSyncProgress,
    ) {
      return reconcileBudgetTransfers(userId, scope, context, onProgress);
    },
    async reconcileExactTransfersForUser(
      userId: string,
      scope: MaintenanceScope,
      context?: MutationContext,
      onProgress?: FinanceSyncProgress,
    ) {
      const reconciled = await reconcileBudgetTransfers(userId, scope, context, onProgress, true);
      if (!context || scope.type !== "all_outstanding") return reconciled;
      const paired = await settleLinkedPayments(userId, context);
      await closeSettledReimbursementQuestions(db, userId, now());
      await onProgress?.();
      await applyConfirmedRules(userId, context, onProgress);
      await onProgress?.();
      await countPersonPayments(userId, context);
      return { ...reconciled, paired: reconciled.paired + paired };
    },
    async repairHeuristicTransfersForUser(
      userId: string,
      scope: MaintenanceScope,
      cursor: string | undefined,
      context: MutationContext,
      onProgress?: FinanceSyncProgress,
    ) {
      return repairHeuristicTransfers(userId, scope, cursor, context, onProgress);
    },
    async refreshCashflowForUser(
      userId: string,
      scope: MaintenanceScope,
      context?: MutationContext,
      onProgress?: FinanceSyncProgress,
    ) {
      await onProgress?.();
      await assertMaintenanceScopeOwned(userId, scope);
      if (scope.type !== "all_outstanding") return { refreshed: false };
      if (context?.maintenanceClaim) {
        const claim = context.maintenanceClaim;
        await db.transaction(async (tx) => {
          await guardFinanceExecutionTransaction(tx, userId, {
            runIds: [claim.runId],
          });
          await lockReimbursementTopology(tx, userId);
          if (context.financeExecution)
            await assertFinanceDerivedCompletionClaim(tx, userId, claim.runId, {
              claimId: claim.claimId,
              financeExecution: context.financeExecution,
            });
          await assertMaintenanceClaim(tx, context);
          await refreshCashflowIntelligence(userId, tx, context);
          if (context.financeExecution)
            await assertFinanceDerivedCompletionClaim(tx, userId, claim.runId, {
              claimId: claim.claimId,
              financeExecution: context.financeExecution,
            });
        });
      } else {
        await refreshCashflowIntelligence(userId);
      }
      return { refreshed: true };
    },
    async summarizeMaintenanceEffectsForRun(userId: string, runId: string) {
      const rows = await db
        .select({
          action: auditEvents.action,
          before: auditEvents.before,
          entityId: auditEvents.entityId,
          requestId: auditEvents.requestId,
        })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.userId, userId),
            like(auditEvents.requestId, `maintenance:${runId}:%`),
          ),
        );
      const distinct = new Set(rows.map((row) => `${row.action}:${row.entityId}`));
      const distinctRows = rows.filter(
        (row, index) =>
          rows.findIndex(
            (candidate) => candidate.action === row.action && candidate.entityId === row.entityId,
          ) === index,
      );
      return {
        categorizations: distinctRows.filter((row) =>
          ["finance.rent_rule_applied", "finance.transaction_categorized"].includes(row.action),
        ).length,
        duplicateActions: rows.length - distinct.size,
        heuristicTransfersRepaired: distinctRows.filter(
          (row) => row.action === "finance.transfer_heuristic_repaired",
        ).length,
        questionStepCreations: new Set(
          rows
            .filter(
              (row) =>
                row.action === "finance.review_queued" &&
                row.before === null &&
                row.requestId === `maintenance:${runId}:questions`,
            )
            .map((row) => row.entityId),
        ).size,
        questions: distinctRows.filter(
          (row) => row.action === "finance.review_queued" && row.before === null,
        ).length,
        transfers: distinctRows.filter((row) => row.action === "finance.transfer_reconciled")
          .length,
      };
    },
    async backfillLedgerIntegrity() {
      const accounts = await db.select({ userId: financeAccounts.userId }).from(financeAccounts);
      const userIds = [...new Set(accounts.map((account) => account.userId))];
      let paired = 0;
      let confirmedMovements = 0;
      for (const userId of userIds) {
        const result = await reconcileBudgetTransfers(userId);
        paired += result.paired;
        confirmedMovements += result.transfers;
      }
      return { confirmedMovements, paired, processed: userIds.length };
    },
    async backfillTransactionAllocations(limit = 100) {
      const stateKey = "finance_transaction_allocation_backfill_v1";
      const scanLimit = Math.max(1, Math.min(500, Math.trunc(limit) || 100));
      await db
        .insert(financeSetupBackfillState)
        .values({ key: stateKey })
        .onConflictDoNothing({ target: financeSetupBackfillState.key });
      return db.transaction(async (tx) => {
        const [state] = await tx
          .select()
          .from(financeSetupBackfillState)
          .where(eq(financeSetupBackfillState.key, stateKey))
          .for("update")
          .limit(1);
        if (!state) return { complete: false, inserted: 0, processed: 0, claimed: false };
        if (state.allocationsComplete)
          return { complete: true, inserted: 0, processed: 0, claimed: true };
        const candidates = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.pending, false),
              state.allocationCursor
                ? gt(financeTransactions.id, state.allocationCursor)
                : undefined,
            ),
          )
          .orderBy(financeTransactions.id)
          .limit(scanLimit)
          .for("update");
        let inserted = 0;
        for (const transaction of candidates) {
          const [active] = await tx
            .select({ id: financeTransactionAllocations.id })
            .from(financeTransactionAllocations)
            .where(
              and(
                eq(financeTransactionAllocations.transactionId, transaction.id),
                eq(financeTransactionAllocations.state, "active"),
              ),
            )
            .limit(1);
          if (active || (!transaction.categoryId && !transaction.category)) continue;
          // Allocations are intentionally positive-only. A categorized zero-dollar
          // legacy row is processed by advancing the durable cursor without an
          // allocation, so it cannot block every subsequent bounded batch.
          if (transaction.amount <= 0) continue;
          let categoryId = transaction.categoryId;
          if (!categoryId && transaction.category) {
            let [category] = await tx
              .select({ id: financeCategories.id, name: financeCategories.name })
              .from(financeCategories)
              .where(
                and(
                  eq(financeCategories.userId, transaction.userId),
                  sql`lower(${financeCategories.name}) = lower(${transaction.category})`,
                ),
              )
              .limit(1);
            if (!category) {
              for (let retry = 0; retry < 8 && !category; retry += 1) {
                const slug = legacyCategorySlug(transaction.userId, transaction.category, retry);
                await tx
                  .insert(financeCategories)
                  .values({
                    group: categoryGroup(transaction.category),
                    name: transaction.category,
                    slug,
                    userId: transaction.userId,
                  })
                  .onConflictDoNothing({
                    target: [financeCategories.userId, financeCategories.slug],
                  });
                const [candidate] = await tx
                  .select({ id: financeCategories.id, name: financeCategories.name })
                  .from(financeCategories)
                  .where(
                    and(
                      eq(financeCategories.userId, transaction.userId),
                      eq(financeCategories.slug, slug),
                    ),
                  )
                  .limit(1);
                if (
                  candidate &&
                  candidate.name.localeCompare(transaction.category, undefined, {
                    sensitivity: "accent",
                    usage: "search",
                  }) === 0
                ) {
                  category = candidate;
                }
              }
            }
            categoryId = category?.id ?? null;
          }
          if (!categoryId) {
            throw new AppError(
              "conflict",
              "The legacy transaction category could not be materialized; retry the allocation backfill.",
            );
          }
          await tx
            .insert(financeTransactionAllocations)
            .values({
              allocationOrder: 0,
              amount: transaction.amount,
              categoryId,
              rationale: "Backfilled from legacy category.",
              transactionId: transaction.id,
              treatment: "personal",
              userId: transaction.userId,
            })
            .onConflictDoNothing();
          inserted += 1;
        }
        const cursor = candidates.at(-1)?.id ?? state.allocationCursor;
        const complete = candidates.length < scanLimit;
        await tx
          .update(financeSetupBackfillState)
          .set({ allocationCursor: cursor, allocationsComplete: complete, updatedAt: now() })
          .where(eq(financeSetupBackfillState.key, stateKey));
        return { complete, inserted, processed: candidates.length, claimed: true };
      });
    },
    async backfillSetupIntegrity(limit = 100) {
      const stateKey = "finance_setup_integrity_v1";
      const requestedLimit = Number.isFinite(limit) ? Math.trunc(limit) : 100;
      const scanLimit = Math.max(1, Math.min(100, requestedLimit));
      const [existingState] = await db
        .select({ key: financeSetupBackfillState.key })
        .from(financeSetupBackfillState)
        .where(eq(financeSetupBackfillState.key, stateKey))
        .limit(1);
      if (!existingState) {
        await db
          .insert(financeSetupBackfillState)
          .values({ key: stateKey })
          .onConflictDoNothing({ target: financeSetupBackfillState.key });
      }
      return db.transaction(async (tx) => {
        const [state] = await tx
          .select()
          .from(financeSetupBackfillState)
          .where(eq(financeSetupBackfillState.key, stateKey))
          .for("update", { skipLocked: true })
          .limit(1);
        if (!state) {
          return {
            categoriesComplete: false,
            categoriesInserted: 0,
            claimed: false,
            processed: 0,
            profileRowsScanned: 0,
            profilesComplete: false,
            profilesDemoted: 0,
            userRowsScanned: 0,
          };
        }
        if (state.profilesComplete && state.categoriesComplete) {
          return {
            categoriesComplete: true,
            categoriesInserted: 0,
            claimed: true,
            processed: 0,
            profileRowsScanned: 0,
            profilesComplete: true,
            profilesDemoted: 0,
            userRowsScanned: 0,
          };
        }
        const profileRows = state.profilesComplete
          ? []
          : await tx
              .select()
              .from(domainProfiles)
              .where(state.profileCursor ? gt(domainProfiles.id, state.profileCursor) : undefined)
              .orderBy(domainProfiles.id)
              .limit(scanLimit);
        // The claimed checkpoint serializes repair workers. Profile rows stay
        // unlocked so unrelated domains can save normally; the version guard
        // below prevents a concurrent profile save from being overwritten.
        let profilesDemoted = 0;
        for (const profile of profileRows) {
          if (profile.domain !== "finances" || profile.status !== "active") continue;
          const [approval] = await tx
            .select({ id: domainProfileApprovals.id })
            .from(domainProfileApprovals)
            .where(
              and(
                eq(domainProfileApprovals.profileId, profile.id),
                eq(domainProfileApprovals.userId, profile.userId),
                eq(domainProfileApprovals.domain, "finances"),
                eq(domainProfileApprovals.profileVersion, profile.version),
              ),
            )
            .limit(1);
          if (approval) continue;
          const [demoted] = await tx
            .update(domainProfiles)
            .set({ status: "draft", updatedAt: now(), version: profile.version + 1 })
            .where(
              and(eq(domainProfiles.id, profile.id), eq(domainProfiles.version, profile.version)),
            )
            .returning({ version: domainProfiles.version });
          if (!demoted) continue;
          await tx.insert(auditEvents).values(
            auditValues({
              action: "assistant.profile.demoted_unapproved",
              after: { domain: "finances", profileVersion: demoted.version },
              before: { domain: "finances", profileVersion: profile.version },
              entityId: profile.id,
              entityType: "domain_profile",
              principal: {
                actorId: profile.userId,
                actorType: "system",
                userId: profile.userId,
              },
              requestId: "finance-setup-integrity-backfill",
            }),
          );
          profilesDemoted += 1;
        }
        const userRows = state.categoriesComplete
          ? []
          : await tx
              .select({ id: users.id })
              .from(users)
              .where(state.userCursor ? gt(users.id, state.userCursor) : undefined)
              .orderBy(users.id)
              .limit(scanLimit);
        let categoriesInserted = 0;
        for (const user of userRows) {
          const [account] = await tx
            .select({ id: financeAccounts.id })
            .from(financeAccounts)
            .where(eq(financeAccounts.userId, user.id))
            .limit(1);
          if (!account) continue;
          categoriesInserted += (await seedCategories(user.id, tx)).inserted;
        }
        const profilesComplete = state.profilesComplete || profileRows.length < scanLimit;
        const categoriesComplete = state.categoriesComplete || userRows.length < scanLimit;
        await tx
          .update(financeSetupBackfillState)
          .set({
            categoriesComplete,
            profileCursor: profileRows.at(-1)?.id ?? state.profileCursor,
            profilesComplete,
            updatedAt: now(),
            userCursor: userRows.at(-1)?.id ?? state.userCursor,
          })
          .where(eq(financeSetupBackfillState.key, stateKey));
        return {
          categoriesComplete,
          categoriesInserted,
          claimed: true,
          processed: profileRows.length + userRows.length,
          profileRowsScanned: profileRows.length,
          profilesComplete,
          profilesDemoted,
          userRowsScanned: userRows.length,
        };
      });
    },
    async createCategory(input: CreateFinanceCategoryInput, context: MutationContext) {
      return db.transaction(async (tx) => {
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
        const category = await categoryForName(context.principal.userId, input.name, tx);
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.category_saved",
            after: { saved: true },
            before: null,
            entityId: category.id,
            entityType: "finance_category",
            ...context,
          }),
        );
        return categoryValue(category);
      });
    },
    async listCategories(userId: string) {
      const existing = await existingCategories(userId);
      const bySlug = new Map(existing.map((item) => [item.slug, item]));
      const defaults = defaultCategories.map(([name, slug]) => {
        const persisted = bySlug.get(slug);
        return persisted
          ? categoryValue(persisted)
          : {
              color: null,
              group: categoryGroup(name),
              id: defaultCategoryId(userId, slug),
              isSystem: true,
              name,
              slug,
            };
      });
      const defaultSlugs = new Set<string>(defaultCategories.map(([, slug]) => slug));
      return [
        ...defaults,
        ...existing.filter((item) => !defaultSlugs.has(item.slug)).map(categoryValue),
      ].sort(
        (left, right) =>
          left.group.localeCompare(right.group) || left.name.localeCompare(right.name),
      );
    },
    async listFinanceRules(userId: string) {
      const rules = await db
        .select()
        .from(financeCategoryRules)
        .where(eq(financeCategoryRules.userId, userId))
        .orderBy(financeCategoryRules.merchantNormalized);
      return canonicalResult(
        rules.map((rule) => ({
          category: rule.category,
          createdAt: rule.createdAt.toISOString(),
          id: rule.id,
          merchant: rule.merchantNormalized,
          updatedAt: rule.updatedAt.toISOString(),
        })),
        `Found ${rules.length} deterministic categorization rules.`,
      );
    },
    async previewFinanceRule(userId: string, input: PreviewFinanceRuleInput) {
      return db.transaction((tx) => previewRule(tx, userId, input), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      });
    },
    async manageFinanceRule(input: ManageFinanceRuleInput, context: FinanceMutationContext) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.rule.manage",
          payload: input,
        },
        async (tx) => {
          await confirmRule(tx, context.userId, input, input.rulePreviewRevision);
          const auditContext = legacyMutationContext(context);
          if (input.operation === "create") {
            if (!input.category || !input.merchant)
              throw new AppError("invalid_request", "A merchant and category are required.");
            const normalized = normalizedMerchant(input.merchant);
            const [oldRule] = await tx
              .select()
              .from(financeCategoryRules)
              .where(
                and(
                  eq(financeCategoryRules.userId, context.userId),
                  eq(financeCategoryRules.merchantNormalized, normalized),
                ),
              );
            const [saved] = await tx
              .insert(financeCategoryRules)
              .values({
                category: input.category,
                merchantNormalized: normalized,
                userId: context.userId,
              })
              .onConflictDoUpdate({
                set: {
                  category: input.category,
                  updatedAt: nextRuleVersion,
                  rationale: null,
                  evidence: {},
                },
                target: [financeCategoryRules.userId, financeCategoryRules.merchantNormalized],
              })
              .returning();
            if (!saved)
              throw new AppError("internal_error", "The Finance rule could not be saved.");
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.rule_saved",
                after: {
                  changedFields: ["category", "merchantNormalized"],
                  id: saved.id,
                  updatedAt: saved.updatedAt.toISOString(),
                },
                before: oldRule
                  ? {
                      id: oldRule.id,
                      category: oldRule.category,
                      updatedAt: oldRule.updatedAt.toISOString(),
                    }
                  : null,
                entityId: saved.id,
                entityType: "finance_category_rule",
                ...auditContext,
              }),
            );
            return canonicalResult(saved, "Categorization rule saved.");
          }
          if (!input.ruleId)
            throw new AppError("invalid_request", "A ruleId is required for this operation.");
          const [before] = await tx
            .select()
            .from(financeCategoryRules)
            .where(
              and(
                eq(financeCategoryRules.id, input.ruleId),
                eq(financeCategoryRules.userId, context.userId),
              ),
            )
            .limit(1);
          if (!before) throw new AppError("not_found", "The Finance rule was not found.");
          if (input.operation === "remove") {
            await tx.delete(financeCategoryRules).where(eq(financeCategoryRules.id, before.id));
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.rule_removed",
                after: null,
                before: { id: before.id, updatedAt: before.updatedAt.toISOString() },
                entityId: before.id,
                entityType: "finance_category_rule",
                ...auditContext,
              }),
            );
            return canonicalResult(
              { id: before.id, removed: true },
              "Categorization rule removed.",
            );
          }
          const [saved] = await tx
            .update(financeCategoryRules)
            .set({
              category: input.category,
              merchantNormalized: input.merchant
                ? normalizedMerchant(input.merchant)
                : before.merchantNormalized,
              updatedAt: nextRuleVersion,
              rationale: null,
              evidence: {},
            })
            .where(eq(financeCategoryRules.id, before.id))
            .returning();
          if (!saved)
            throw new AppError("internal_error", "The Finance rule could not be updated.");
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.rule_updated",
              after: {
                changedFields: ["category", "merchantNormalized"],
                id: saved.id,
                updatedAt: saved.updatedAt.toISOString(),
              },
              before: { id: before.id, updatedAt: before.updatedAt.toISOString() },
              entityId: saved.id,
              entityType: "finance_category_rule",
              ...auditContext,
            }),
          );
          return canonicalResult(saved, "Categorization rule updated.");
        },
      );
    },
    async listFinanceRecurringItems(userId: string) {
      const [income, obligations] = await Promise.all([
        db
          .select()
          .from(financeIncomeStreams)
          .where(eq(financeIncomeStreams.userId, userId))
          .orderBy(desc(financeIncomeStreams.confidence), financeIncomeStreams.displayName),
        db
          .select()
          .from(financeRecurringObligations)
          .where(eq(financeRecurringObligations.userId, userId))
          .orderBy(
            desc(financeRecurringObligations.confidence),
            financeRecurringObligations.displayName,
          ),
      ]);
      const latest = await planningEvidence.listLatestEvidence(userId, {
        goalIds: [],
        obligationIds: obligations.map((row) => row.id),
      });
      const evidenceById = new Map(
        latest.flatMap((entry) =>
          entry.kind === "obligation" ? [[entry.sourceId, entry] as const] : [],
        ),
      );
      return canonicalResult(
        {
          income: income.map(incomeStreamValue),
          obligations: obligations.map((row) => ({
            ...recurringValue(row),
            planningEvidence: evidenceById.get(row.id) ?? null,
          })),
        },
        `Found ${income.length + obligations.length} recurring Finance items.`,
      );
    },
    async manageFinanceRecurringItem(
      input: ManageFinanceRecurringItemInput,
      context: FinanceMutationContext,
    ) {
      if (input.operation === "confirm_cost") requirePlanningConfirmation(context);
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "finance.recurring.manage",
          payload: input,
          // A new cost records the bill's schedule again, after whatever is already matched.
          ...(input.operation === "confirm_cost" && input.newAmountCents !== undefined
            ? { lockLedgerTopology: true as const }
            : {}),
        },
        async (tx) => {
          if (input.operation === "confirm_cost") {
            const {
              itemId,
              itemType: _itemType,
              operation: _operation,
              idempotencyKey: _key,
              ...statement
            } = input;
            const { source, evidence } = await planningEvidence.confirmObligation({
              tx,
              context,
              input: { ...statement, obligationId: itemId },
            });
            return canonicalResult(
              {
                ...recurringValue(source),
                planningEvidence: evidence.kind === "obligation" ? evidence : null,
              },
              "Planning cost evidence recorded from your statement.",
            );
          }
          const auditContext = legacyMutationContext(context);
          if (input.itemType === "income") {
            if (input.operation === "cancel")
              throw new AppError(
                "invalid_request",
                "Income can be paused, but only obligations can be cancelled.",
              );
            const item = await this.updateIncomeStream(
              input.itemId,
              {
                expectedRevision: input.expectedRevision,
                status: input.operation === "pause" ? "paused" : "active",
              },
              auditContext,
              tx,
            );
            return canonicalResult(
              item,
              `Recurring income ${input.operation === "pause" ? "paused" : "resumed"}.`,
            );
          }
          const item = await this.updateRecurringObligation(
            input.itemId,
            {
              expectedRevision: input.expectedRevision,
              status:
                input.operation === "cancel"
                  ? "cancelled"
                  : input.operation === "pause"
                    ? "paused"
                    : "active",
            },
            auditContext,
            tx,
          );
          return canonicalResult(item, `Recurring obligation ${input.operation}d.`);
        },
      );
    },
    async listMerchants(userId: string, limit = 50) {
      return merchants.listMerchants(userId, limit);
    },
    async updateMerchant(
      id: string,
      input: UpdateFinanceMerchantInput,
      context: MutationContext,
      executor: FinanceWriteExecutor = db,
    ) {
      return merchants.updateMerchant(id, input, context, executor);
    },
    async mergeMerchants(
      input: MergeFinanceMerchantsInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      return merchants.mergeMerchants(input, context, executor);
    },
    async getBudgetStatus(
      userId: string,
      month?: string,
      options: { includePending?: boolean } = {},
    ) {
      return db.transaction(
        async (tx) =>
          (await categoryBudgetStatus(db, tx, userId, now(), month, options)).map(
            ({ contributions: _shares, ...status }) => status,
          ),
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async listTransactions(userId: string, query: TransactionListQuery) {
      return db.transaction((tx) => listTransactionsPage(userId, query, tx), {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      });
    },
    async listReviewQueue(userId: string, limit = 50, id?: string): Promise<FinanceReviewCase[]> {
      return (await listReviewQueuePage(userId, { id, limit })).reviews;
    },
    listReviewQueuePage,
    async qualifyBatchCategorization(raw: unknown, userId: string, executor: FinanceReadExecutor) {
      const decision = financeReviewBatchDecisionSchema.parse(raw);
      if (decision.kind !== "categorization") return false;
      const row = await ownedTransaction(userId, decision.transactionId, executor);
      if (
        row.contextualRevision.toString() !== decision.expectedTransactionRevision ||
        row.updatedAt.toISOString() !== decision.expectedTransactionUpdatedAt
      )
        return false;
      const proposal = await categorizationProposal(userId, transaction(row), undefined, executor);
      return (
        proposal.meetsPolicyThreshold &&
        proposal.suggestionBasis === "transaction_evidence" &&
        proposal.suggestedCategory?.id === decision.categoryId &&
        proposal.confidence === decision.confidence
      );
    },
    async proposeCategorizations(
      userId: string,
      query: TransactionListQuery,
    ): Promise<FinanceCategorizationProposalPage> {
      return db.transaction(async (tx) => {
        await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
        const transactions = await listTransactionsPage(
          userId,
          { ...query, review: "needs_review" },
          tx,
        );
        await onProposalSnapshotRead?.();
        const sourceByTransaction = new Map<string, MaterialSourceReference>();
        if (transactions.items.length > 0) {
          const sourceRows = await tx
            .select({ account: financeAccounts, item: financeTransactions })
            .from(financeTransactions)
            .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
            .where(
              and(
                eq(financeTransactions.userId, userId),
                eq(financeAccounts.userId, userId),
                inArray(
                  financeTransactions.id,
                  transactions.items.map((item) => item.id),
                ),
              ),
            );
          for (const row of sourceRows) {
            sourceByTransaction.set(
              row.item.id,
              financeTransactionSourceValue(row.account, row.item),
            );
          }
        }
        return {
          items: await Promise.all(
            transactions.items.map((item) => {
              const source = sourceByTransaction.get(item.id);
              if (!source) {
                throw new AppError(
                  "conflict",
                  "The transaction source changed while proposals were being prepared.",
                );
              }
              return categorizationProposal(userId, item, source);
            }),
          ),
          nextCursor: transactions.nextCursor,
        };
      });
    },
    async getMaintenanceCandidateQuestionContexts(userId: string, transactionIds: string[]) {
      if (!transactionIds.length) return {};
      const rows = await db
        .select({
          id: financeReviewCases.id,
          evidence: financeReviewCases.evidence,
          rationale: financeReviewCases.rationale,
          resolution: financeReviewCases.resolution,
          reason: financeReviewCases.reason,
          reasonCode: financeReviewCases.reasonCode,
          transactionId: financeReviewCases.transactionId,
        })
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.userId, userId),
            inArray(financeReviewCases.transactionId, transactionIds),
            inArray(financeReviewCases.status, ["deferred", "open"]),
            or(
              inArray(financeReviewCases.reason, ["possible_reimbursement", "possible_transfer"]),
              inArray(financeReviewCases.reasonCode, ["reimbursement", "possible_transfer"]),
              sql`${financeReviewCases.resolution}->>'type' = 'clarify'`,
              sql`jsonb_typeof(${financeReviewCases.evidence}->'clarification') = 'string'`,
            ),
          ),
        )
        .orderBy(desc(financeReviewCases.updatedAt));
      const contexts: Record<
        string,
        {
          reviewCaseId: string;
          reviewReason: string;
          underlyingAction: "reimbursement" | "transaction";
          why: string;
        }
      > = {};
      for (const row of rows) {
        if (contexts[row.transactionId]) continue;
        const reviewReason =
          row.reason === "possible_reimbursement"
            ? "reimbursement"
            : row.reason === "possible_transfer"
              ? "possible_transfer"
              : row.reasonCode;
        contexts[row.transactionId] = {
          reviewCaseId: row.id,
          reviewReason,
          underlyingAction: reviewReason === "reimbursement" ? "reimbursement" : "transaction",
          why:
            row.resolution?.type === "clarify"
              ? `Resolve the saved clarification through the Finance Inbox before changing this transaction: ${String(row.resolution.answer ?? row.resolution.clarification ?? "User context is awaiting an explicit decision.")}`.slice(
                  0,
                  1000,
                )
              : typeof row.evidence.clarification === "string"
                ? `Resolve the saved clarification through the Finance Inbox before changing this transaction: ${row.evidence.clarification}`.slice(
                    0,
                    1000,
                  )
                : (row.rationale ??
                  (reviewReason === "reimbursement"
                    ? "This transaction may be reimbursable and needs a bounded reimbursement decision."
                    : "This transaction may be a transfer and needs a bounded transfer decision.")),
        };
      }
      return contexts;
    },
    async projectMaintenanceCandidateQuestionsForUser(input: {
      candidateId: string;
      candidateRevision: string;
      context: MutationContext;
      runId: string;
      userId: string;
    }) {
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, input.userId, { runIds: [input.runId] });
        await assertMaintenanceClaim(tx, input.context);
        if (input.context.financeExecution && input.context.maintenanceClaim)
          await assertFinanceDerivedCompletionClaim(tx, input.userId, input.runId, {
            claimId: input.context.maintenanceClaim.claimId,
            financeExecution: input.context.financeExecution,
          });
        const [candidate] = await tx
          .select({ id: financeMaintenanceCandidates.id })
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.id, input.candidateId),
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              eq(financeMaintenanceCandidates.revision, input.candidateRevision),
              eq(financeMaintenanceCandidates.state, "challenged"),
            ),
          )
          .limit(1);
        if (!candidate)
          throw new AppError(
            "conflict",
            "The challenged Finance candidate changed before its questions reached Review.",
          );
        const supersedeAndRebuild = async () => {
          const rebuilt = await supersedeFinanceMaintenanceLineage(
            tx,
            input.userId,
            {
              candidateId: candidate.id,
              candidateRevision: input.candidateRevision,
              runId: input.runId,
            },
            now(),
          );
          if (!rebuilt.rebuilt)
            throw new AppError("conflict", "The Finance maintenance run changed during rebuild.");
          return {
            created: 0,
            rebuild: true as const,
            successorRunId: rebuilt.successorRunId,
            total: 0,
          };
        };
        const items = await tx
          .select()
          .from(financeMaintenanceCandidateItems)
          .where(
            and(
              eq(financeMaintenanceCandidateItems.candidateId, candidate.id),
              eq(financeMaintenanceCandidateItems.disposition, "question"),
            ),
          )
          .orderBy(financeMaintenanceCandidateItems.ordinal);
        const activeReviewIds = new Set<string>();
        const askable = await upkeepQuestionsToAsk(tx, input.userId, candidate.id, items);
        let deferred = 0;
        for (const item of items) {
          const payload = item.privatePayload as {
            choices?: unknown;
            prompt?: unknown;
            reviewCaseId?: unknown;
            reviewReason?: unknown;
            transactionId?: unknown;
            underlyingAction?: unknown;
            why?: unknown;
          };
          const sourceRefs = item.sourceRefs as Array<Record<string, unknown>>;
          const transactionId =
            typeof payload.transactionId === "string" ? payload.transactionId : null;
          if (!transactionId)
            throw new AppError(
              "conflict",
              "A challenged Finance question is missing its transaction lineage.",
            );
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`finance-question:${input.userId}:${transactionId}`}, 0))`,
          );
          const [projected] = await tx
            .select({ id: financeReviewCases.id, status: financeReviewCases.status })
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.userId, input.userId),
                sql`${financeReviewCases.evidence}->>'candidateItemId' = ${item.id}`,
                sql`${financeReviewCases.evidence}->>'candidateRevision' = ${input.candidateRevision}`,
              ),
            )
            .limit(1);
          if (projected?.status === "resolved") return supersedeAndRebuild();
          const [transaction] = await tx
            .select()
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.id, transactionId),
                eq(financeTransactions.userId, input.userId),
              ),
            )
            .for("update")
            .limit(1);
          if (!transaction) return supersedeAndRebuild();
          const exactProjected = projected
            ? (
                await tx
                  .select({ status: financeReviewCases.status })
                  .from(financeReviewCases)
                  .where(
                    and(
                      eq(financeReviewCases.id, projected.id),
                      eq(financeReviewCases.userId, input.userId),
                    ),
                  )
                  .for("update")
                  .limit(1)
              )[0]
            : null;
          if (exactProjected?.status === "resolved") return supersedeAndRebuild();
          const legacy =
            typeof payload.reviewCaseId === "string"
              ? (
                  await tx
                    .select()
                    .from(financeReviewCases)
                    .where(
                      and(
                        eq(financeReviewCases.id, payload.reviewCaseId),
                        eq(financeReviewCases.userId, input.userId),
                        eq(financeReviewCases.transactionId, transactionId),
                      ),
                    )
                    .for("update")
                    .limit(1)
                )[0]
              : null;
          if (typeof payload.reviewCaseId === "string" && !legacy) return supersedeAndRebuild();
          if (legacy?.status === "resolved") {
            return supersedeAndRebuild();
          }
          if (
            !transaction.needsReview ||
            (item.expectedRevision !== null &&
              item.expectedRevision !== transaction.updatedAt.toISOString())
          )
            return supersedeAndRebuild();
          // Over the limit: the transaction keeps its review flag and a later run asks about it.
          if (!askable.has(item.id)) {
            deferred += 1;
            continue;
          }
          const reason = candidateReviewReason(payload);
          const clarification =
            typeof legacy?.evidence.clarification === "string"
              ? legacy.evidence.clarification
              : legacy?.resolution?.type === "clarify"
                ? String(legacy.resolution.clarification ?? legacy.resolution.answer ?? "").slice(
                    0,
                    1_000,
                  )
                : null;
          // One waiting question per transaction. When the reason for asking has changed since, keep
          // the question the person already has, as asked, and only tie it to this run.
          const [asked] = clarification
            ? []
            : await tx
                .select()
                .from(financeReviewCases)
                .where(
                  and(
                    eq(financeReviewCases.userId, input.userId),
                    eq(financeReviewCases.transactionId, transactionId),
                    inArray(financeReviewCases.status, ["open", "deferred"]),
                    // One this run already kept stays the question even after a note answers it.
                    or(
                      sql`${financeReviewCases.humanAction}->>'state' = 'open'`,
                      sql`${financeReviewCases.evidence}->>'candidateItemId' = ${item.id}`,
                    ),
                  ),
                )
                .orderBy(
                  sql`(${financeReviewCases.reasonCode} = ${reason}) desc`,
                  financeReviewCases.firstSeenAt,
                  financeReviewCases.id,
                )
                .for("update")
                .limit(1);
          if (asked && asked.reasonCode !== reason) {
            await tx
              .update(financeReviewCases)
              .set({
                evidence: {
                  ...asked.evidence,
                  candidateId: candidate.id,
                  candidateItemId: item.id,
                  candidateRevision: input.candidateRevision,
                  maintenanceRunId: input.runId,
                  sourceRefs,
                },
                lastSeenAt: now(),
                updatedAt: now(),
              })
              .where(eq(financeReviewCases.id, asked.id));
            activeReviewIds.add(asked.id);
            continue;
          }
          let [eventLink] = await tx
            .select({ economicEventId: financeEventTransactions.economicEventId })
            .from(financeEventTransactions)
            .innerJoin(
              financeEconomicEvents,
              and(
                eq(financeEconomicEvents.id, financeEventTransactions.economicEventId),
                eq(financeEconomicEvents.userId, financeEventTransactions.userId),
              ),
            )
            .where(
              and(
                eq(financeEventTransactions.userId, input.userId),
                eq(financeEconomicEvents.userId, input.userId),
                eq(financeEventTransactions.transactionId, transaction.id),
              ),
            )
            .limit(1);
          if (!eventLink) {
            const [event] = await tx
              .insert(financeEconomicEvents)
              .values({
                kind:
                  transaction.direction === "income"
                    ? "income"
                    : transaction.direction === "transfer"
                      ? "transfer"
                      : "purchase",
                stableKey: `transaction:${transaction.id}`,
                userId: input.userId,
              })
              .onConflictDoUpdate({
                set: { updatedAt: now() },
                target: [financeEconomicEvents.userId, financeEconomicEvents.stableKey],
              })
              .returning({ id: financeEconomicEvents.id });
            if (!event)
              throw new AppError("internal_error", "The Finance event could not be prepared.");
            await tx
              .insert(financeEventTransactions)
              .values({
                economicEventId: event.id,
                transactionId: transaction.id,
                userId: input.userId,
              })
              .onConflictDoNothing();
            [eventLink] = await tx
              .select({ economicEventId: financeEventTransactions.economicEventId })
              .from(financeEventTransactions)
              .innerJoin(
                financeEconomicEvents,
                and(
                  eq(financeEconomicEvents.id, financeEventTransactions.economicEventId),
                  eq(financeEconomicEvents.userId, financeEventTransactions.userId),
                ),
              )
              .where(
                and(
                  eq(financeEventTransactions.userId, input.userId),
                  eq(financeEconomicEvents.userId, input.userId),
                  eq(financeEventTransactions.transactionId, transaction.id),
                ),
              )
              .limit(1);
          }
          if (!eventLink)
            throw new AppError("internal_error", "The Finance event link could not be prepared.");
          const why =
            typeof payload.why === "string"
              ? payload.why.slice(0, 1_000)
              : "This transaction needs user evidence before Finance maintenance can continue.";
          const prompt =
            typeof payload.prompt === "string"
              ? payload.prompt.slice(0, 1_000)
              : "How should this transaction be handled?";
          const stableKey = `${eventLink.economicEventId}:${reason}`;
          const [canonical] = await tx
            .select()
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.userId, input.userId),
                eq(financeReviewCases.stableKey, stableKey),
                inArray(financeReviewCases.status, ["open", "deferred"]),
              ),
            )
            .for("update")
            .limit(1);
          const evidence = {
            candidateId: candidate.id,
            candidateItemId: item.id,
            candidateRevision: input.candidateRevision,
            choices: Array.isArray(payload.choices) ? payload.choices : [],
            ...(clarification ? { clarification } : {}),
            maintenanceRunId: input.runId,
            merchant: transaction.merchant,
            prompt,
            sourceRefs,
            why,
          };
          const mergedEvidence = {
            ...(legacy?.evidence ?? {}),
            ...(canonical?.evidence ?? {}),
            ...evidence,
            ...(clarification ? { clarification } : {}),
          };
          if (legacy && legacy.id !== canonical?.id) {
            if (canonical) {
              await tx
                .update(financeReviewCases)
                .set({
                  resolution: {
                    rationale: "Consolidated into the canonical Finance Inbox case.",
                    type: "dismiss",
                  },
                  resolvedAt: now(),
                  status: "resolved",
                  updatedAt: now(),
                })
                .where(eq(financeReviewCases.id, legacy.id));
            } else {
              await tx
                .update(financeReviewCases)
                .set({
                  economicEventId: eventLink.economicEventId,
                  evidence: mergedEvidence,
                  impactAmount: Math.abs(transaction.amount),
                  lastSeenAt: now(),
                  reasonCode: reason,
                  stableKey,
                  updatedAt: now(),
                })
                .where(eq(financeReviewCases.id, legacy.id));
            }
          }
          const projectedReview = await inbox.upsertFinanceReview(
            {
              economicEventId: eventLink.economicEventId,
              evidence: mergedEvidence,
              impactAmount: Math.abs(transaction.amount) / 100,
              reason,
              transactionId: transaction.id,
              userId: input.userId,
            },
            tx,
          );
          const newlyIssued = await issueMaintenanceReviewQuestion(
            tx,
            input.userId,
            projectedReview.id,
          );
          if (newlyIssued)
            await mirrorNewMaintenanceReviewQuestion(tx, {
              userId: input.userId,
              runId: input.runId,
              candidateId: candidate.id,
              candidateItemId: item.id,
              candidateRevision: input.candidateRevision,
              review: newlyIssued.review,
              request: newlyIssued.request,
              requestId: input.context.requestId,
            });
          activeReviewIds.add(projectedReview.id);
        }
        if (input.context.financeExecution && input.context.maintenanceClaim)
          await assertFinanceDerivedCompletionClaim(tx, input.userId, input.runId, {
            claimId: input.context.maintenanceClaim.claimId,
            financeExecution: input.context.financeExecution,
          });
        const created = await newlyAskedQuestions(tx, input.userId, input.runId, [
          ...activeReviewIds,
        ]);
        const reused = activeReviewIds.size - created;
        return {
          created,
          ...(deferred ? { deferred } : {}),
          ...(reused ? { reused } : {}),
          total: activeReviewIds.size,
        };
      });
    },
    async beginMaintenanceCandidatePreparation(input: { runId: string; userId: string }) {
      return db.transaction(async (tx) => {
        await tx.execute(sql`set transaction isolation level repeatable read`);
        await guardFinanceExecutionTransaction(tx, input.userId, { runIds: [input.runId] });
        const [run] = await tx
          .select({ id: workspaceMaintenanceRuns.id, scope: workspaceMaintenanceRuns.scope })
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.id, input.runId),
              eq(workspaceMaintenanceRuns.userId, input.userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        if (!run) throw new AppError("not_found", "The Finance maintenance run is not available.");
        const [existing] = await tx
          .select()
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              sql`${financeMaintenanceCandidates.state} <> 'superseded'`,
            ),
          )
          .for("update")
          .limit(1);
        if (existing) {
          if (existing.state !== "preparing") {
            throw new AppError(
              "conflict",
              "The Finance maintenance candidate is no longer preparing.",
            );
          }
          return {
            candidateId: existing.id,
            complete:
              Object.hasOwn(existing.preparationCheckpoint as object, "lastCursor") &&
              (existing.preparationCheckpoint as { nextCursor?: unknown }).nextCursor === null,
            cursor: existing.preparationCursor,
            nextOrdinal: existing.nextOrdinal,
          };
        }
        const [created] = await tx
          .insert(financeMaintenanceCandidates)
          .values({
            discoveryRevision: null,
            nextOrdinal: 0,
            preparationCheckpoint: {},
            preparationCursor: null,
            projection: {
              budgetVariance: null,
              grossCashSpending: 0,
              personalSpending: 0,
              questions: 0,
              reimbursementsOutstanding: 0,
            },
            revision: financeCandidateRevision([]),
            runId: input.runId,
            state: "preparing",
            userId: input.userId,
          })
          .returning();
        if (!created) throw new Error("The Finance maintenance candidate could not be created.");
        return { candidateId: created.id, complete: false, cursor: null, nextOrdinal: 0 };
      });
    },
    async appendMaintenanceCandidatePage(input: {
      cursor: string | null;
      discoveryRevision: string;
      items: FinanceMaintenanceCandidateItemDraft[];
      nextCursor: string | null;
      runId: string;
      userId: string;
    }) {
      const items = input.items.map(normalizeCandidateDraft);
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, input.userId, { runIds: [input.runId] });
        const [run] = await tx
          .select({ id: workspaceMaintenanceRuns.id })
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.id, input.runId),
              eq(workspaceMaintenanceRuns.userId, input.userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        if (!run) throw new AppError("not_found", "The Finance maintenance run is not available.");
        const [candidate] = await tx
          .select()
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              eq(financeMaintenanceCandidates.state, "preparing"),
            ),
          )
          .for("update")
          .limit(1);
        if (!candidate)
          throw new AppError("conflict", "The Finance maintenance candidate is not preparing.");
        const checkpoint = candidate.preparationCheckpoint as {
          lastCursor?: string | null;
          nextCursor?: string | null;
          pageRevision?: string;
          startOrdinal?: number;
        };
        if (candidate.preparationCursor !== input.cursor) {
          if (
            checkpoint.lastCursor === input.cursor &&
            checkpoint.nextCursor === input.nextCursor &&
            checkpoint.pageRevision === input.discoveryRevision
          ) {
            return {
              candidateId: candidate.id,
              nextOrdinal: candidate.nextOrdinal,
              status: "replayed" as const,
            };
          }
          await tx
            .update(financeMaintenanceCandidates)
            .set({ state: "superseded", updatedAt: now() })
            .where(eq(financeMaintenanceCandidates.id, candidate.id));
          return {
            candidateId: candidate.id,
            nextOrdinal: candidate.nextOrdinal,
            status: "superseded" as const,
          };
        }
        const startOrdinal = candidate.nextOrdinal;
        if (items.length) {
          await tx.insert(financeMaintenanceCandidateItems).values(
            items.map(({ assumptions, ...item }, offset) => ({
              ...item,
              candidateId: candidate.id,
              ordinal: startOrdinal + offset,
              privatePayload: { ...item.privatePayload, assumptions },
            })),
          );
        }
        const nextOrdinal = startOrdinal + items.length;
        await tx
          .update(financeMaintenanceCandidates)
          .set({
            discoveryRevision: `sha256:${createHash("sha256")
              .update(`${candidate.discoveryRevision ?? ""}:${input.discoveryRevision}`)
              .digest("hex")}`,
            nextOrdinal,
            preparationCheckpoint: {
              lastCursor: input.cursor,
              nextCursor: input.nextCursor,
              pageRevision: input.discoveryRevision,
              startOrdinal,
            },
            preparationCursor: input.nextCursor,
            updatedAt: now(),
          })
          .where(eq(financeMaintenanceCandidates.id, candidate.id));
        return { candidateId: candidate.id, nextOrdinal, status: "appended" as const };
      });
    },
    async finalizeMaintenanceCandidatePreparation(input: { runId: string; userId: string }) {
      return db.transaction(async (tx) => {
        await tx.execute(sql`set transaction isolation level repeatable read`);
        await guardFinanceExecutionTransaction(tx, input.userId, { runIds: [input.runId] });
        const [run] = await tx
          .select({ id: workspaceMaintenanceRuns.id, scope: workspaceMaintenanceRuns.scope })
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.id, input.runId),
              eq(workspaceMaintenanceRuns.userId, input.userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        if (!run) throw new AppError("not_found", "The Finance maintenance run is not available.");
        const [candidate] = await tx
          .select()
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              eq(financeMaintenanceCandidates.state, "preparing"),
            ),
          )
          .for("update")
          .limit(1);
        if (!candidate)
          throw new AppError("conflict", "The Finance maintenance candidate is not preparing.");
        if (candidate.preparationCursor !== null)
          throw new AppError(
            "conflict",
            "The Finance maintenance candidate still has another page.",
          );
        const items = await tx
          .select({
            actionKind: financeMaintenanceCandidateItems.actionKind,
            disposition: financeMaintenanceCandidateItems.disposition,
            expectedRevision: financeMaintenanceCandidateItems.expectedRevision,
            fingerprint: financeMaintenanceCandidateItems.fingerprint,
            ordinal: financeMaintenanceCandidateItems.ordinal,
            privatePayload: financeMaintenanceCandidateItems.privatePayload,
            safeChanges: financeMaintenanceCandidateItems.safeChanges,
          })
          .from(financeMaintenanceCandidateItems)
          .where(eq(financeMaintenanceCandidateItems.candidateId, candidate.id))
          .orderBy(asc(financeMaintenanceCandidateItems.ordinal))
          .for("update");
        if (items.length !== candidate.nextOrdinal)
          throw new AppError("conflict", "The Finance maintenance candidate page ordinal changed.");
        const overlay = await maintenanceCandidateSnapshot(
          input.userId,
          run.scope,
          items,
          candidate.discoveryRevision,
          tx,
        );
        const [ready] = await tx
          .update(financeMaintenanceCandidates)
          .set({
            preparationCheckpoint: { finalized: true, nextOrdinal: candidate.nextOrdinal },
            projection: overlay.projection,
            revision: overlay.revision,
            state: "ready_for_challenge",
            updatedAt: now(),
          })
          .where(eq(financeMaintenanceCandidates.id, candidate.id))
          .returning();
        if (!ready) throw new Error("The Finance maintenance candidate could not be finalized.");
        return {
          candidateId: ready.id,
          fingerprints: items.map((item) => item.fingerprint),
          prepared: items.filter((item) => item.disposition === "prepared").length,
          questions: items.filter((item) => item.disposition === "question").length,
          revision: ready.revision,
        };
      });
    },
    maintenanceCandidateSnapshot,
    async prepareMaintenanceCandidate(input: {
      items: FinanceMaintenanceCandidateItemDraft[];
      runId: string;
      userId: string;
    }) {
      const items = input.items.map(normalizeCandidateDraft);
      const revision = `sha256:${createHash("sha256")
        .update(
          JSON.stringify(
            items.map((item) => [
              item.actionKind,
              item.disposition,
              item.expectedRevision,
              item.fingerprint,
            ]),
          ),
        )
        .digest("hex")}`;
      return db.transaction(async (tx) => {
        const [run] = await tx
          .select({ id: workspaceMaintenanceRuns.id })
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.id, input.runId),
              eq(workspaceMaintenanceRuns.userId, input.userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        if (!run) throw new AppError("not_found", "The Finance maintenance run is not available.");
        const [existing] = await tx
          .select()
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              sql`${financeMaintenanceCandidates.state} <> 'superseded'`,
            ),
          )
          .for("update")
          .limit(1);
        if (existing) {
          const stored = await tx
            .select({
              disposition: financeMaintenanceCandidateItems.disposition,
              fingerprint: financeMaintenanceCandidateItems.fingerprint,
            })
            .from(financeMaintenanceCandidateItems)
            .where(eq(financeMaintenanceCandidateItems.candidateId, existing.id))
            .orderBy(financeMaintenanceCandidateItems.ordinal)
            .for("update");
          const fingerprints = stored.map((item) => item.fingerprint);
          if (
            fingerprints.length === items.length &&
            fingerprints.every((fingerprint, index) => fingerprint === items[index]?.fingerprint)
          ) {
            return {
              candidateId: existing.id,
              fingerprints,
              prepared: stored.filter((item) => item.disposition === "prepared").length,
              questions: stored.filter((item) => item.disposition === "question").length,
              revision: existing.revision,
            };
          }
          await tx
            .update(financeMaintenanceCandidates)
            .set({ state: "superseded", updatedAt: now() })
            .where(eq(financeMaintenanceCandidates.id, existing.id));
        }
        const expenses = await tx
          .select({ amount: financeTransactions.amount })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, input.userId),
              eq(financeTransactions.direction, "expense"),
              eq(financeTransactions.pending, false),
            ),
          );
        const grossCashSpending = expenses.reduce((sum, row) => sum + row.amount / 100, 0);
        const [candidate] = await tx
          .insert(financeMaintenanceCandidates)
          .values({
            projection: {
              budgetVariance: null,
              grossCashSpending,
              personalSpending: grossCashSpending,
              questions: items.filter((item) => item.disposition === "question").length,
              reimbursementsOutstanding: 0,
            },
            revision,
            runId: input.runId,
            state: "preparing",
            userId: input.userId,
          })
          .returning();
        if (!candidate) throw new Error("The Finance maintenance candidate could not be saved.");
        if (items.length) {
          await tx.insert(financeMaintenanceCandidateItems).values(
            items.map(({ assumptions, ...item }, ordinal) => ({
              ...item,
              candidateId: candidate.id,
              ordinal,
              privatePayload: { ...item.privatePayload, assumptions },
            })),
          );
        }
        const [ready] = await tx
          .update(financeMaintenanceCandidates)
          .set({ state: "ready_for_challenge", updatedAt: now() })
          .where(eq(financeMaintenanceCandidates.id, candidate.id))
          .returning();
        if (!ready) throw new Error("The Finance maintenance candidate could not be finalized.");
        return {
          candidateId: ready.id,
          fingerprints: items.map((item) => item.fingerprint),
          prepared: items.filter((item) => item.disposition === "prepared").length,
          questions: items.filter((item) => item.disposition === "question").length,
          revision: ready.revision,
        };
      });
    },
    async getMaintenanceCandidate(userId: string, candidateId: string, includePreparing = false) {
      const [candidate] = await db
        .select()
        .from(financeMaintenanceCandidates)
        .where(
          and(
            eq(financeMaintenanceCandidates.id, candidateId),
            eq(financeMaintenanceCandidates.userId, userId),
            includePreparing
              ? undefined
              : sql`${financeMaintenanceCandidates.state} <> 'preparing'`,
          ),
        )
        .limit(1);
      if (!candidate)
        throw new AppError("not_found", "The Finance maintenance candidate is not available.");
      return financeMaintenanceCandidateSchema.parse({
        createdAt: candidate.createdAt.toISOString(),
        id: candidate.id,
        projection: candidate.projection,
        revision: candidate.revision,
        runId: candidate.runId,
        state: candidate.state,
        updatedAt: candidate.updatedAt.toISOString(),
        userId: candidate.userId,
      });
    },
    async listMaintenanceCandidateItems(
      userId: string,
      candidateId: string,
      cursor?: string,
      limit = 50,
      includePreparing = false,
    ) {
      const [candidate] = await db
        .select({ id: financeMaintenanceCandidates.id })
        .from(financeMaintenanceCandidates)
        .where(
          and(
            eq(financeMaintenanceCandidates.id, candidateId),
            eq(financeMaintenanceCandidates.userId, userId),
            includePreparing
              ? undefined
              : sql`${financeMaintenanceCandidates.state} <> 'preparing'`,
          ),
        )
        .limit(1);
      if (!candidate)
        throw new AppError("not_found", "The Finance maintenance candidate is not available.");
      const afterOrdinal = cursor ? decodeCandidateItemCursor(cursor) : -1;
      const boundedLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
      const rows = await db
        .select({
          actionKind: financeMaintenanceCandidateItems.actionKind,
          candidateId: financeMaintenanceCandidateItems.candidateId,
          createdAt: financeMaintenanceCandidateItems.createdAt,
          disposition: financeMaintenanceCandidateItems.disposition,
          evidence: financeMaintenanceCandidateItems.evidence,
          expectedRevision: financeMaintenanceCandidateItems.expectedRevision,
          fingerprint: financeMaintenanceCandidateItems.fingerprint,
          id: financeMaintenanceCandidateItems.id,
          ordinal: financeMaintenanceCandidateItems.ordinal,
          safeChanges: financeMaintenanceCandidateItems.safeChanges,
          sourceRefs: financeMaintenanceCandidateItems.sourceRefs,
          updatedAt: financeMaintenanceCandidateItems.updatedAt,
        })
        .from(financeMaintenanceCandidateItems)
        .where(
          and(
            eq(financeMaintenanceCandidateItems.candidateId, candidateId),
            gt(financeMaintenanceCandidateItems.ordinal, afterOrdinal),
          ),
        )
        .orderBy(asc(financeMaintenanceCandidateItems.ordinal))
        .limit(boundedLimit + 1);
      const hasMore = rows.length > boundedLimit;
      const items = rows.slice(0, boundedLimit).map((item) =>
        financeMaintenanceCandidateItemProjectionSchema.parse({
          ...item,
          createdAt: item.createdAt.toISOString(),
          updatedAt: item.updatedAt.toISOString(),
        }),
      );
      const finalItem = items.at(-1);
      return financeMaintenanceCandidateItemPageSchema.parse({
        items,
        nextCursor: hasMore && finalItem ? encodeCandidateItemCursor(finalItem.ordinal) : null,
      });
    },
    async proposeOutstandingCategorizations(
      userId: string,
      scope: MaintenanceScope,
      cursor?: string,
      onProgress?: FinanceSyncProgress,
    ): Promise<FinanceCategorizationProposalPage> {
      await onProgress?.();
      if (scope.type === "target" && scope.entityType === "finance_transaction") {
        const row = await ownedTransaction(userId, scope.id);
        if (!row.needsReview) return { items: [], nextCursor: null };
        const value = await enrichTransaction(row);
        return {
          items: [await categorizationProposal(userId, value)],
          nextCursor: null,
        };
      }
      if (scope.type === "target" && scope.entityType === "finance_review_case") {
        const [review] = await db
          .select({ transactionId: financeReviewCases.transactionId })
          .from(financeReviewCases)
          .where(and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)))
          .limit(1);
        if (!review) throw new AppError("not_found", "The finance review case was not found.");
        const row = await ownedTransaction(userId, review.transactionId);
        if (!row.needsReview) return { items: [], nextCursor: null };
        return {
          items: [await categorizationProposal(userId, await enrichTransaction(row))],
          nextCursor: null,
        };
      }
      if (
        scope.type === "target" &&
        scope.entityType !== "finance_account" &&
        scope.entityType !== "finance_transaction" &&
        scope.entityType !== "finance_review_case"
      ) {
        throw new AppError("invalid_request", "The Finance target type is not supported.");
      }
      if (scope.type === "target" && scope.entityType === "finance_account") {
        await ownedAccount(userId, scope.id);
      }
      return this.proposeCategorizations(userId, {
        ...(scope.type === "window" ? { from: scope.start, to: scope.end } : {}),
        ...(scope.type === "target" && scope.entityType === "finance_account"
          ? { accountId: scope.id }
          : {}),
        ...(cursor ? { cursor } : {}),
        limit: 50,
        review: "needs_review",
      });
    },
    async preparedCategorizationBasis(
      decision: ApplyFinanceCategorizationsInput["decisions"][number],
      userId: string,
      executor: FinanceReadExecutor = db,
    ): Promise<"merchant_rule" | "transaction_evidence" | null> {
      const item = await ownedTransaction(userId, decision.transactionId, executor);
      if (item.updatedAt.toISOString() !== decision.expectedTransactionUpdatedAt) return null;
      if (item.reconciliationStatus === "candidate") return null;
      const [transferReview] = await executor
        .select({ id: financeReviewCases.id })
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.transactionId, item.id),
            eq(financeReviewCases.userId, userId),
            eq(financeReviewCases.reason, "possible_transfer"),
            inArray(financeReviewCases.status, ["deferred", "open"]),
          ),
        )
        .limit(1);
      if (transferReview) return null;
      const proposal = await categorizationProposal(userId, transaction(item), undefined, executor);
      if (
        proposal.suggestedCategory?.id !== decision.categoryId ||
        proposal.confidence !== decision.confidence ||
        !proposal.meetsPolicyThreshold ||
        !["merchant_rule", "transaction_evidence"].includes(proposal.suggestionBasis ?? "")
      )
        return null;
      return proposal.suggestionBasis;
    },
    async validatePreparedCategorizations(
      input: ApplyFinanceCategorizationsInput,
      userId: string,
      executor: FinanceReadExecutor = db,
    ) {
      for (const decision of input.decisions) {
        if (!(await this.preparedCategorizationBasis(decision, userId, executor))) return false;
      }
      return true;
    },
    async applyCategorizations(
      input: ApplyFinanceCategorizationsInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ): Promise<FinanceCategorizationApplyResult[]> {
      if (
        context.principal.actorType === "agent" &&
        context.financePreparedAction !== true &&
        input.decisions.some((decision) => decision.learnMerchant === "always")
      ) {
        throw new AppError(
          "forbidden",
          "Permanent merchant rules require review or an explicitly prepared Finance action.",
        );
      }
      // An action-review approval is all-or-nothing: letting the legacy batch
      // result wrapper convert one writer error into a returned `failed` item
      // would terminalize the review after a partial ledger mutation.
      if (executor) {
        // One approval can include two purchases at the same merchant. Resolve
        // the rule against the locked pre-write history, never the first edit
        // made by this very batch. Each target still checks its own token.
        let ruleBatch: RuleBatch | undefined;
        if (input.decisions.some((row) => row.learnMerchant === "always")) {
          await lockReimbursementTopology(executor, context.principal.userId);
          ruleBatch = {
            snapshot: await loadRulePreviews(executor, context.principal.userId),
            pending: [],
          };
        }
        const results: FinanceCategorizationApplyResult[] = [];
        for (const decision of input.decisions) {
          const result = await applyCategorization(
            decision,
            context,
            context.principal.actorType === "user" ? "user" : "agent",
            "confirmed",
            ruleBatch ? { ruleBatch } : {},
            executor,
          );
          results.push({
            ...result,
            error: null,
            status: result.applied ? "applied" : "review_required",
            transactionId: decision.transactionId,
          });
        }
        // A new rule would otherwise change a later purchase’s proposal
        // from transaction evidence to a merchant rule mid-approval.
        for (const rule of ruleBatch?.pending ?? []) await learnCategoryRule(executor, rule);
        return results;
      }
      return mapWithConcurrency(input.decisions, 4, async (decision) => {
        try {
          const result = await applyCategorization(
            decision,
            context,
            context.principal.actorType === "user" ? "user" : "agent",
            "confirmed",
            {},
            executor,
          );
          return {
            ...result,
            error: null,
            status: result.applied ? ("applied" as const) : ("review_required" as const),
            transactionId: decision.transactionId,
          };
        } catch (error) {
          return {
            applied: false,
            error: categorizationApplyError(error, context.requestId),
            replayed: false,
            status: "failed" as const,
            threshold: null,
            transaction: null,
            transactionId: decision.transactionId,
          };
        }
      });
    },
    async applyApprovedRules(
      input: ApplyFinanceCategorizationsInput,
      context: MutationContext,
    ): Promise<FinanceCategorizationApplyResult[]> {
      if (context.principal.actorType !== "agent") {
        throw new AppError("forbidden", "Finance maintenance rules require an agent principal.");
      }
      if (input.decisions.some((decision) => decision.learnMerchant !== "never")) {
        throw new AppError(
          "invalid_request",
          "Applying an approved Finance rule does not create or alter merchant rules.",
        );
      }
      for (const decision of input.decisions) {
        const row = await ownedTransaction(context.principal.userId, decision.transactionId);
        if (row.pending) {
          throw new AppError(
            "invalid_request",
            "Pending transactions cannot be categorized by maintenance.",
          );
        }
        const [protectedReview] = await db
          .select({ id: financeReviewCases.id })
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.transactionId, row.id),
              eq(financeReviewCases.userId, context.principal.userId),
              eq(financeReviewCases.reason, "possible_transfer"),
              inArray(financeReviewCases.status, ["deferred", "open"]),
            ),
          )
          .limit(1);
        if (row.reconciliationStatus === "candidate" || protectedReview) {
          throw new AppError(
            "forbidden",
            "Confirming an ambiguous transfer requires an interactive user session.",
          );
        }
      }
      return mapWithConcurrency(input.decisions, 4, async (decision) => {
        try {
          const result = await applyCategorization(decision, context, "rule");
          return {
            ...result,
            error: null,
            status: "applied" as const,
            transactionId: decision.transactionId,
          };
        } catch (error) {
          return {
            applied: false,
            error: categorizationApplyError(error, context.requestId),
            replayed: false,
            status: "failed" as const,
            threshold: null,
            transaction: null,
            transactionId: decision.transactionId,
          };
        }
      });
    },
    async applyApprovedOneOffs(
      input: ApplyFinanceCategorizationsInput,
      context: MutationContext,
    ): Promise<FinanceCategorizationApplyResult[]> {
      if (context.principal.actorType !== "agent") {
        throw new AppError("forbidden", "Finance maintenance one-offs require an agent principal.");
      }
      if (input.decisions.some((decision) => decision.learnMerchant !== "never")) {
        throw new AppError(
          "invalid_request",
          "Finance maintenance never creates reusable merchant rules from one-off decisions.",
        );
      }
      for (const decision of input.decisions) {
        const row = await ownedTransaction(context.principal.userId, decision.transactionId);
        if (row.pending) {
          throw new AppError(
            "invalid_request",
            "Pending transactions cannot be categorized by maintenance.",
          );
        }
        const [protectedReview] = await db
          .select({ id: financeReviewCases.id })
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.transactionId, row.id),
              eq(financeReviewCases.userId, context.principal.userId),
              eq(financeReviewCases.reason, "possible_transfer"),
              inArray(financeReviewCases.status, ["deferred", "open"]),
            ),
          )
          .limit(1);
        if (row.reconciliationStatus === "candidate" || protectedReview) {
          throw new AppError(
            "forbidden",
            "Confirming an ambiguous transfer requires an interactive user session.",
          );
        }
      }
      return this.applyCategorizations(input, context);
    },
    async refreshMaintenanceQuestionsForUser(
      userId: string,
      scope: MaintenanceScope,
      context?: MutationContext,
      onProgress?: FinanceSyncProgress,
    ) {
      await onProgress?.();
      await assertMaintenanceScopeOwned(userId, scope);
      const reviewsBefore = await db
        .select()
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.userId, userId),
            inArray(financeReviewCases.status, ["deferred", "open"]),
          ),
        );
      const targetReviewTransactionId =
        scope.type === "target" && scope.entityType === "finance_review_case"
          ? (reviewsBefore.find((review) => review.id === scope.id)?.transactionId ?? null)
          : null;
      const timezone = await planningTimezone(userId);
      const inScope = (row: typeof financeTransactions.$inferSelect) => {
        if (scope.type === "window" && timezone) {
          const day = financeSpendingLocalDate(row.transactionDate, timezone);
          return day >= scope.start && day <= scope.end;
        }
        if (scope.type !== "target") return true;
        if (scope.entityType === "finance_transaction") return row.id === scope.id;
        if (scope.entityType === "finance_account") return row.accountId === scope.id;
        if (scope.entityType === "finance_review_case") return row.id === targetReviewTransactionId;
        return false;
      };
      const rows = (
        await db
          .select(ownerTransactionColumns(userId))
          .from(financeTransactions)
          .where(eq(financeTransactions.userId, userId))
          .orderBy(financeTransactions.id)
      ).filter(inScope);
      const openByTransaction = new Map<string, typeof reviewsBefore>();
      for (const review of reviewsBefore) {
        const entries = openByTransaction.get(review.transactionId) ?? [];
        entries.push(review);
        openByTransaction.set(review.transactionId, entries);
      }
      const accounts = await db
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId));
      // Discovery is advisory. Revalidate live legs, links and the exact
      // question generations under the same owner lock as human decisions.
      // A maintenance run must not reopen something answered mid-scan.
      const refresh = async (group: typeof rows, duplicate: boolean) => {
        await onProgress?.();
        const ids = group.map((row) => row.id);
        const observed = group.flatMap((row) => openByTransaction.get(row.id) ?? []);
        const review = await db.transaction(async (tx) => {
          await lockReimbursementTopology(tx, userId);
          await assertMaintenanceClaim(tx, context);
          const current = await tx
            .select(ownerTransactionColumns(userId))
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.userId, userId),
                sql`${financeTransactions.id} = ANY(${sql.param(ids)}::uuid[])`,
              ),
            )
            .orderBy(financeTransactions.id)
            .for("update");
          const revisions = new Map(group.map((row) => [row.id, row.contextualRevision]));
          if (
            current.length !== ids.length ||
            current.some((row) => revisions.get(row.id) !== row.contextualRevision || row.pending)
          )
            return;
          const active = await tx
            .select()
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.userId, userId),
                sql`${financeReviewCases.transactionId} = ANY(${sql.param(ids)}::uuid[])`,
                inArray(financeReviewCases.status, ["deferred", "open"]),
              ),
            )
            .orderBy(financeReviewCases.id)
            .for("update");
          const seen = new Map(observed.map((row) => [row.id, row]));
          if (
            active.length !== observed.length ||
            active.some(
              (row) =>
                seen.get(row.id)?.contextualRevision !== row.contextualRevision ||
                seen.get(row.id)?.actionRevision !== row.actionRevision,
            )
          )
            return;
          if (duplicate) {
            if (active.some((row) => row.reason === "possible_duplicate")) return;
            const [remaining] = await possibleDuplicatePostings(tx, userId, current, accounts);
            const candidate = remaining?.find((row) => !openByTransaction.has(row.id));
            if (!candidate) return;
            return putInReview(
              candidate.id,
              userId,
              "possible_duplicate",
              null,
              "Another posted transaction has the same account, date, merchant, amount, and direction.",
              tx,
              context,
              await financeTransactionSource(userId, candidate, tx),
            );
          }
          const row = current[0];
          if (!row?.needsReview || (active.length && !active.some(canRefreshCategory))) return;
          const source = await financeTransactionSource(userId, row, tx);
          const proposal = await categorizationProposal(
            userId,
            await enrichTransaction(row, tx),
            source,
            tx,
          );
          return putInReview(
            row.id,
            userId,
            proposal.suggestedCategory ? "low_confidence" : "unknown_merchant",
            proposal.suggestedCategory?.id ?? null,
            proposal.rationale,
            tx,
            context,
            source,
            "preserve_open_context_rationale",
          );
        });
        if (review && !openByTransaction.has(review.transactionId))
          openByTransaction.set(review.transactionId, [review]);
      };
      const duplicateTransactionIds = new Set<string>();
      for (const group of await possibleDuplicatePostings(db, userId, rows, accounts)) {
        for (const row of group) duplicateTransactionIds.add(row.id);
        if (
          group.some((row) =>
            openByTransaction.get(row.id)?.some((review) => review.reason === "possible_duplicate"),
          )
        )
          continue;
        if (group.some((row) => !openByTransaction.has(row.id))) await refresh(group, true);
      }
      for (const row of rows) {
        if (!row.needsReview || row.pending || duplicateTransactionIds.has(row.id)) continue;
        const existing = openByTransaction.get(row.id);
        if (!existing || existing.some(canRefreshCategory)) await refresh([row], false);
      }
      const today = financeSpendingLocalDate(now().toISOString(), timezone);
      const trailingHistoryStart = new Date(today);
      trailingHistoryStart.setUTCFullYear(trailingHistoryStart.getUTCFullYear() - 1);
      const [
        budgets,
        allocations,
        reimbursementRows,
        reimbursementMatches,
        obligations,
        trailingHistory,
      ] = await Promise.all([
        db.select().from(financeBudgets).where(eq(financeBudgets.userId, userId)),
        db
          .select()
          .from(financeTransactionAllocations)
          .where(eq(financeTransactionAllocations.userId, userId)),
        db.select().from(financeReimbursements).where(eq(financeReimbursements.userId, userId)),
        db
          .select()
          .from(financeReimbursementMatches)
          .where(eq(financeReimbursementMatches.userId, userId)),
        db
          .select()
          .from(financeRecurringObligations)
          .where(
            and(
              eq(financeRecurringObligations.userId, userId),
              eq(financeRecurringObligations.status, "active"),
            ),
          ),
        db
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              eq(financeTransactions.direction, "expense"),
              eq(financeTransactions.pending, false),
              gte(financePostingDay(timezone), trailingHistoryStart.toISOString().slice(0, 10)),
              lte(financePostingDay(timezone), today),
            ),
          )
          .orderBy(desc(financePostingDay(timezone)), desc(financeTransactions.id))
          .limit(500),
      ]);
      const accountById = new Map(accounts.map((account) => [account.id, account]));
      const allocationsByTransaction = new Map<string, typeof allocations>();
      for (const allocation of allocations) {
        const items = allocationsByTransaction.get(allocation.transactionId) ?? [];
        items.push(allocation);
        allocationsByTransaction.set(allocation.transactionId, items);
      }
      const currentMonth = today.slice(0, 7);
      const budgetByCategory = new Map(
        budgets
          .filter((budget) => budget.month === currentMonth)
          .map((budget) => [budget.category, budget]),
      );
      const sourceFor = (item: typeof financeTransactions.$inferSelect) => {
        const account = accountById.get(item.accountId);
        return account ? financeTransactionSourceValue(account, item) : null;
      };
      const postedExpenses = rows.filter(
        (item) =>
          !item.pending &&
          item.direction === "expense" &&
          financeSpendingLocalDate(item.transactionDate, timezone) <= today,
      );
      const reservedExpenses = await reservedLedgerTransactions(
        db,
        userId,
        postedExpenses.map((row) => row.id),
      );
      for (const row of postedExpenses) {
        if (openByTransaction.has(row.id)) continue;
        const activeAllocations = (allocationsByTransaction.get(row.id) ?? []).filter(
          (allocation) => allocation.state === "active",
        );
        // Include settled, partially paid cancelled and older-generation
        // claims as well as active ledger links. An answer replaces the entire
        // allocation, so only ask when one exact allocation can be replaced.
        if (
          reservedExpenses.has(row.id) ||
          row.transferGroupId ||
          activeAllocations.length !== 1 ||
          activeAllocations[0]?.amount !== row.amount
        )
          continue;
        const source = sourceFor(row);
        if (!source) continue;
        const recurring = obligations.find(
          (obligation) =>
            normalizedMerchant(obligation.merchant) === normalizedMerchant(row.merchant),
        );
        const anomaly = detectFinanceAnomalies({
          budgetMaterialityCents: Math.round(
            (budgetByCategory.get(row.category ?? "")?.limit ?? 0) * 0.1,
          ),
          ...(recurring
            ? {
                expectedRecurring: {
                  expectedAmountCents: recurring.expectedAmount,
                  // The charge that paid the bill already moved its next date a cycle on.
                  expectedDate:
                    recurring.lastObservedDate === row.transactionDate
                      ? row.transactionDate
                      : recurring.nextExpectedDate,
                  toleranceCents: recurring.amountTolerance,
                  windowDays:
                    recurring.cadence === "weekly" ? 2 : recurring.cadence === "biweekly" ? 3 : 5,
                },
              }
            : {}),
          history: trailingHistory
            .filter(
              (item) =>
                item.accountId === row.accountId &&
                item.id !== row.id &&
                financeSpendingLocalDate(item.transactionDate, timezone) <
                  financeSpendingLocalDate(row.transactionDate, timezone),
            )
            .flatMap((item) => {
              const historySource = sourceFor(item);
              return historySource
                ? [
                    {
                      amountCents: item.amount,
                      category: item.category,
                      date: financeSpendingLocalDate(item.transactionDate, timezone),
                      id: item.id,
                      merchant: item.merchant,
                      sourceRef: historySource,
                    },
                  ]
                : [];
            }),
          reimbursementExpectedCents: 0,
          transaction: {
            amountCents: row.amount,
            category: row.category,
            date: financeSpendingLocalDate(row.transactionDate, timezone),
            id: row.id,
            merchant: row.merchant,
            sourceRef: source,
          },
        });
        if (!anomaly) continue;
        await putReimbursementQuestion(
          row.id,
          userId,
          "expense_reimbursement",
          source,
          anomaly.rationale,
          {
            allocationIds: activeAllocations.map((item) => item.id),
            transactionId: row.id,
          },
          context,
        );
      }

      const outstanding = reimbursementRows.filter(
        (reimbursement) =>
          reimbursement.status !== "cancelled" &&
          reimbursement.status !== "received" &&
          reimbursement.expectedAmount > reimbursement.receivedAmount,
      );
      const { compatible } = await receiptEligibility(
        db,
        userId,
        outstanding.map((item) => item.allocationId),
        rows.filter((item) => item.direction === "income").map((item) => item.id),
      );
      const plausibleCredits = new Map(
        selectPlausibleReimbursementCredits({
          compatible,
          credits: rows
            .filter((item) => item.direction === "income")
            .map((item) => ({
              amount: item.amount,
              category: item.category,
              date: financeSpendingLocalDate(item.transactionDate, timezone),
              id: item.id,
              merchant: item.merchant,
              pending: item.pending,
            })),
          matches: reimbursementMatches,
          reimbursements: reimbursementRows,
        }).map((candidate) => [candidate.transactionId, candidate]),
      );
      for (const credit of rows) {
        const candidate = plausibleCredits.get(credit.id);
        if (
          !candidate ||
          openByTransaction.has(credit.id) ||
          isProviderTransfer(credit.category) ||
          isIncomeCategory(credit.category) ||
          isRefundOrReversal(credit)
        )
          continue;
        const { reimbursementIds, remainingAmount: unmatchedAmount } = candidate;
        const source = sourceFor(credit);
        if (!source) continue;
        await putReimbursementQuestion(
          credit.id,
          userId,
          "credit_match",
          source,
          `This incoming payment has ${reimbursementIds.length} plausible outstanding reimbursement candidate${reimbursementIds.length === 1 ? "" : "s"}. Match only supported cents; combined credits may settle more than one case.`,
          {
            reimbursementIds,
            transactionId: credit.id,
            unmatchedAmount,
          },
          context,
        );
      }
      const scopedIds = new Set(rows.map((row) => row.id));
      const scopedReviews = (
        await db
          .select({ id: financeReviewCases.id, transactionId: financeReviewCases.transactionId })
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.userId, userId),
              inArray(financeReviewCases.status, ["open", "deferred"]),
            ),
          )
      ).filter((review) => scopedIds.has(review.transactionId));
      const beforeIds = new Set(reviewsBefore.map((review) => review.id));
      return {
        created: scopedReviews.filter((review) => !beforeIds.has(review.id)).length,
        total: scopedReviews.length,
      };
    },
    async resolveReview(
      id: string,
      input: FinanceReviewDecisionInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      const readExecutor = executor ?? db;
      const reviewedExecution =
        context.principal.actorType === "agent" && context.principal.scopes.has("finances:execute");
      if (reviewedExecution)
        await requireWorkspaceExecution(readExecutor, context.principal, "finances", now());
      const [review] = await readExecutor
        .select()
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.id, id),
            eq(financeReviewCases.userId, context.principal.userId),
            inArray(financeReviewCases.status, ["deferred", "open"]),
          ),
        )
        .limit(1);
      if (!review) throw new AppError("not_found", "The finance review case was not found.");
      if (
        !reviewedExecution &&
        context.principal.actorType === "agent" &&
        input.learnMerchant === "always"
      ) {
        throw new AppError(
          "forbidden",
          "Permanent merchant rules require review in an interactive user session.",
        );
      }
      if (
        !reviewedExecution &&
        context.principal.actorType === "agent" &&
        input.action === "confirm_transfer"
      ) {
        throw new AppError(
          "forbidden",
          "Confirming an ambiguous transfer requires an interactive user session.",
        );
      }
      if (input.action === "confirm_transfer" && review.reason !== "possible_transfer") {
        throw new AppError(
          "invalid_request",
          "Only a possible-transfer review can be confirmed as a transfer.",
        );
      }
      if (review.reason === "possible_transfer" && input.action === "approve") {
        throw new AppError(
          "invalid_request",
          "Confirm or recategorize an ambiguous transfer explicitly.",
        );
      }
      if (
        context.principal.actorType === "agent" &&
        input.action !== "defer" &&
        (input.confidence === undefined || input.expectedTransactionUpdatedAt === undefined)
      ) {
        throw new AppError(
          "invalid_request",
          "Agent review decisions require the accepted proposal confidence and transaction revision.",
        );
      }
      if (input.action === "defer") {
        if (review.status === "deferred") return { deferred: true };
        const defer = async (tx: FinanceActionWriteExecutor) => {
          if (reviewedExecution)
            await requireWorkspaceExecution(tx, context.principal, "finances", now());
          const [updated] = await tx
            .update(financeReviewCases)
            .set({ status: "deferred", updatedAt: now() })
            .where(and(eq(financeReviewCases.id, review.id), eq(financeReviewCases.status, "open")))
            .returning();
          if (!updated) {
            const [current] = await tx
              .select({ status: financeReviewCases.status })
              .from(financeReviewCases)
              .where(eq(financeReviewCases.id, review.id))
              .limit(1);
            if (current?.status === "deferred") return;
            throw new AppError(
              "conflict",
              "The finance review case changed before it was deferred.",
            );
          }
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.review_deferred",
              after: { id: updated.id, status: updated.status },
              before: { id: review.id, status: review.status },
              entityId: review.id,
              entityType: "finance_review_case",
              ...context,
            }),
          );
        };
        if (executor) await defer(executor);
        else await db.transaction(defer);
        return { deferred: true };
      }
      if (input.expectedTransactionUpdatedAt === undefined) {
        throw new AppError(
          "invalid_request",
          "Resolving a Finance review requires the displayed transaction revision.",
        );
      }
      const current = await ownedTransaction(
        context.principal.userId,
        review.transactionId,
        readExecutor,
      );
      if (input.action === "approve") {
        const existing = await activeAllocationEvidence(readExecutor, current);
        if (existing.hasHistory) {
          // An accepted single-category proposal cannot authorize an existing multi-category split.
          if (
            !["agent", "user"].includes(context.principal.actorType) ||
            !context.principal.scopes.has("finances:write")
          )
            throw new AppError(
              "forbidden",
              "Approving a saved breakdown requires a user or scoped agent session.",
            );
          if (input.learnMerchant === "always")
            throw new AppError(
              "invalid_request",
              "A saved breakdown cannot become a single merchant category rule.",
            );
          const scope = context.financeReviewBatchScope;
          if (
            scope &&
            (!executor ||
              scope.transactionId !== current.id ||
              scope.reviewId !== review.id ||
              scope.transferReview)
          )
            throw new AppError(
              "invalid_request",
              "The internal Finance batch scope does not match the saved breakdown review.",
            );
          const approve = async (tx: FinanceActionWriteExecutor) => {
            await lockReimbursementTopology(tx, context.principal.userId);
            if (reviewedExecution)
              await requireWorkspaceExecution(tx, context.principal, "finances", now());
            await assertMaintenanceClaim(tx, context);
            const [parent] = await tx
              .select()
              .from(financeTransactions)
              .where(
                and(
                  eq(financeTransactions.id, current.id),
                  eq(financeTransactions.userId, context.principal.userId),
                ),
              )
              .for("update")
              .limit(1);
            if (!parent || parent.updatedAt.toISOString() !== input.expectedTransactionUpdatedAt)
              throw new AppError(
                "conflict",
                "The transaction changed while its saved breakdown was being reviewed.",
              );
            await checkEditRevision(tx, parent, input);
            const reviews = await tx
              .select()
              .from(financeReviewCases)
              .where(
                and(
                  eq(financeReviewCases.userId, context.principal.userId),
                  eq(financeReviewCases.transactionId, parent.id),
                  inArray(financeReviewCases.status, ["deferred", "open"]),
                ),
              )
              .orderBy(financeReviewCases.id)
              .for("update");
            const target = reviews.find((item) => item.id === review.id);
            if (!target || target.contextualRevision !== review.contextualRevision)
              throw new AppError(
                "conflict",
                "The finance review case changed before the decision was applied.",
              );
            if (
              ![
                "ambiguous_merchant",
                "card_purpose_mismatch",
                "low_confidence",
                "unknown_merchant",
              ].includes(target.reason) ||
              ![
                "card_purpose_mismatch",
                "category_ambiguity",
                "merchant_identity",
                "missing_provenance",
              ].includes(target.reasonCode)
            )
              throw new AppError(
                "invalid_request",
                "This review needs its own evidence-specific resolution.",
              );
            const evidence = await activeAllocationEvidence(tx, parent);
            if (!evidence.complete)
              throw new AppError(
                "invalid_request",
                "A complete current saved breakdown is required before this review can be approved.",
              );
            let threshold = 1;
            if (context.principal.actorType === "agent") {
              const allocation = evidence.allocations[0];
              if (
                evidence.allocations.length !== 1 ||
                !allocation ||
                parent.categoryId !== allocation.categoryId ||
                reviews.some((item) => item.reason === "possible_transfer")
              )
                throw new AppError(
                  "forbidden",
                  "An agent category proposal cannot approve a multi-category or ambiguous-transfer breakdown.",
                );
              await tx
                .select({ id: financeCategories.id })
                .from(financeCategories)
                .where(eq(financeCategories.userId, context.principal.userId))
                .orderBy(financeCategories.id)
                .for("update");
              const proposal = await categorizationProposal(
                context.principal.userId,
                transaction(parent),
                undefined,
                tx,
              );
              if (
                proposal.suggestedCategory?.id !== allocation.categoryId ||
                proposal.confidence !== input.confidence ||
                proposal.suggestionBasis !== "transaction_evidence"
              )
                throw new AppError(
                  "conflict",
                  "The accepted categorization no longer matches the server proposal.",
                );
              threshold = proposal.threshold;
              if (!proposal.meetsPolicyThreshold)
                return {
                  applied: false,
                  replayed: false,
                  threshold,
                  transaction: await enrichTransaction(parent, tx),
                };
            }
            await tx
              .update(financeReviewCases)
              .set({ resolvedAt: now(), status: "resolved", updatedAt: now() })
              .where(eq(financeReviewCases.id, target.id));
            const [updated] = await tx
              .update(financeTransactions)
              .set({ needsReview: reviews.some((item) => item.id !== target.id), updatedAt: now() })
              .where(eq(financeTransactions.id, parent.id))
              .returning();
            if (!updated)
              throw new AppError(
                "conflict",
                "The transaction changed while its saved breakdown was being reviewed.",
              );
            const after = await enrichTransaction(updated, tx);
            const source = context.maintenance
              ? await financeTransactionSource(context.principal.userId, parent, tx)
              : null;
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.transaction_categorized",
                before: transactionAuditSnapshot(transaction(parent)),
                after: {
                  ...transactionAuditSnapshot(after),
                  reviewId: target.id,
                  allocations: evidence.allocations.map(transactionAllocation),
                  rationale: input.rationale,
                  ...(source ? maintenanceAuditAttribution(context, source) : {}),
                },
                entityId: parent.id,
                entityType: "finance_transaction",
                ...context,
              }),
            );
            return { applied: true, replayed: false, threshold, transaction: after };
          };
          // Supplied executors retain their caller's admission/guard contract, as above.
          return executor
            ? approve(executor)
            : db.transaction(async (tx) => {
                await guardFinanceExecutionTransaction(tx, context.principal.userId, {
                  actorIds:
                    context.principal.actorType === "agent" ? [context.principal.actorId] : [],
                  connectionIds: context.principal.authorizationConnectionId
                    ? [context.principal.authorizationConnectionId]
                    : [],
                });
                return approve(tx);
              });
        }
      }
      // Signed provider direction is authoritative when available; the user
      // choice is only the fallback for legacy/manual rows without provenance.
      const nonTransferDirection =
        review.reason === "possible_transfer" && input.action === "recategorize"
          ? (current.providerDirection ?? input.nonTransferDirection)
          : undefined;
      if (
        review.reason === "possible_transfer" &&
        input.action === "recategorize" &&
        nonTransferDirection === undefined
      ) {
        throw new AppError(
          "invalid_request",
          "Choose whether this non-transfer transaction is income or an expense.",
        );
      }
      const categoryId =
        input.action === "approve"
          ? (current.categoryId ?? review.suggestedCategoryId)
          : input.action === "confirm_transfer"
            ? (await categoryForName(context.principal.userId, "Transfers", readExecutor)).id
            : input.categoryId;
      if (!categoryId)
        throw new AppError("invalid_request", "Choose a category before resolving this review.");
      const result = await applyCategorization(
        {
          categoryId,
          confidence: context.principal.actorType === "agent" ? (input.confidence ?? 0) : 1,
          expectedEditRevision: input.expectedEditRevision,
          expectedTransactionUpdatedAt: input.expectedTransactionUpdatedAt,
          learnMerchant: input.learnMerchant,
          rulePreviewRevision: input.rulePreviewRevision,
          rationale:
            input.rationale ??
            (context.principal.actorType === "user"
              ? "Reviewed in an interactive user session."
              : "Reviewed through a scoped agent action."),
          transactionId: current.id,
        },
        context,
        context.principal.actorType === "user" ? "user" : "agent",
        input.action === "recategorize" && current.categoryId !== categoryId
          ? "corrected"
          : "confirmed",
        input.action === "confirm_transfer"
          ? {
              auditAction: "finance.transfer_confirmed",
              direction: "transfer",
              reconciliationStatus: "confirmed",
              requiredReviewId: review.id,
              reviewedExecution,
            }
          : review.reason === "possible_transfer"
            ? {
                direction: nonTransferDirection as "expense" | "income",
                reconciliationStatus: "not_applicable",
                requiredReviewId: review.id,
                reviewedExecution,
              }
            : { requiredReviewId: review.id, reviewedExecution },
        executor,
      );
      return result;
    },
    async backfillLearning(limit = 100) {
      const rows = await db
        .select()
        .from(financeTransactions)
        .where(or(isNull(financeTransactions.merchantId), isNull(financeTransactions.categoryId)))
        .orderBy(desc(financeTransactions.createdAt))
        .limit(limit);
      class BusyContextualParent extends Error {
        constructor(cause: unknown) {
          super("The Finance learning parent is busy.", { cause });
        }
      }
      function isKnownParentBusy(error: unknown): boolean {
        const seen = new Set<object>();
        let current: unknown = error;
        let busy = false;
        try {
          for (let depth = 0; depth < 16; depth += 1) {
            if (typeof current !== "object" || current === null || seen.has(current)) return false;
            seen.add(current);
            if ("code" in current) {
              const code: unknown = current.code;
              if (code !== "55P03") return false;
              busy = true;
            }
            const cause: unknown = "cause" in current ? current.cause : undefined;
            if (cause === undefined) return busy;
            current = cause;
          }
        } catch {
          return false;
        }
        return false;
      }
      const selected = rows.length;
      let completed = 0;
      let deferred = 0;
      for (const row of rows) {
        const enriched = await persistTransactionEnrichment(row);
        if (enriched.merchantId !== row.merchantId || enriched.categoryId !== row.categoryId) {
          await db.insert(auditEvents).values(
            auditValues({
              action: "finance.transaction_enriched",
              after: {
                categoryId: enriched.categoryId,
                merchantId: enriched.merchantId,
                updatedAt: enriched.updatedAt.toISOString(),
              },
              before: {
                categoryId: row.categoryId,
                merchantId: row.merchantId,
                updatedAt: row.updatedAt.toISOString(),
              },
              entityId: row.id,
              entityType: "finance_transaction",
              principal: { actorId: row.userId, actorType: "system", userId: row.userId },
              requestId: "finance-learning-backfill",
            }),
          );
        }
        if (enriched.categoryId === null) {
          try {
            await db.transaction(async (tx) => {
              await guardFinanceExecutionTransaction(tx, row.userId, { hostSchedules: true });
              const parent = await (async () => {
                try {
                  return await lockContextualTransaction(tx, row.userId, row.id, true);
                } catch (error) {
                  if (isKnownParentBusy(error)) throw new BusyContextualParent(error);
                  throw error;
                }
              })();
              if (!parent)
                throw new AppError("not_found", "The Finance transaction is unavailable.");
              // A split deliberately has no parent category. Its complete native allocations
              // already supply categorization evidence; do not overwrite an unrelated review.
              if (
                parent.transaction.categoryId !== null ||
                (await activeAllocationEvidence(tx, parent.transaction)).complete
              )
                return;
              return putInReview(
                row.id,
                row.userId,
                "unknown_merchant",
                null,
                "Backfilled without a confident category.",
                tx,
                undefined,
                undefined,
                "preserve_open_context_rationale",
              );
            });
          } catch (error) {
            // A rejected native transaction has rolled back before this boundary.
            if (!(error instanceof BusyContextualParent)) throw error;
            deferred += 1;
            continue;
          }
        }
        completed += 1;
      }
      if (completed + deferred !== selected)
        throw new Error("Finance learning completion accounting is inconsistent.");
      return { processed: completed };
    },
    async recoverFinanceCreation(
      intent: FinanceCreationIntent,
      context: FinanceMutationContext,
    ): Promise<FinanceCreationReceipt> {
      requireFinanceMutation(context);
      if (
        context.actorType !== "user" ||
        context.actorId !== context.userId ||
        intent.expectedOwnerId !== context.userId
      )
        throw new AppError("forbidden", "Only the account owner can check an earlier creation.");
      return db.transaction(async (tx) => {
        // Wait for a writer that already acquired the key. A missing record is
        // still ambiguous, so a retry must use this key even after a reload.
        await tx.execute(financeMutationLock(context.userId, intent.idempotencyKey));
        const row = await tx.query.financeMutationRecords.findFirst({
          where: and(
            eq(financeMutationRecords.userId, context.userId),
            eq(financeMutationRecords.actorId, context.actorId),
            eq(financeMutationRecords.actorType, "user"),
            eq(financeMutationRecords.operation, `finance.${intent.kind}.create`),
            eq(financeMutationRecords.idempotencyKey, intent.idempotencyKey),
          ),
        });
        if (!row) return { state: "unknown" } as const;
        if (row.status === "failed") return { state: "failed" } as const;
        if (row.status !== "completed") return { state: "pending" } as const;
        const id = idSchema.parse(row.response?.id);
        const table = intent.kind === "account" ? financeAccounts : financeTransactions;
        const [live] = await tx
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.userId, context.userId), eq(table.id, id)))
          .limit(1);
        return live ? ({ state: "completed", id } as const) : ({ state: "removed" } as const);
      });
    },
    async createAccount(input: CreateFinanceAccountInput, context: MutationContext) {
      checkCreationOwner(input, context);
      const write = async (tx: SourceAdmissionTransaction) => {
        await ensureCategories(context.principal.userId, tx);
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
        const created = requireDatabaseRecord(
          (
            await tx
              .insert(financeAccounts)
              .values({
                balance: input.balance === null ? null : toCents(input.balance),
                currencyCode: input.currencyCode ?? null,
                institution: input.institution,
                kind: input.kind ?? "cash",
                kindSource: "user",
                name: input.name,
                ownershipShareBps: 10_000,
                ownershipType: "individual",
                provider: input.provider,
                status: input.provider === "plaid" ? "needs_reauth" : "manual",
                syncState: input.provider === "manual" ? "current" : "stale",
                userId: context.principal.userId,
              })
              .returning()
          )[0],
          "The financial account could not be created.",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.account_created",
            after: accountAuditSnapshot(account(created)),
            before: null,
            entityId: created.id,
            entityType: "finance_account",
            ...context,
          }),
        );
        return account(created);
      };
      if (input.idempotencyKey)
        return createOnce(
          { kind: "account", idempotencyKey: input.idempotencyKey },
          input,
          context,
          write,
          async (id) => account(await ownedAccount(context.principal.userId, id)),
        );
      return db.transaction(write);
    },
    async createBudget(
      input: CreateFinanceBudgetInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      const approval = await requireActiveBudgetAuthority(input, context, executor);
      if (!executor) {
        throw new AppError(
          "forbidden",
          "Submit this budget allocation as an exact prepared action before applying it.",
        );
      }
      const write = async (tx: FinanceActionWriteExecutor) => {
        // A single category budget shares the monthly replacement/capacity
        // surface with a complete plan. Use the same transaction-scoped lock
        // so an approved plan cannot race a direct human budget edit.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`finance-budget-plan:${context.principal.userId}:${input.month}`}, 0))`,
        );
        if (input.bucketId)
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`finance-budget-buckets:${context.principal.userId}`}, 0))`,
          );
        const candidates = await tx
          .select({ id: financeCategories.id, name: financeCategories.name })
          .from(financeCategories)
          .where(
            and(
              eq(financeCategories.userId, context.principal.userId),
              sql`lower(${financeCategories.name}) = lower(${input.category})`,
            ),
          )
          .limit(2);
        const category = candidates.length === 1 ? candidates[0] : undefined;
        let categoryName = input.category;
        if (input.bucketId) {
          const [bucket] = await tx
            .select()
            .from(financeBudgetBuckets)
            .where(
              and(
                eq(financeBudgetBuckets.id, input.bucketId),
                eq(financeBudgetBuckets.userId, context.principal.userId),
              ),
            )
            .limit(1);
          if (!bucket) throw new AppError("not_found", "The budget bucket was not found.");
          if (!category) throw new AppError("not_found", "The budget category was not found.");
          categoryName = category.name;
          const [membership] = await tx
            .select({ id: financeBudgetBucketCategories.id })
            .from(financeBudgetBucketCategories)
            .where(
              and(
                eq(financeBudgetBucketCategories.bucketId, bucket.id),
                eq(financeBudgetBucketCategories.categoryId, category.id),
              ),
            )
            .limit(1);
          if (!membership)
            throw new AppError("invalid_request", "The budget category is not in that bucket.");
        }
        const [before] = input.budgetId
          ? await tx
              .select()
              .from(financeBudgets)
              .where(
                and(
                  eq(financeBudgets.id, input.budgetId),
                  eq(financeBudgets.userId, context.principal.userId),
                  eq(financeBudgets.month, input.month),
                  eq(financeBudgets.category, categoryName),
                ),
              )
              .limit(1)
          : [];
        if (
          input.budgetId &&
          (!before || before.updatedAt.toISOString() !== input.expectedBudgetUpdatedAt)
        )
          throw new AppError(
            "conflict",
            "This budget changed. Reload it before editing the limit.",
          );
        const created = requireDatabaseRecord(
          (before
            ? await tx
                .update(financeBudgets)
                .set({
                  categoryId: before.categoryId ?? category?.id ?? null,
                  limit: toCents(input.limit),
                  updatedAt: now(),
                })
                .where(eq(financeBudgets.id, before.id))
                .returning()
            : await tx
                .insert(financeBudgets)
                .values({
                  bucketId: input.bucketId,
                  category: categoryName,
                  categoryId: category?.id ?? null,
                  limit: toCents(input.limit),
                  month: input.month,
                  userId: context.principal.userId,
                })
                .returning())[0],
          "The budget could not be saved.",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: before ? "finance.budget_updated" : "finance.budget_created",
            after: {
              ...approval,
              id: created.id,
              category: created.category,
              limitCents: created.limit,
              month: created.month,
              updatedAt: created.updatedAt.toISOString(),
            },
            before: before ? budget(before) : null,
            entityId: created.id,
            entityType: "finance_budget",
            ...context,
          }),
        );
        return created;
      };
      const row = await write(executor);
      return budget(row);
    },
    async setBudgetPlan(
      input: SetFinanceBudgetPlanInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ): Promise<FinanceBudgetPlan> {
      const approval = await requireActiveBudgetAuthority(input, context, executor);
      if (!executor) {
        throw new AppError(
          "forbidden",
          "Submit this budget plan as an exact prepared action before applying it.",
        );
      }
      const write = async (tx: FinanceActionWriteExecutor) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`finance-budget-plan:${context.principal.userId}:${input.month}`}, 0))`,
        );
        await ensureCategories(context.principal.userId, tx);
        const categoryIds = input.allocations.map((allocation) => allocation.categoryId);
        const categoryRows = await tx
          .select()
          .from(financeCategories)
          .where(
            and(
              eq(financeCategories.userId, context.principal.userId),
              inArray(financeCategories.id, categoryIds),
            ),
          )
          .orderBy(financeCategories.id)
          .for("update");
        if (categoryRows.length !== categoryIds.length)
          throw new AppError("not_found", "A Finance budget category was not found.");
        if (input.goalIds.length > 0) {
          const goalRows = await tx
            .select({ id: goals.id })
            .from(goals)
            .where(
              and(eq(goals.userId, context.principal.userId), inArray(goals.id, input.goalIds)),
            )
            .orderBy(goals.id)
            .for("update");
          if (goalRows.length !== input.goalIds.length)
            throw new AppError("not_found", "A referenced Finance goal was not found.");
        }
        const currentBudgets = await tx
          .select()
          .from(financeBudgets)
          .where(
            and(
              eq(financeBudgets.userId, context.principal.userId),
              eq(financeBudgets.month, input.month),
            ),
          )
          .orderBy(financeBudgets.id)
          .for("update");
        const effectiveProfile = (
          await tx
            .select()
            .from(financeProfiles)
            .where(
              and(
                eq(financeProfiles.userId, context.principal.userId),
                lte(financeProfiles.effectiveDate, `${input.month}-31`),
              ),
            )
            .orderBy(desc(financeProfiles.effectiveDate))
            .limit(1)
            .for("update")
        )[0];
        const obligations = await tx
          .select({
            amount: financeRecurringObligations.expectedAmount,
            cadence: financeRecurringObligations.cadence,
          })
          .from(financeRecurringObligations)
          .where(
            and(
              eq(financeRecurringObligations.userId, context.principal.userId),
              eq(financeRecurringObligations.status, "active"),
            ),
          );
        const [canonicalIncome] = await tx
          .select()
          .from(financeProfileVersions)
          .where(eq(financeProfileVersions.userId, context.principal.userId))
          .orderBy(desc(financeProfileVersions.version))
          .limit(1)
          .for("update");
        const capacity = reliableMonthlyCapacity({
          expectedNetPay: profileMonthlyNet(canonicalIncome, effectiveProfile),
          expectedNetPayFrequency: "monthly",
          grossAnnualIncome: null,
          observedMonthlyIncome: null,
          recurring: obligations.map((item) => ({
            amount: item.amount / 100,
            cadence: item.cadence,
          })),
        });
        const { total } = monthlyBudgetImpact(
          input.month,
          input.replace,
          input.allocations,
          categoryRows,
          currentBudgets,
        );
        if (capacity !== null && total > capacity && !input.acknowledgeOverAllocation) {
          throw new AppError(
            "invalid_request",
            "Budget allocations exceed reliable monthly income. Explain the intentional over-allocation in the rationale to continue.",
          );
        }
        if (input.replace) {
          await tx
            .delete(financeBudgets)
            .where(
              and(
                eq(financeBudgets.userId, context.principal.userId),
                eq(financeBudgets.month, input.month),
              ),
            );
        }
        const [storedPlan] = await tx
          .insert(financeBudgetPlans)
          .values({
            assumptions: input.assumptions,
            goalIds: input.goalIds,
            month: input.month,
            rationale: input.rationale,
            replace: input.replace,
            scenarioFingerprint: input.scenarioFingerprint,
            userId: context.principal.userId,
          })
          .onConflictDoUpdate({
            set: {
              assumptions: input.assumptions,
              goalIds: input.goalIds,
              rationale: input.rationale,
              replace: input.replace,
              scenarioFingerprint: input.scenarioFingerprint,
              updatedAt: now(),
              version: sql`${financeBudgetPlans.version} + 1`,
            },
            target: [financeBudgetPlans.userId, financeBudgetPlans.month],
          })
          .returning();
        if (!storedPlan) throw new AppError("conflict", "The Finance budget plan was not saved.");
        const categoryById = new Map(categoryRows.map((category) => [category.id, category]));
        for (const allocation of input.allocations) {
          const category = categoryById.get(allocation.categoryId);
          if (!category)
            throw new AppError("not_found", "A Finance budget category was not found.");
          await tx
            .insert(financeBudgets)
            .values({
              category: category.name,
              categoryId: category.id,
              limit: toCents(allocation.limit),
              month: input.month,
              userId: context.principal.userId,
            })
            .onConflictDoUpdate({
              set: { categoryId: category.id, limit: toCents(allocation.limit), updatedAt: now() },
              target: [financeBudgets.userId, financeBudgets.category, financeBudgets.month],
            });
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.budget_plan_set",
            after: {
              ...approval,
              allocations: input.allocations.map(({ categoryId, limit }) => ({
                categoryId,
                limitCents: toCents(limit),
              })),
              allocationCount: input.allocations.length,
              assumptionsCount: input.assumptions.length,
              goalCount: input.goalIds.length,
              month: input.month,
              rationaleProvided: true,
              scenarioFingerprint: input.scenarioFingerprint,
              planVersion: storedPlan.version,
            },
            before: {
              allocations: currentBudgets.map(({ category, limit }) => ({
                category,
                limitCents: limit,
              })),
              allocationCount: currentBudgets.length,
              month: input.month,
              priorAllocationCount: currentBudgets.length,
            },
            entityId: context.principal.userId,
            entityType: "finance_budget_plan",
            principal: context.principal,
            requestId: context.requestId,
          }),
        );
      };
      await write(executor);
      return input;
    },
    async createTransaction(
      input: CreateFinanceTransactionInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      checkCreationOwner(input, context);
      const write = async (tx: FinanceActionWriteExecutor) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        const target = await ownedAccount(context.principal.userId, input.accountId, tx);
        if (target.provider !== "manual")
          throw new AppError("invalid_request", "Choose a manual account for this entry.");
        const automatic =
          input.category === null
            ? await automaticCategorization(context.principal.userId, input.merchant, tx)
            : {
                category: input.category,
                confidence:
                  input.categoryConfidence === null
                    ? 10_000
                    : Math.round(input.categoryConfidence * 10_000),
                needsReview: input.categoryConfidence !== null && input.categoryConfidence < 0.8,
              };
        const merchantRecord = await merchantFor(
          context.principal.userId,
          input.merchant,
          "user",
          tx,
        );
        const categoryRecord = automatic.category
          ? await categoryForName(context.principal.userId, automatic.category, tx)
          : null;
        if (input.category !== null && categoryRecord) {
          await tx
            .select({ id: financeCategories.id })
            .from(financeCategories)
            .where(eq(financeCategories.userId, context.principal.userId))
            .orderBy(financeCategories.id)
            .for("update");
        }
        const created = requireDatabaseRecord(
          (
            await tx
              .insert(financeTransactions)
              .values({
                accountId: input.accountId,
                amount: toCents(input.amount),
                currencyCode: target.currencyCode,
                category: automatic.category,
                categoryId: categoryRecord?.id ?? null,
                categoryConfidence: automatic.confidence,
                categorySource:
                  input.category === null ? (automatic.category ? "rule" : null) : "user",
                categoryDecidedAt: input.category === null ? null : now(),
                direction: input.direction,
                merchant: input.merchant,
                merchantId: merchantRecord.id,
                needsReview: automatic.needsReview,
                notes: input.notes,
                transactionDate: input.date,
                userId: context.principal.userId,
              })
              .returning()
          )[0],
          "The transaction could not be created.",
        );
        if (categoryRecord && !created.pending) {
          await tx.insert(financeTransactionAllocations).values({
            allocationOrder: 0,
            amount: created.amount,
            categoryId: categoryRecord.id,
            rationale: "Initial transaction category.",
            transactionId: created.id,
            treatment: "personal",
            userId: context.principal.userId,
          });
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.transaction_created",
            after: transactionAuditSnapshot(transaction(created)),
            before: null,
            entityId: created.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        if (input.category !== null && categoryRecord) {
          await tx.insert(financeClassificationDecisions).values({
            categoryId: categoryRecord.id,
            categoryName: categoryRecord.name,
            confidence: 10_000,
            merchantId: merchantRecord.id,
            outcome: "confirmed",
            rationale: "Categorized directly by the user.",
            source: "user",
            transactionId: created.id,
            userId: context.principal.userId,
          });
        }
        await refreshCashflowIntelligence(context.principal.userId, tx);
        return enrichTransaction(created, tx);
      };
      if (!executor && input.idempotencyKey)
        return createOnce(
          { kind: "transaction", idempotencyKey: input.idempotencyKey },
          input,
          context,
          write,
          async (id) => enrichTransaction(await ownedTransaction(context.principal.userId, id)),
        );
      return executor ? write(executor) : db.transaction(write);
    },
    async previewCsv(userId: string, input: FinanceCsvImportInput) {
      return db.transaction(
        async (tx) => (await prepareFinanceImport(tx, userId, input, false)).summary,
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async importCsv(
      input: FinanceCsvImportInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      const write = async (tx: FinanceActionWriteExecutor) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        const { destination, records, repairs, summary } = await prepareFinanceImport(
          tx,
          context.principal.userId,
          input,
          true,
        );
        let imported = 0;
        for (const repair of repairs) {
          const [updated] = await tx
            .update(financeTransactions)
            .set({ providerDirection: repair.direction, updatedAt: now() })
            .where(
              and(
                eq(financeTransactions.userId, context.principal.userId),
                eq(financeTransactions.accountId, destination.id),
                eq(financeTransactions.id, repair.id),
                eq(financeTransactions.contextualRevision, repair.revision),
                isNull(financeTransactions.providerDirection),
                eq(financeTransactions.direction, "transfer"),
              ),
            )
            .returning({ id: financeTransactions.id });
          if (!updated)
            throw new AppError("conflict", "Transfer evidence changed. Preview this file again.");
        }
        for (const record of records) {
          const automatic = await automaticCategorization(
            context.principal.userId,
            record.merchant,
            tx,
          );
          const merchantRecord = await merchantFor(
            context.principal.userId,
            record.merchant,
            "provider",
            tx,
          );
          const categoryRecord = automatic.category
            ? await categoryForName(context.principal.userId, automatic.category, tx)
            : null;
          const providerTransactionId = record.providerTransactionId;
          const [created] = await tx
            .insert(financeTransactions)
            .values({
              accountId: destination.id,
              amount: toCents(record.amount),
              currencyCode: record.currencyCode,
              category: automatic.category,
              categoryId: categoryRecord?.id ?? null,
              categoryConfidence: automatic.confidence,
              categorySource: automatic.category ? "rule" : null,
              direction: record.direction,
              providerDirection: record.providerDirection ?? null,
              merchant: record.merchant,
              merchantId: merchantRecord.id,
              needsReview: automatic.needsReview,
              notes: record.notes,
              providerTransactionId,
              transactionDate: record.date,
              userId: context.principal.userId,
            })
            .onConflictDoNothing({
              target: [financeTransactions.accountId, financeTransactions.providerTransactionId],
            })
            .returning({ id: financeTransactions.id });
          if (!created)
            throw new AppError(
              "conflict",
              "An imported transaction ID already exists outside this date range. Review the original entry.",
            );
          imported += 1;
        }
        const result = {
          imported,
          skipped: summary.duplicates + summary.unsupported + summary.ambiguous,
          ...(repairs.length ? { directionRepairs: repairs.length } : {}),
          ...(summary.unsupported ? { unsupported: summary.unsupported } : {}),
          ...(summary.ambiguous ? { ambiguous: summary.ambiguous } : {}),
        };
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.csv_imported",
            after: {
              ...result,
              provider: input.provider,
              ...(repairs.length
                ? { repairs: repairs.map(({ id, direction }) => ({ id, direction })) }
                : {}),
            },
            before: null,
            entityId: destination.id,
            entityType: "finance_account",
            ...context,
          }),
        );
        await refreshCashflowIntelligence(context.principal.userId, tx);
        return result;
      };
      return executor ? write(executor) : db.transaction(write);
    },
    async deleteAccount(id: string, context: MutationContext) {
      await db.transaction(async (tx) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`finance-provider-topology:${context.principal.userId}`}, 0))`,
        );
        const [candidate] = await tx
          .select()
          .from(financeAccounts)
          .where(
            and(eq(financeAccounts.id, id), eq(financeAccounts.userId, context.principal.userId)),
          )
          .limit(1);
        if (!candidate) throw new AppError("not_found", "The financial account was not found.");
        let providerItem: typeof financeProviderItems.$inferSelect | undefined;
        let linkedAccounts: Array<typeof financeAccounts.$inferSelect> = [];
        let before: typeof financeAccounts.$inferSelect | undefined;
        if (candidate.providerItemRecordId) {
          [providerItem] = await tx
            .select()
            .from(financeProviderItems)
            .where(
              and(
                eq(financeProviderItems.id, candidate.providerItemRecordId),
                eq(financeProviderItems.userId, context.principal.userId),
                eq(financeProviderItems.provider, "plaid"),
              ),
            )
            .for("update")
            .limit(1);
          if (!providerItem) {
            throw new AppError("conflict", "The Plaid connection topology changed. Try again.");
          }
          const [activeClaim] = await tx
            .select({ id: financeProviderItems.id })
            .from(financeProviderItems)
            .where(
              and(
                eq(financeProviderItems.id, providerItem.id),
                sql`${financeProviderItems.syncClaimId} IS NOT NULL`,
                sql`${financeProviderItems.syncClaimExpiresAt} > NOW()`,
              ),
            )
            .limit(1);
          if (activeClaim) {
            throw new AppError(
              "conflict",
              "The Plaid connection is synchronizing. Retry account deletion after it finishes.",
            );
          }
          linkedAccounts = await tx
            .select()
            .from(financeAccounts)
            .where(eq(financeAccounts.providerItemRecordId, providerItem.id))
            .orderBy(financeAccounts.id)
            .for("update");
          if (
            linkedAccounts.some(
              (account) =>
                account.userId !== context.principal.userId || account.provider !== "plaid",
            )
          ) {
            throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
          }
          before = linkedAccounts.find((account) => account.id === id);
          if (!before || before.providerItemRecordId !== candidate.providerItemRecordId) {
            throw new AppError("conflict", "The Plaid connection topology changed. Try again.");
          }
        } else {
          [before] = await tx
            .select()
            .from(financeAccounts)
            .where(
              and(eq(financeAccounts.id, id), eq(financeAccounts.userId, context.principal.userId)),
            )
            .for("update")
            .limit(1);
          if (before?.providerItemRecordId) {
            throw new AppError("conflict", "The Plaid connection topology changed. Try again.");
          }
        }
        if (!before) throw new AppError("not_found", "The financial account was not found.");
        const [profile] = await tx
          .select()
          .from(domainProfiles)
          .where(
            and(
              eq(domainProfiles.userId, context.principal.userId),
              eq(domainProfiles.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        const [approval] = await tx
          .select()
          .from(domainProfileApprovals)
          .where(
            and(
              eq(domainProfileApprovals.userId, context.principal.userId),
              eq(domainProfileApprovals.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
        const approvedProfile = approvedProfileFrom(approval);
        if (approval && !approvedProfile) {
          throw new AppError(
            "conflict",
            "Finance guidance approval integrity must be restored before deleting this account.",
          );
        }
        if (
          approvedProfile?.sourceContexts.some((source) => source.sourceId === before.id) ||
          (!approval &&
            profile?.status === "active" &&
            profile.sourceContexts.some((source) => source.sourceId === before.id))
        ) {
          throw new AppError(
            "conflict",
            "Remove this account from active approved Finance guidance before deleting it.",
          );
        }
        if (
          profile?.status === "draft" &&
          profile.sourceContexts.some((source) => source.sourceId === before.id)
        ) {
          const nextSources = profile.sourceContexts.filter(
            (source) => source.sourceId !== before.id,
          );
          await tx
            .update(domainProfiles)
            .set({
              sourceContexts: nextSources,
              updatedAt: now(),
              version: profile.version + 1,
            })
            .where(eq(domainProfiles.id, profile.id));
          await tx.insert(auditEvents).values(
            auditValues({
              action: "assistant.profile.updated",
              after: {
                changedFields: ["sourceContexts"],
                domain: "finances",
                status: "draft",
                version: profile.version + 1,
              },
              before: {
                changedFields: ["sourceContexts"],
                domain: "finances",
                status: "draft",
                version: profile.version,
              },
              entityId: profile.id,
              entityType: "domain_profile",
              ...context,
            }),
          );
        }
        const ownedTransactions = await tx
          .select({ id: financeTransactions.id, group: financeTransactions.transferGroupId })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.accountId, before.id),
              eq(financeTransactions.userId, context.principal.userId),
            ),
          )
          .orderBy(financeTransactions.id)
          .for("update");
        await assertCashflowAccountMayBeDeleted(tx, context.principal.userId, before.id);
        await assertAccountMayBeDeleted(tx, context.principal.userId, before.id);
        const deleting = new Set(ownedTransactions.map((row) => row.id));
        const deletedAt = now();
        for (let offset = 0; offset < ownedTransactions.length; offset += 1_000) {
          const chunk = ownedTransactions.slice(offset, offset + 1_000);
          const transactionIds = chunk.map((item) => item.id);
          // A cascading account delete cannot follow JSON relationship legs.
          // Retire the full event and release survivors before removing the rows.
          await retireSettlementLinks(tx, context.principal.userId, chunk, deletedAt, {
            deleting,
            actorId: context.principal.actorId,
            actorType: context.principal.actorType,
            requestId: context.requestId,
          });
          const linkedAttention = await tx
            .select()
            .from(attentionItems)
            .where(
              and(
                eq(attentionItems.userId, context.principal.userId),
                eq(attentionItems.domain, "finances"),
                eq(attentionItems.relatedEntityType, "finance_transaction"),
                inArray(attentionItems.relatedEntityId, transactionIds),
              ),
            )
            .orderBy(attentionItems.id)
            .for("update");
          for (const linked of linkedAttention) {
            const [resolved] = await tx
              .update(attentionItems)
              .set({
                relatedEntityId: null,
                relatedEntityType: null,
                source: null,
                status: "resolved",
                updatedAt: now(),
                version: linked.version + 1,
              })
              .where(
                and(eq(attentionItems.id, linked.id), eq(attentionItems.version, linked.version)),
              )
              .returning();
            if (!resolved) {
              throw new AppError(
                "conflict",
                "Finance attention changed while its account was being deleted.",
              );
            }
            await tx.insert(auditEvents).values(
              auditValues({
                action: "assistant.attention.resolved",
                after: {
                  ...auditAttentionItemMetadata(resolved),
                  policy: "approve_each",
                  source: null,
                },
                before: {
                  ...auditAttentionItemMetadata(linked),
                  source: linked.source,
                },
                entityId: resolved.id,
                entityType: "attention_item",
                ...context,
              }),
            );
          }
        }
        await tx.delete(financeAccounts).where(eq(financeAccounts.id, before.id));
        await pruneFinanceConnectionMembership(tx, before, now());
        if (providerItem && linkedAccounts.length === 1) {
          await tx.delete(financeProviderItems).where(eq(financeProviderItems.id, providerItem.id));
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.account_deleted",
            after: null,
            before: accountAuditSnapshot(account(before)),
            entityId: before.id,
            entityType: "finance_account",
            ...context,
          }),
        );
      });
    },
    async getBudgetPace(
      userId: string,
      period: FinanceBudgetPacePeriod,
    ): Promise<FinanceBudgetPace> {
      return db.transaction(
        async (tx) => {
          const asOf = now().toISOString();
          const [owner] = await tx
            .select({ timezone: users.planningTimezone })
            .from(users)
            .where(eq(users.id, userId));
          if (!owner) throw new AppError("not_found", "The user was not found.");
          const today = financeSpendingLocalDate(asOf, owner.timezone);
          const { checkInDay } = await readFinanceRolloverSettings(tx, userId);
          const dates = budgetPaceDates(period, today, financeCheckInDayIndex(checkInDay));
          const months = new Set(dates.map((date) => date.slice(0, 7)));
          const startDate = `${[...months].toSorted()[0] ?? today.slice(0, 7)}-01`;
          const budgets = await tx
            .select()
            .from(financeBudgets)
            .where(eq(financeBudgets.userId, userId));
          const scope = {
            from: startDate,
            through: today,
            timezone: owner.timezone,
            accountIds: null,
            categoryIds: null,
            basis: "personal_cost" as const,
            includePending: false,
            subtractRefunds: true,
          };
          const evidence = await loadFinanceSpendingEvidence(tx, userId, asOf, scope);
          const projection = projectFinanceSpending(evidence, scope);
          const categories = await tx
            .select({ id: financeCategories.id, name: financeCategories.name })
            .from(financeCategories)
            .where(eq(financeCategories.userId, userId));
          const budgetByMonth = new Map<string, number>();
          const limitedByMonth = new Map<string, Set<string>>();
          for (const item of budgets) {
            if (!months.has(item.month)) continue;
            budgetByMonth.set(item.month, (budgetByMonth.get(item.month) ?? 0) + item.limit);
            // Matched the way category budgets are: a legacy limit may carry only a label.
            const named = categories.filter((category) => category.name === item.category);
            const id = item.categoryId ?? (named.length === 1 ? named[0]?.id : undefined);
            const label = categories.find((category) => category.id === item.categoryId)?.name;
            const limited = limitedByMonth.get(item.month) ?? new Set<string>();
            if (id) limited.add(id);
            limited.add(`label:${label ?? item.category}`);
            limitedByMonth.set(item.month, limited);
          }
          const unlinked = new Map(evidence.transactions.map((row) => [row.id, row.category]));
          const spendingByDate = new Map<string, number>();
          for (const item of projection.contributions) {
            // Rent with no limit says nothing about whether the limits are on pace.
            const limited = limitedByMonth.get(item.date.slice(0, 7));
            if (
              limited &&
              !(item.categoryId
                ? limited.has(item.categoryId)
                : !item.allocationId && limited.has(`label:${unlinked.get(item.transactionId)}`))
            )
              continue;
            spendingByDate.set(item.date, (spendingByDate.get(item.date) ?? 0) + item.netCents);
          }
          const visibleDates = new Set(dates);
          const cumulativeSpendingByMonth = new Map<string, number>();
          const cellsByDate = new Map<string, FinanceBudgetPace["cells"][number]>();
          for (let date = startDate; date <= today; date = dateAfter(date, 1)) {
            const month = date.slice(0, 7);
            const budget = budgetByMonth.get(month) ?? 0;
            const spent =
              (cumulativeSpendingByMonth.get(month) ?? 0) + (spendingByDate.get(date) ?? 0);
            cumulativeSpendingByMonth.set(month, spent);
            if (!visibleDates.has(date)) continue;
            const dayOfMonth = Number(date.slice(-2));
            const planned = Math.round((budget * dayOfMonth) / daysInCalendarMonth(month));
            const variance = spent - planned;
            const tolerance = Math.max(100, Math.round(planned * 0.05));
            cellsByDate.set(date, {
              date,
              planned: planned / 100,
              spent: Math.max(0, spent) / 100,
              status:
                budget === 0 || !spendingByDate.has(date)
                  ? ("blank" as const)
                  : variance > tolerance
                    ? ("behind" as const)
                    : variance < -tolerance
                      ? ("ahead" as const)
                      : ("neutral" as const),
            });
          }
          return {
            asOf: today,
            cells: dates.map(
              (date) =>
                cellsByDate.get(date) ?? {
                  date,
                  planned: 0,
                  spent: 0,
                  status: "blank" as const,
                },
            ),
            period,
            coverage: projection.coverage,
            qualifications: projection.qualifications,
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async listOverview(
      userId: string,
      requestedMonth?: string,
      accountIds?: string[],
    ): Promise<FinanceOverview> {
      return db.transaction(
        async (tx) => {
          const asOf = now();
          const [owner] = await tx
            .select({ timezone: users.planningTimezone })
            .from(users)
            .where(eq(users.id, userId));
          if (!owner) throw new AppError("not_found", "The user was not found.");
          const month =
            requestedMonth ??
            financeSpendingLocalDate(asOf.toISOString(), owner.timezone).slice(0, 7);
          const scope = {
            from: month + "-01",
            through: dateAfter(nextMonth(month) + "-01", -1),
            timezone: owner.timezone,
            accountIds: accountIds ?? null,
            categoryIds: null,
            basis: "personal_cost" as const,
            includePending: true,
            subtractRefunds: true,
          };
          const evidence = await loadFinanceSpendingEvidence(tx, userId, asOf.toISOString(), scope);
          const projection = projectFinanceSpending(evidence, scope);
          const budgets = await tx
            .select()
            .from(financeBudgets)
            .where(and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, month)))
            .orderBy(financeBudgets.category);
          const posted = projection.contributions.filter((item) => !item.pending);
          const monthly = evidence.transactions
            .filter((item) => {
              const day = financeSpendingLocalDate(item.transactionDate, scope.timezone);
              return (
                day >= scope.from &&
                day <= scope.through &&
                (!accountIds || accountIds.includes(item.accountId))
              );
            })
            .sort(
              (a, b) =>
                b.transactionDate.localeCompare(a.transactionDate) ||
                b.createdAt.getTime() - a.createdAt.getTime() ||
                a.id.localeCompare(b.id),
            );
          return {
            accounts: await serializeFinanceAccountRows(tx, evidence.accounts, asOf),
            budgets: budgets.map(budget),
            reviewCount: monthly.filter((row) => row.needsReview).length,
            spendingThisMonth: posted.reduce((sum, row) => sum + row.netCents, 0) / 100,
            refundCreditsThisMonth:
              posted.reduce((sum, row) => sum + row.refundAdjustmentCents, 0) / 100,
            pendingSpendThisMonth:
              projection.contributions.reduce(
                (sum, row) => sum + (row.pending ? row.netCents : 0),
                0,
              ) / 100,
            coverage: projection.coverage,
            qualifications: projection.qualifications,
            transactions: await enrichTransactions(monthly.slice(0, 200), tx),
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async getWealthSummary(userId: string): Promise<FinanceWealthSummary> {
      return db.transaction(
        async (tx) => {
          const nowDate = now();
          const through = await planningDate(userId, tx);
          const month = through.slice(0, 7);
          const trailingStart = new Date(through);
          trailingStart.setUTCFullYear(trailingStart.getUTCFullYear() - 1);
          const accounts = await tx
            .select()
            .from(financeAccounts)
            .where(eq(financeAccounts.userId, userId));
          const budgets = await tx
            .select()
            .from(financeBudgets)
            .where(and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, month)));
          const income = await tx
            .select()
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.userId, userId),
                gt(ownerPostingDay(userId), trailingStart.toISOString().slice(0, 10)),
                lte(ownerPostingDay(userId), through),
                eq(financeTransactions.pending, false),
                eq(financeTransactions.direction, "income"),
              ),
            );
          const matches = await tx
            .select({
              amount: financeReimbursementMatches.amount,
              creditTransactionId: financeReimbursementMatches.creditTransactionId,
            })
            .from(financeReimbursementMatches)
            .where(eq(financeReimbursementMatches.userId, userId));
          const profile = await this.getProfile(userId, through, tx);
          const [canonical] = await tx
            .select()
            .from(financeProfileVersions)
            .where(eq(financeProfileVersions.userId, userId))
            .orderBy(desc(financeProfileVersions.version))
            .limit(1);
          const approved = await selectApplicableBudgetVersion(tx, userId, month);
          const { accountSemantics, totals } = summarizeFinanceAccounts(
            await serializeFinanceAccountRows(tx, accounts, nowDate),
            financeProviderDuplicateGroups(accounts),
          );
          const matchedCredit = matchedReimbursementCentsByCredit(matches);
          const observedAnnualIncome =
            observedNetDeposits(accounts, income, matchedCredit).reduce(
              (sum, item) => sum + item.amount,
              0,
            ) / 100;
          const statedAnnualIncome = profile?.grossAnnualIncome ?? null;
          const annualIncome = statedAnnualIncome ?? observedAnnualIncome;
          const incomeBasis =
            statedAnnualIncome !== null ? "stated" : annualIncome > 0 ? "observed" : "none";
          const plannedThisMonth = approved
            ? approved.allocatedTotal / 100
            : budgets.reduce((sum, item) => sum + item.limit, 0) / 100;
          const monthlyIncome = profileMonthlyNet(
            canonical,
            profile
              ? {
                  expectedNetPay:
                    profile.expectedNetPay === null ? null : toCents(profile.expectedNetPay),
                  payFrequency: profile.payFrequency,
                }
              : undefined,
          );
          return {
            ...totals,
            accountSemantics,
            annualIncome,
            incomeBasis,
            monthlyIncome,
            plannedThisMonth,
            monthlyPlanRemaining:
              monthlyIncome === null
                ? null
                : Math.round((monthlyIncome - plannedThisMonth) * 100) / 100,
            observedAnnualIncome,
            statedAnnualIncome,
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
    async getLedgerHealth(userId: string): Promise<FinanceLedgerHealth> {
      const health = await db.transaction(
        async (tx) => {
          // A repeatable-read transaction owns one PostgreSQL connection.
          const accounts = await tx
            .select()
            .from(financeAccounts)
            .where(eq(financeAccounts.userId, userId));
          const transactions = await tx
            .select(ownerTransactionColumns(userId))
            .from(financeTransactions)
            .where(eq(financeTransactions.userId, userId));
          const reviews = await tx
            .select()
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.userId, userId),
                inArray(financeReviewCases.status, ["deferred", "open"]),
              ),
            );
          const synchronizedAccounts = await serializeFinanceAccountRows(tx, accounts, now());
          const cutoff = now().getTime() - 24 * 60 * 60 * 1000;
          const balanceReconciliation = await readFinanceBalanceReconciliation(
            tx,
            userId,
            await planningDate(userId, tx),
            accounts.filter((account) => account.includeInPlanning),
          );
          const forecasts = await tx
            .select({ outcome: financeForecastPredictions.outcome })
            .from(financeForecastPredictions)
            .where(eq(financeForecastPredictions.userId, userId));
          return {
            asOf: now().toISOString(),
            balanceReconciliation,
            forecastAccuracy: financeForecastScorecard(forecasts.map((row) => row.outcome)),
            balanceOnlyAccounts: accounts.filter(
              (account) => !transactions.some((item) => item.accountId === account.id),
            ).length,
            candidateTransfers: transactions.filter(
              (item) => item.reconciliationStatus === "candidate",
            ).length,
            missingProvenance: transactions.filter(
              (item) => item.category !== null && item.categorySource === null,
            ).length,
            pendingTransactions: transactions.filter((item) => item.pending).length,
            possibleDuplicates: (
              await possibleDuplicatePostings(tx, userId, transactions, accounts)
            ).length,
            staleAccounts: synchronizedAccounts.filter(
              (account) =>
                account.status === "connected" &&
                (!account.lastSyncedAt || new Date(account.lastSyncedAt).getTime() < cutoff),
            ).length,
            unresolvedReviews: reviews.length,
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
      return {
        ...health,
        repairSuggestions: await ledgerDiagnostics.repairSuggestions(
          userId,
          health.balanceReconciliation,
        ),
      };
    },
    async setTransactionBreakdown(
      id: string,
      input: SetFinanceTransactionBreakdownInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      if (context.principal.actorType === "agent" && context.financePreparedAction !== true) {
        throw new AppError(
          "forbidden",
          "Finance transaction breakdowns require an explicitly prepared Finance action.",
        );
      }
      const write = async (tx: FinanceActionWriteExecutor) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        const [before] = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.id, id),
              eq(financeTransactions.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!before) throw new AppError("not_found", "The finance transaction was not found.");
        if (before.updatedAt.toISOString() !== input.expectedTransactionUpdatedAt) {
          throw new AppError("conflict", "The transaction changed before its breakdown was saved.");
        }
        await checkEditRevision(tx, before, input);
        const { existingAllocations, categoryById, save } = await prepareBreakdown(
          tx,
          before,
          input,
          context.principal.actorType === "agent" ? "agent" : "user",
          now,
        );
        let priorFutureRule: typeof financeCategoryRules.$inferSelect | null = null;
        let futureRuleEvidence: Record<string, unknown> | null = null;
        if (input.futureRule) {
          const proposedCategoryIds = new Set(
            input.allocations.map((allocation) => allocation.categoryId),
          );
          if (
            proposedCategoryIds.size !== 1 ||
            !proposedCategoryIds.has(input.futureRule.categoryId)
          ) {
            throw new AppError(
              "invalid_request",
              "A reusable merchant rule requires a single-category breakdown; save this mixed split one-off instead.",
            );
          }
          if (!before.merchantId)
            throw new AppError(
              "invalid_request",
              "A reusable merchant rule needs an identified merchant. Save this breakdown as one-off instead.",
            );
          const [merchant] = await tx
            .select()
            .from(financeMerchants)
            .where(
              and(
                eq(financeMerchants.id, before.merchantId),
                eq(financeMerchants.userId, context.principal.userId),
              ),
            )
            .for("update")
            .limit(1);
          if (!merchant)
            throw new AppError("not_found", "The reusable-rule merchant was not found.");
          const decisions = await tx
            .select({
              categoryName: financeClassificationDecisions.categoryName,
              outcome: financeClassificationDecisions.outcome,
            })
            .from(financeClassificationDecisions)
            .where(
              and(
                isNull(financeClassificationDecisions.retractedAt),
                eq(financeClassificationDecisions.userId, context.principal.userId),
                eq(financeClassificationDecisions.merchantId, merchant.id),
                inArray(financeClassificationDecisions.outcome, ["confirmed", "corrected"]),
              ),
            )
            .orderBy(financeClassificationDecisions.id)
            .for("update");
          const evaluation = evaluateMerchantEvidence({
            behavior: merchant.behavior,
            merchantName: merchant.displayName,
            observations: decisions.map((decision) => ({
              category: decision.categoryName,
              outcome: decision.outcome as "confirmed" | "corrected",
            })),
          });
          const futureCategory = categoryById.get(input.futureRule.categoryId);
          if (
            !futureCategory ||
            !evaluation.merchantOnlyEligible ||
            evaluation.category !== futureCategory.name
          ) {
            throw new AppError(
              "invalid_request",
              "This merchant history is not eligible for a reusable category rule. Save the breakdown as one-off instead.",
            );
          }
          await confirmRule(
            tx,
            before.userId,
            { operation: "create", merchant: before.merchant, category: futureCategory.name },
            input.futureRule.rulePreviewRevision,
          );
          priorFutureRule =
            (
              await tx
                .select()
                .from(financeCategoryRules)
                .where(
                  and(
                    eq(financeCategoryRules.userId, context.principal.userId),
                    eq(
                      financeCategoryRules.merchantNormalized,
                      normalizedMerchant(before.merchant),
                    ),
                  ),
                )
                .for("update")
                .limit(1)
            )[0] ?? null;
          futureRuleEvidence = {
            behavior: evaluation.behavior,
            category: evaluation.category,
            confirmationCount: decisions.filter(
              (decision) =>
                decision.outcome === "confirmed" && decision.categoryName === evaluation.category,
            ).length,
            sourceTransactionId: before.id,
          };
        }
        const { saved } = await save();
        if (input.futureRule) {
          const category = categoryById.get(input.futureRule.categoryId);
          if (!category) throw new AppError("not_found", "The future rule category was not found.");
          await tx
            .insert(financeCategoryRules)
            .values({
              category: category.name,
              evidence: futureRuleEvidence ?? {},
              merchantNormalized: normalizedMerchant(before.merchant),
              rationale: input.futureRule.rationale,
              userId: context.principal.userId,
            })
            .onConflictDoUpdate({
              set: {
                category: category.name,
                evidence: futureRuleEvidence ?? {},
                rationale: input.futureRule.rationale,
                updatedAt: nextRuleVersion,
              },
              target: [financeCategoryRules.userId, financeCategoryRules.merchantNormalized],
            });
        }
        if (before.merchantId) {
          const allocationEvidence: Array<typeof financeClassificationDecisions.$inferInsert> = [
            ...new Map(
              input.allocations.map((allocation) => [
                allocation.categoryId,
                categoryById.get(allocation.categoryId),
              ]),
            ).entries(),
          ].flatMap(([categoryId, category]) =>
            category
              ? [
                  {
                    categoryId,
                    categoryName: category.name,
                    confidence: 10_000,
                    merchantId: before.merchantId,
                    outcome:
                      context.principal.actorType === "user"
                        ? ("confirmed" as const)
                        : ("applied" as const),
                    rationale: input.rationale,
                    source:
                      context.principal.actorType === "user"
                        ? ("user" as const)
                        : ("agent" as const),
                    transactionId: before.id,
                    userId: context.principal.userId,
                  },
                ]
              : [],
          );
          const replacementCategoryIds = new Set(
            input.allocations.map((allocation) => allocation.categoryId),
          );
          const activeCategoryIds = existingAllocations
            .filter((allocation) => allocation.state === "active")
            .map((allocation) => allocation.categoryId);
          // Invalidated rows are durable prior-breakdown evidence. Only a row
          // with no allocation history at all may fall back to its legacy
          // transaction category when recording a replacement correction.
          const oldCategoryIds =
            activeCategoryIds.length > 0
              ? activeCategoryIds
              : existingAllocations.length === 0 && before.categoryId
                ? [before.categoryId]
                : [];
          const removedCategoryIds = [
            ...new Set(
              oldCategoryIds.filter((categoryId) => !replacementCategoryIds.has(categoryId)),
            ),
          ];
          if (removedCategoryIds.length > 0) {
            const removedCategories = await tx
              .select({ id: financeCategories.id, name: financeCategories.name })
              .from(financeCategories)
              .where(
                and(
                  eq(financeCategories.userId, context.principal.userId),
                  inArray(financeCategories.id, removedCategoryIds),
                ),
              );
            allocationEvidence.push(
              ...removedCategories.map((category) => ({
                categoryId: category.id,
                categoryName: category.name,
                confidence: 10_000,
                merchantId: before.merchantId,
                outcome: "corrected" as const,
                rationale: input.rationale,
                source:
                  context.principal.actorType === "user" ? ("user" as const) : ("agent" as const),
                transactionId: before.id,
                userId: context.principal.userId,
              })),
            );
          }
          if (allocationEvidence.length > 0) {
            await tx.insert(financeClassificationDecisions).values(allocationEvidence);
          }
          const [merchant] = await tx
            .select()
            .from(financeMerchants)
            .where(
              and(
                eq(financeMerchants.id, before.merchantId),
                eq(financeMerchants.userId, context.principal.userId),
              ),
            )
            .for("update")
            .limit(1);
          const decisions = await tx
            .select({
              categoryName: financeClassificationDecisions.categoryName,
              outcome: financeClassificationDecisions.outcome,
            })
            .from(financeClassificationDecisions)
            .where(
              and(
                eq(financeClassificationDecisions.merchantId, before.merchantId),
                isNull(financeClassificationDecisions.retractedAt),
              ),
            );
          const evaluation = evaluateMerchantEvidence({
            ...(merchant ? { behavior: merchant.behavior } : {}),
            merchantName: before.merchant,
            observations: decisions
              .filter(
                (decision) => decision.outcome === "confirmed" || decision.outcome === "corrected",
              )
              .map((decision) => ({
                category: decision.categoryName,
                outcome: decision.outcome as "confirmed" | "corrected",
              })),
          });
          const splitCategoryIds = new Set(
            input.allocations.map((allocation) => allocation.categoryId),
          );
          await tx
            .update(financeMerchants)
            .set({
              behavior:
                splitCategoryIds.size > 1 || merchant?.behavior === "mixed"
                  ? "mixed"
                  : evaluation.behavior,
              updatedAt: now(),
            })
            .where(
              and(
                eq(financeMerchants.id, before.merchantId),
                eq(financeMerchants.userId, context.principal.userId),
              ),
            );
        }
        const value = await enrichTransaction(saved, tx);
        const savedAllocations = (value.allocations ?? []).filter(
          (item) => item.state === "active",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.transaction_breakdown_set",
            after: {
              allocationCount: savedAllocations.length,
              reimbursableAllocationCount: savedAllocations.filter(
                (item) => item.treatment === "reimbursable",
              ).length,
              futureRule: input.futureRule
                ? {
                    category: categoryById.get(input.futureRule.categoryId)?.name ?? null,
                    evidence: futureRuleEvidence,
                    rationaleProvided: true,
                    scope: "normalized_merchant",
                  }
                : null,
            },
            before: {
              allocationCount: existingAllocations.filter((item) => item.state === "active").length,
              reimbursableAllocationCount: existingAllocations.filter(
                (item) => item.state === "active" && item.treatment === "reimbursable",
              ).length,
              futureRule: priorFutureRule
                ? { category: priorFutureRule.category, scope: "normalized_merchant" }
                : null,
              transactionUpdatedAt: before.updatedAt.toISOString(),
            },
            entityId: before.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        return value;
      };
      return executor ? write(executor) : db.transaction(write);
    },
    async exportData(userId: string): Promise<FinanceExport> {
      const [
        accounts,
        budgets,
        categories,
        transactions,
        profile,
        incomeStreams,
        recurringObligations,
        alerts,
      ] = await Promise.all([
        db
          .select()
          .from(financeAccounts)
          .where(eq(financeAccounts.userId, userId))
          .orderBy(financeAccounts.institution, financeAccounts.name),
        db
          .select()
          .from(financeBudgets)
          .where(eq(financeBudgets.userId, userId))
          .orderBy(desc(financeBudgets.month), financeBudgets.category),
        this.listCategories(userId),
        db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.userId, userId))
          .orderBy(desc(financeTransactions.transactionDate), desc(financeTransactions.createdAt)),
        this.getProfile(userId),
        this.listIncomeStreams(userId),
        this.listRecurringObligations(userId),
        this.listAlerts(userId),
      ]);
      return {
        accounts: await serializeAccounts(accounts),
        alerts,
        asOf: now().toISOString(),
        budgets: budgets.map(budget),
        categories,
        incomeStreams,
        profile,
        recurringObligations,
        transactions: await enrichTransactions(transactions),
      };
    },
    async importFinanceTransactions(
      input: FinanceCsvImportInput & { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.transactions.import",
          payload: input,
        },
        async (tx) => {
          const { idempotencyKey: _idempotencyKey, ...legacyInput } = input;
          const data = await this.importCsv(legacyInput, legacyMutationContext(context), tx);
          return canonicalResult(
            data,
            `${data.imported} transactions imported. ${data.skipped} skipped.`,
          );
        },
      );
    },
    async updateFinanceTransaction(
      id: string,
      input: UpdateFinanceTransactionInput & { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          lockLedgerTopology: true,
          operation: "finance.transaction.update",
          payload: { id, ...input },
        },
        async (tx) => {
          const { idempotencyKey: _idempotencyKey, ...legacyInput } = input;
          await requireFinanceExecution(tx, context, now());
          const data = await this.updateTransaction(
            id,
            legacyInput,
            { ...legacyMutationContext(context), financeReviewedExecution: true },
            tx,
          );
          return canonicalResult(data, "Transaction updated.");
        },
      );
    },
    async updateFinanceMerchant(
      id: string,
      input: UpdateFinanceMerchantInput & { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "finance.merchant.update",
          payload: { id, ...input },
        },
        async (tx) => {
          const { idempotencyKey: _idempotencyKey, ...legacyInput } = input;
          const data = await this.updateMerchant(
            id,
            legacyInput,
            legacyMutationContext(context),
            tx,
          );
          return canonicalResult(data, "Merchant updated.");
        },
      );
    },
    async mergeFinanceMerchantRecords(
      input: MergeFinanceMerchantsInput & { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          operation: "finance.merchant.merge",
          payload: input,
        },
        async (tx) => {
          const { idempotencyKey: _idempotencyKey, ...legacyInput } = input;
          const data = await this.mergeMerchants(legacyInput, legacyMutationContext(context), tx);
          return canonicalResult(data, "Merchants merged.");
        },
      );
    },
    async updateTransaction(
      id: string,
      input: UpdateFinanceTransactionInput,
      context: MutationContext,
      executor?: FinanceActionWriteExecutor,
    ) {
      if (
        context.principal.actorType === "agent" &&
        context.financePreparedAction !== true &&
        context.financeReviewedExecution !== true
      ) {
        throw new AppError(
          "forbidden",
          "Finance transaction edits require an interactive user session.",
        );
      }
      const write = async (tx: FinanceActionWriteExecutor) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        const before = await ownedTransaction(context.principal.userId, id, tx);
        if (input.date !== undefined) {
          // A date is ledger evidence: only a manually entered transaction's date
          // may change, and only against the revision the editor displayed.
          if (input.expectedTransactionUpdatedAt === undefined)
            throw new AppError(
              "invalid_request",
              "A date change needs the transaction's current revision.",
            );
          if (context.principal.actorType === "agent" && input.category !== undefined)
            throw new AppError(
              "invalid_request",
              "Change a transaction's date separately from an agent categorization.",
            );
          const [source] = await tx
            .select({ provider: financeAccounts.provider })
            .from(financeAccounts)
            .where(eq(financeAccounts.id, before.accountId))
            .limit(1);
          if (
            source?.provider !== "manual" &&
            !(await hasManualEntryReceipt(tx, before.id, before.userId))
          )
            throw new AppError("invalid_request", "Dates on synced transactions can't be changed.");
          if (before.updatedAt.toISOString() !== input.expectedTransactionUpdatedAt)
            throw new AppError("conflict", "The transaction changed; reload it before editing.");
        }
        if (context.financeReviewedExecution) {
          await requireWorkspaceExecution(tx, context.principal, "finances", now());
          if (
            context.principal.actorType === "agent" &&
            input.category !== undefined &&
            input.expectedTransactionUpdatedAt === undefined
          )
            throw new AppError(
              "invalid_request",
              "expectedTransactionUpdatedAt is required when changing or clearing a category.",
            );
          if (
            input.expectedTransactionUpdatedAt !== undefined &&
            before.updatedAt.toISOString() !== input.expectedTransactionUpdatedAt
          )
            throw new AppError("conflict", "The transaction changed; reload it before editing.");
        }
        if (
          context.principal.actorType === "agent" &&
          input.category !== undefined &&
          !(context.financeReviewedExecution && input.category === null)
        ) {
          if (
            (context.financePreparedAction !== true && context.financeReviewedExecution !== true) ||
            input.category === null ||
            input.confidence === undefined ||
            input.expectedTransactionUpdatedAt === undefined ||
            input.rationale === undefined
          ) {
            throw new AppError(
              "forbidden",
              "Agent transaction categorization requires an explicitly prepared Finance action.",
            );
          }
          const category = await categoryForName(context.principal.userId, input.category, tx);
          if (!category) throw new AppError("not_found", "The Finance category was not found.");
          const categorized = await applyCategorization(
            {
              categoryId: category.id,
              confidence: input.confidence,
              expectedEditRevision: input.expectedEditRevision,
              expectedTransactionUpdatedAt: input.expectedTransactionUpdatedAt,
              learnMerchant: input.learnMerchant ? "always" : "suggest",
              rulePreviewRevision: input.rulePreviewRevision,
              rationale: input.rationale,
              transactionId: before.id,
            },
            context,
            input.suggestionBasis === "merchant_rule" ? "rule" : "agent",
            "confirmed",
            { reviewedExecution: context.financeReviewedExecution === true },
            tx,
          );
          if (input.notes === undefined) return categorized;
          const [noted] = await tx
            .update(financeTransactions)
            .set({ notes: input.notes, updatedAt: now() })
            .where(eq(financeTransactions.id, before.id))
            .returning();
          if (!noted)
            throw new AppError("conflict", "The transaction changed while updating its note.");
          return enrichTransaction(noted, tx);
        }
        const categoryRecord =
          input.category === undefined || input.category === null
            ? null
            : await categoryForName(context.principal.userId, input.category, tx);
        const [current] = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.id, before.id),
              eq(financeTransactions.userId, context.principal.userId),
            ),
          )
          .for("update")
          .limit(1);
        if (!current) throw new AppError("not_found", "The transaction was not found.");
        await checkEditRevision(tx, current, input);
        if (current.pending && input.category !== undefined && input.learnMerchant === true) {
          throw new AppError(
            "invalid_request",
            "Pending transactions cannot create permanent categorization evidence.",
          );
        }
        if (input.category && input.learnMerchant === true)
          await confirmRule(
            tx,
            current.userId,
            { operation: "create", merchant: current.merchant, category: input.category },
            input.rulePreviewRevision,
          );
        if (input.category !== undefined && !current.pending) {
          await assertSimpleClassification(tx, current, now);
        }
        if (input.category !== undefined) {
          await tx
            .select({ id: financeCategories.id })
            .from(financeCategories)
            .where(eq(financeCategories.userId, context.principal.userId))
            .orderBy(financeCategories.id)
            .for("update");
        }
        // The request names the date `date`; the column is `transactionDate`.
        const { date, ...fields } = input;
        const dateChange =
          date === undefined || date === current.transactionDate
            ? null
            : { after: date, before: current.transactionDate };
        const updated = requireDatabaseRecord(
          (
            await tx
              .update(financeTransactions)
              .set({
                ...fields,
                transactionDate: date,
                categoryConfidence:
                  input.category === undefined
                    ? undefined
                    : input.category === null
                      ? null
                      : 10_000,
                categoryDecidedAt: input.category === undefined ? undefined : now(),
                categoryId:
                  input.category === undefined
                    ? undefined
                    : input.category === null
                      ? null
                      : categoryRecord?.id,
                categoryRationale:
                  input.category === undefined
                    ? undefined
                    : input.category === null
                      ? null
                      : "Categorized directly by the user.",
                categorySource:
                  input.category === undefined
                    ? undefined
                    : context.principal.actorType === "agent"
                      ? "agent"
                      : "user",
                needsReview: input.category === undefined ? undefined : input.category === null,
                updatedAt: new Date(Math.max(now().getTime(), current.updatedAt.getTime() + 1)),
              })
              .where(eq(financeTransactions.id, before.id))
              .returning()
          )[0],
          "The transaction could not be updated.",
        );
        if (input.category !== undefined && !updated.pending) {
          await clearActiveAllocations(tx, updated, categoryRecord !== null, now);
          if (categoryRecord) {
            await tx.insert(financeTransactionAllocations).values({
              allocationOrder: 0,
              amount: updated.amount,
              categoryId: categoryRecord.id,
              rationale: "Categorized directly by the user.",
              transactionId: updated.id,
              treatment: "personal",
              userId: context.principal.userId,
            });
          }
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action:
              input.category === undefined
                ? "finance.transaction_updated"
                : "finance.transaction_categorized",
            after:
              input.category === undefined
                ? {
                    changedFields: [
                      ...(input.notes === undefined ? [] : ["notes"]),
                      ...(dateChange ? ["date"] : []),
                    ],
                    ...(dateChange ? { date: dateChange.after } : {}),
                  }
                : {
                    ...transactionAuditSnapshot(transaction(updated)),
                    ...(dateChange ? { date: dateChange.after } : {}),
                  },
            before:
              input.category === undefined
                ? dateChange
                  ? { date: dateChange.before }
                  : null
                : {
                    ...transactionAuditSnapshot(transaction(current)),
                    ...(dateChange ? { date: dateChange.before } : {}),
                  },
            entityId: updated.id,
            entityType: "finance_transaction",
            ...context,
          }),
        );
        if (input.category !== undefined) {
          if (input.category !== null && !current.pending) {
            await tx.insert(financeClassificationDecisions).values({
              categoryId: categoryRecord?.id ?? null,
              categoryName: input.category,
              confidence: 10_000,
              merchantId: current.merchantId,
              outcome:
                current.categoryId !== null && current.categoryId !== categoryRecord?.id
                  ? "corrected"
                  : "confirmed",
              rationale: "Categorized directly by the user.",
              source: "user",
              transactionId: current.id,
              userId: context.principal.userId,
            });
            await tx
              .update(financeReviewCases)
              .set({ resolvedAt: now(), status: "resolved", updatedAt: now() })
              .where(
                and(
                  eq(financeReviewCases.transactionId, current.id),
                  inArray(financeReviewCases.status, ["deferred", "open"]),
                ),
              );
          }
          if (!current.pending && input.category !== null && input.learnMerchant === true) {
            await learnCategoryRule(tx, {
              category: input.category,
              merchantNormalized: normalizedMerchant(current.merchant),
              userId: context.principal.userId,
            });
          }
        }
        if (dateChange) await refreshCashflowIntelligence(context.principal.userId, tx);
        return enrichTransaction(updated, tx);
      };
      return executor ? write(executor) : db.transaction(write);
    },
  };
}
