export * from "./finance/configuration.js";

import { z } from "zod";
import { financeAccountBalancesSchema } from "./finance/account-balances.js";
import { financeAccountRoleSchema } from "./finance/account-role.js";
import { financeAccountReconciliationSchema } from "./finance/balance-reconciliation.js";
import { maxFinanceStoredAmount } from "./finance/common.js";
import { financeForecastScorecardSchema } from "./finance/forecast-scorecard.js";
import { financeObligationPlanningEvidenceSchema } from "./finance/planning-evidence.js";
import { financePayScheduleSchema } from "./finance/setup-draft.js";

export * from "./finance/account-role.js";
export * from "./finance/balance-reconciliation.js";
export * from "./finance/forecast-scorecard.js";
export * from "./finance/glance.js";
export * from "./finance/mail-accounts.js";
export * from "./finance/setup-draft.js";
export * from "./finance/setup-planning.js";

import {
  attentionItemImportanceSchema,
  attentionItemKindSchema,
  domainProfileSchema,
  profileApprovalProvenanceSchema,
} from "./assistant.js";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { connectorSyncRecoverySchema } from "./connection.js";
import { agentMutationPolicies, materialSourceReferenceSchema } from "./feature-contracts.js";

export const financeProviderSchema = z.enum(["plaid", "paypal", "venmo", "zelle", "manual"]);
export type FinanceProvider = z.infer<typeof financeProviderSchema>;
export const transactionDirectionSchema = z.enum(["income", "expense", "transfer"]);
export type TransactionDirection = z.infer<typeof transactionDirectionSchema>;
export const financeAccountKindSchema = z.enum(["cash", "investment", "debt", "other"]);
export type FinanceAccountKind = z.infer<typeof financeAccountKindSchema>;
export const financePreferenceAccountKinds = {
  spendAccountIds: null,
  cashAccountIds: "cash",
  investmentAccountIds: "investment",
} as const satisfies Record<string, FinanceAccountKind | null>;

export function financeAccountEligibleForPreference(
  kind: FinanceAccountKind,
  key: keyof typeof financePreferenceAccountKinds,
): boolean {
  const required = financePreferenceAccountKinds[key];
  return required === null || kind === required;
}

/** Only a local record identifier. Never expose bank account numbers or remote keys. */
export function financeAccountReference(id: string, accounts: readonly { id: string }[]) {
  const suffix = id.slice(-8);
  return accounts.some((other) => other.id !== id && other.id.endsWith(suffix)) ? id : suffix;
}

export const financeProviderAccountTypeSchema = z.enum([
  "depository",
  "investment",
  "brokerage",
  "credit",
  "loan",
  "other",
]);
export type FinanceProviderAccountType = z.infer<typeof financeProviderAccountTypeSchema>;
export const financeAccountKindSourceSchema = z.enum(["provider", "user", "default"]);
export type FinanceAccountKindSource = z.infer<typeof financeAccountKindSourceSchema>;
export const financeAccountOwnershipTypeSchema = z.enum(["individual", "joint", "unknown"]);
export type FinanceAccountOwnershipType = z.infer<typeof financeAccountOwnershipTypeSchema>;

export const financeSynchronizationSchema = z.object({
  failureCode: z.string().max(120).nullable(),
  failureCount: z.number().int().nonnegative(),
  lastAttemptAt: isoDateTimeSchema.nullable(),
  lastSuccessAt: isoDateTimeSchema.nullable(),
  message: z.string().max(300).nullable(),
  nextRetryAt: isoDateTimeSchema.nullable(),
  recovery: connectorSyncRecoverySchema.nullable(),
  state: z.enum(["current", "stale", "retrying", "blocked"]),
});
export type FinanceSynchronization = z.infer<typeof financeSynchronizationSchema>;

/**
 * Public, local-only synchronization health for the authoritative Plaid Item.
 * Remote Item identity, credentials, cursors, claims, and legacy grouping
 * values remain storage and service implementation details.
 */
export const financeProviderItemHealthSchema = z.object({
  accountIds: z.array(idSchema),
  id: idSchema,
  provider: z.literal("plaid"),
  synchronization: financeSynchronizationSchema,
});
export type FinanceProviderItemHealth = z.infer<typeof financeProviderItemHealthSchema>;

const maxFinanceAmount = 100_000_000;

/** Converts a user-facing USD amount to integer cents without floating-point drift. */
export function toCents(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) > maxFinanceAmount) {
    throw new RangeError("Amount is outside the safe Finance range.");
  }
  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents) || Math.abs(value - cents / 100) > 1e-9) {
    throw new RangeError("Amounts must be expressed in exact cents.");
  }
  return cents;
}

const moneySchema = z.number().finite().nonnegative().max(maxFinanceAmount);
const moneyInputSchema = moneySchema.superRefine((value, context) => {
  try {
    toCents(value);
  } catch (error) {
    context.addIssue({
      code: "custom",
      message: error instanceof Error ? error.message : "Amounts must be expressed in exact cents.",
    });
  }
});
const categorySchema = z.string().trim().min(1).max(80);
const financeMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u);

export const financeFactBasisSchema = z.enum([
  "user_stated",
  "ledger_observed",
  "calculated",
  "estimated",
  "missing",
]);
export type FinanceFactBasis = z.infer<typeof financeFactBasisSchema>;

export const financeFactConfidenceSchema = z.enum(["high", "medium", "low"]);
export type FinanceFactConfidence = z.infer<typeof financeFactConfidenceSchema>;

/** Provenance for a material fact used to make a Finance decision. */
export const financeFactEvidenceSchema = <T extends z.ZodType>(valueSchema: T) =>
  z
    .object({
      asOf: isoDateTimeSchema.nullable(),
      basis: financeFactBasisSchema,
      confidence: financeFactConfidenceSchema.nullable(),
      sourceRefs: z.array(materialSourceReferenceSchema).max(100),
      value: valueSchema.nullable(),
    })
    .strict();
export type FinanceFactEvidence<T> = {
  asOf: string | null;
  basis: FinanceFactBasis;
  confidence: FinanceFactConfidence | null;
  sourceRefs: z.infer<typeof materialSourceReferenceSchema>[];
  value: T | null;
};

export const financeActionKindSchema = z.enum([
  "categorization",
  "question",
  "recurring_obligation",
  "alert",
  "merchant",
  "budget_plan",
  "transaction",
  "income_stream",
  "profile",
  "transaction_breakdown",
  "reimbursement",
  "maintenance_turn",
]);
export type FinanceActionKind = z.infer<typeof financeActionKindSchema>;

const financeSafeChangeSchema = z
  .object({
    entityId: idSchema.nullable().default(null),
    entityType: z.string().trim().min(1).max(100),
    summary: z.string().trim().min(1).max(500),
  })
  .strict();
export type FinanceSafeChange = z.infer<typeof financeSafeChangeSchema>;

export const financeQuestionSchema = z
  .object({
    revision: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    resolution: z.enum(["answered", "applied", "dismissed", "superseded"]).optional(),
    reimbursement: z
      .strictObject({
        kind: z.enum(["expense", "credit"]),
        description: z.string().min(1).max(500),
        availableCents: z.int().positive(),
        currencyCode: z.string().regex(/^[A-Z]{3}$/),
        claims: z
          .array(
            z.strictObject({
              id: idSchema,
              description: z.string().min(1).max(500),
              remainingCents: z.int().positive(),
              revision: z.int().positive(),
            }),
          )
          .max(100),
      })
      .optional(),
    actionKind: financeActionKindSchema,
    choices: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(240),
            value: z.string().trim().min(1).max(240),
          })
          .strict(),
      )
      .max(10)
      .default([]),
    id: idSchema,
    expectedAnswer: z
      .array(
        z
          .object({
            choices: z.array(z.string().trim().min(1).max(120)).max(10).optional(),
            example: z.string().trim().max(240).optional(),
            name: z.string().trim().min(1).max(80),
            nullable: z.boolean().default(false),
            required: z.boolean(),
            type: z.enum(["boolean", "number", "object", "object_array", "string", "string_array"]),
          })
          .strict(),
      )
      .max(20)
      .default([]),
    prompt: z.string().trim().min(1).max(1_000),
    sourceRefs: z.array(materialSourceReferenceSchema).max(100).default([]),
    why: z.string().trim().min(1).max(1_000),
  })
  .strict();
export type FinanceQuestion = z.infer<typeof financeQuestionSchema>;

export function isExpectedAnswerValue(
  field: FinanceQuestion["expectedAnswer"][number],
  value: unknown,
): boolean {
  if (value === null) return field.nullable;
  const valid = (() => {
    switch (field.type) {
      case "boolean":
        return typeof value === "boolean";
      case "number":
        return typeof value === "number" && Number.isFinite(value);
      case "object":
        return value !== null && typeof value === "object" && !Array.isArray(value);
      case "object_array":
        return (
          Array.isArray(value) &&
          value.every((item) => item !== null && typeof item === "object" && !Array.isArray(item))
        );
      case "string":
        return typeof value === "string" && value.trim().length > 0;
      case "string_array":
        return (
          Array.isArray(value) &&
          value.every((item) => typeof item === "string" && item.trim().length > 0)
        );
    }
  })();
  if (!valid) return false;
  if (!field.choices) return true;
  if (field.type === "string") return typeof value === "string" && field.choices.includes(value);
  return (
    field.type === "string_array" &&
    Array.isArray(value) &&
    value.every((item) => typeof item === "string" && field.choices?.includes(item))
  );
}

