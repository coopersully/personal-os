import {
  type Database,
  financeAccounts,
  financeCategories,
  financeIncomeStreams,
  financeLedgerChallenges,
  financeMaintenanceCandidates,
  financeMerchants,
  financeProviderItems,
  financeRecurringObligations,
  financeTransactionAllocations,
  financeTransactionCoverage,
  financeTransactions,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  addLocalDays,
  financeLedgerChallengeChecks,
  financePositionEvidenceCheckpointSchema,
  financePositionFactNames,
  localDateAt,
  localDateToIso,
} from "@personal-os/domain";
import { loadFinanceAuthorization } from "../finance/context.js";
import { createFinancePeriodReviewService } from "../finance/period-review-service.js";
import { createFinancePositionService } from "../finance/position-service.js";
import { createFinanceService } from "../finance/service.js";
import { createFinanceStatusService } from "../finance/status-service.js";
import { editRevision } from "../finance/transaction-edit.js";

const timezone = "America/New_York";

/** A $4,000 statement already includes the previous weekly payment and a partial repayment.
 * Only the next $85 payment is due before the $2,600 payroll deposit. */
export async function addQaLedger(
  db: Database,
  userId: string,
  at: Date,
  id: (n: number) => string,
) {
  const now = () => at;
  const day = (offset: number) => localDateToIso(addLocalDays(localDateAt(at, timezone), offset));
  const service = createFinanceService({ db, now });
  const owner = {
    principal: {
      userId,
      sessionId: userId,
      actorId: userId,
      actorType: "user" as const,
      scopes: new Set(["finances:read", "finances:write"] as const),
    },
    requestId: "qa-ledger",
  };
  const auth = await loadFinanceAuthorization({ db, ...owner });
  const accountId = id(400);
  const providerItemId = `fixture-${accountId}`;
  await db.insert(financeProviderItems).values({
    id: accountId,
    userId,
    provider: "plaid",
    providerItemId,
    encryptedCredentials: {
      version: 1,
      ciphertext: "fixture-not-a-credential",
      iv: "fixture",
      tag: "fixture",
    },
    syncState: "current",
    lastSyncedAt: at,
    createdAt: at,
    updatedAt: at,
  });
  const [account] = await db
    .insert(financeAccounts)
    .values({
      userId,
      id: accountId,
      name: "Everyday checking",
      institution: "River Bank",
      kind: "cash",
      provider: "plaid",
      status: "connected",
      confirmedRole: "checking",
      syncState: "current",
      providerItemRecordId: accountId,
      providerItemId,
      providerAccountId: `fixture-account-${accountId}`,
      providerType: "depository",
      providerSubtype: "checking",
      ownershipType: "individual",
      ownershipShareBps: 10000,
      balance: 400_000,
      currencyCode: "USD",
      lastSyncedAt: at,
      createdAt: at,
      updatedAt: at,
    })
    .returning();
  if (!account) throw new Error("Missing ledger checking");
  await db.insert(financeCategories).values([
    { id: id(420), userId, name: "Pet care", slug: "pet-care", group: "Spending" },
    { id: id(421), userId, name: "Groceries", slug: "groceries", group: "Spending" },
  ]);
  await db.insert(financeMerchants).values(
    ["Neighborhood Market", "Sam", "Pet care"].map((displayName, index) => ({
      id: id(430 + index),
      userId,
      displayName,
      normalizedName: displayName.toLowerCase(),
    })),
  );
  const [shared] = await db
    .insert(financeTransactions)
    .values({
      id: id(440),
      userId,
      accountId,
      amount: 12560,
      transactionDate: day(-4),
      currencyCode: "USD",
      direction: "expense",
      merchant: "Neighborhood Market",
      merchantId: id(430),
      createdAt: at,
      updatedAt: at,
      providerTransactionId: `fixture-shared-${id(440)}`,
    })
    .returning();
  if (!shared) throw new Error("Missing shared receipt");
  const expense = await service.setTransactionBreakdown(
    shared.id,
    {
      expectedTransactionUpdatedAt: shared.updatedAt.toISOString(),
      expectedEditRevision: editRevision(shared, []),
      allocations: [
        { amount: 65.6, categoryId: id(421), rationale: "My groceries" },
        {
          amount: 60,
          categoryId: id(421),
          treatment: "reimbursable",
          rationale: "Sam’s groceries",
        },
      ],
      rationale: "Split a grocery receipt with Sam.",
    },
    owner,
  );
  const share = expense.allocations?.find((row) => row.treatment === "reimbursable");
  if (!share) throw new Error("Missing shared grocery allocation");
  const reimbursement = await service.reconcileReimbursement(
    {
      operation: "create",
      allocationId: share.id,
      dueDate: day(3),
      expectedAmount: 60,
      payer: "Sam",
      evidence: { sourceRefs: [], summary: "Shared grocery receipt" },
      rationale: "Sam owes $60.",
    },
    owner,
  );
  await db.insert(financeTransactions).values({
    id: id(441),
    userId,
    accountId,
    amount: 2500,
    currencyCode: "USD",
    direction: "income",
    transactionDate: day(-2),
    merchant: "Sam",
    merchantId: id(431),
    providerTransactionId: `fixture-credit-${id(441)}`,
    createdAt: at,
    updatedAt: at,
  });
  await service.reconcileReimbursement(
    {
      operation: "match_credit",
      amount: 25,
      creditTransactionId: id(441),
      reimbursementId: reimbursement.id,
      expectedRevision: reimbursement.revision,
      evidence: { sourceRefs: [], summary: "First payment" },
      rationale: "Sam paid back $25 of the grocery bill.",
    },
    owner,
  );
  const pay = {
    userId,
    accountId,
    cadence: "biweekly" as const,
    expectedAmount: 260_000,
    amountTolerance: 0,
    confidence: 10000,
    source: "user" as const,
    status: "active" as const,
    lastObservedDate: day(-7),
    nextExpectedDate: day(7),
    createdAt: at,
    updatedAt: at,
  };
  await db.insert(financeIncomeStreams).values({
    ...pay,
    id: id(470),
    payrollJobId: id(470),
    setupPayReviewedAt: at,
    payer: "harbor arts payroll",
    displayName: "Harbor Arts payroll",
  });
  await db.insert(financeRecurringObligations).values({
    ...pay,
    id: id(471),
    kind: "bill",
    merchant: "PET CARE",
    displayName: "Weekly dog walker",
    cadence: "weekly",
    expectedAmount: 8500,
    lastObservedDate: day(-1),
    nextExpectedDate: day(6),
  });
  const schedule = {
    accountId,
    expectedSourceRevision: 1,
    timezone,
    semimonthlyDays: null,
    amountBasis: "fixed" as const,
    currencyCode: "USD",
    supersedesId: null,
  };
  await service.confirmFinanceRecurringSchedule(
    {
      ...schedule,
      source: { kind: "income", id: id(470) },
      cadence: "biweekly",
      anchorLocalDate: day(7),
      effectiveFrom: day(0),
      amountCents: 260_000,
      idempotencyKey: "qa-payroll-schedule",
    },
    auth,
  );
  const cost = await service.confirmFinanceRecurringSchedule(
    {
      ...schedule,
      source: { kind: "obligation", id: id(471) },
      cadence: "weekly",
      anchorLocalDate: day(-1),
      effectiveFrom: day(-1),
      amountCents: 8500,
      idempotencyKey: "qa-walker-schedule",
    },
    auth,
  );
  const [actual] = await db
    .insert(financeTransactions)
    .values({
      id: id(442),
      userId,
      accountId,
      merchant: "PET CARE",
      merchantId: id(432),
      providerTransactionId: `fixture-bill-${id(442)}`,
      category: "Pet care",
      categoryId: id(420),
      amount: 8500,
      currencyCode: "USD",
      direction: "expense",
      categorySource: "user",
      categoryConfidence: 10000,
      categoryDecidedAt: at,
      transactionDate: day(-1),
      createdAt: at,
      updatedAt: at,
    })
    .returning();
  if (!actual) throw new Error("Missing bill payment");
  const [allocation] = await db
    .insert(financeTransactionAllocations)
    .values({
      userId,
      transactionId: actual.id,
      categoryId: id(420),
      amount: actual.amount,
      allocationOrder: 0,
      treatment: "personal",
    })
    .returning();
  if (!allocation) throw new Error("Missing bill allocation");
  await service.manageFinanceOccurrenceMatch(
    {
      operation: "match_expense",
      occurrence: { scheduleVersionId: cost.data.id, localDate: day(-1), slot: 0 },
      transactionId: actual.id,
      expectedTransactionRevision: actual.contextualRevision.toString(),
      expectedReimbursementRelationshipRevision:
        actual.reimbursementRelationshipRevision.toString(),
      allocationId: allocation.id,
      expectedAllocationRevision: allocation.revision,
      amountCents: 8500,
      currencyCode: "USD",
      rationale: "The previous walk is already paid.",
      idempotencyKey: "qa-walker-paid",
    },
    auth,
  );
  const sources = await service.listFinanceBalanceBasisSources(userId, { accountIds: [accountId] });
  await service.confirmFinanceBalanceBasis(
    {
      accountId,
      kind: "current",
      amountCents: 400_000,
      currencyCode: "USD",
      asOf: at.toISOString(),
      validUntil: new Date(at.getTime() + 30 * 86400000).toISOString(),
      protectedFloorCents: 0,
      expectedAccountRevision: account.contextualRevision.toString(),
      expectedBasisRevision: 0,
      reflections: sources.transactions.map((row) => ({
        transactionId: row.id,
        transactionRevision: row.transactionRevision,
        reimbursementRelationshipRevision: row.reimbursementRelationshipRevision,
        reflection: "included",
      })),
      idempotencyKey: "qa-balance",
    },
    auth,
  );
  const scope = { type: "window" as const, start: day(-6), end: day(-1) };
  await db.insert(financeTransactionCoverage).values({
    userId,
    accountId,
    fromDate: scope.start,
    throughDate: scope.end,
    timezone,
    currencyCode: "USD",
    evidenceRef: "qa-fixture:weekly-statement",
    recordedAt: at,
  });
  // Rebuild the historical report from the current ledger instead of hard-coding its amounts.
  const status = createFinanceStatusService({ db, now });
  const details = await status.getFinanceStatus(userId, scope);
  const position = await createFinancePositionService({ db, now }).readPosition(userId, {
    from: scope.start,
    through: scope.end,
    accountIds: [accountId],
  });
  const snapshot = await service.maintenanceCandidateSnapshot(userId, scope, [], null);
  const runId = id(900);
  await db.insert(workspaceMaintenanceRuns).values({
    id: runId,
    userId,
    domain: "finances",
    scope,
    status: "completed",
    rulebookVersion: details.details.rulebookVersion,
    createdAt: at,
    updatedAt: at,
  });
  await db.insert(financeMaintenanceCandidates).values({
    id: id(901),
    runId,
    userId,
    state: "committed",
    projection: snapshot.projection,
    revision: snapshot.revision,
  });
  await db.insert(financeLedgerChallenges).values({
    candidateId: id(901),
    candidateRevision: snapshot.revision,
    runId,
    userId,
    cutoff: at,
    coverage: { checked: financeLedgerChallengeChecks, reviewedItemIds: [] },
    state: "resolved",
    rubricVersion: "finance-ledger-challenge-v1",
    submittedAt: at,
    submittingAgentId: "qa-period-review",
  });
  await createFinancePeriodReviewService({ db, finances: service, status }).createForRun(
    userId,
    runId,
    financePositionEvidenceCheckpointSchema.parse({
      revision: position.revision,
      scope: position.scope,
      facts: Object.fromEntries(
        financePositionFactNames.map((name) => [
          name,
          { quality: position[name].quality, reasons: position[name].reasons },
        ]),
      ),
    }),
  );
}
