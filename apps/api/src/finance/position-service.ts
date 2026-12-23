import {
  type Database,
  financeAccounts,
  financeEconomicEvents,
  financeProviderItems,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactionCoverage,
  financeTransactionRelationships,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  classifyFinanceSpendingAccounts,
  type FinanceMoneyFact,
  type FinancePersonFactId,
  type FinancePositionEvidence,
  type FinancePositionReadScope,
  financePositionEvidenceSchema,
  financeProvenanceSchema,
  financeSpendingAccount,
  isFinanceExportProvider,
} from "@personal-os/domain";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { AppError } from "../errors.js";
import { effectiveFinanceAccountSync } from "./account-source-current.js";
import { protectedCashFloor, readBalanceReservations } from "./balance-reservations.js";
import { budgetPlanningDate } from "./budget-plan-projection.js";
import type { FinanceTransaction } from "./context.js";
import { transferDestinationMask } from "./own-account-transfer.js";
import {
  financePersonFactMoneyFacts,
  missingFinancePersonFacts,
  readFinancePersonFactRows,
} from "./person-facts-service.js";
import { buildFinancePosition, type PositionAccount, positionRevision } from "./position.js";
import type { RecognitionInput } from "./recognition.js";
import { requireScopedLedgerScope, type ScopedFinanceLedger } from "./scoped-ledger-reader.js";
import { spendingPeriodVerification } from "./spending-coverage.js";
import { financeSpendingLocalDate } from "./spending-local-date.js";