export const financeActionReviewStatusSchema = z.enum([
  "pending",
  "applied",
  "dismissed",
  "superseded",
]);
export type FinanceActionReviewStatus = z.infer<typeof financeActionReviewStatusSchema>;

/**
 * The human-safe projection of a prepared Finance action. Private payloads
 * remain in Finance storage and are deliberately absent from this schema.
 */
export const financeActionReviewSchema = z
  .object({
    actionKind: financeActionKindSchema,
    assumptions: z.array(z.string().trim().min(1).max(500)).max(25).default([]),
    changes: z.array(financeSafeChangeSchema).min(1).max(100),
    expectedRevision: z.string().trim().min(1).max(128).nullable().default(null),
    fingerprint: z.string().trim().min(1).max(128),
    id: idSchema,
    rationale: z.string().trim().min(1).max(4_000),
    requestedAt: isoDateTimeSchema,
    requestingAgentId: z.string().trim().min(1).max(160),
    runId: idSchema.nullable().default(null),
    sourceRefs: z.array(materialSourceReferenceSchema).max(100),
    status: financeActionReviewStatusSchema,
  })
  .strict();
export type FinanceActionReview = z.infer<typeof financeActionReviewSchema>;

export const financeReviewManifestPageSchema = z
  .object({
    reviewId: idSchema,
    fingerprint: financeActionReviewSchema.shape.fingerprint,
    changeCount: z.number().int().positive(),
    sourceCount: z.number().int().nonnegative(),
    changes: z.array(financeSafeChangeSchema).max(100),
    sourceRefs: z.array(materialSourceReferenceSchema).max(100),
    nextCursor: z.string().min(1).max(256).nullable(),
    approvalProof: z.string().min(1).max(256).nullable(),
  })
  .strict();
export type FinanceReviewManifestPage = z.infer<typeof financeReviewManifestPageSchema>;

/** Only an unresolved review may be returned as a pending action outcome. */
export const financePendingActionReviewSchema = financeActionReviewSchema.extend({
  status: z.literal("pending"),
});
export type FinancePendingActionReview = Omit<FinanceActionReview, "status"> & {
  status: "pending";
};

/** Internal prepared action; unlike a review it intentionally contains the private payload. */
export const financeAgentActionPayloadSchema = z
  .object({
    actionKind: financeActionKindSchema,
    expectedRevision: z.string().trim().min(1).max(128).nullable().default(null),
    fingerprint: z.string().trim().min(1).max(128),
    privatePayload: z.record(z.string(), z.unknown()),
    rationale: z.string().trim().min(1).max(4_000),
    requestingAgentId: z.string().trim().min(1).max(160),
    runId: idSchema.nullable().default(null),
    safeChanges: z.array(financeSafeChangeSchema).min(1).max(100),
    sourceRefs: z.array(materialSourceReferenceSchema).max(100),
  })
  .strict();
export type FinanceAgentActionPayload = z.infer<typeof financeAgentActionPayloadSchema>;

export const financeActionOutcomeSchema = <T extends z.ZodType>(resultSchema: T) =>
  z.discriminatedUnion("status", [
    z.object({ result: resultSchema, status: z.literal("applied") }).strict(),
    z
      .object({ review: financePendingActionReviewSchema, status: z.literal("pending_review") })
      .strict(),
    z.object({ question: financeQuestionSchema, status: z.literal("needs_input") }).strict(),
  ]);
export type FinanceActionOutcome<T> =
  | { result: T; status: "applied" }
  | { review: FinancePendingActionReview; status: "pending_review" }
  | { question: FinanceQuestion; status: "needs_input" };

/**
 * Stable preference keys used by the Finance guided interview. Unknown
 * primitive and string-array values remain valid so the shared profile
 * envelope can evolve without forcing Finance-specific storage.
 */
export const financeGuidedPreferencesSchema = z
  .object({
    billReviewLeadDays: z.number().int().min(0).max(90).optional(),
    budgetOffTrackForecastRatio: z.number().finite().gt(1).max(10).default(1.15),
    budgetStyle: z
      .enum(["category", "envelope", "flexible", "unspecified", "zero_based"])
      .optional(),
    budgetWatchForecastRatio: z.number().finite().gt(1).max(10).default(1.05),
    emergencyReserveTargetMonths: z.number().finite().positive().max(60).default(3),
    largeExpenseAlertAmount: moneySchema.positive().optional(),
    lowBalanceAlertAmount: moneySchema.optional(),
    planningCurrency: z.literal("USD").optional(),
    /** Percentage points, not a fraction: 20 means alert at a 20% amount change. */
    recurringAmountChangePercent: z.number().finite().min(0).max(100).optional(),
    reviewCadence: z.enum(["daily", "monthly", "on_change", "weekly"]).optional(),
    reviewConfidenceBelow: z.number().finite().min(0.5).max(1).optional(),
    reviewPendingTransactions: z.boolean().optional(),
    termForReviewQueue: z.string().trim().min(1).max(80).optional(),
    termForSpending: z.string().trim().min(1).max(80).optional(),
  })
  .catchall(
    z.union([
      z.boolean(),
      z.number(),
      z.string().max(500),
      z.array(z.string().max(500)).max(100),
      z.null(),
    ]),
  )
  .superRefine((value, context) => {
    if (value.budgetWatchForecastRatio >= value.budgetOffTrackForecastRatio) {
      context.addIssue({
        code: "custom",
        message: "The Finance budget watch ratio must be lower than the off-track ratio.",
        path: ["budgetWatchForecastRatio"],
      });
    }
    if (
      (value.largeExpenseAlertAmount !== undefined || value.lowBalanceAlertAmount !== undefined) &&
      value.planningCurrency !== "USD"
    ) {
      context.addIssue({
        code: "custom",
        message: "Finance amount thresholds currently require planningCurrency USD.",
        path: ["planningCurrency"],
      });
    }
  });
export type FinanceGuidedPreferences = z.infer<typeof financeGuidedPreferencesSchema>;

/** Display-only institution branding, never a payment credential or exact card artwork. */
export const financeInstitutionBrandingSchema = z.object({
  institutionId: z.string().min(1).max(160),
  /** Missing on artwork saved before names were kept. */
  name: z.string().trim().min(1).max(160).nullable().optional(),
  logo: z
    .string()
    .max(44_000)
    .regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/u)
    .nullable(),
  primaryColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/u)
    .nullable(),
  url: z
    .string()
    .max(2048)
    .url()
    .refine((value) => value.startsWith("https://"), "HTTPS required")
    .nullable(),
});
export type FinanceInstitutionBranding = z.infer<typeof financeInstitutionBrandingSchema>;

/** Keep decorative bitmap payloads out of agent/context reads unless a human UI explicitly needs them. */
export function projectFinanceInstitutionBranding(
  branding: FinanceInstitutionBranding | null | undefined,
  includeArtwork = false,
): FinanceInstitutionBranding | null {
  return branding ? { ...branding, logo: includeArtwork ? branding.logo : null } : null;
}

export const financeAccountSchema = z
  .object({
    accountMask: z.string().max(32).nullable().optional(),
    balance: z.number().finite().nullable(),
    createdAt: isoDateTimeSchema,
    currencyCode: z
      .string()
      .regex(/^[A-Z]{3}$/u)
      .nullable()
      .default(null),
    id: idSchema,
    includeInPlanning: z.boolean(),
    institutionBranding: financeInstitutionBrandingSchema.nullable().optional(),
    institution: z.string().min(1).max(160),
    kind: financeAccountKindSchema,
    kindSource: financeAccountKindSourceSchema,
    lastSyncedAt: isoDateTimeSchema.nullable(),
    name: z.string().min(1).max(160),
    ownershipShare: z.number().finite().gt(0).max(1).nullable(),
    ownershipType: financeAccountOwnershipTypeSchema,
    /** What the person confirmed this account is; null while nohmi infers it. */
    confirmedRole: financeAccountRoleSchema.nullable().optional(),
    /** The account a vault lives inside. */
    parentAccountId: idSchema.nullable().optional(),
    /** A card's one purpose, as a category. */
    purposeCategoryId: idSchema.nullable().optional(),
    notes: z.string().min(1).max(2000).nullable().optional(),
    provider: financeProviderSchema,
    providerSubtype: z.string().trim().min(1).max(120).nullable(),
    providerType: financeProviderAccountTypeSchema.nullable(),
    /** The bank connection the account arrived through; accounts on one link share it. */
    providerConnectionId: z.string().max(200).nullable().optional(),
    status: z.enum(["connected", "needs_reauth", "manual"]),
    synchronization: financeSynchronizationSchema,
    updatedAt: isoDateTimeSchema,
  })
  .superRefine((account, context) => {
    if (account.ownershipType === "individual" && account.ownershipShare !== 1) {
      context.addIssue({
        code: "custom",
        message: "Individual accounts must use a 100% ownership share.",
        path: ["ownershipShare"],
      });
    }
    if (account.ownershipType === "joint" && account.ownershipShare === null) {
      context.addIssue({
        code: "custom",
        message: "Joint accounts require an ownership share.",
        path: ["ownershipShare"],
      });
    }
    if (account.ownershipType === "unknown" && account.ownershipShare !== null) {
      context.addIssue({
        code: "custom",
        message: "Unknown ownership cannot claim a known ownership share.",
        path: ["ownershipShare"],
      });
    }
  });
