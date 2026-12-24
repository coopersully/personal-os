import { randomUUID } from "node:crypto";
import {
  auditEvents,
  type Database,
  financeAccounts,
  financeGoals,
  financePlanningEvidence,
  financeRecurringObligations,
  users,
} from "@personal-os/database";
import {
  type FinancePlanningEvidence,
  financeConfirmGoalPlanningEvidenceInputSchema,
  financeConfirmObligationPlanningEvidenceInputSchema,
  financePlanningEvidenceSchema,
  idSchema,
  localDateAt,
  localDateToIso,
} from "@personal-os/domain";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import { type FinanceMutationContext, requireFinanceMutation } from "./context.js";
import { carryScheduleToNewCost } from "./schedule-cost.js";
import { carrySchedule } from "./schedule-revision.js";

type FinanceTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type StoredEvidence = typeof financePlanningEvidence.$inferSelect;
const obligationInputSchema = financeConfirmObligationPlanningEvidenceInputSchema;
const goalInputSchema = financeConfirmGoalPlanningEvidenceInputSchema;
export type ConfirmFinanceObligationEvidenceInput = z.infer<typeof obligationInputSchema>;
export type ConfirmFinanceGoalEvidenceInput = z.infer<typeof goalInputSchema>;
type Mutation<I> = { tx: FinanceTransaction; context: FinanceMutationContext; input: I };

/** Storage is an append-only explicit-user ledger; no inference or default-zero backfill. */
export function serializeFinancePlanningEvidence(row: StoredEvidence): FinancePlanningEvidence {
  const common = {
    evidenceId: row.id,
    ownerUserId: row.userId,
    actor: row.approvalActor
      ? { ...row.approvalActor, userId: row.userId }
      : { type: "user", userId: row.actorUserId },
    provenance: row.approvalActor ? "agent_self_approval" : "explicit_user",
    currencyCode: row.currencyCode,
    asOf: row.asOf,
    recordedAt: row.recordedAt.toISOString(),
  };
  return financePlanningEvidenceSchema.parse(
    row.obligationId !== null
      ? {
          ...common,
          kind: "obligation",
          sourceId: row.obligationId,
          sourceRevision: row.sourceRevision,
          expectedAmountCents: row.amountCents,
          cadence: row.boundCadence,
          accountId: row.boundAccountId,
          fixedness: row.fixedness,
        }
      : {
          ...common,
          kind: "goal",
          goalId: row.goalId,
          goalVersion: row.sourceRevision,
          progressAmountCents: row.amountCents,
        },
  );
}

export function requirePlanningConfirmation(context: FinanceMutationContext) {
  requireFinanceMutation(context);
  if (
    !(context.actorType === "user" && context.actorId === context.userId) &&
    !(
      context.actorType === "agent" &&
      context.bypassEnabled &&
      context.canSelfApprove &&
      context.executionPrincipal?.scopes.has("finances:execute")
    )
  )
    throw new AppError(
      "forbidden",
      "Planning confirmation requires the owner or an execution agent with review bypass enabled.",
    );
  if (context.actorType === "agent") context.requiresApprovalBypass = true;
}
function requireCurrentDate(asOf: string, today: string) {
  const current = z.iso.date().parse(today);
  if (asOf > current)
    throw new AppError("invalid_request", "Evidence as-of date cannot be in the future.");
}

