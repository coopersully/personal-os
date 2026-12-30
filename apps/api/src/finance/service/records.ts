import {
  type Database,
  financeAccounts,
  financeCategories,
  type financeIncomeStreams,
  financeMerchants,
  type financeRecurringObligations,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  type CreateFinanceAccountInput,
  type CreateFinanceTransactionInput,
  dateIn,
  type FinanceCreationIntent,
  type FinanceTransaction,
  type FinanceTransactionAllocation,
  type MaintenanceScope,
  type MaterialSourceReference,
} from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { requireDatabaseRecord } from "../../database.js";
import { AppError } from "../../errors.js";
import { serializeFinanceAccountRows } from "../account-service.js";
import {
  executeFinanceIdempotently,
  loadFinanceAuthorization,
  type FinanceTransaction as SourceAdmissionTransaction,
} from "../context.js";
import { normalizedMerchant, titleCaseMerchant } from "../merchant-identity.js";
import { financeSpendingLocalDate } from "../spending-contributions.js";
import { transaction, transactionAllocation } from "../transaction-edit.js";
import {
  type FinanceReadExecutor,
  type FinanceWriteExecutor,
  financeMaintenanceClaimMs,
  type MutationContext,
  type Options,
} from "./support.js";

/** Ownership checks, source evidence and record lookups shared by every Finance operation. */
export function createFinanceRecords(options: Options) {
  const { db, now } = options;
  async function assertMaintenanceClaim(
    executor: FinanceWriteExecutor,
    context?: MutationContext,
  ): Promise<void> {
    if (!context?.maintenanceClaim) return;
    const [current] = await executor
      .update(workspaceMaintenanceRuns)
      .set({
        leaseExpiresAt: sql`NOW() + ${financeMaintenanceClaimMs} * INTERVAL '1 millisecond'`,
        updatedAt: sql`NOW()`,
      })
      .where(
        and(
          eq(workspaceMaintenanceRuns.id, context.maintenanceClaim.runId),
          eq(workspaceMaintenanceRuns.userId, context.principal.userId),
          eq(workspaceMaintenanceRuns.domain, "finances"),
          eq(workspaceMaintenanceRuns.status, "running"),
          eq(workspaceMaintenanceRuns.leaseClaimId, context.maintenanceClaim.claimId),
          sql`${workspaceMaintenanceRuns.leaseExpiresAt} > NOW()`,
        ),
      )
      .returning({ id: workspaceMaintenanceRuns.id });
    if (!current) {
      throw new AppError("conflict", "The Finance maintenance claim is no longer current.");
    }
  }
  async function serializeAccounts(
    rows: Array<typeof financeAccounts.$inferSelect>,
    includeArtwork = false,
  ) {
    return serializeFinanceAccountRows(db, rows, now(), includeArtwork);
  }
  function checkCreationOwner(
    input: CreateFinanceAccountInput | CreateFinanceTransactionInput,
    context: MutationContext,
  ) {
    if (input.expectedOwnerId !== undefined && input.expectedOwnerId !== context.principal.userId)
      throw new AppError("forbidden", "The signed-in account changed. Open Finance again.");
  }
  // Only direct interactive creates use these receipts. Prepared actions already
  // carry their own approval, transaction and terminal receipt.
  async function createOnce<T extends { id: string }>(
    intent: Pick<FinanceCreationIntent, "kind" | "idempotencyKey">,
    payload: CreateFinanceAccountInput | CreateFinanceTransactionInput,
    context: MutationContext,
    write: (tx: SourceAdmissionTransaction) => Promise<T>,
    reload: (id: string) => Promise<T>,
  ): Promise<T> {
    const authorization = await loadFinanceAuthorization({ db, ...context });
    if (
      authorization.actorType !== "user" ||
      authorization.actorId !== authorization.userId ||
      payload.expectedOwnerId !== authorization.userId
    )
      throw new AppError("forbidden", "Only the account owner can use this creation key.");
    // Store only an identifier. Subsequent reads must not resurrect old balances,
    // removed accounts or deleted transactions from a cached response.
    let created: T | undefined;
    const receipt = await executeFinanceIdempotently(
      db,
      authorization,
      {
        idempotencyKey: intent.idempotencyKey,
        operation: `finance.${intent.kind}.create`,
        conflictOnPayloadChange: true,
        requireUserAdmission: true,
        ...(intent.kind === "transaction" ? { lockLedgerTopology: true as const } : {}),
        payload,
      },
      async (tx) => {
        created = await write(tx);
        return { id: created.id };
      },
    );
    return created ?? reload(receipt.id);
  }
  async function ownedAccount(userId: string, id: string, executor: FinanceReadExecutor = db) {
    const [row] = await executor
      .select()
      .from(financeAccounts)
      .where(and(eq(financeAccounts.id, id), eq(financeAccounts.userId, userId)))
      .limit(1);
    if (!row) throw new AppError("not_found", "The financial account was not found.");
    return row;
  }
  async function ownedTransaction(userId: string, id: string, executor: FinanceReadExecutor = db) {
    const [row] = await executor
      .select()
      .from(financeTransactions)
      .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
      .limit(1);
    if (!row) throw new AppError("not_found", "The transaction was not found.");
    return row;
  }
  async function assertMaintenanceScopeOwned(userId: string, scope: MaintenanceScope) {
    if (scope.type !== "target") return;
    if (scope.entityType === "finance_account") {
      await ownedAccount(userId, scope.id);
      return;
    }
    if (scope.entityType === "finance_transaction") {
      await ownedTransaction(userId, scope.id);
      return;
    }
    if (scope.entityType === "finance_review_case") {
      const [review] = await db
        .select({ id: financeReviewCases.id })
        .from(financeReviewCases)
        .where(and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)))
        .limit(1);
      if (!review) throw new AppError("not_found", "The finance review case was not found.");
      return;
    }
    throw new AppError("invalid_request", "The Finance target type is not supported.");
  }
  async function maintenanceScopeAccountId(
    userId: string,
    scope: MaintenanceScope,
  ): Promise<string | undefined> {
    if (scope.type !== "target") return undefined;
    if (scope.entityType === "finance_account") return (await ownedAccount(userId, scope.id)).id;
    if (scope.entityType === "finance_transaction") {
      return (await ownedTransaction(userId, scope.id)).accountId;
    }
    if (scope.entityType === "finance_review_case") {
      const [row] = await db
        .select({ accountId: financeTransactions.accountId })
        .from(financeReviewCases)
        .innerJoin(
          financeTransactions,
          eq(financeTransactions.id, financeReviewCases.transactionId),
        )
        .where(and(eq(financeReviewCases.id, scope.id), eq(financeReviewCases.userId, userId)))
        .limit(1);
      if (!row) throw new AppError("not_found", "The finance review case was not found.");
      return row.accountId;
    }
    throw new AppError("invalid_request", "The Finance target type is not supported.");
  }
  async function financeTransactionSource(
    userId: string,
    item: typeof financeTransactions.$inferSelect,
    executor: Pick<Database, "select"> = db,
  ): Promise<MaterialSourceReference> {
    const [account] = await executor
      .select()
      .from(financeAccounts)
      .where(and(eq(financeAccounts.id, item.accountId), eq(financeAccounts.userId, userId)))
      .limit(1);
    if (!account) throw new AppError("not_found", "The financial account was not found.");
    return financeTransactionSourceValue(account, item);
  }
  function financeTransactionSourceValue(
    account: typeof financeAccounts.$inferSelect,
    item: typeof financeTransactions.$inferSelect,
  ): MaterialSourceReference {
    const provider = account.provider === "manual" ? ("local" as const) : account.provider;
    return {
      accountId: account.id,
      provider,
      remoteId: provider === "local" ? item.id : item.providerTransactionId,
      revision: item.updatedAt.toISOString(),
      sourceType: "finance_transaction",
    };
  }
  function financeIncomeStreamSourceValue(
    stream: typeof financeIncomeStreams.$inferSelect,
  ): MaterialSourceReference {
    return {
      accountId: stream.accountId,
      provider: "local",
      remoteId: stream.id,
      revision: stream.updatedAt.toISOString(),
      sourceType: "finance_income_stream",
    };
  }
  function financeAccountSourceValue(
    financeAccount: typeof financeAccounts.$inferSelect,
  ): MaterialSourceReference {
    const provider = financeAccount.provider === "manual" ? "local" : financeAccount.provider;
    return {
      accountId: financeAccount.id,
      provider,
      remoteId: provider === "local" ? financeAccount.id : financeAccount.providerAccountId,
      revision: financeAccount.updatedAt.toISOString(),
      sourceType: "finance_account",
    };
  }
  function financeRecurringObligationSourceValue(
    obligation: typeof financeRecurringObligations.$inferSelect,
  ): MaterialSourceReference {
    return {
      accountId: obligation.accountId,
      provider: "local",
      remoteId: obligation.id,
      revision: obligation.updatedAt.toISOString(),
      sourceType: "finance_recurring_obligation",
    };
  }
  async function enrichTransaction(
    row: typeof financeTransactions.$inferSelect,
    executor: FinanceReadExecutor = db,
  ) {
    const [value] = await enrichTransactions([row], executor);
    return requireDatabaseRecord(value, "The financial transaction was not found.");
  }
  async function enrichTransactions(
    rows: Array<typeof financeTransactions.$inferSelect>,
    executor: FinanceReadExecutor = db,
  ): Promise<FinanceTransaction[]> {
    const timestamped = rows.find((item) => item.transactionDate.includes("T"));
    const timezone = timestamped ? await planningTimezone(timestamped.userId, executor) : null;
    const merchantIds = [
      ...new Set(rows.map((item) => item.merchantId).filter(Boolean)),
    ] as string[];
    const merchants: Array<typeof financeMerchants.$inferSelect> = [];
    for (let offset = 0; offset < merchantIds.length; offset += 1_000) {
      merchants.push(
        ...(await executor
          .select()
          .from(financeMerchants)
          .where(inArray(financeMerchants.id, merchantIds.slice(offset, offset + 1_000)))),
      );
    }
    const merchantNames = new Map(merchants.map((item) => [item.id, item.displayName]));
    const transactionIds = rows.map((item) => item.id);
    const allocations = transactionIds.length
      ? await executor
          .select({ allocation: financeTransactionAllocations, name: financeCategories.name })
          .from(financeTransactionAllocations)
          .leftJoin(
            financeCategories,
            and(
              eq(financeTransactionAllocations.categoryId, financeCategories.id),
              eq(financeTransactionAllocations.userId, financeCategories.userId),
            ),
          )
          .where(inArray(financeTransactionAllocations.transactionId, transactionIds))
          .orderBy(
            financeTransactionAllocations.transactionId,
            financeTransactionAllocations.allocationOrder,
          )
      : [];
    const allocationsByTransaction = new Map<string, FinanceTransactionAllocation[]>();
    for (const { allocation, name } of allocations) {
      const items = allocationsByTransaction.get(allocation.transactionId) ?? [];
      const part = transactionAllocation(allocation);
      if (name && allocation.state === "active") part.categoryName = name;
      items.push(part);
      allocationsByTransaction.set(allocation.transactionId, items);
    }
    return rows.map((item) => {
      const normalizedDisplayName = normalizedMerchant(item.merchant).replaceAll("-", " ");
      return transaction(
        timezone
          ? { ...item, transactionDate: financeSpendingLocalDate(item.transactionDate, timezone) }
          : item,
        (item.merchantId ? merchantNames.get(item.merchantId) : null) ??
          titleCaseMerchant(normalizedDisplayName || item.merchant),
        allocationsByTransaction.get(item.id) ?? [],
      );
    });
  }
  async function planningTimezone(userId: string, executor: FinanceReadExecutor = db) {
    const [user] = await executor
      .select({ planningTimezone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw new AppError("not_found", "The user was not found.");
    return user.planningTimezone;
  }
  async function planningDate(userId: string, executor: FinanceReadExecutor = db) {
    return dateIn(await planningTimezone(userId, executor), now());
  }
  return {
    ownedTransaction,
    enrichTransaction,
    enrichTransactions,
    financeTransactionSource,
    planningTimezone,
    financeIncomeStreamSourceValue,
    financeRecurringObligationSourceValue,
    assertMaintenanceScopeOwned,
    assertMaintenanceClaim,
    financeTransactionSourceValue,
    ownedAccount,
    checkCreationOwner,
    createOnce,
    maintenanceScopeAccountId,
    serializeAccounts,
    financeAccountSourceValue,
    planningDate,
  };
}

export type FinanceRecords = ReturnType<typeof createFinanceRecords>;