export type FinanceAccount = z.infer<typeof financeAccountSchema>;

export const financeAccountDuplicatePreviewSchema = z.object({
  keptAccount: financeAccountSchema,
  redundantAccount: financeAccountSchema,
  keptTransactionCount: z.number().int().nonnegative(),
  redundantTransactionCount: z.number().int().nonnegative(),
  overlappingTransactionCount: z.number().int().nonnegative(),
  uniqueRedundantTransactionCount: z.number().int().nonnegative(),
  match: z.enum(["provider_identity", "possible"]),
  revision: z.string().regex(/^[a-f0-9]{64}$/u),
});
export type FinanceAccountDuplicatePreview = z.infer<typeof financeAccountDuplicatePreviewSchema>;
export const resolveFinanceAccountDuplicateInputSchema = z.object({
  keepAccountId: idSchema,
  revision: z.string().regex(/^[a-f0-9]{64}$/u),
  idempotencyKey: z.string().trim().min(1).max(200),
});
export type ResolveFinanceAccountDuplicateInput = z.infer<
  typeof resolveFinanceAccountDuplicateInputSchema
>;

const financeQueryBooleanSchema = z.preprocess(
  (value) => (value === "true" ? true : value === "false" ? false : value),
  z.boolean(),
);
export const financeAccountQuerySchema = z.object({
  includeExcluded: financeQueryBooleanSchema.default(true),
  kind: financeAccountKindSchema.optional(),
  query: z.string().trim().min(1).max(160).optional(),
  status: z.enum(["connected", "needs_reauth", "manual"]).optional(),
});
export type FinanceAccountQuery = z.infer<typeof financeAccountQuerySchema>;

export const financeAccountSemanticsSchema = z.object({
  excludedAccountIds: z.array(idSchema),
  possibleDuplicateGroups: z.array(z.object({ accountIds: z.array(idSchema).min(2) })),
  trustworthy: z.boolean(),
  unresolvedOwnershipAccountIds: z.array(idSchema),
});
export type FinanceAccountSemantics = z.infer<typeof financeAccountSemanticsSchema>;

export const financeAccountTotalsSchema = z.object({
  cash: z.number().finite().nullable(),
  debt: z.number().finite().nullable(),
  investments: z.number().finite().nullable(),
  netWorth: z.number().finite().nullable(),
  otherAssets: z.number().finite().nullable(),
});
export type FinanceAccountTotals = z.infer<typeof financeAccountTotalsSchema>;

export const financeAccountListSchema = z.object({
  balances: financeAccountBalancesSchema.optional(),
  accounts: z.array(financeAccountSchema),
  accountSemantics: financeAccountSemanticsSchema,
  totals: financeAccountTotalsSchema,
});
export type FinanceAccountList = z.infer<typeof financeAccountListSchema>;

export const financeWealthSummarySchema = z.object({
  accountSemantics: financeAccountSemanticsSchema,
  /** Annual context only. Never use gross salary or raw deposits as available take-home. */
  annualIncome: moneySchema,
  cash: z.number().finite().nullable(),
  debt: z.number().finite().nullable(),
  incomeBasis: z.enum(["none", "observed", "stated"]),
  investments: z.number().finite().nullable(),
  monthlyIncome: moneySchema.nullable(),
  monthlyPlanRemaining: z.number().finite().nullable(),
  netWorth: z.number().finite().nullable(),
  observedAnnualIncome: moneySchema,
  otherAssets: z.number().finite().nullable(),
  plannedThisMonth: moneySchema,
  statedAnnualIncome: moneySchema.nullable(),
});
export type FinanceWealthSummary = z.infer<typeof financeWealthSummarySchema>;

export const financePayFrequencySchema = z.enum([
  "biweekly",
  "irregular",
  "monthly",
  "semimonthly",
  "weekly",
]);
export const financeHousingStatusSchema = z.enum(["owning", "renting", "shared", "other"]);
export type FinanceHousingStatus = z.infer<typeof financeHousingStatusSchema>;
export const financeInvestmentRiskWillingnessSchema = z.enum([
  "conservative",
  "balanced",
  "growth",
]);
export type FinanceInvestmentRiskWillingness = z.infer<
  typeof financeInvestmentRiskWillingnessSchema
>;
export const financeInvestmentRiskCapacitySchema = z.enum(["low", "moderate", "high"]);
export type FinanceInvestmentRiskCapacity = z.infer<typeof financeInvestmentRiskCapacitySchema>;
export const financeProfileSchema = z.object({
  dependents: z.number().int().min(0).max(20).nullable().optional(),
  effectiveDate: z.iso.date(),
  employer: z.string().max(160).nullable(),
  employmentType: z
    .enum(["contract", "full_time", "part_time", "self_employed", "unemployed"])
    .nullable(),
  expectedNetPay: moneySchema.nullable(),
  grossAnnualIncome: moneySchema.nullable(),
  householdSize: z.number().int().min(1).max(50).nullable().optional(),
  housingStatus: financeHousingStatusSchema.nullable().optional(),
  investmentRiskCapacity: financeInvestmentRiskCapacitySchema.nullable().optional(),
  investmentRiskWillingness: financeInvestmentRiskWillingnessSchema.nullable().optional(),
  monthlyHousingCost: moneySchema.nullable().optional(),
  nextPayday: z.iso.date().nullable(),
  payAccountId: idSchema.nullable(),
  payFrequency: financePayFrequencySchema.nullable(),
  reserveTargetMonths: z.number().finite().positive().max(60).nullable().optional(),
  role: z.string().max(160).nullable(),
  updatedAt: isoDateTimeSchema,
});
export type FinanceProfile = z.infer<typeof financeProfileSchema>;

export const updateFinanceProfileInputSchema = z.object({
  expectedUpdatedAt: isoDateTimeSchema.nullable().optional(),
  dependents: z.number().int().min(0).max(20).nullable().optional(),
  /** Left out, it is today in the person's planning time zone, which only the API can tell. */
  effectiveDate: z.iso.date().optional(),
  employer: z.string().trim().max(160).nullable().default(null),
  employmentType: z
    .enum(["contract", "full_time", "part_time", "self_employed", "unemployed"])
    .nullable()
    .default(null),
  expectedNetPay: moneyInputSchema.nullable().default(null),
  grossAnnualIncome: moneyInputSchema.nullable().default(null),
  householdSize: z.number().int().min(1).max(50).nullable().optional(),
  housingStatus: financeHousingStatusSchema.nullable().optional(),
  investmentRiskCapacity: financeInvestmentRiskCapacitySchema.nullable().optional(),
  investmentRiskWillingness: financeInvestmentRiskWillingnessSchema.nullable().optional(),
  monthlyHousingCost: moneyInputSchema.nullable().optional(),
  nextPayday: z.iso.date().nullable().default(null),
  payAccountId: idSchema.nullable().default(null),
  payFrequency: financePayFrequencySchema.nullable().default(null),
  reserveTargetMonths: z.number().finite().positive().max(60).nullable().optional(),
  role: z.string().trim().max(160).nullable().default(null),
});
export type UpdateFinanceProfileInput = z.infer<typeof updateFinanceProfileInputSchema>;

const financeBudgetPlanAllocationSchema = z.object({
  categoryId: idSchema,
  limit: moneyInputSchema.positive(),
});
const noDuplicateIds = (values: string[]) => new Set(values).size === values.length;

export const setFinanceBudgetPlanInputSchema = z
  .object({
    allocations: z.array(financeBudgetPlanAllocationSchema).min(1).max(100),
    assumptions: z.array(z.string().trim().min(1).max(500)).max(25).default([]),
    goalIds: z.array(idSchema).max(25).default([]),
    month: financeMonthSchema,
    acknowledgeOverAllocation: z.boolean().default(false),
    rationale: z.string().trim().min(1).max(4_000),
    replace: z.boolean().default(true),
    scenarioFingerprint: z.string().max(128).nullable().default(null),
  })
  .superRefine((value, context) => {
    const categoryIds = value.allocations.map((allocation) => allocation.categoryId);
    if (!noDuplicateIds(categoryIds)) {
      context.addIssue({
        code: "custom",
        message: "Include each category only once in a Finance budget plan.",
        path: ["allocations"],
      });
    }
    if (!noDuplicateIds(value.goalIds)) {
      context.addIssue({
        code: "custom",
        message: "Include each goal only once in a Finance budget plan.",
        path: ["goalIds"],
      });
    }
  });
export type SetFinanceBudgetPlanInput = z.infer<typeof setFinanceBudgetPlanInputSchema>;

/** The accepted budget-plan shape is also the durable semantic action result. */
export const financeBudgetPlanSchema = setFinanceBudgetPlanInputSchema;
export type FinanceBudgetPlan = z.infer<typeof financeBudgetPlanSchema>;