/** Caller owns the canonical idempotent transaction; this helper never opens another one. */
export function createFinancePlanningEvidenceService({
  db,
  now,
}: {
  db: Database;
  now: () => Date;
}) {
  async function todayForOwner(tx: FinanceTransaction, userId: string) {
    const [owner] = await tx
      .select({ planningTimezone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for("share");
    if (!owner) throw new AppError("not_found", "Account not found.");
    try {
      return localDateToIso(localDateAt(now(), owner.planningTimezone));
    } catch {
      throw new AppError(
        "invalid_request",
        "A valid planning timezone is required to record evidence.",
      );
    }
  }
  async function append(
    tx: FinanceTransaction,
    context: FinanceMutationContext,
    values: Omit<
      typeof financePlanningEvidence.$inferInsert,
      "id" | "userId" | "actorUserId" | "recordedAt"
    >,
    beforeRevision: number,
  ) {
    const [saved] = await tx
      .insert(financePlanningEvidence)
      .values({
        ...values,
        id: randomUUID(),
        userId: context.userId,
        actorUserId: context.userId,
        approvalActor:
          context.actorType === "agent" ? { type: "agent", id: context.actorId } : null,
        recordedAt: now(),
      })
      .returning();
    if (!saved) throw new AppError("internal_error", "Planning evidence could not be recorded.");
    const evidence = serializeFinancePlanningEvidence(saved);
    await tx.insert(auditEvents).values(
      auditValues({
        action: "finance.planning_evidence.confirmed",
        before: { revision: beforeRevision },
        after: {
          evidenceId: saved.id,
          revision: saved.sourceRevision,
          asOf: saved.asOf,
          provenance: context.actorType === "agent" ? "agent_self_approval" : "explicit_user",
        },
        entityId: (saved.goalId ?? saved.obligationId) as string,
        entityType: saved.goalId ? "finance_goal" : "finance_recurring_obligation",
        principal: context,
        requestId: context.requestId,
      }),
    );
    return evidence;
  }
  return {
    async confirmObligation({
      tx,
      context,
      input: raw,
    }: Mutation<ConfirmFinanceObligationEvidenceInput>) {
      requirePlanningConfirmation(context);
      const input = obligationInputSchema.parse(raw);
      if (input.newAmountCents !== undefined && context.actorType !== "user")
        throw new AppError("forbidden", "Only the owner can change what a bill costs.");
      requireCurrentDate(input.asOf, await todayForOwner(tx, context.userId));
      const [before] = await tx
        .select()
        .from(financeRecurringObligations)
        .where(
          and(
            eq(financeRecurringObligations.userId, context.userId),
            eq(financeRecurringObligations.id, input.obligationId),
          ),
        )
        .limit(1)
        .for("update");
      if (!before) throw new AppError("not_found", "The recurring payment was not found.");
      if (!["active", "needs_review"].includes(before.status) || before.kind === "savings")
        throw new AppError(
          "invalid_request",
          "Only eligible bills and subscriptions can have planning evidence confirmed.",
        );
      if (
        before.revision !== input.expectedRevision ||
        before.expectedAmount !== input.expectedAmountCents ||
        before.cadence !== input.cadence ||
        before.accountId !== input.accountId
      )
        throw new AppError(
          "conflict",
          "The recurring payment changed; reload it before confirming evidence.",
        );
      if (before.accountId !== null) {
        const [account] = await tx
          .select()
          .from(financeAccounts)
          .where(
            and(
              eq(financeAccounts.userId, context.userId),
              eq(financeAccounts.id, before.accountId),
            ),
          )
          .limit(1)
          .for("share");
        if (!account)
          throw new AppError("conflict", "The source account is unavailable; reload the payment.");
        if (account.currencyCode !== null && account.currencyCode !== input.currencyCode)
          throw new AppError(
            "invalid_request",
            "The evidence currency differs from the source account currency.",
          );
      }
      const expectedAmount = input.newAmountCents ?? before.expectedAmount;
      const [source] = await tx
        .update(financeRecurringObligations)
        .set({
          // The person's own amount stays: account activity only rewrites amounts it inferred.
          ...(expectedAmount !== before.expectedAmount
            ? { expectedAmount, source: "user" as const }
            : {}),
          scheduleCarry: carrySchedule(before, { expectedAmount }),
          revision: before.revision + 1,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeRecurringObligations.userId, context.userId),
            eq(financeRecurringObligations.id, before.id),
            eq(financeRecurringObligations.revision, before.revision),
          ),
        )
        .returning();
      if (!source)
        throw new AppError("conflict", "The recurring payment changed in another request.");
      const evidence = await append(
        tx,
        context,
        {
          obligationId: source.id,
          goalId: null,
          sourceRevision: source.revision,
          amountCents: source.expectedAmount,
          currencyCode: input.currencyCode,
          fixedness: input.fixedness,
          asOf: input.asOf,
          boundAccountId: source.accountId,
          boundCadence: source.cadence,
        },
        before.revision,
      );
      if (source.expectedAmount !== before.expectedAmount)
        await carryScheduleToNewCost(tx, context, before, source, input, now());
      return { source, evidence };
    },
    async confirmGoal({ tx, context, input: raw }: Mutation<ConfirmFinanceGoalEvidenceInput>) {
      requirePlanningConfirmation(context);
      const input = goalInputSchema.parse(raw);
      requireCurrentDate(input.asOf, await todayForOwner(tx, context.userId));
      const [before] = await tx
        .select()
        .from(financeGoals)
        .where(and(eq(financeGoals.userId, context.userId), eq(financeGoals.id, input.goalId)))
        .limit(1)
        .for("update");
      if (!before) throw new AppError("not_found", "The financial goal was not found.");
      if (before.status === "removed")
        throw new AppError("invalid_request", "Removed goals cannot receive progress evidence.");
      if (before.version !== input.expectedVersion)
        throw new AppError(
          "conflict",
          "The financial goal changed; reload it before recording progress.",
        );
      const [source] = await tx
        .update(financeGoals)
        .set({
          currentAmount: input.progressAmountCents,
          version: before.version + 1,
          updatedAt: now(),
        })
        .where(
          and(
            eq(financeGoals.userId, context.userId),
            eq(financeGoals.id, before.id),
            eq(financeGoals.version, before.version),
          ),
        )
        .returning();
      if (!source) throw new AppError("conflict", "The financial goal changed in another request.");
      const evidence = await append(
        tx,
        context,
        {
          goalId: source.id,
          obligationId: null,
          sourceRevision: source.version,
          amountCents: source.currentAmount,
          currencyCode: input.currencyCode,
          asOf: input.asOf,
          fixedness: null,
          boundAccountId: null,
          boundCadence: null,
        },
        before.version,
      );
      return { source, evidence };
    },
    async listLatestEvidence(
      userId: string,
      sources: { goalIds: string[]; obligationIds: string[] },
      tx?: FinanceTransaction,
    ) {
      idSchema.parse(userId);
      const goalIds = z.array(idSchema).parse(sources.goalIds);
      const obligationIds = z.array(idSchema).parse(sources.obligationIds);
      if (!goalIds.length && !obligationIds.length) return [];
      const rows = await (tx ?? db)
        .selectDistinctOn([financePlanningEvidence.goalId, financePlanningEvidence.obligationId])
        .from(financePlanningEvidence)
        .where(
          and(
            eq(financePlanningEvidence.userId, userId),
            or(
              ...(goalIds.length ? [inArray(financePlanningEvidence.goalId, goalIds)] : []),
              ...(obligationIds.length
                ? [inArray(financePlanningEvidence.obligationId, obligationIds)]
                : []),
            ),
          ),
        )
        .orderBy(
          financePlanningEvidence.goalId,
          financePlanningEvidence.obligationId,
          desc(financePlanningEvidence.sourceRevision),
          desc(financePlanningEvidence.recordedAt),
          desc(financePlanningEvidence.id),
        );
      return rows.map(serializeFinancePlanningEvidence);
    },
  };
}
