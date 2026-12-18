import { type Database, financeAccounts, users } from "@personal-os/database";
import { type AccountSetupWorkspace, financeMonthSchema } from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { AppError, isUniqueViolation } from "../errors.js";
import { createFinanceBudgetBaselineQualificationService } from "./baseline-qualification-service.js";
import { type CloseSnapshot, closeSnapshotSchema, replayClose } from "./budget-close-snapshot.js";
import { budgetPlanningDate } from "./budget-plan-projection.js";
import {
  financeRolloverLookbackMonths,
  projectBudgetHistory,
  shiftFinanceMonth,
} from "./budget-rollover-service.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  type FinanceTransaction,
  requireFinanceExecution,
  requireFinanceMutation,
} from "./context.js";

const selection = z.object({
  accountIds: z
    .array(z.uuid())
    .nonempty()
    .transform((ids) => [...new Set(ids)].sort()),
  entitlementRevision: z.number().int().positive(),
});
const command = selection
  .extend({
    month: financeMonthSchema,
    idempotencyKey: z.string().trim().min(1).max(200),
    expectedRevision: z.number().int().nonnegative(),
    operation: z.enum(["close", "reopen"]),
  })
  .strict()
  .refine((input) => (input.operation === "close") === (input.expectedRevision === 0));
type Selection = z.input<typeof selection>;
type Command = z.input<typeof command>;

/** F8 and source grants must be read inside the same transaction before any disclosure or write. */
export type BudgetCloseAccess = (
  tx: FinanceTransaction,
  context: FinanceMutationContext,
  operation: "read" | "close" | "reopen",
) => Promise<{
  entitlements: { userId: string; revision: number; workspaces: AccountSetupWorkspace[] } | null;
  allowedAccountIds: readonly string[];
  allowed: boolean;
} | null>;

async function authorizedSelection(
  tx: FinanceTransaction,
  context: FinanceMutationContext,
  input: Selection,
  access: BudgetCloseAccess,
  operation: "read" | "close" | "reopen",
) {
  const grant = await access(tx, context, operation);
  const entitlement = grant?.entitlements;
  if (
    !grant?.allowed ||
    !entitlement ||
    entitlement.userId !== context.userId ||
    entitlement.revision !== input.entitlementRevision ||
    !entitlement.workspaces.includes("finances") ||
    !input.accountIds.every((id) => grant.allowedAccountIds.includes(id))
  )
    throw new AppError("forbidden", "Reauthorize Finances and the selected accounts.");
  // An account can leave planning without losing read access to its history.
  const owned = await tx
    .select({ id: financeAccounts.id })
    .from(financeAccounts)
    .where(
      and(
        eq(financeAccounts.userId, context.userId),
        inArray(financeAccounts.id, input.accountIds),
      ),
    );
  if (owned.length !== input.accountIds.length)
    throw new AppError("conflict", "Check the selected accounts.");
  return { userId: context.userId, accountIds: input.accountIds };
}

type AuthorizedSelection = Awaited<ReturnType<typeof authorizedSelection>>;

/** A close covers the whole approved scope. The caller only confirms the expected selection. */
async function planningScope(
  db: Database,
  tx: FinanceTransaction,
  selected: AuthorizedSelection,
  asOf: Date,
  period?: string,
) {
  const { userId, accountIds } = selected;
  const [owner] = await tx
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId));
  if (!owner?.timezone) throw new AppError("conflict", "Check the planning timezone.");
  const current = budgetPlanningDate(asOf, owner.timezone).slice(0, 7);
  const qualification = await createFinanceBudgetBaselineQualificationService({
    db,
    now: () => asOf,
  }).getQualification(userId, period ?? current, tx);
  if (qualification.state === "unavailable" && qualification.reason === "scope_unavailable")
    throw new AppError("conflict", "Review the unavailable budget accounts.");
  const qualified = qualification.state === "qualified" ? qualification.qualification : null;
  const accounts = await tx
    .select({
      id: financeAccounts.id,
      currency: financeAccounts.currencyCode,
      planning: financeAccounts.includeInPlanning,
    })
    .from(financeAccounts)
    .where(
      and(
        eq(financeAccounts.userId, userId),
        qualified
          ? inArray(financeAccounts.id, qualified.accountIds)
          : eq(financeAccounts.includeInPlanning, true),
      ),
    );
  if (
    (qualified && (qualified.currency !== "USD" || qualified.period.timezone !== owner.timezone)) ||
    accounts.length !== accountIds.length ||
    accounts.some((row) => !row.planning || row.currency !== "USD" || !accountIds.includes(row.id))
  )
    throw new AppError("conflict", "Refresh the budget and select every account in its scope.");
  return { ...selected, timezone: owner.timezone, current };
}
type Scope = Awaited<ReturnType<typeof planningScope>>;