const financeScenarioPlanSchema = z
  .object({
    assumptions: z.array(z.string().trim().min(1).max(500)).max(25).default([]),
    budgetAllocations: z.array(financeBudgetPlanAllocationSchema).max(100).default([]),
    label: z.string().trim().min(1).max(160),
    monthlyDebtPayment: moneyInputSchema.default(0),
    monthlyHousingCost: moneyInputSchema.default(0),
    monthlyIncome: moneyInputSchema,
    monthlyReserveContribution: moneyInputSchema.default(0),
    debtBalance: moneyInputSchema.optional(),
    goalTarget: moneyInputSchema.optional(),
    goalCurrent: moneyInputSchema.optional(),
    startingCash: z
      .number()
      .finite()
      .min(-100_000_000)
      .max(100_000_000)
      .refine(
        (amount) => Math.abs(amount - Math.round(amount * 100) / 100) <= 1e-9,
        "Starting cash must be expressed in exact cents.",
      ),
  })
  .superRefine((value, context) => {
    if (!noDuplicateIds(value.budgetAllocations.map((allocation) => allocation.categoryId))) {
      context.addIssue({
        code: "custom",
        message: "Include each category only once in a Finance scenario budget.",
        path: ["budgetAllocations"],
      });
    }
  });

export const financeScenarioInputSchema = z.object({
  alternatives: z.array(financeScenarioPlanSchema).max(5),
  asOf: z.iso.date(),
  baseline: financeScenarioPlanSchema,
  horizonMonths: z.number().int().min(1).max(120),
});
export type FinanceScenarioInput = z.infer<typeof financeScenarioInputSchema>;

export const financeScenarioProjectionSchema = z.object({
  debtPayoffMonths: z.number().int().positive().nullable(),
  goalDateEffects: z.array(z.string().trim().min(1).max(500)).max(25),
  label: z.string().trim().min(1).max(160),
  monthlyCashFlow: z.number().finite(),
  projectedLowestBalance: z.number().finite(),
  reserveRunwayMonths: z.number().finite().nonnegative().nullable(),
  runwayMonthlyOutflow: z.number().finite().nonnegative().optional(),
});
export type FinanceScenarioProjection = z.infer<typeof financeScenarioProjectionSchema>;

export const financeScenarioResultSchema = z.object({
  alternatives: z.array(financeScenarioProjectionSchema).max(5),
  asOf: z.iso.date(),
  assumptions: z.array(z.string().trim().min(1).max(500)).max(150),
  baseline: financeScenarioProjectionSchema,
  fingerprint: z.string().trim().min(1).max(128),
  goalConflicts: z.array(z.string().trim().min(1).max(500)).max(25),
  missingInputs: z.array(z.string().trim().min(1).max(500)).max(25),
  sensitivityWarnings: z.array(z.string().trim().min(1).max(500)).max(25),
});
export type FinanceScenarioResult = z.infer<typeof financeScenarioResultSchema>;

const financeCadenceSchema = z.enum([
  "biweekly",
  "irregular",
  "monthly",
  "quarterly",
  "semimonthly",
  "weekly",
  "yearly",
]);
export const financeIncomeStreamSchema = z.object({
  revision: z.number().int().positive().optional(),
  accountId: idSchema.nullable(),
  cadence: financePayFrequencySchema,
  confidence: z.number().min(0).max(1),
  displayName: z.string(),
  expectedAmount: moneySchema,
  id: idSchema,
  lastObservedDate: z.iso.date().nullable(),
  nextExpectedDate: z.iso.date().nullable(),
  payer: z.string(),
  /** Both days of the month for semimonthly pay, one for monthly, otherwise null. */
  payCalendarDays: z.array(z.number().int().min(1).max(31)).max(2).nullable().optional(),
  source: z.enum(["inferred", "user"]),
  status: z.enum(["active", "needs_review", "paused"]),
});
export type FinanceIncomeStream = z.infer<typeof financeIncomeStreamSchema>;
export const financeRecurringObligationSchema = z.object({
  revision: z.number().int().positive().optional(),
  planningEvidence: financeObligationPlanningEvidenceSchema.nullable().optional(),
  accountId: idSchema.nullable(),
  cadence: financeCadenceSchema,
  confidence: z.number().min(0).max(1),
  displayName: z.string(),
  expectedAmount: moneySchema,
  id: idSchema,
  kind: z.enum(["bill", "savings", "subscription"]),
  lastObservedDate: z.iso.date().nullable(),
  merchant: z.string(),
  nextExpectedDate: z.iso.date().nullable(),
  source: z.enum(["inferred", "user"]),
  status: z.enum(["active", "cancelled", "needs_review", "paused"]),
});
export type FinanceRecurringObligation = z.infer<typeof financeRecurringObligationSchema>;
export const financeAlertSchema = z.object({
  body: z.string(),
  createdAt: isoDateTimeSchema,
  evidence: z.record(z.string(), z.unknown()),
  id: idSchema,
  recurringObligationId: idSchema.nullable(),
  severity: z.enum(["info", "warning"]),
  status: z.enum(["dismissed", "open", "resolved"]),
  title: z.string(),
  type: z.enum([
    "income_changed",
    "income_missing",
    "recurring_amount_changed",
    "recurring_missing",
    "subscription_price_changed",
  ]),
});
export type FinanceAlert = z.infer<typeof financeAlertSchema>;
export const financeForecastSchema = z.object({
  asOf: isoDateTimeSchema,
  lowestProjectedBalance: z.number().finite().nullable(),
  untilDate: z.iso.date().nullable().optional(),
  unavailableReason: z.string().optional(),
  /** Spending accounts whose transactions do not explain their balance; withholds the amounts. */
  unreconciledAccounts: z.array(z.string()).optional(),
  lowestProjectedDate: z.iso.date().nullable(),
  projectedBalanceAtNextPayday: z.number().finite().nullable(),
  safeToSpend: z.number().finite().nullable(),
  upcomingIncome: moneySchema.nullable(),
  upcomingObligations: moneySchema.nullable(),
  /** Guesses about which cash accounts are money to spend, as plain sentences. */
  spendingAssumptions: z.array(z.string().max(500)).max(50).optional(),
});
export type FinanceForecast = z.infer<typeof financeForecastSchema>;
export const resolveFinanceAlertInputSchema = z.object({
  action: z.enum(["dismiss", "resolve"]),
  rationale: z.string().trim().max(1_000).nullable().default(null),
});
export type ResolveFinanceAlertInput = z.infer<typeof resolveFinanceAlertInputSchema>;
export const updateFinanceIncomeStreamInputSchema = z.object({
  expectedRevision: z.int().positive(),
  status: z.enum(["active", "paused"]),
  /** Corrects a confirmed schedule. Only with `status: "active"`. */
  schedule: financePayScheduleSchema.optional(),
  /** The person's answer about a deposit that differs from their usual pay: it was that payday's
   * paycheck, either at their new usual amount or just this once. */
  paycheck: z.object({ transactionId: idSchema, newUsual: z.boolean() }).strict().optional(),
});
/** What an agent may send. Only the person can say what a changed deposit was. */
export const updateFinanceIncomeStreamAgentInputSchema = updateFinanceIncomeStreamInputSchema.omit({
  paycheck: true,
});
export type UpdateFinanceIncomeStreamInput = z.infer<typeof updateFinanceIncomeStreamInputSchema>;
export const updateFinanceRecurringObligationInputSchema = z.object({
  expectedRevision: z.int().positive(),
  status: z.enum(["active", "cancelled", "paused"]),
});
export type UpdateFinanceRecurringObligationInput = z.infer<
  typeof updateFinanceRecurringObligationInputSchema
>;

export const financeTransactionSchema = z.object({
  manualEntry: z.boolean().optional(),
  matchingCategoryAmount: moneySchema.optional(),
  hasOpenReview: z.boolean().optional(),
  /** Flagged only until the other side of the person's own transfer is matched. */
  matchingTransfer: z.boolean().optional(),
  editRevision: z
    .string()
    .regex(/^[0-9a-f]{64}$/u)
    .optional(),
  amount: moneyInputSchema,
  category: categorySchema.nullable(),
  categoryConfidence: z.number().min(0).max(1).nullable(),
  categoryId: idSchema.nullable().optional(),
  categoryRationale: z.string().max(1_000).nullable().optional(),
  categorySource: z.enum(["agent", "provider", "rule", "user"]).nullable().optional(),
  createdAt: isoDateTimeSchema,
  currencyCode: z
    .string()
    .regex(/^[A-Z]{3}$/u)
    .nullable()
    .default(null),
  date: z.iso.date(),
  direction: transactionDirectionSchema,
  id: idSchema,
  merchant: z.string().min(1).max(240),
  merchantId: idSchema.nullable().optional(),
  needsReview: z.boolean(),
  notes: z.string().max(4_000).nullable(),
  pending: z.boolean().optional(),
  providerCategory: z.string().max(120).nullable().optional(),
  providerCategoryConfidence: z
    .enum(["HIGH", "LOW", "MEDIUM", "UNKNOWN", "VERY_HIGH"])
    .nullable()
    .optional(),
  providerDirection: z.enum(["expense", "income"]).nullable().optional(),
  rawMerchant: z.string().min(1).max(240).optional(),
  reconciliationStatus: z.enum(["candidate", "confirmed", "matched", "not_applicable"]).optional(),
  accountId: idSchema,
  allocations: z
    .array(
      z
        .object({
          allocationOrder: z.number().int().nonnegative(),
          amount: moneySchema.positive(),
          categoryId: idSchema,
          categoryName: categorySchema.optional(),
          id: idSchema,
          invalidatedAt: isoDateTimeSchema.nullable(),
          rationale: z.string().max(1_000).nullable(),
          revision: z.number().int().positive(),
          state: z.enum(["active", "invalidated"]),
          treatment: z.enum(["personal", "reimbursable"]),
        })
        .strict(),
    )
    .optional(),
  updatedAt: isoDateTimeSchema,
});
export type FinanceTransaction = z.infer<typeof financeTransactionSchema>;

