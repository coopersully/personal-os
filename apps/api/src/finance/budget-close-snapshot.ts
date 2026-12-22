import {
  type FinanceBudgetRolloverMonth,
  financeBudgetLineGroupSchema,
  financeBudgetRolloverMonthSchema,
  financeMonthSchema,
  financeRolloverSettingsSchema,
  financeSpendingContributionSchema,
  projectFinanceRolloverChain,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "../errors.js";
import type { FinanceTransaction } from "./context.js";

const nonnegativeCents = z.number().int().safe().nonnegative();
const line = z.object({
  allocationId: z.uuid(),
  key: z.string(),
  lineIdentity: z.string(),
  obligationId: z.uuid().nullable(),
  kind: z.enum(["buffer", "debt", "goal", "savings", "spending"]),
  group: financeBudgetLineGroupSchema.nullable(),
  setAside: z.boolean(),
  categoryId: z.uuid().nullable(),
  goalId: z.uuid().nullable(),
  goalPriority: z.enum(["low", "medium", "high"]).nullable(),
  budgetedCents: nonnegativeCents,
});

export const closeBasisSchema = z
  .object({
    month: financeMonthSchema,
    observedAt: z.iso.datetime(),
    timezone: z.string().min(1),
    currency: z.literal("USD"),
    accountIds: z.array(z.uuid()).nonempty(),
    accountEvidence: z
      .array(
        z.object({
          id: z.uuid(),
          revision: z.string().min(1),
          ownershipShareBps: z.number().int().min(0).max(10000),
        }),
      )
      .nonempty(),
    plan: z.object({
      id: z.uuid(),
      budgetVersionId: z.uuid(),
      version: z.number().int().positive(),
      resourcesCents: nonnegativeCents,
      approvedAt: z.iso.datetime(),
      approvedByActorType: z.string().min(1),
      approvedByActorId: z.string().min(1),
      lines: z.array(line),
    }),
    settings: financeRolloverSettingsSchema,
    activeGoalIds: z.array(z.uuid()),
    postings: z.array(
      z.object({
        contribution: financeSpendingContributionSchema.refine((row) => !row.pending),
        transactionRevision: z.string(),
        reimbursementRevision: z.string(),
      }),
    ),
    coverage: z
      .array(
        z.object({
          accountId: z.uuid(),
          id: z.uuid(),
          evidenceRef: z.string().min(1),
          from: z.iso.date(),
          through: z.iso.date(),
          recordedAt: z.iso.datetime(),
        }),
      )
      .nonempty(),
    billPayments: z.array(
      z.tuple([
        z.string(),
        z.array(z.object({ categoryId: z.uuid().nullable(), cents: nonnegativeCents })),
      ]),
    ),
  })
  .refine(
    (basis) =>
      basis.accountIds.every((id) => basis.accountEvidence.some((account) => account.id === id)) &&
      basis.accountIds.every((id) =>
        basis.coverage.some((interval) => interval.accountId === id),
      ) &&
      basis.accountEvidence.every((account) => basis.accountIds.includes(account.id)) &&
      basis.plan.lines.reduce((sum, row) => sum + row.budgetedCents, 0) ===
        basis.plan.resourcesCents &&
      basis.postings.every(
        ({ contribution }) =>
          basis.accountIds.includes(contribution.accountId) &&
          contribution.date.slice(0, 7) === basis.month,
      ) &&
      basis.coverage.every((row) => basis.accountIds.includes(row.accountId)),
  );
export type CloseBasis = z.infer<typeof closeBasisSchema>;

export const closeSnapshotSchema = z
  .object({
    userId: z.uuid(),
    actor: z.object({ type: z.enum(["user", "agent", "system"]), id: z.string().min(1) }),
    entitlementRevision: z.number().int().nonnegative(),
    operation: z.enum(["close", "reopen", "rebase"]),
    priorMonthRevision: z.number().int().positive().nullable(),
    basis: closeBasisSchema,
    result: financeBudgetRolloverMonthSchema.extend({
      revision: z.number().int().positive(),
      cutoff: z.iso.datetime(),
      verification: z.literal("confirmed"),
      state: z.literal("closed"),
      close: financeBudgetRolloverMonthSchema.shape.close.unwrap(),
      budget: financeBudgetRolloverMonthSchema.shape.budget.unwrap(),
    }),
  })
  .refine(
    ({ basis, result }) =>
      result.month === basis.month &&
      result.budget.id === basis.plan.budgetVersionId &&
      result.budget.version === basis.plan.version,
  );
export type CloseSnapshot = z.infer<typeof closeSnapshotSchema>;

/** Only the opening carry changes when a predecessor is explicitly reopened. */
export function replayClose(basis: CloseBasis, prior: FinanceBudgetRolloverMonth | undefined) {
  const spendingByCategory = new Map<string | null, number>();
  for (const { contribution } of basis.postings) {
    const { categoryId, netCents } = contribution;
    spendingByCategory.set(categoryId, (spendingByCategory.get(categoryId) ?? 0) + netCents);
  }
  const {
    months: [result],
  } = projectFinanceRolloverChain({
    openingClose: prior?.close ?? undefined,
    months: [
      {
        month: basis.month,
        budget: { id: basis.plan.budgetVersionId, version: basis.plan.version },
        lines: basis.plan.lines,
        spendingByCategory,
        billPayments: new Map(basis.billPayments),
      },
    ],
    settings: basis.settings,
    activeGoalIds: basis.activeGoalIds,
  });
  if (!result?.close) throw new AppError("conflict", "The approved budget could not be closed.");
  return result;
}

/**
 * The latest recorded close of each month in the range. A close defines its month: accounts or a
 * time zone changed since then never rewrite or drop it. Reopening the month is what corrects it.
 */
export async function readRecordedCloses(
  tx: Pick<FinanceTransaction, "execute">,
  userId: string,
  from: string,
  through: string,
): Promise<Map<string, CloseSnapshot>> {
  const { rows } = await tx.execute<{ snapshot: unknown; period_month: string }>(sql`
    SELECT DISTINCT ON (period_month) snapshot, period_month
    FROM finance_budget_close_revisions
    WHERE user_id = ${userId} AND period_month BETWEEN ${from} AND ${through}
    ORDER BY period_month, revision DESC
  `);
  return new Map(
    rows.map((row) => [row.period_month, ownCloseSnapshot(row.snapshot, userId, row.period_month)]),
  );
}

export function ownCloseSnapshot(value: unknown, userId: string, month: string) {
  const snapshot = closeSnapshotSchema.parse(value);
  if (snapshot.userId !== userId || snapshot.result.month !== month)
    throw new AppError("internal_error", "The recorded close could not be verified.");
  return snapshot;
}
