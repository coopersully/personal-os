import {
  financeAccounts,
  financeBudgetPlans,
  financeBudgets,
  financeCategories,
  financeIncomeStreams,
  financeProfiles,
  financeProviderItems,
  financeRecurringObligations,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import { type MaintenanceScope, toCents } from "@personal-os/domain";
import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { stableFinanceActionInput } from "../action-identity.js";
import {
  activeAllocationsByTransaction,
  excludedReimbursementCentsByAllocation,
  personalAllocationCents,
} from "../allocation-projections.js";
import { withConfirmedBillTerms } from "../confirmed-bill-terms.js";
import { monthlyAmount, reliableMonthlyCapacity } from "../planning.js";
import { financePostingDay } from "../posting-day.js";
import {
  netPostedSpendCents,
  type RecognitionInput,
  recognizeFinanceActivity,
} from "../recognition.js";
import { financeSpendingLocalDate } from "../spending-contributions.js";
import type { FinanceRecords } from "./records.js";
import {
  type CandidatePreparedPayload,
  type FinanceReadExecutor,
  financeCandidateRevision,
  type Options,
} from "./support.js";

/** Projects what the ledger would look like after a prepared upkeep run. */
export function createFinanceCandidateProjection(
  options: Options,
  { records }: { records: FinanceRecords },
) {
  const { db, now } = options;
  const { planningTimezone } = records;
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
  return {
    maintenanceCandidateSnapshot,
  };
}

export type FinanceCandidateProjection = ReturnType<typeof createFinanceCandidateProjection>;