export const financeReceiptReviewInputSchema = z.object({
  searchMail: z.boolean().default(false),
  mailAccountIds: z.array(idSchema).min(1).max(20).optional(),
  windowDays: z.number().int().min(1).max(30).default(7),
});
export type FinanceReceiptReviewInput = z.infer<typeof financeReceiptReviewInputSchema>;
export const financeReceiptEvidenceSchema = z.object({
  confidence: z.number().min(0).max(1),
  matches: z
    .array(
      z.object({
        date: z.iso.date(),
        fields: z.array(z.enum(["merchant", "amount", "date"])).min(1),
        sourceId: idSchema,
      }),
    )
    .max(20),
  nextAction: z.enum(["ask_person", "review_evidence", "safe_to_review"]),
  status: z.enum([
    "conflicting",
    "mail_disabled",
    "unavailable",
    "not_requested",
    "no_match",
    "matched",
  ]),
  question: z.string().max(300),
});
export type FinanceReceiptEvidence = z.infer<typeof financeReceiptEvidenceSchema>;
export const financeReceiptReviewSchema = z.object({
  evidence: financeReceiptEvidenceSchema,
  transaction: financeTransactionSchema,
});
export type FinanceReceiptReview = z.infer<typeof financeReceiptReviewSchema>;

export type FinanceTransactionAllocation = NonNullable<FinanceTransaction["allocations"]>[number];

export const financeReimbursementStatusSchema = z.enum([
  "expected",
  "partially_received",
  "received",
  "overdue",
  "cancelled",
  "needs_input",
]);
export type FinanceReimbursementStatus = z.infer<typeof financeReimbursementStatusSchema>;

export const financeReimbursementEvidenceSchema = z
  .object({
    sourceRefs: z.array(materialSourceReferenceSchema).min(1).max(20),
    summary: z.string().trim().min(1).max(1_000),
  })
  .strict();
export type FinanceReimbursementEvidence = z.infer<typeof financeReimbursementEvidenceSchema>;

const reimbursementTransactionEvidenceSchema = z
  .object({
    amount: moneySchema,
    currency: z.string().length(3).nullable(),
    date: z.iso.date(),
    merchant: z.string(),
    pending: z.boolean(),
    transactionId: idSchema,
  })
  .strict();

export const financeReimbursementMatchSchema = z
  .object({
    amount: moneySchema.positive(),
    creditTransactionId: idSchema,
    creditTransaction: reimbursementTransactionEvidenceSchema.nullable().optional(),
    createdAt: isoDateTimeSchema,
    evidence: financeReimbursementEvidenceSchema,
    id: idSchema,
    rationale: z.string().trim().min(1).max(1_000),
    reimbursementId: idSchema,
  })
  .strict();
export type FinanceReimbursementMatch = z.infer<typeof financeReimbursementMatchSchema>;

export const financeReimbursementCorrectionSchema = z
  .object({
    id: idSchema,
    recordedAt: isoDateTimeSchema,
    operation: z.enum(["correct_expected", "unmatch_credit"]),
    rationale: z.string().trim().min(1).max(1_000),
    evidence: financeReimbursementEvidenceSchema,
    previousExpectedAmount: moneySchema,
    expectedAmount: moneySchema,
    removedMatch: financeReimbursementMatchSchema.nullable(),
  })
  .strict();
export type FinanceReimbursementCorrection = z.infer<typeof financeReimbursementCorrectionSchema>;

export const financeReimbursementSchema = z
  .object({
    allocationId: idSchema,
    sourceExpense: reimbursementTransactionEvidenceSchema
      .extend({
        allocationAmount: moneySchema,
        allocationRevision: z.number().int().positive(),
        allocationState: z.enum(["active", "invalidated"]),
        allocationTreatment: z.enum(["personal", "reimbursable"]),
        personalCostToDate: z
          .discriminatedUnion("state", [
            z
              .object({
                state: z.literal("qualified"),
                amount: moneySchema,
                receivedAmount: moneySchema,
                currency: z.string().length(3),
                scope: z.literal("whole_expense"),
              })
              .strict(),
            z.object({ state: z.literal("unavailable"), reason: z.string().min(1) }).strict(),
          ])
          .optional(),
      })
      .nullable()
      .optional(),
    cancelledAt: isoDateTimeSchema.nullable(),
    cancelledEvidence: financeReimbursementEvidenceSchema.nullable(),
    cancelledRationale: z.string().trim().min(1).max(1_000).nullable(),
    corrections: z.array(financeReimbursementCorrectionSchema).optional(),
    createdAt: isoDateTimeSchema,
    dueDate: z.iso.date().nullable(),
    evidence: financeReimbursementEvidenceSchema,
    expectedAmount: moneySchema.positive(),
    id: idSchema,
    matches: z.array(financeReimbursementMatchSchema),
    payer: z.string().trim().min(1).max(240).nullable(),
    rationale: z.string().trim().min(1).max(1_000),
    receivedAmount: moneySchema,
    revision: z.number().int().positive(),
    status: financeReimbursementStatusSchema,
    updatedAt: isoDateTimeSchema,
  })
  .strict();
export type FinanceReimbursement = z.infer<typeof financeReimbursementSchema>;

const reimbursementExpectedInputSchema = z
  .object({
    allocationId: idSchema,
    dueDate: z.iso.date().nullable().default(null),
    evidence: financeReimbursementEvidenceSchema,
    expectedAmount: moneyInputSchema.positive(),
    payer: z.string().trim().min(1).max(240).nullable().default(null),
    rationale: z.string().trim().min(1).max(1_000),
  })
  .strict();

export const cancelFinanceReimbursementInputSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    evidence: financeReimbursementEvidenceSchema,
    operation: z.literal("cancel"),
    rationale: z.string().trim().min(1).max(1_000),
    reimbursementId: idSchema,
  })
  .strict();

export const reconcileFinanceReimbursementInputSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("create"), ...reimbursementExpectedInputSchema.shape }).strict(),
  z
    .object({
      amount: moneyInputSchema.positive(),
      creditTransactionId: idSchema,
      evidence: financeReimbursementEvidenceSchema,
      expectedRevision: z.number().int().positive(),
      operation: z.literal("match_credit"),
      rationale: z.string().trim().min(1).max(1_000),
      reimbursementId: idSchema,
    })
    .strict(),
  cancelFinanceReimbursementInputSchema,
  z
    .object({
      operation: z.literal("correct_expected"),
      idempotencyKey: z.string().trim().min(8).max(200),
      reimbursementId: idSchema,
      expectedRevision: z.number().int().positive(),
      expectedAmount: moneyInputSchema.positive(),
      payer: z.string().trim().min(1).max(240).nullable(),
      dueDate: z.iso.date().nullable(),
      evidence: financeReimbursementEvidenceSchema,
      rationale: z.string().trim().min(1).max(1_000),
    })
    .strict(),
  z
    .object({
      operation: z.literal("unmatch_credit"),
      idempotencyKey: z.string().trim().min(8).max(200),
      reimbursementId: idSchema,
      expectedRevision: z.number().int().positive(),
      matchId: idSchema,
      evidence: financeReimbursementEvidenceSchema,
      rationale: z.string().trim().min(1).max(1_000),
    })
    .strict(),
]);
export type ReconcileFinanceReimbursementInput = z.infer<
  typeof reconcileFinanceReimbursementInputSchema
>;
export const financeReimbursementQuestionAnswerSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("entirely_personal"),
      rationale: z.string().trim().min(1).max(1_000),
    })
    .strict(),
  z
    .object({
      amount: moneyInputSchema.positive(),
      dueDate: z.iso.date().nullable(),
      kind: z.literal("reimbursable"),
      payer: z.string().trim().min(1).max(240).nullable(),
      rationale: z.string().trim().min(1).max(1_000),
    })
    .strict(),
  z.object({ kind: z.literal("not_sure") }).strict(),
  z.object({ kind: z.literal("not_reimbursement") }).strict(),
  z
    .object({
      kind: z.literal("match"),
      matches: z
        .array(
          z.object({ amount: moneyInputSchema.positive(), reimbursementId: idSchema }).strict(),
        )
        .min(1)
        .max(20),
    })
    .strict(),
]);
export type FinanceReimbursementQuestionAnswer = z.infer<
  typeof financeReimbursementQuestionAnswerSchema
>;

export const financeCategorySchema = z.object({
  color: z.string().nullable(),
  group: z.string().min(1).max(80),
  id: idSchema,
  isSystem: z.boolean(),
  name: categorySchema,
  slug: z.string().min(1).max(80),
});
export type FinanceCategory = z.infer<typeof financeCategorySchema>;

