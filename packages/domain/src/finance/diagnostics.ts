import { z } from "zod";

/** The one next step that clears a finding; `tool` names the MCP tool that performs it. */
export const financeDiagnosticNextStepSchema = z.strictObject({
  label: z.string(),
  tool: z.string().nullable(),
  accountId: z.uuid().nullable(),
});
export type FinanceDiagnosticNextStep = z.infer<typeof financeDiagnosticNextStepSchema>;

export const financeUpkeepBlockerSchema = z.strictObject({
  code: z.string(),
  source: z.enum(["connection", "account", "review", "maintenance", "ledger"]),
  message: z.string(),
  count: z.number().int().nonnegative(),
  nextStep: financeDiagnosticNextStepSchema,
});
export const financeUpkeepExplanationSchema = z.strictObject({
  asOf: z.iso.datetime(),
  state: z.enum(["clear", "blocked", "waiting_on_you"]),
  summary: z.string(),
  latestRun: z
    .strictObject({
      id: z.uuid(),
      status: z.string(),
      code: z.string().nullable(),
      updatedAt: z.iso.datetime(),
    })
    .nullable(),
  blockers: z.array(financeUpkeepBlockerSchema),
  reviews: z.strictObject({
    open: z.number().int().nonnegative(),
    byReason: z.record(z.string(), z.number().int().nonnegative()),
    oldestDate: z.string().nullable(),
  }),
});
export type FinanceUpkeepExplanation = z.infer<typeof financeUpkeepExplanationSchema>;

export const financeLeftoverAccountSchema = z.strictObject({
  accountId: z.uuid(),
  name: z.string(),
  institution: z.string(),
  accountMask: z.string().nullable(),
  includeInPlanning: z.boolean(),
  balance: z.number().nullable(),
  keeper: z.strictObject({ accountId: z.uuid(), name: z.string() }).nullable(),
  match: z.enum(["provider_identity", "possible"]).nullable(),
  transactionCount: z.number().int().nonnegative(),
  overlappingTransactionCount: z.number().int().nonnegative(),
  uniqueTransactionCount: z.number().int().nonnegative(),
  /** The duplicate preview revision, ready for resolve_finance_account_duplicate. */
  revision: z.string().nullable(),
  nextStep: financeDiagnosticNextStepSchema,
});
export const financeLeftoverAccountsSchema = z.strictObject({
  asOf: z.iso.datetime(),
  accounts: z.array(financeLeftoverAccountSchema),
});
export type FinanceLeftoverAccounts = z.infer<typeof financeLeftoverAccountsSchema>;

export const financeMissingSourceFactsSchema = z.strictObject({
  asOf: z.iso.datetime(),
  total: z.number().int().nonnegative(),
  accounts: z.array(
    z.strictObject({
      accountId: z.uuid(),
      name: z.string(),
      missingDirection: z.number().int().nonnegative(),
      missingCurrency: z.number().int().nonnegative(),
      oldestDate: z.string().nullable(),
      newestDate: z.string().nullable(),
      repairable: z.boolean(),
      nextStep: financeDiagnosticNextStepSchema,
    }),
  ),
});
export type FinanceMissingSourceFacts = z.infer<typeof financeMissingSourceFactsSchema>;

export const financeStaleBalancesQuerySchema = z.strictObject({
  thresholdDays: z.coerce.number().int().min(1).max(90).default(3),
});
export const financeStaleBalancesSchema = z.strictObject({
  asOf: z.iso.datetime(),
  thresholdDays: z.number().int(),
  /** Planning totals these balances still feed, in the account currency's major unit. */
  affected: z.strictObject({ assets: z.number(), debt: z.number() }),
  accounts: z.array(
    z.strictObject({
      accountId: z.uuid(),
      name: z.string(),
      kind: z.string(),
      balance: z.number(),
      lastSyncedAt: z.iso.datetime().nullable(),
      ageDays: z.number().int().nullable(),
      reason: z.enum(["disconnected", "never_synced", "stale"]),
      nextStep: financeDiagnosticNextStepSchema,
    }),
  ),
});
export type FinanceStaleBalances = z.infer<typeof financeStaleBalancesSchema>;

export const financeConnectionHealthSchema = z.strictObject({
  asOf: z.iso.datetime(),
  connections: z.array(
    z.strictObject({
      connectionId: z.uuid(),
      institution: z.string(),
      accountIds: z.array(z.uuid()),
      syncState: z.string(),
      failureCode: z.string().nullable(),
      lastSuccessAt: z.iso.datetime().nullable(),
      nextAttemptAt: z.iso.datetime().nullable(),
      issue: z.enum([
        "healthy",
        "reconnect_required",
        "replay_failed",
        "stuck_claim",
        "retrying",
        "never_synced",
        "overdue",
        "blocked",
      ]),
      nextStep: financeDiagnosticNextStepSchema,
    }),
  ),
});
export type FinanceConnectionHealth = z.infer<typeof financeConnectionHealthSchema>;

export const activityVolumeQuerySchema = z.strictObject({
  days: z.coerce.number().int().min(1).max(30).default(7),
});
export const activityVolumeSchema = z.strictObject({
  since: z.iso.datetime(),
  until: z.iso.datetime(),
  total: z.number().int().nonnegative(),
  groups: z.array(
    z.strictObject({
      action: z.string(),
      entityType: z.string(),
      actorType: z.string(),
      count: z.number().int().nonnegative(),
      perDay: z.number(),
      share: z.number(),
    }),
  ),
  /** Actions above a quarter of all activity and more than 20 a day; usually routine noise. */
  noisy: z.array(z.string()),
});
export type ActivityVolume = z.infer<typeof activityVolumeSchema>;