function fromStorage(
  row: { snapshot: unknown; period_month: string; revision: number },
  scope: AuthorizedSelection,
) {
  const snapshot = closeSnapshotSchema.parse(row.snapshot);
  if (
    snapshot.userId !== scope.userId ||
    snapshot.result.month !== row.period_month ||
    snapshot.result.revision !== row.revision ||
    JSON.stringify(snapshot.basis.accountIds) !== JSON.stringify(scope.accountIds)
  )
    throw new AppError("conflict", "The close belongs to a different selection.");
  return snapshot;
}

async function latest(tx: FinanceTransaction, scope: Scope, from: string, through: string) {
  const rows = await tx.execute<{ snapshot: unknown; period_month: string; revision: number }>(sql`
    SELECT DISTINCT ON (period_month) snapshot, period_month, revision
    FROM finance_budget_close_revisions
    WHERE user_id = ${scope.userId} AND period_month BETWEEN ${from} AND ${through}
    ORDER BY period_month, revision DESC
  `);
  return new Map(
    rows.rows.map((row) => {
      const snapshot = fromStorage(row, scope);
      if (snapshot.basis.timezone !== scope.timezone)
        throw new AppError(
          "conflict",
          "Review the change in planning timezone before carrying this close forward.",
        );
      return [row.period_month, snapshot] as const;
    }),
  );
}

function conflict() {
  return new AppError("conflict", "The close changed. Refresh the history before trying again.");
}

/** Append a close and any dependent carry corrections atomically. Descendants keep
 * their own posting evidence, approved budget and priorities from their existing close. */
async function appendCloseChain(
  db: Database,
  tx: FinanceTransaction,
  scope: Scope,
  context: FinanceMutationContext,
  input: z.output<typeof command>,
  asOf: Date,
) {
  const priorMonth = shiftFinanceMonth(input.month, -1);
  const closes = await latest(tx, scope, priorMonth, shiftFinanceMonth(scope.current, -1));
  const existing = closes.get(input.month);
  if ((existing?.result.revision ?? 0) !== input.expectedRevision) throw conflict();
  const prior = closes.get(priorMonth);
  const recorded = new Map(prior ? ([[priorMonth, prior.result]] as const) : []);
  const { basis, read } = await projectBudgetHistory(
    {
      db,
      tx,
      userId: scope.userId,
      asOf,
      accountIds: scope.accountIds,
      month: shiftFinanceMonth(input.month, 1),
    },
    recorded,
    input.month,
  );
  if (
    !basis ||
    read.months.at(-1)?.verification !== "confirmed" ||
    (!prior && read.months.some((item) => item.month === priorMonth && item.budget))
  )
    throw new AppError(
      "conflict",
      "Verify the posted evidence, approval and preceding close first.",
    );
  const affected: CloseSnapshot["result"][] = [];
  let predecessor = prior?.result;
  let month = input.month;
  for (;;) {
    const old = closes.get(month);
    if (month !== input.month && !old) break;
    const frozen = month === input.month ? basis : old?.basis;
    if (!frozen || (old && old.result.cutoff > asOf.toISOString())) throw conflict();
    const snapshot = closeSnapshotSchema.parse({
      userId: scope.userId,
      actor: { type: context.actorType, id: context.actorId },
      entitlementRevision: input.entitlementRevision,
      operation: month === input.month ? input.operation : "rebase",
      priorMonthRevision: predecessor?.revision ?? null,
      basis: frozen,
      result: {
        ...replayClose(frozen, predecessor),
        verification: "confirmed",
        revision: (old?.result.revision ?? 0) + 1,
        cutoff: asOf.toISOString(),
      },
    });
    await tx.execute(sql`
      INSERT INTO finance_budget_close_revisions (user_id, period_month, revision, cutoff, snapshot)
      VALUES (${scope.userId}, ${month}, ${snapshot.result.revision}, ${asOf.toISOString()}, ${JSON.stringify(snapshot)}::jsonb)
    `);
    affected.push(snapshot.result);
    predecessor = snapshot.result;
    month = shiftFinanceMonth(month, 1);
  }
  return { affected };
}