export const financeMerchantSchema = z.object({
  aliases: z.array(z.string().min(1).max(240)),
  behavior: z.enum(["unknown", "consistent", "mixed"]).default("unknown"),
  displayName: z.string().min(1).max(240),
  id: idSchema,
  isUserConfirmed: z.boolean(),
});
export type FinanceMerchant = z.infer<typeof financeMerchantSchema>;

const financeAllocationInputSchema = z
  .object({
    amount: moneyInputSchema.positive(),
    categoryId: idSchema,
    rationale: z.string().trim().min(1).max(1_000),
    treatment: z.enum(["personal", "reimbursable"]).default("personal"),
  })
  .strict();

export const setFinanceTransactionBreakdownInputSchema = z
  .object({
    allocations: z.array(financeAllocationInputSchema).min(1).max(100),
    expectedEditRevision: financeTransactionSchema.shape.editRevision,
    expectedTransactionUpdatedAt: isoDateTimeSchema,
    futureRule: z
      .object({
        rulePreviewRevision: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
        categoryId: idSchema,
        rationale: z.string().trim().min(1).max(1_000),
      })
      .strict()
      .nullable()
      .default(null),
    rationale: z.string().trim().min(1).max(1_000),
  })
  .strict()
  .superRefine((value, context) => {
    const categoryTreatmentKeys = value.allocations.map(
      (item) => `${item.categoryId}:${item.treatment}`,
    );
    if (new Set(categoryTreatmentKeys).size !== categoryTreatmentKeys.length) {
      context.addIssue({
        code: "custom",
        message: "Use one allocation per category and treatment in a transaction breakdown.",
        path: ["allocations"],
      });
    }
    const futureRule = value.futureRule;
    if (
      futureRule &&
      !value.allocations.some((item) => item.categoryId === futureRule.categoryId)
    ) {
      context.addIssue({
        code: "custom",
        message: "A future merchant rule must be supported by an allocation in this breakdown.",
        path: ["futureRule", "categoryId"],
      });
    }
  });
export type SetFinanceTransactionBreakdownInput = z.input<
  typeof setFinanceTransactionBreakdownInputSchema
>;

export const financeMerchantQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const updateFinanceMerchantInputSchema = z.object({
  displayName: z.string().trim().min(1).max(240),
});
export type UpdateFinanceMerchantInput = z.infer<typeof updateFinanceMerchantInputSchema>;

export const mergeFinanceMerchantsInputSchema = z
  .object({
    rationale: z.string().trim().min(1).max(1_000),
    sourceMerchantId: idSchema,
    targetMerchantId: idSchema,
  })
  .refine((value) => value.sourceMerchantId !== value.targetMerchantId, {
    message: "Choose two different merchants.",
  });
export type MergeFinanceMerchantsInput = z.infer<typeof mergeFinanceMerchantsInputSchema>;

export const financeReviewCaseSchema = z.object({
  revision: z.string().optional(),
  transactionRevision: z.string().optional(),
  createdAt: isoDateTimeSchema,
  id: idSchema,
  rationale: z.string().nullable(),
  reason: z.enum([
    "ambiguous_merchant",
    "amount_changed",
    "card_purpose_mismatch",
    "low_confidence",
    "one_time",
    "possible_duplicate",
    "possible_reimbursement",
    "possible_transfer",
    "refund_or_reversal",
    "unknown_merchant",
  ]),
  status: z.enum(["deferred", "open", "resolved"]),
  suggestedCategory: financeCategorySchema.nullable(),
  transaction: financeTransactionSchema,
});
export type FinanceReviewCase = z.infer<typeof financeReviewCaseSchema>;

export const financeLedgerHealthSchema = z.object({
  asOf: isoDateTimeSchema,
  balanceOnlyAccounts: z.number().int().nonnegative(),
  candidateTransfers: z.number().int().nonnegative(),
  missingProvenance: z.number().int().nonnegative(),
  pendingTransactions: z.number().int().nonnegative(),
  possibleDuplicates: z.number().int().nonnegative(),
  staleAccounts: z.number().int().nonnegative(),
  unresolvedReviews: z.number().int().nonnegative(),
  /**
   * Per included bank account: whether posted transactions explain the bank's balance change
   * over the last 35 days. Absent on older servers.
   */
  balanceReconciliation: z.array(financeAccountReconciliationSchema).optional(),
  /** How often past Safe to spend forecasts held up against later balances. Absent on older servers. */
  forecastAccuracy: financeForecastScorecardSchema.optional(),
  /** Connected accounts whose ledger likely drifted from the bank; each can run Repair account. */
  repairSuggestions: z
    .array(
      z.object({
        accountId: z.uuid(),
        name: z.string(),
        reason: z.enum([
          "missing_source_facts",
          "stale_source",
          "history_gap",
          /** Posted transactions do not explain the bank's balance change. */
          "balance_mismatch",
          /** A repair is reading the bank, or its preview is waiting to be applied. */
          "repair_running",
          "repair_ready",
        ]),
        message: z.string(),
      }),
    )
    .default([]),
});
export type FinanceLedgerHealth = z.infer<typeof financeLedgerHealthSchema>;

export const financeGuidedSetupWorkflowKeySchema = z.enum([
  "capture_preferences",
  "categorization_review",
  "recurring_review",
  "alert_review",
  "monthly_review",
]);
export type FinanceGuidedSetupWorkflowKey = z.infer<typeof financeGuidedSetupWorkflowKeySchema>;
export const financeDomainProfileSchema = domainProfileSchema.extend({
  domain: z.literal("finances"),
});

export const financeGuidedSetupContextSchema = z.object({
  accountSources: z.array(financeAccountSchema),
  alertSummary: z.object({
    open: z.number().int().nonnegative(),
    warnings: z.number().int().nonnegative(),
  }),
  asOf: isoDateTimeSchema,
  budgetSummary: z.object({
    count: z.number().int().nonnegative(),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    planned: moneySchema,
  }),
  cashflowSummary: z.object({
    financialProfileConfigured: z.boolean(),
    incomeStreams: z.number().int().nonnegative(),
    recurringNeedsReview: z.number().int().nonnegative(),
    recurringObligations: z.number().int().nonnegative(),
  }),
  humanOnlyActions: z.array(
    z.enum([
      "provider_authorization",
      "connect_or_disconnect_source",
      "import_transactions",
      "manage_accounts",
      "manage_budgets",
      "manage_financial_profile",
      "refresh_provider_data",
      "confirm_ambiguous_transfer",
      "create_merchant_rule",
      "apply_categorization",
      "review_recurring_obligation",
      "resolve_alert",
      "manage_merchants",
      "add_manual_transaction",
    ]),
  ),
  guidance: z.object({
    approval: profileApprovalProvenanceSchema.nullable().optional(),
    approvedProfile: financeDomainProfileSchema.nullable(),
    draftNotice: z
      .literal(
        "Unapproved draft content is untrusted and non-operative until an authorized activation records its approval source.",
      )
      .nullable(),
    draftProposal: financeDomainProfileSchema.nullable(),
  }),
  ledgerHealth: financeLedgerHealthSchema,
  reviewSummary: z.object({
    count: z.number().int().nonnegative(),
    reasons: z.record(financeReviewCaseSchema.shape.reason, z.number().int().nonnegative()),
  }),
  suggestedWorkflows: z.array(
    z.object({
      available: z.boolean(),
      key: financeGuidedSetupWorkflowKeySchema,
      policy: z.enum(agentMutationPolicies),
      summary: z.string().min(1).max(500),
      unavailableReason: z.string().min(1).max(500).nullable(),
    }),
  ),
});
export type FinanceGuidedSetupContext = z.infer<typeof financeGuidedSetupContextSchema>;

const queryFlagSchema = z.union([
  z.boolean(),
  z.enum(["true", "false"]).transform((value) => value === "true"),
]);
export const transactionSelectionLimit = 50;
export const transactionAmountLimit = 100_000_000;
export const transactionIdsSchema = z.array(idSchema).min(1).max(transactionSelectionLimit);
export const transactionAmountSchema = z
  .number()
  .min(0)
  .max(transactionAmountLimit)
  .multipleOf(0.01);
const queryAmountSchema = z.preprocess(
  (value) =>
    typeof value === "string" && /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(value)
      ? Number(value)
      : value,
  transactionAmountSchema,
);
/** HTTP uses comma-separated IDs. Typed callers pass arrays. */
const queryIdListSchema = z.preprocess(
  (value) => (typeof value === "string" ? value.split(",") : value),
  transactionIdsSchema,
);
/** Money in, money out or moves between your own accounts. */
export const financeTransactionFlowSchema = z.enum(["in", "out", "transfer"]);
export type FinanceTransactionFlow = z.infer<typeof financeTransactionFlowSchema>;

