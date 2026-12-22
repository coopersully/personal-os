import { z } from "zod";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const directionSchema = z.enum(["income", "expense"]);

/** Ask nohmi to re-read one connected account's bank history; the read runs in the background. */
export const requestFinanceAccountRepairInputSchema = z.strictObject({
  /** How far back to read, in months. The bank may hold less than this. */
  months: z.number().int().min(1).max(24).default(12),
});
export type RequestFinanceAccountRepairInput = z.infer<
  typeof requestFinanceAccountRepairInputSchema
>;

/** Apply exactly the reviewed preview. Only additions and fill-ins are written. */
export const applyFinanceAccountRepairInputSchema = z.strictObject({
  revision: z.string().regex(/^[0-9a-f]{64}$/u),
  idempotencyKey: z.string().trim().min(1).max(200),
});
export type ApplyFinanceAccountRepairInput = z.infer<typeof applyFinanceAccountRepairInputSchema>;

export const financeAccountRepairMissingSchema = z.strictObject({
  providerTransactionId: z.string().min(1).max(256),
  /** The pending row this posted row replaces; apply leaves that transition to ordinary sync. */
  pendingTransactionId: z.string().min(1).max(256).nullable().default(null),
  date: dateSchema,
  /** Positive cents, with the provider's direction kept separately. */
  amountCents: z.number().int().nonnegative(),
  direction: directionSchema,
  currencyCode: z.string().length(3).nullable(),
  merchant: z.string().max(500),
  /** The provider's signed amount (positive is money out), kept to rebuild the ledger row. */
  sourceAmount: z.number().finite(),
  category: z
    .strictObject({
      primary: z.string().max(200),
      detailed: z.string().max(200).nullable(),
      confidenceLevel: z.enum(["HIGH", "LOW", "MEDIUM", "UNKNOWN", "VERY_HIGH"]).nullable(),
    })
    .nullable(),
});
export const financeAccountRepairFillInSchema = z.strictObject({
  transactionId: z.uuid(),
  transactionRevision: z.string().regex(/^[1-9][0-9]*$/u),
  date: dateSchema,
  currencyCode: z.string().length(3),
  providerDirection: directionSchema,
});
export const financeAccountRepairConflictSchema = z.strictObject({
  transactionId: z.uuid(),
  date: dateSchema,
  field: z.enum(["amount", "date", "currency", "direction"]),
  ledger: z.string().max(64),
  bank: z.string().max(64),
});
export const financeAccountRepairNotReturnedSchema = z.strictObject({
  transactionId: z.uuid(),
  date: dateSchema,
  amountCents: z.number().int().nonnegative(),
  merchant: z.string().max(500),
});
export const financeAccountRepairFindingsSchema = z.strictObject({
  missing: z.array(financeAccountRepairMissingSchema),
  fillIns: z.array(financeAccountRepairFillInSchema),
  conflicts: z.array(financeAccountRepairConflictSchema),
  notReturned: z.array(financeAccountRepairNotReturnedSchema),
  /** Bank transactions still pending; the next sync adds them once they post. */
  pendingSkipped: z.number().int().nonnegative(),
  /** True when a finding list hit its cap; apply, then run another repair for the rest. */
  truncated: z.boolean(),
  /** Older accounts that look like this one from before a reconnect; resolve them separately. */
  leftoverAccountIds: z.array(z.uuid()),
  windows: z.strictObject({
    complete: z.number().int().nonnegative(),
    incomplete: z.number().int().nonnegative(),
  }),
});
export type FinanceAccountRepairFindings = z.infer<typeof financeAccountRepairFindingsSchema>;

export const financeAccountRepairResultSchema = z.strictObject({
  added: z.number().int().nonnegative(),
  filledIn: z.number().int().nonnegative(),
  reviewItems: z.number().int().nonnegative(),
  /** Rows that changed after the preview; they were left alone. */
  skippedChanged: z.number().int().nonnegative(),
});
export type FinanceAccountRepairResult = z.infer<typeof financeAccountRepairResultSchema>;

export const financeAccountRepairStatusSchema = z.enum([
  "queued",
  "running",
  "preview_ready",
  "applied",
  "failed",
]);
export type FinanceAccountRepairStatus = z.infer<typeof financeAccountRepairStatusSchema>;

export const financeAccountRepairSchema = z.strictObject({
  id: z.uuid(),
  accountId: z.uuid(),
  status: financeAccountRepairStatusSchema,
  historyStart: dateSchema,
  historyEnd: dateSchema,
  progress: z.strictObject({
    readThrough: dateSchema.nullable(),
    windowsRead: z.number().int().nonnegative(),
  }),
  findings: financeAccountRepairFindingsSchema,
  /** Present once the preview is ready; apply must send it back. */
  revision: z.string().nullable(),
  /** A ready preview can be applied until this time; after it, run the repair again. */
  previewExpiresAt: z.iso.datetime().nullable(),
  result: financeAccountRepairResultSchema.nullable(),
  failure: z.strictObject({ code: z.string(), message: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  appliedAt: z.iso.datetime().nullable(),
});
export type FinanceAccountRepair = z.infer<typeof financeAccountRepairSchema>;

export const emptyFinanceAccountRepairFindings = (): FinanceAccountRepairFindings => ({
  missing: [],
  fillIns: [],
  conflicts: [],
  notReturned: [],
  pendingSkipped: 0,
  truncated: false,
  leftoverAccountIds: [],
  windows: { complete: 0, incomplete: 0 },
});

/** Sync failures that mean the account has no current Plaid Item a repair could read from. */
const repairUnavailableFailures: ReadonlySet<string> = new Set([
  "finance_account_disconnected",
  "finance_account_legacy_disconnected",
  "finance_provider_item_migration_required",
]);

/**
 * Whether the repair service can accept this account: a connected Plaid account linked to a
 * current Item. Others need reconnecting first, which their sync status already offers.
 */
export function financeAccountRepairAvailable(account: {
  provider: string;
  status: string;
  synchronization?: { failureCode?: string | null } | null;
}): boolean {
  return (
    account.provider === "plaid" &&
    account.status === "connected" &&
    !repairUnavailableFailures.has(account.synchronization?.failureCode ?? "")
  );
}

/** The bank still works, but it stopped sharing this one account. */
export const financeAccountDroppedCode = "plaid_account_missing_from_item";

/**
 * Whether only the person can say what happened to this account: it closed, or it needs to be
 * shared again. It blocks itself, never the rest of Finances.
 */
export function financeAccountDropped(account: {
  synchronization?: { failureCode?: string | null } | null;
}): boolean {
  return account.synchronization?.failureCode === financeAccountDroppedCode;
}

/**
 * Whether spending, income and Safe to spend depend on this account. They wait while one of these
 * is dropped; a dropped investment or other asset leaves them alone.
 */
export function financeAccountFeedsSpending(account: { kind: string }): boolean {
  return account.kind === "cash" || account.kind === "debt";
}

/** What part of the history a ready preview covers, when that is less than all of it. */
export function financeAccountRepairCoverageNotice(findings: FinanceAccountRepairFindings) {
  const notes: string[] = [];
  if (findings.windows.incomplete > 0)
    notes.push(
      `${findings.windows.incomplete} of ${findings.windows.complete + findings.windows.incomplete} date ranges could not be read in full, so nothing there is reported as missing from the bank.`,
    );
  if (findings.truncated)
    notes.push("There were more differences than one preview holds; repair again after applying.");
  return notes.join(" ");
}
