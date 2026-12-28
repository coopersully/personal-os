import {
  attentionItems,
  auditEvents,
  type Database,
  domainProfileApprovals,
  domainProfiles,
  executionPolicySettings,
  financeAccounts,
  financeAlerts,
  financeBudgets,
  financeForecastPredictions,
  financeIncomeStreams,
  financeProfiles,
  financeRecurringObligations,
  financeReviewCases,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  type AttentionItem,
  type FinanceForecast,
  type FinanceGuidedSetupContext,
  type FinanceIncomeStream,
  type FinanceLedgerHealth,
  type FinancePositionLeftToSpend,
  type FinanceProfile,
  financeForecastScorecard,
  financeSpendingAssumptionText,
  idSchema,
  localDateAt,
  type MaintenanceScope,
  type ManageFinanceRecurringItemInput,
  type ResolveFinanceAlertInput,
  toCents,
  type UpdateFinanceIncomeStreamInput,
  type UpdateFinanceProfileInput,
  type UpdateFinanceRecurringObligationInput,
  type UpdateFinancialProfileInput,
  type UpsertFinanceAttentionItemInput,
} from "@personal-os/domain";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { requireDatabaseRecord } from "../../database.js";
import { AppError } from "../../errors.js";
import { auditAttentionItemMetadata, serializeAttentionItem } from "../../serialization.js";
import type { Principal } from "../../types.js";
import { requireWorkspaceExecution } from "../../workspace-execution.js";
import { serializeFinanceAccountRows } from "../account-service.js";
import { readFinanceBalanceReconciliation } from "../balance-evidence.js";
import { selectEffectiveRecord } from "../cashflow.js";
import { readChangedPaycheck } from "../changed-pay.js";
import { executeFinanceIdempotently, type FinanceMutationContext } from "../context.js";
import { possibleDuplicatePostings } from "../duplicate-postings.js";
import { assertFinanceDerivedCompletionClaim } from "../execution-claim-fence.js";
import { guardFinanceExecutionTransaction } from "../execution-owner-guard.js";
import { readFinanceGlanceVerdict } from "../glance-verdict.js";
import { readPaydayBasis } from "../payday-read.js";
import { resolvePayrollLinks } from "../payroll-links.js";
import { requirePlanningConfirmation } from "../planning-evidence-service.js";
import { ownerTransactionColumns } from "../posting-day.js";
import { appendFinanceProfile } from "../profile-writer.js";
import { lockReimbursementTopology } from "../reimbursement-locks.js";
import { carrySchedule, carryThroughStatus } from "../schedule-revision.js";
import type { FinanceCashflowIntelligence } from "./cashflow-intelligence.js";
import type { FinanceRecords } from "./records.js";
import type { FinanceSubservices } from "./subservices.js";
import {
  alertValue,
  approvedProfileFrom,
  canonicalResult,
  type FinanceActionWriteExecutor,
  type FinanceProfileSourceExecutor,
  type FinanceReadExecutor,
  type FinanceSyncProgress,
  type FinanceWriteExecutor,
  guidedDomainProfile,
  incomeStreamValue,
  legacyMutationContext,
  type MutationContext,
  type Options,
  profileValue,
  recurringValue,
} from "./support.js";

/** Profile, income, recurring bills, alerts and the numbers drawn from them. */
export function createFinancePlanningRecords(
  options: Options,
  {
    subservices,
    records,
    cashflowIntelligence,
  }: {
    subservices: FinanceSubservices;
    records: FinanceRecords;
    cashflowIntelligence: FinanceCashflowIntelligence;
  },
) {
  const { db, now } = options;
  const { planningEvidence, ledgerDiagnostics } = subservices;
  const {
    financeTransactionSource,
    serializeAccounts,
    planningDate,
    ownedAccount,
    assertMaintenanceScopeOwned,
    assertMaintenanceClaim,
  } = records;
  const { refreshCashflowIntelligence } = cashflowIntelligence;

  return {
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
          scheduleCarry: corrected
            ? carrySchedule(before, { status: input.status, ...corrected }, !!changed)
            : carryThroughStatus(before, input.status, today),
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
          scheduleCarry: carryThroughStatus(
            before,
            input.status,
            await planningDate(context.principal.userId, executor),
          ),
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
  };
}

export type FinancePlanningRecords = ReturnType<typeof createFinancePlanningRecords>;