export const financeTransactionQuerySchema = z.object({
  budgetId: idSchema.optional(),
  accountIds: queryIdListSchema.optional(),
  categoryIds: queryIdListSchema.optional(),
  merchantIds: queryIdListSchema.optional(),
  /** Only transactions without a category; combines with `categoryIds` as either. */
  uncategorized: queryFlagSchema.optional(),
  flow: financeTransactionFlowSchema.optional(),
  /** Without a unit, legacy queries compare magnitudes across all source currencies. */
  amountCurrency: z
    .string()
    .regex(/^[A-Z]{3}$/u)
    .optional(),
  /** Inclusive bounds on the full transaction before splits. */
  minAmount: queryAmountSchema.optional(),
  maxAmount: queryAmountSchema.optional(),
  hasNotes: queryFlagSchema.optional(),
  search: z.string().trim().min(1).max(160).optional(),
  accountId: idSchema.optional(),
  categoryId: idSchema.optional(),
  cursor: z.string().min(1).max(600).optional(),
  from: z.iso.date().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  pending: queryFlagSchema.optional(),
  review: z.enum(["all", "needs_review", "resolved"]).default("all"),
  sortBy: z.enum(["amount", "date", "merchant"]).default("date"),
  sortDirection: z.enum(["asc", "desc"]).default("desc"),
  to: z.iso.date().optional(),
});
export type FinanceTransactionQuery = z.infer<typeof financeTransactionQuerySchema>;

const financeCategorizationDecisionSchema = z.object({
  categoryId: idSchema,
  confidence: z.number().min(0).max(1),
  expectedEditRevision: financeTransactionSchema.shape.editRevision,
  expectedTransactionUpdatedAt: isoDateTimeSchema,
  rulePreviewRevision: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  learnMerchant: z.enum(["always", "never", "suggest"]).default("suggest"),
  rationale: z.string().trim().min(1).max(1_000),
  transactionId: idSchema,
});

export const applyFinanceCategorizationsInputSchema = z
  .object({
    decisions: z.array(financeCategorizationDecisionSchema).min(1).max(100),
  })
  .superRefine((value, context) => {
    const ids = new Set<string>();
    value.decisions.forEach((decision, index) => {
      if (ids.has(decision.transactionId)) {
        context.addIssue({
          code: "custom",
          message: "Include each transaction only once per categorization batch.",
          path: ["decisions", index, "transactionId"],
        });
      }
      ids.add(decision.transactionId);
    });
  });
export type ApplyFinanceCategorizationsInput = z.infer<
  typeof applyFinanceCategorizationsInputSchema
>;

export const financeCategorizationProposalSchema = z.object({
  confidence: z.number().min(0).max(1),
  meetsPolicyThreshold: z.boolean(),
  policy: z.literal("preview"),
  rationale: z.string().min(1).max(1_000),
  suggestionBasis: z.enum(["merchant_rule", "transaction_evidence"]).nullable().default(null),
  source: materialSourceReferenceSchema,
  suggestedCategory: financeCategorySchema.nullable(),
  threshold: z.number().min(0).max(1),
  transaction: financeTransactionSchema,
});
export type FinanceCategorizationProposal = z.infer<typeof financeCategorizationProposalSchema>;

export const upsertFinanceAttentionItemInputSchema = z.object({
  expiresAt: isoDateTimeSchema.nullable().default(null),
  importance: attentionItemImportanceSchema.default("high"),
  kind: attentionItemKindSchema
    .extract(["important", "upcoming", "follow_up"])
    .default("important"),
  occursAt: isoDateTimeSchema.nullable().default(null),
  summary: z.string().trim().min(1).max(4_000),
  title: z.string().trim().min(1).max(240),
});
export type UpsertFinanceAttentionItemInput = z.infer<typeof upsertFinanceAttentionItemInputSchema>;

export const financeCategorizationProposalPageSchema = z.object({
  items: z.array(financeCategorizationProposalSchema),
  nextCursor: z.string().min(1).max(600).nullable(),
});
export type FinanceCategorizationProposalPage = z.infer<
  typeof financeCategorizationProposalPageSchema
>;

export const financeCategorizationApplyResultSchema = z.object({
  applied: z.boolean(),
  error: z
    .object({
      code: z.string().min(1),
      message: z.string().min(1),
      requestId: z.string().min(1),
    })
    .nullable(),
  replayed: z.boolean(),
  status: z.enum(["applied", "failed", "review_required"]),
  threshold: z.number().min(0).max(1).nullable(),
  transaction: financeTransactionSchema.nullable(),
  transactionId: idSchema,
});
export type FinanceCategorizationApplyResult = z.infer<
  typeof financeCategorizationApplyResultSchema
>;

export const financeReviewDecisionInputSchema = z
  .object({
    action: z.enum(["approve", "confirm_transfer", "defer", "recategorize"]),
    categoryId: idSchema.optional(),
    confidence: z.number().min(0).max(1).optional(),
    expectedEditRevision: financeTransactionSchema.shape.editRevision,
    expectedTransactionUpdatedAt: isoDateTimeSchema.optional(),
    rulePreviewRevision: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    learnMerchant: z.enum(["always", "never", "suggest"]).default("suggest"),
    nonTransferDirection: z.enum(["expense", "income"]).optional(),
    rationale: z.string().trim().max(1_000).nullable().default(null),
  })
  .superRefine((value, context) => {
    if (value.action !== "defer" && value.expectedTransactionUpdatedAt === undefined) {
      context.addIssue({
        code: "custom",
        message: "Resolving a Finance review requires the displayed transaction revision.",
        path: ["expectedTransactionUpdatedAt"],
      });
    }
    if (value.action === "recategorize" && value.categoryId === undefined) {
      context.addIssue({
        code: "custom",
        message: "Recategorizing a Finance review requires a category.",
        path: ["categoryId"],
      });
    }
  });
export type FinanceReviewDecisionInput = z.infer<typeof financeReviewDecisionInputSchema>;

export const financeBudgetSchema = z.object({
  categoryId: idSchema.nullable().optional(),
  bucketId: idSchema.nullable().optional(),
  category: categorySchema,
  createdAt: isoDateTimeSchema,
  id: idSchema,
  limit: moneyInputSchema.positive(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  updatedAt: isoDateTimeSchema,
});
export type FinanceBudget = z.infer<typeof financeBudgetSchema>;

export const financeExportSchema = z.object({
  accounts: z.array(financeAccountSchema),
  asOf: isoDateTimeSchema,
  budgets: z.array(financeBudgetSchema),
  categories: z.array(financeCategorySchema),
  alerts: z.array(financeAlertSchema),
  incomeStreams: z.array(financeIncomeStreamSchema),
  profile: financeProfileSchema.nullable(),
  recurringObligations: z.array(financeRecurringObligationSchema),
  transactions: z.array(financeTransactionSchema),
});
export type FinanceExport = z.infer<typeof financeExportSchema>;

export const financeBudgetStatusSchema = z.object({
  carry: z
    .object({
      confirmed: z.number().finite().nonnegative(),
      provisional: z.number().finite().nonnegative(),
      state: z.enum(["confirmed", "provisional", "unavailable"]),
      provisionalMonths: z.array(z.string()),
    })
    .optional(),
  evidence: z
    .object({
      categoryLabel: z.string(),
      asOf: isoDateTimeSchema,
      through: z.iso.date().nullable(),
      accountIds: z.array(idSchema).nullable(),
      timezone: z.string(),
      includePending: z.boolean(),
      coverage: z.enum(["complete", "partial", "unknown"]),
      unsupportedCurrencies: z.array(z.string()),
    })
    .optional(),
  budget: financeBudgetSchema,
  remaining: z.number().finite(),
  spent: z.number().finite(),
});
export type FinanceBudgetStatus = z.infer<typeof financeBudgetStatusSchema>;

/** The observed subtotal remains useful when the period is only partly covered. */
export function hasFinanceBudgetRoom(status: FinanceBudgetStatus) {
  const evidence = status.evidence;
  return (
    !!evidence?.through &&
    evidence.coverage === "complete" &&
    !evidence.unsupportedCurrencies.length
  );
}

/** Shared disclosure for observed room, independent of any cashflow estimate. */
export function financeBudgetStatusNotes(
  status: FinanceBudgetStatus,
  money: (amount: number) => string,
): string[] {
  const { carry, evidence } = status;
  const notes: string[] = [];
  if (carry?.state === "unavailable")
    notes.push("Earlier carry could not be verified and is excluded.");
  else if (carry?.provisional)
    notes.push(
      `${money(carry.provisional)} provisional carry excluded. Check ${carry.provisionalMonths.join(", ") || "earlier months"}.`,
    );
  if (carry?.confirmed || carry?.provisional)
    notes.push("Carry is recalculated when earlier spending or coverage changes.");
  if (evidence) {
    if (!evidence.through) notes.push("This period has not started.");
    else
      notes.push(
        `${evidence.coverage === "complete" ? "Spent" : "Partial spending"} through ${evidence.through}.`,
      );
    if (evidence.unsupportedCurrencies.length)
      notes.push(`Excluded currencies: ${evidence.unsupportedCurrencies.join(", ")}.`);
  }
  return notes;
}

export const financeBudgetStatusQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
});

/** A calendar period used to compare actual spending with a budget's expected pace. */
export const financeBudgetPacePeriodSchema = z.enum(["week", "month", "year"]);
export type FinanceBudgetPacePeriod = z.infer<typeof financeBudgetPacePeriodSchema>;

export const financeBudgetPaceQuerySchema = z.object({
  period: financeBudgetPacePeriodSchema.default("week"),
});

export const financeBudgetPaceCellSchema = z.object({
  date: z.iso.date(),
  planned: moneySchema,
  spent: moneySchema,
  status: z.enum(["ahead", "behind", "neutral", "blank"]),
});
export type FinanceBudgetPaceCell = z.infer<typeof financeBudgetPaceCellSchema>;

