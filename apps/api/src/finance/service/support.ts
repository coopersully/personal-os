import type { PlaidConnector, PlaidTransactionSnapshot } from "@personal-os/connectors";
import {
  type Database,
  type domainProfileApprovals,
  type domainProfiles,
  type financeAccounts,
  type financeAlerts,
  type financeCategories,
  type financeCategoryRules,
  type financeIncomeStreams,
  type financeMaintenanceCandidateItems,
  type financeProfiles,
  type financeProviderItems,
  type financeRecurringObligations,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import {
  addDays,
  type FinanceAccount,
  type FinanceAlert,
  type FinanceBudgetPacePeriod,
  type FinanceCategorizationApplyResult,
  type FinanceCategory,
  type FinanceGuidedSetupContext,
  type FinanceIncomeStream,
  type FinanceMaintenanceCandidateItemDraft,
  type FinanceProfile,
  type FinanceRecurringObligation,
  type FinanceToolResult,
  type FinanceTransaction,
  type FinanceTransactionQuery,
  financeChallengeExpiredCode,
  financeDomainProfileSchema,
  financeMaintenanceCandidateItemDraftSchema,
  financeReviewReasonSchema,
  type MaterialSourceReference,
} from "@personal-os/domain";
import { and, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { sha256, sha256Json } from "../../digest.js";
import { AppError } from "../../errors.js";
import type { Principal, RequestLog } from "../../types.js";
import { financeCandidateActionFingerprint, stableFinanceActionInput } from "../action-identity.js";
import type { FinanceBudgetApproval } from "../budget-authority.js";
import { isCreditCardPaymentMovement } from "../card-payment.js";
import type { FinanceMutationContext } from "../context.js";
import type { FinanceExecutionFence } from "../execution-binding.js";
import { payrollSourceLabel } from "../merchant-identity.js";
import { oneQuestionPerPerson } from "../person-payment.js";
import { isIncomeCategory } from "../planning.js";
import type { createFinanceProviderItemService } from "../provider-item-service.js";
import {
  freeUpkeepQuestionSlots,
  nextUpkeepQuestions,
  recentQuestionSince,
} from "../question-limit.js";
import type { loadRulePreviews } from "../rule-preview.js";

export type MaintenanceMutationAttribution = {
  idempotencyKey: string;
  policy: "approved_rule";
  rulebookVersion: string;
  runId: string;
};

export type MutationContext = {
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

export type Options = {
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

export type CandidatePreparedPayload = Extract<
  FinanceMaintenanceCandidateItemDraft,
  { disposition: "prepared" }
>["privatePayload"];

export type FinanceProfileSourceExecutor = Pick<Database, "select" | "query">;

export type FinanceReadExecutor = Pick<Database, "select">;

export type FinanceReviewExecutor = Pick<Database, "insert" | "select" | "update">;

export type FinanceWriteExecutor = Pick<Database, "insert" | "select" | "update">;

export type FinanceActionWriteExecutor = FinanceWriteExecutor &
  Pick<Database, "delete" | "execute">;

export type PlaidCategoryConfidence = NonNullable<
  PlaidTransactionSnapshot["personalFinanceCategory"]
>["confidenceLevel"];

export type FinanceSyncProgress = () => Promise<void>;

export type FinanceSyncHealthInitializationResult = {
  complete: boolean;
  initialized: number;
  manual: number;
  plaidCurrent: number;
  plaidDue: number;
};

export const financeMaintenanceClaimMs = 2 * 60_000;

export const financeSyncBatchLimit = 25;

export const categoryRules: Array<[RegExp, string]> = [
  [/uber(?!\W*eats)|lyft|mta|transit|amtrak|airlines/i, "Auto & Transport"],
  [/whole foods|trader joe|grocery|market/i, "Groceries"],
  [/restaurant|cafe|coffee|doordash|uber\W*eats/i, "Dining"],
  [/netflix|spotify|subscription|adobe/i, "Subscriptions"],
  [/\brent\b|landlord|mortgage/i, "Housing"],
  [/pharmacy|doctor|therapy|health/i, "Health"],
];

export const defaultCategories = [
  ["Auto & Transport", "transport"],
  ["Bills & Utilities", "bills"],
  ["Cash & ATM", "cash"],
  ["Debt Payments", "debt-payments"],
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
  ["Services", "services"],
  ["Shopping", "shopping"],
  ["Subscriptions", "subscriptions"],
  ["Taxes", "taxes"],
  ["Transfers", "transfers"],
  ["Travel", "travel"],
] as const;

export const initialAgentThreshold = 0.985;

export const transferCategory = "Transfers";

export type DecisionSource = "agent" | "provider" | "rule" | "user";

export type TransactionCursor = {
  direction: "asc" | "desc";
  id: string;
  sortBy: FinanceTransactionQuery["sortBy"];
  value: number | string;
};

export type TransactionListQuery = Omit<FinanceTransactionQuery, "sortBy" | "sortDirection"> &
  Partial<Pick<FinanceTransactionQuery, "sortBy" | "sortDirection">> & {
    /** "Needs review" then means the person, and leaves out what upkeep settles. */
    forPerson?: boolean;
    /** "Needs review" then means the transaction's own flag, not only a case left open on it. */
    flaggedOnly?: boolean;
  };

/** The record filters of a transaction list; budget scope, search, paging and sort stay separate. */
export function transactionFilterConditions(
  query: Pick<
    FinanceTransactionQuery,
    | "accountId"
    | "accountIds"
    | "amountCurrency"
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
  // A missing source unit cannot establish a match, even for the default currency.
  if (query.amountCurrency)
    conditions.push(eq(financeTransactions.currencyCode, query.amountCurrency));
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
  if (["Housing", "Bills & Utilities", "Debt Payments", "Insurance", "Taxes"].includes(name))
    return "Essential";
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
  const digest = sha256(
    `finance-legacy-category:${userId}:${name.toLocaleLowerCase()}${retrySuffix}`,
  ).slice(0, 12);
  return `${normalized}-${digest}`;
}

export function defaultCategoryId(userId: string, slug: string) {
  const hex = sha256(`finance-category:${userId}:${slug}`);
  // UUIDv8 identifies this as a custom SHA-256 layout rather than implying
  // the namespace/SHA-1 algorithm required by UUIDv5.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function approvedProfileFrom(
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
  return addDays(date, Math.round(days));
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
  return `sha256:${sha256Json(
    items.map((item) => [
      item.actionKind,
      item.disposition,
      item.expectedRevision,
      item.fingerprint,
    ]),
  )}`;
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

export function isRefundOrReversal(row: typeof financeTransactions.$inferSelect) {
  return (
    row.direction === "income" &&
    !isIncomeCategory(row.category) &&
    row.category !== "OTHER" &&
    row.category !== transferCategory
  );
}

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

export function categorizationApplyError(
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

export async function mapWithConcurrency<T, R>(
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

export function currency(cents: number | null) {
  return cents === null ? null : cents / 100;
}

export function canonicalResult<T>(data: T, headline: string): FinanceToolResult<T> {
  return {
    changes: [],
    communication: { headline, optionalDetails: [], requiredDisclosures: [] },
    data,
    outcome: "completed",
    remainingWork: { categories: [], count: 0 },
    schemaVersion: 1,
  };
}

export function account(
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

export function guidedDomainProfile(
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

export function accountAuditSnapshot(value: FinanceAccount) {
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
export function candidateReviewReason(payload: {
  reviewReason?: unknown;
  underlyingAction?: unknown;
}) {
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
export async function upkeepQuestionsToAsk(
  tx: Pick<Database, "select" | "selectDistinct">,
  userId: string,
  candidateId: string,
  items: Array<typeof financeMaintenanceCandidateItems.$inferSelect>,
  at: Date,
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
      date: financeTransactions.transactionDate,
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
  // A question the person already said no to stays answered; upkeep never asks it again.
  const declined = new Set(
    (
      await tx
        .selectDistinct({ transactionId: financeReviewCases.transactionId })
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.userId, userId),
            inArray(financeReviewCases.transactionId, transactionIds),
            eq(financeReviewCases.status, "resolved"),
            eq(financeReviewCases.resolvedByActorType, "user"),
            sql`${financeReviewCases.resolution}->>'type' = 'dismiss'`,
          ),
        )
    ).map((row) => row.transactionId),
  );
  const since = recentQuestionSince(at);
  const fresh = rows
    .filter((row) => !isWaiting(row) && !declined.has(row.transactionId))
    .map((row) => ({
      id: row.id,
      impactAmount: transactionById.get(row.transactionId)?.amount ?? 0,
      merchant: transactionById.get(row.transactionId)?.merchant ?? "",
      recent: (transactionById.get(row.transactionId)?.date ?? since).slice(0, 10) >= since,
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
export async function newlyAskedQuestions(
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

export function transactionAuditSnapshot(value: FinanceTransaction) {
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

export function reviewAuditSnapshot(value: typeof financeReviewCases.$inferSelect) {
  return {
    id: value.id,
    reason: value.reason,
    status: value.status,
    transactionId: value.transactionId,
    updatedAt: value.updatedAt.toISOString(),
  };
}

export function maintenanceAuditAttribution(
  context: Pick<MutationContext, "maintenance">,
  source: MaterialSourceReference,
) {
  return context.maintenance ? { maintenance: context.maintenance, source } : {};
}

export function legacyMutationContext(context: FinanceMutationContext): MutationContext {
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

export const sourceDigest = (value: unknown) =>
  `sha256:${sha256(
    stableFinanceActionInput(
      JSON.parse(
        JSON.stringify(value, (_, child) => (typeof child === "bigint" ? child.toString() : child)),
      ),
    ),
  )}`;

export const categoryPromptReasons = ["low_confidence", "unknown_merchant", "one_time"] as const;

export const categoryPromptCodes = [
  "category_ambiguity",
  "merchant_identity",
  "missing_provenance",
] as const;

export const isCategoryPrompt = (reason: string) =>
  categoryPromptReasons.some((value) => value === reason);

export const canRefreshCategory = (review: typeof financeReviewCases.$inferSelect) =>
  isCategoryPrompt(review.reason) &&
  review.economicEventId === null &&
  categoryPromptCodes.some((code) => code === review.reasonCode) &&
  review.status === "open" &&
  review.humanAction.state === "absent";

export const profileValue = (row: typeof financeProfiles.$inferSelect): FinanceProfile => ({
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

export const incomeStreamValue = (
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

export const recurringValue = (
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

export const alertValue = (row: typeof financeAlerts.$inferSelect): FinanceAlert => ({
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

export const clearedBySchedule = JSON.stringify({ clearedBySchedule: true });

export function categoryValue(row: typeof financeCategories.$inferSelect): FinanceCategory {
  return {
    color: row.color,
    group: row.group,
    id: row.id,
    isSystem: row.isSystem,
    name: row.name,
    slug: row.slug,
  };
}

export type LearnedRule = Pick<
  typeof financeCategoryRules.$inferInsert,
  "category" | "merchantNormalized" | "userId"
>;

export type RuleBatch = {
  snapshot: Awaited<ReturnType<typeof loadRulePreviews>>;
  pending: LearnedRule[];
};