/** Read-only producer. Authenticated composition supplies userId, never a request payload. */
export function createFinancePositionService(input: { db: Database; now: () => Date }) {
  async function readSnapshot(
    userId: string,
    requestedScope: FinancePositionReadScope,
    executor?: FinanceTransaction,
    ledger?: ScopedFinanceLedger,
    capture?: (input: RecognitionInput) => void,
  ) {
    const at = input.now();
    const asOf = at.toISOString();
    const scopeResult = financePositionEvidenceSchema.shape.scope.safeParse({
      ...requestedScope,
      accountIds: requestedScope.accountIds ?? [],
    });
    if (!scopeResult.success)
      throw new AppError(
        "invalid_request",
        "Position scope requires ordered ISO dates and at most 100 account IDs.",
      );
    const validatedScope = scopeResult.data;
    if (validatedScope.from > validatedScope.through) {
      throw new AppError("invalid_request", "Position scope dates are reversed.");
    }
    if (ledger) {
      if (!executor)
        throw new AppError("conflict", "A scoped ledger requires its caller transaction.");
      requireScopedLedgerScope(ledger, userId, validatedScope);
    }
    const read = <T>(
      fn: (tx: FinanceTransaction) => Promise<T>,
      options: Parameters<Database["transaction"]>[1],
    ) => (executor ? fn(executor) : input.db.transaction(fn, options));
    return read(
      async (tx) => {
        const accountRows = await tx
          .select()
          .from(financeAccounts)
          .where(eq(financeAccounts.userId, userId));
        const items = await tx
          .select()
          .from(financeProviderItems)
          .where(eq(financeProviderItems.userId, userId));
        const transactions =
          ledger?.transactions ??
          (await tx
            .select()
            .from(financeTransactions)
            .where(eq(financeTransactions.userId, userId)));
        const allocations =
          ledger?.allocations ??
          (await tx
            .select()
            .from(financeTransactionAllocations)
            .where(eq(financeTransactionAllocations.userId, userId)));
        const reimbursements =
          ledger?.reimbursements ??
          (await tx
            .select()
            .from(financeReimbursements)
            .where(eq(financeReimbursements.userId, userId)));
        const matches =
          ledger?.matches ??
          (await tx
            .select()
            .from(financeReimbursementMatches)
            .where(eq(financeReimbursementMatches.userId, userId)));
        const rows =
          ledger?.relationships ??
          (await tx
            .select()
            .from(financeTransactionRelationships)
            .where(eq(financeTransactionRelationships.userId, userId)));
        const events =
          ledger?.events ??
          (await tx
            .select()
            .from(financeEconomicEvents)
            .where(eq(financeEconomicEvents.userId, userId)));
        const ownedIds = new Set(accountRows.map((account) => account.id));
        if (validatedScope.accountIds.some((id) => !ownedIds.has(id))) {
          throw new AppError("not_found", "The position account was not found.");
        }
        if (requestedScope.accountIds === undefined && ownedIds.size > 100) {
          throw new AppError(
            "invalid_request",
            "Select at most 100 accounts for position evidence.",
          );
        }
        const scope = {
          ...validatedScope,
          accountIds:
            requestedScope.accountIds === undefined
              ? [...ownedIds].toSorted()
              : [...new Set(validatedScope.accountIds)].toSorted(),
        };
        const [owner] = await tx
          .select({ timezone: users.planningTimezone })
          .from(users)
          .where(eq(users.id, userId));
        if (!owner) throw new AppError("not_found", "The position owner was not found.");
        const today = budgetPlanningDate(at, owner.timezone);
        const observedThrough = scope.through < today ? scope.through : today;
        const coverageRows = await tx
          .select()
          .from(financeTransactionCoverage)
          .where(
            and(
              eq(financeTransactionCoverage.userId, userId),
              inArray(financeTransactionCoverage.accountId, scope.accountIds),
              lte(financeTransactionCoverage.fromDate, observedThrough),
              gte(financeTransactionCoverage.throughDate, scope.from),
            ),
          );
        const itemById = new Map(items.map((item) => [item.id, item]));
        const accounts: PositionAccount[] = accountRows.map((row) => {
          const item = row.providerItemRecordId
            ? itemById.get(row.providerItemRecordId)
            : undefined;
          const sync = effectiveFinanceAccountSync(row, item, at);
          const reasons: PositionAccount["reasons"] = [];
          if (
            sync.state === "blocked" ||
            sync.state === "retrying" ||
            (row.provider === "manual" && row.status === "needs_reauth")
          )
            reasons.push("source_unavailable");
          if (row.provider === "plaid" && sync.state !== "current") reasons.push("stale_evidence");
          const projection = {
            balance: row.balance,
            connectionId: row.providerItemRecordId ?? row.providerItemId ?? null,
            currencyCode: row.currencyCode,
            id: row.id,
            includeInPlanning: row.includeInPlanning,
            kind: row.kind,
            name: row.name,
            provider: row.provider,
            providerSubtype: row.providerSubtype,
            confirmedRole: row.confirmedRole,
            providerType: row.providerType,
            status: isFinanceExportProvider(row.provider) ? "manual" : row.status,
            ownershipShareBps: row.ownershipShareBps,
            ownershipType: row.ownershipType,
            reasons,
          };
          return {
            ...projection,
            providerAccountMask: row.providerAccountMask,
            providerItemRecordId: row.providerItemRecordId,
            source: {
              id: row.id,
              revision: positionRevision({
                ...projection,
                updatedAt: row.updatedAt,
                itemUpdatedAt: item?.updatedAt,
                lastSyncedAt: sync.lastSuccessAt,
              }),
            },
          };
        });
        const planningAccounts = accounts.filter(
          (account) => account.includeInPlanning && scope.accountIds.includes(account.id),
        );
        const planningIds = new Set(planningAccounts.map((account) => account.id));
        const { spendingIds } = classifyFinanceSpendingAccounts(
          accounts.map(financeSpendingAccount),
        );
        const spending = accountRows.filter(
          (row) => planningIds.has(row.id) && spendingIds.includes(row.id),
        );
        const reservations = await readBalanceReservations(
          tx,
          userId,
          at,
          spending,
          spending.map((row) => row.id),
          today,
        );
        const basisFloor =
          "reason" in reservations
            ? undefined
            : protectedCashFloor(spending, reservations.basisByAccount, at);
        const basisIds =
          "reason" in reservations
            ? []
            : [...reservations.basisByAccount.values()].map((basis) => basis.id).sort();
        const coverage = coverageRows.filter(
          (row) =>
            planningIds.has(row.accountId) &&
            row.fromDate <= observedThrough &&
            row.throughDate >= scope.from,
        );
        const coverageByAccount = new Map<string, typeof coverage>();
        for (const row of coverage) {
          const group = coverageByAccount.get(row.accountId) ?? [];
          group.push(row);
          coverageByAccount.set(row.accountId, group);
        }
        const completeCoverage =
          planningAccounts.length > 0 &&
          planningAccounts.every(
            (account) =>
              spendingPeriodVerification({
                account,
                userId,
                from: scope.from,
                through: observedThrough,
                timezone: owner.timezone,
                asOf,
                intervals: coverageByAccount.get(account.id) ?? [],
              }) !== null,
          );
        const eventById = new Map(events.map((event) => [event.id, event]));
        const relationships: RecognitionInput["relationships"] = rows.flatMap((row) => {
          const event = eventById.get(row.economicEventId);
          const provenance = financeProvenanceSchema.safeParse(row.provenance);
          if (
            !event ||
            !provenance.success ||
            !["agent", "system", "user"].includes(provenance.data.actorType)
          )
            return [];
          return [
            {
              createdAt: row.createdAt.toISOString(),
              eventId: event.id,
              eventUserId: event.userId,
              id: row.id,
              provenance: { actorType: provenance.data.actorType as "agent" | "system" | "user" },
              provenanceValidated: true,
              relationship: row.relationship,
              transactionIds: row.transactionIds,
              userId: row.userId,
            },
          ];
        });
        const activityInput = {
          allocations: allocations.map(({ id, transactionId, amount, treatment, state }) => ({
            id,
            transactionId,
            amount,
            treatment,
            state,
          })),
          matches: matches.map(({ amount, creditTransactionId, reimbursementId }) => ({
            amount,
            creditTransactionId,
            reimbursementId,
          })),
          relationships,
          reimbursements: reimbursements.map(
            ({ id, allocationId, expectedAmount, receivedAmount, status }) => ({
              id,
              allocationId,
              expectedAmount,
              receivedAmount,
              status,
            }),
          ),
          transactions: transactions.map(
            ({
              accountId,
              amount,
              category,
              categorySource,
              providerCategoryDetailed,
              currencyCode,
              direction,
              id,
              merchant,
              pending,
              pendingTransactionId,
              providerCategory,
              providerDirection,
              providerTransactionId,
              reconciliationStatus,
              transactionDate,
              transferGroupId,
              userId,
            }) => ({
              accountId,
              amount,
              category,
              categorySource,
              providerCategoryDetailed,
              currencyCode,
              direction,
              id,
              pending,
              pendingTransactionId,
              providerDirection,
              providerTransactionId,
              reconciliationStatus,
              transactionDate: financeSpendingLocalDate(transactionDate, owner.timezone),
              // Preserve the exact imported timestamp in the evidence hash,
              // even when a changed posting stays on the same local day.
              ...(transactionDate.length > 10 ? { postedAt: transactionDate } : {}),
              // Only wording that names an account is evidence, so other rows keep their hash.
              ...(transferDestinationMask({ category, categorySource, merchant, providerCategory })
                ? { merchant, providerCategory }
                : {}),
              transferGroupId,
              userId,
            }),
          ),
          userId,
        };
        // Sort all row sets before hashing so database ordering cannot create a new revision.
        const activityRevision = positionRevision({
          ...(ledger ? { scopedLedgerRevision: ledger.revision } : {}),
          scope,
          timezone: owner.timezone,
          observedThrough,
          coverage: coverage.toSorted((a, b) => a.id.localeCompare(b.id)),
          transactions: activityInput.transactions.toSorted((a, b) => a.id.localeCompare(b.id)),
          allocations: activityInput.allocations.toSorted((a, b) => a.id.localeCompare(b.id)),
          relationships: relationships.toSorted((a, b) => a.id.localeCompare(b.id)),
          reimbursements: activityInput.reimbursements.toSorted((a, b) => a.id.localeCompare(b.id)),
          matches: activityInput.matches.toSorted(
            (a, b) =>
              a.reimbursementId.localeCompare(b.reimbursementId) ||
              a.creditTransactionId.localeCompare(b.creditTransactionId),
          ),
        });
        return buildFinancePosition(
          {
            ...activityInput,
            ...(await personFactInputs(userId, tx)),
            accounts,
            asOf,
            scope,
            period: { from: scope.from, through: observedThrough },
            pendingReservations: "reason" in reservations ? null : reservations.pendingReservations,
            ...(basisFloor !== undefined
              ? { basisFloor: { cents: basisFloor, revision: positionRevision(basisIds) } }
              : {}),
            activitySource: { id: userId, revision: activityRevision },
            activityCoverageReasons: completeCoverage ? [] : ["incomplete_evidence"],
          },
          capture,
        );
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  }
  /**
   * Owner-only reservation facts: only matching authenticated owner confirmation is verified;
   * agent and inferred estimates stay qualified (`inferred_person_fact`). A fact with no
   * stored value stays absent and the producer reports it missing.
   */
  async function personFactInputs(
    userId: string,
    reader: Pick<Database, "select"> = input.db,
  ): Promise<{ committed?: FinanceMoneyFact; protected?: FinanceMoneyFact }> {
    return financePersonFactMoneyFacts(await readFinancePersonFactRows(reader, userId));
  }
  /** Cheap preflight read: which owner-only facts the position would report missing. */
  async function readMissingPersonFacts(userId: string): Promise<FinancePersonFactId[]> {
    return missingFinancePersonFacts(await readFinancePersonFactRows(input.db, userId));
  }
  async function readPosition(
    userId: string,
    scope: FinancePositionReadScope,
    executor?: FinanceTransaction,
    ledger?: ScopedFinanceLedger,
  ): Promise<FinancePositionEvidence> {
    return (await readSnapshot(userId, scope, executor, ledger)).position;
  }
  return { readMissingPersonFacts, readPosition, readSnapshot };
}