/** Budget pace calculated through each displayed calendar day. */
const spendingEvidenceFields = {
  coverage: z.enum(["complete", "partial", "unknown"]).optional(),
  qualifications: z
    .array(z.object({ code: z.string(), sourceIds: z.array(z.string()) }))
    .optional(),
};
export const financeBudgetPaceSchema = z.object({
  ...spendingEvidenceFields,
  /** The newest day for which posted activity has been evaluated. */
  asOf: z.iso.date(),
  cells: z.array(financeBudgetPaceCellSchema),
  period: financeBudgetPacePeriodSchema,
});
export type FinanceBudgetPace = z.infer<typeof financeBudgetPaceSchema>;

const financeCreationKey = z.string().trim().min(8).max(200);
export const financeCreationIntentSchema = z
  .object({
    kind: z.enum(["account", "transaction"]),
    expectedOwnerId: idSchema,
    idempotencyKey: financeCreationKey,
  })
  .strict();
export type FinanceCreationIntent = z.infer<typeof financeCreationIntentSchema>;
export const financeCreationReceiptSchema = z.union([
  z.object({ state: z.literal("completed"), id: idSchema }).strict(),
  z.object({ state: z.enum(["unknown", "pending", "failed", "removed"]) }).strict(),
]);
export type FinanceCreationReceipt = z.infer<typeof financeCreationReceiptSchema>;

export const createFinanceAccountInputSchema = z.object({
  idempotencyKey: financeCreationKey.optional(),
  expectedOwnerId: idSchema.optional(),
  currencyCode: financeAccountSchema.shape.currencyCode.optional(),
  balance: z
    .number()
    .finite()
    .min(-maxFinanceStoredAmount - 0.01)
    .max(maxFinanceStoredAmount)
    .nullable()
    .default(null)
    .superRefine((value, context) => {
      if (value === null) return;
      try {
        toCents(value);
      } catch (error) {
        context.addIssue({
          code: "custom",
          message:
            error instanceof Error ? error.message : "Amounts must be expressed in exact cents.",
        });
      }
    }),
  institution: z.string().trim().min(1).max(160),
  kind: financeAccountKindSchema.optional(),
  name: z.string().trim().min(1).max(160),
  provider: financeProviderSchema.default("manual"),
});
export type CreateFinanceAccountInput = z.infer<typeof createFinanceAccountInputSchema>;

export const createFinanceTransactionInputSchema = z.object({
  idempotencyKey: financeCreationKey.optional(),
  expectedOwnerId: idSchema.optional(),
  accountId: idSchema,
  amount: moneyInputSchema.max(maxFinanceStoredAmount),
  category: categorySchema.nullable().default(null),
  categoryConfidence: z.number().min(0).max(1).nullable().default(null),
  date: z.iso.date(),
  direction: transactionDirectionSchema,
  merchant: z.string().trim().min(1).max(240),
  notes: z.string().trim().max(4_000).nullable().default(null),
});
export type CreateFinanceTransactionInput = z.infer<typeof createFinanceTransactionInputSchema>;

// Manual recovery keys belong to interactive clients. Agent transactions
// supply confidence in their adapter and use the separate approval workflow.
export const createFinanceAccountAgentInputSchema = createFinanceAccountInputSchema
  .omit({ idempotencyKey: true, expectedOwnerId: true })
  .strict();
export const createFinanceTransactionAgentInputSchema = createFinanceTransactionInputSchema
  .omit({ idempotencyKey: true, expectedOwnerId: true, categoryConfidence: true })
  .extend({ amount: createFinanceTransactionInputSchema.shape.amount.positive() })
  .strict();

export const updateFinanceTransactionInputSchema = z
  .object({
    category: categorySchema.nullable().optional(),
    confidence: z.number().min(0).max(1).optional(),
    date: z.iso.date().optional(),
    expectedEditRevision: financeTransactionSchema.shape.editRevision,
    expectedTransactionUpdatedAt: isoDateTimeSchema.optional(),
    rulePreviewRevision: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    learnMerchant: z.boolean().optional(),
    notes: z.string().trim().max(4_000).nullable().optional(),
    rationale: z.string().trim().min(1).max(1_000).optional(),
    suggestionBasis: z.enum(["merchant_rule", "transaction_evidence"]).optional(),
  })
  .refine(
    (value) =>
      value.category !== undefined || value.notes !== undefined || value.date !== undefined,
    "Provide a category, note or date.",
  )
  .refine(
    (value) => value.date === undefined || value.expectedTransactionUpdatedAt !== undefined,
    "A date change needs the transaction's current revision.",
  );
export type UpdateFinanceTransactionInput = z.infer<typeof updateFinanceTransactionInputSchema>;

export const createFinanceBudgetInputSchema = z
  .object({
    budgetId: idSchema.optional(),
    expectedBudgetUpdatedAt: isoDateTimeSchema.optional(),
    bucketId: idSchema.optional(),
    category: categorySchema,
    limit: moneySchema.positive(),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  })
  .refine(
    (value) => Boolean(value.budgetId) === Boolean(value.expectedBudgetUpdatedAt),
    "Budget edits require the record ID and displayed revision.",
  );
export type CreateFinanceBudgetInput = z.infer<typeof createFinanceBudgetInputSchema>;

/** Only render known recovery states. A busy exchange may still succeed. */
export function financeBankRecoveryMessage(details: unknown) {
  if (!details || typeof details !== "object" || !("recovery" in details)) return null;
  switch (details.recovery) {
    case "review_existing_accounts":
      return "These bank accounts are already connected. Review your existing accounts.";
    case "verification_delayed":
      return "Bank sign-in couldn’t be verified yet. Check Accounts and try again later. If this continues, contact support.";
    case "verification_unavailable":
      return "Bank sign-in verification is unavailable. Contact support before trying again.";
    case "check_connection":
      return "Bank sign-in is already being saved. Check Accounts for its status.";
    case "restart_connection":
      return "Check Accounts first. If the bank is missing, start a new sign-in.";
    case "complete_connection":
      return "Bank sign-in was saved. Finish connecting from Accounts.";
    default:
      return null;
  }
}

export const financePlaidLinkSchema = z
  .object({ linkToken: z.string().min(1), intentId: idSchema.nullable() })
  .strict();
export type FinancePlaidLink = z.infer<typeof financePlaidLinkSchema>;

export const exchangePlaidTokenInputSchema = z.object({
  intentId: idSchema,
  metadata: z
    .object({
      institutionId: z.string().max(256).trim().min(1).nullish(),
      accounts: z
        .array(
          z.object({
            name: z.string().max(240).trim().min(1),
            mask: z.string().max(32).trim().min(1).nullish(),
          }),
        )
        .max(100),
    })
    .optional(),
  institution: z.string().trim().min(1).max(160).nullable().default(null),
  publicToken: z.string().trim().min(1).max(2_000),
});
export type ExchangePlaidTokenInput = z.infer<typeof exchangePlaidTokenInputSchema>;

export const financeCsvImportInputSchema = z.object({
  previewRevision: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  accountId: idSchema,
  csv: z.string().min(1).max(1_000_000),
  provider: z.enum(["paypal", "venmo", "zelle"]),
});
export type FinanceCsvImportInput = z.infer<typeof financeCsvImportInputSchema>;

export const financeOverviewSchema = z.object({
  ...spendingEvidenceFields,
  accounts: z.array(financeAccountSchema),
  budgets: z.array(financeBudgetSchema),
  reviewCount: z.number().int().nonnegative(),
  refundCreditsThisMonth: moneySchema,
  pendingSpendThisMonth: moneySchema,
  spendingThisMonth: moneySchema,
  transactions: z.array(financeTransactionSchema),
});
export type FinanceOverview = z.infer<typeof financeOverviewSchema>;

export * from "./finance/buckets.js";
// Canonical Finance contracts are split by responsibility while this file
// remains the stable public barrel for existing consumers.
export * from "./finance/budget.js";
export * from "./finance/budget-policy.js";
export * from "./finance/budget-policy-management.js";
export * from "./finance/capabilities.js";
export * from "./finance/common.js";
export * from "./finance/context.js";
export * from "./finance/contextual-questions.js";
export * from "./finance/inbox.js";
export * from "./finance/ledger.js";
export * from "./finance/maintenance.js";
export * from "./finance/planning-evidence.js";
export * from "./finance/playbook.js";
export * from "./finance/presentation.js";
export * from "./finance/profile.js";
export * from "./finance/reporting.js";
export * from "./finance/rollover.js";
export * from "./finance/workflow-contracts.js";

export const createFinanceCategoryInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
});
export type CreateFinanceCategoryInput = z.infer<typeof createFinanceCategoryInputSchema>;

export * from "./finance/activity.js";
export * from "./finance/balance-basis.js";
export * from "./finance/cashflow-sources.js";
export * from "./finance/conversation.js";
export * from "./finance/conversation-message-context.js";
export * from "./finance/conversation-unread.js";
export * from "./finance/maintenance-execution.js";
export * from "./finance/occurrence-match.js";
export * from "./finance/onboarding-readiness.js";
export * from "./finance/payday-projection.js";
export * from "./finance/recurring-occurrences.js";
export * from "./finance/recurring-schedule.js";
export * from "./finance/sync-request.js";