/** No default grant or implicit close on read. The authenticated adapter must be supplied. */
export function createFinanceBudgetCloseService(options: {
  db: Database;
  access: BudgetCloseAccess;
  now: () => Date;
}) {
  const { db, access, now } = options;
  return {
    async history(raw: Selection & { month: string }, context: FinanceMutationContext) {
      const input = selection.extend({ month: financeMonthSchema }).parse(raw);
      return db.transaction(
        async (tx) => {
          const scope = await authorizedSelection(tx, context, input, access, "read");
          const result = await tx.execute<{
            snapshot: unknown;
            period_month: string;
            revision: number;
          }>(sql`
          SELECT snapshot, period_month, revision FROM finance_budget_close_revisions
          WHERE user_id = ${scope.userId} AND period_month = ${input.month}
          ORDER BY revision DESC
        `);
          return result.rows.map((row) => fromStorage(row, scope));
        },
        { accessMode: "read only", isolationLevel: "repeatable read" },
      );
    },
    async rollover(raw: Selection, context: FinanceMutationContext) {
      const input = selection.parse(raw);
      return db.transaction(
        async (tx) => {
          const selected = await authorizedSelection(tx, context, input, access, "read");
          const asOf = now();
          const scope = await planningScope(db, tx, selected, asOf);
          const month = scope.current;
          const closes = await latest(
            tx,
            scope,
            shiftFinanceMonth(month, -financeRolloverLookbackMonths - 1),
            shiftFinanceMonth(month, -1),
          );
          const recorded = new Map([...closes].map(([key, value]) => [key, value.result]));
          return (
            await projectBudgetHistory(
              { db, tx, userId: context.userId, asOf, accountIds: scope.accountIds },
              recorded,
            )
          ).read;
        },
        { accessMode: "read only", isolationLevel: "repeatable read" },
      );
    },
    async record(raw: Command, context: FinanceMutationContext) {
      const input = command.parse(raw);
      requireFinanceMutation(
        context,
        context.actorType === "agent" ? { approvalSource: "agent_self_approval" } : {},
      );
      try {
        return await db.transaction(
          async (tx) => {
            const selected = await authorizedSelection(tx, context, input, access, input.operation);
            const asOf = now();
            await requireFinanceExecution(tx, context, asOf);
            const result = await executeFinanceIdempotently(
              db,
              context.actorType === "agent"
                ? { ...context, requiresApprovalBypass: true }
                : context,
              {
                operation: "finance_budget_close",
                idempotencyKey: input.idempotencyKey,
                payload: { ...input, actorId: context.actorId, actorType: context.actorType },
                requireUserAdmission: true,
                lockIdentities: [`finance-budget-close:${context.userId}`],
              },
              async (executor) => {
                // A receipt belongs to the exact authorized request. Today's planning
                // selection and period constrain new writes only.
                const scope = await planningScope(db, executor, selected, asOf, input.month);
                if (input.month >= scope.current)
                  throw new AppError("invalid_request", "Choose a finished month.");
                return appendCloseChain(db, executor, scope, context, input, asOf);
              },
              tx,
            );
            // Completed idempotent receipts skip the mutator. An expired grant
            // cannot disclose a result after waiting on the same lock.
            await requireFinanceExecution(tx, context, now());
            return result;
          },
          { isolationLevel: "serializable" },
        );
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict();
        for (let e: unknown = error; e instanceof Error; e = e.cause)
          if ("code" in e && e.code === "40001") throw conflict();
        throw error;
      }
    },
  };
}
