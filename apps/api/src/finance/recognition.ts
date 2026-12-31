import {
  type AllocationProjection,
  activeAllocationsByTransaction,
  matchedReimbursementCentsByCredit,
  personalAllocationCents,
  type ReimbursementAllocationProjection,
} from "./allocation-projections.js";
import {
  observesCardPurchases,
  repeatedCardPaymentIds,
  settledCardPaymentIds,
} from "./card-payment.js";
import { isMoneyPutAway, ownTransferDestination } from "./own-account-transfer.js";

type RecognitionAccount = {
  currencyCode: string | null;
  id: string;
  includeInPlanning: boolean;
  kind: "cash" | "debt" | "investment" | "other";
  ownershipShareBps: number | null;
  ownershipType: "individual" | "joint" | "unknown";
  /** Present on ledger rows; absent leaves a destination named by the bank unrecognized. */
  providerAccountMask?: string | null;
  providerItemRecordId?: string | null;
  /** Present on ledger rows; absent means card purchases are not known to be observed. */
  providerType?: string | null;
  status?: string | null;
};

type RecognitionTransaction = {
  accountId: string;
  amount: number;
  category: string | null;
  /** Present on ledger rows; absent leaves provider-labelled card payments unrecognized. */
  categorySource?: string | null;
  currencyCode: string | null;
  direction: "expense" | "income" | "transfer";
  id: string;
  /** Present with `providerCategory` when the bank's wording can name an own account. */
  merchant?: string | null;
  pending: boolean;
  pendingTransactionId: string | null;
  providerCategory?: string | null;
  providerCategoryDetailed?: string | null;
  providerDirection: "expense" | "income" | null;
  providerTransactionId: string | null;
  reconciliationStatus: "candidate" | "confirmed" | "matched" | "not_applicable";
  transactionDate: string;
  transferGroupId: string | null;
  userId: string;
};

type RecognitionRelationship = {
  createdAt: string;
  eventId: string;
  eventUserId: string;
  id: string;
  provenance: {
    actorType: "agent" | "system" | "user";
    maintenanceRunId?: string;
  };
  provenanceValidated: boolean;
  relationship: "duplicate" | "refund" | "reimbursement" | "reversal" | "split" | "transfer";
  transactionIds: string[];
  userId: string;
};

type ReimbursementProjection = ReimbursementAllocationProjection & {
  id: string;
};

type ReimbursementMatch = {
  amount: number;
  creditTransactionId: string;
  reimbursementId: string;
};

export type FinanceRecognitionQualification = {
  code:
    | "allocation_evidence_unresolved"
    | "allocation_sum_mismatch"
    | "ownership_unknown"
    | "reimbursement_allocation_unresolved"
    | "transfer_evidence_incomplete"
    | "transfer_direction_unknown"
    | "unsupported_currency";
  sourceIds: string[];
};

export type FinanceActivityRecognition = {
  grossPostedExpenseCents: number;
  investmentContributionsCents: number;
  observedIncomeCents: number;
  pendingExposureCents: number;
  postedSpendCents: number;
  qualifications: FinanceRecognitionQualification[];
  refundCreditsCents: number;
  reimbursementExpectedCents: number;
  reimbursementOutstandingCents: number;
  reimbursementReceivedCents: number;
};

/** Refunds reduce personal cost when the credit posts, even if the purchase was in an earlier period. */
export function netPostedSpendCents(activity: FinanceActivityRecognition) {
  return activity.postedSpendCents - activity.refundCreditsCents;
}

export type RecognitionInput = {
  accounts: RecognitionAccount[];
  /** Every account the person has, so a destination two of them could match stays unproven. */
  ownAccounts?: RecognitionAccount[];
  allocations: AllocationProjection[];
  matches: ReimbursementMatch[];
  relationships: RecognitionRelationship[];
  reimbursements: ReimbursementProjection[];
  transactions: RecognitionTransaction[];
  userId: string;
  /** A selection limits monetary contributions, not the supporting ledger.
   * A receipt on an unselected card can still settle a selected payment. */
  period?: { from: string; through: string; accountIds?: readonly string[] };
};

function direction(transaction: RecognitionTransaction) {
  return transaction.providerDirection ?? transaction.direction;
}

function ownedCents(amount: number, account: RecognitionAccount): number {
  if (account.ownershipType === "unknown" || account.ownershipShareBps === null) return amount;
  return Math.round((amount * account.ownershipShareBps) / 10_000);
}

function recognizedCurrency(
  transaction: RecognitionTransaction,
  account: RecognitionAccount,
): boolean {
  return (transaction.currencyCode ?? account.currencyCode) === "USD";
}

export function movementDirection(
  transaction: Pick<RecognitionTransaction, "providerDirection" | "direction">,
): "expense" | "income" | null {
  return (
    transaction.providerDirection ??
    (transaction.direction === "transfer" ? null : transaction.direction)
  );
}

function transferContribution(
  transactionIds: readonly string[],
  transactionById: ReadonlyMap<string, RecognitionTransaction>,
  accountById: ReadonlyMap<string, RecognitionAccount>,
  period?: RecognitionInput["period"],
): { amount: number; complete: boolean; directionKnown: boolean } {
  let cashOut = 0;
  let investmentIn = 0;
  let directionKnown = true;
  let rawIn = 0;
  let rawOut = 0;
  const from = new Set<string>();
  const to = new Set<string>();
  let incoming = 0;
  let outgoing = 0;
  let supported =
    transactionIds.length >= 2 && new Set(transactionIds).size === transactionIds.length;
  for (const id of transactionIds) {
    const transaction = transactionById.get(id);
    const account = transaction ? accountById.get(transaction.accountId) : undefined;
    if (
      !transaction ||
      transaction.pending ||
      !account?.includeInPlanning ||
      !recognizedCurrency(transaction, account)
    ) {
      supported = false;
      continue;
    }
    const transactionDirection = movementDirection(transaction);
    if (transactionDirection === null) {
      directionKnown = false;
      continue;
    }
    const amount = ownedCents(transaction.amount, account);
    if (transactionDirection === "expense") {
      rawOut += transaction.amount;
      from.add(transaction.accountId);
      outgoing += amount;
      if (account.kind === "cash") cashOut += amount;
    } else {
      rawIn += transaction.amount;
      to.add(transaction.accountId);
      incoming += amount;
      if (account.kind === "investment" && inRecognitionPeriod(transaction, period))
        investmentIn += amount;
    }
  }
  return {
    amount: Math.min(cashOut, investmentIn),
    complete:
      supported &&
      directionKnown &&
      incoming > 0 &&
      outgoing > 0 &&
      rawIn === rawOut &&
      ![...from].some((id) => to.has(id)),
    directionKnown,
  };
}

/**
 * A payment that never went through: the bank put all of it back in the account it left. Neither
 * side is spending or income in any month. A shop's refund is different, because the purchase
 * happened, so it still comes off spending on the day it arrives.
 */
function paymentCameBack(
  link: RecognitionRelationship,
  transactionById: ReadonlyMap<string, RecognitionTransaction>,
): boolean {
  const rows = link.transactionIds.flatMap((id) => transactionById.get(id) ?? []);
  if (rows.length !== link.transactionIds.length || rows.some((row) => row.pending)) return false;
  if (new Set(rows.map((row) => row.accountId)).size !== 1) return false;
  const credits = rows.filter((row) => direction(row) === "income");
  const debits = rows.filter((row) => direction(row) === "expense");
  const total = (items: typeof rows) => items.reduce((sum, row) => sum + row.amount, 0);
  return (
    credits.length > 0 &&
    credits.length + debits.length === rows.length &&
    total(credits) === total(debits) &&
    // A refund link counts only when the bank calls the credit a transfer, not a shop's refund.
    (link.relationship === "reversal" || credits.every((row) => row.direction === "transfer"))
  );
}

function relationshipSetKey(transactionIds: readonly string[]): string {
  return [...new Set(transactionIds)].toSorted().join(":");
}

function isLaterRelationship(
  candidate: RecognitionRelationship,
  current: RecognitionRelationship,
): boolean {
  return (
    candidate.createdAt > current.createdAt ||
    (candidate.createdAt === current.createdAt && candidate.id > current.id)
  );
}

function currentRelationships(
  input: RecognitionInput,
  transactionById: ReadonlyMap<string, RecognitionTransaction>,
): RecognitionRelationship[] {
  const trusted = input.relationships.filter(
    (relationship) =>
      relationship.userId === input.userId &&
      relationship.eventUserId === input.userId &&
      relationship.provenanceValidated &&
      relationship.transactionIds.every((id) => {
        const transaction = transactionById.get(id);
        return !transaction || transaction.userId === input.userId;
      }),
  );
  const byEvent = new Map<string, RecognitionRelationship>();
  for (const relationship of trusted) {
    const current = byEvent.get(relationship.eventId);
    if (!current || isLaterRelationship(relationship, current)) {
      byEvent.set(relationship.eventId, relationship);
    }
  }
  const byTransactions = new Map<string, RecognitionRelationship>();
  for (const relationship of byEvent.values()) {
    const key = relationshipSetKey(relationship.transactionIds);
    const current = byTransactions.get(key);
    if (!current || isLaterRelationship(relationship, current)) {
      byTransactions.set(key, relationship);
    }
  }
  return [...byTransactions.values()].toSorted(
    (left, right) =>
      left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
}

/** Reuse canonical current/trusted relationship selection for qualification attribution. */
export function resolveFinanceCurrentRelationships(input: Omit<RecognitionInput, "period">) {
  return currentRelationships(input, new Map(input.transactions.map((row) => [row.id, row])));
}

function addCents(map: Map<string, number>, id: string, amount: number): void {
  map.set(id, (map.get(id) ?? 0) + amount);
}

/**
 * Canonical, API-owned recognition oracle. Position producers map its detailed
 * qualifications to the shared validating MoneyFact reason codes.
 */
export type FinanceResolvedSpendingEvidence = {
  cardPayments: ReadonlySet<string>;
  excludedTransactionIds: ReadonlySet<string>;
  transferTransactionIds: ReadonlySet<string>;
  refundTransactionIds: ReadonlySet<string>;
  /** Refund credit to the purchase it pays back, when exactly one is linked. */
  refundedPurchaseByCredit: ReadonlyMap<string, string>;
  /** Internal hold IDs. Provider identifiers are unique only within an account. */
  replacedPendingIds: ReadonlySet<string>;
  matchedByCredit: ReadonlyMap<string, number>;
  relationshipReimbursementByCredit: ReadonlyMap<string, number>;
  relationshipReimbursementByExpense: ReadonlyMap<string, number>;
};

/** Both lists must come from the same owner. Resolve account-local provider IDs
 * once so callers always compare the same internal transaction IDs. */
export function replacedPendingTransactionIds(
  holds: readonly Pick<RecognitionTransaction, "accountId" | "providerTransactionId" | "id">[],
  postings: readonly Pick<RecognitionTransaction, "accountId" | "pendingTransactionId">[],
) {
  const postedByAccount = new Map<string, Set<string>>();
  for (const row of postings) {
    if (!row.pendingTransactionId) continue;
    const ids = postedByAccount.get(row.accountId) ?? new Set<string>();
    ids.add(row.pendingTransactionId);
    postedByAccount.set(row.accountId, ids);
  }
  return new Set(
    holds.flatMap((row) =>
      row.providerTransactionId &&
      postedByAccount.get(row.accountId)?.has(row.providerTransactionId)
        ? [row.id]
        : [],
    ),
  );
}

/** Recognition receives calendar days in the owner’s planning zone. */
export function inRecognitionPeriod(
  transaction: Pick<RecognitionTransaction, "transactionDate" | "accountId">,
  period?: RecognitionInput["period"],
) {
  return (
    !period ||
    ((!period.accountIds || period.accountIds.includes(transaction.accountId)) &&
      transaction.transactionDate >= period.from &&
      transaction.transactionDate <= period.through)
  );
}

export function recognizeFinanceActivity(input: RecognitionInput): FinanceActivityRecognition {
  return recognize(input).recognition;
}

/** Resolve identities across the entire evidence snapshot, before any Spending filters. */
export function resolveFinanceSpendingEvidence(input: Omit<RecognitionInput, "period">) {
  const snapshot: RecognitionInput = { ...input };
  delete snapshot.period;
  const { evidence, recognition } = recognize(snapshot);
  return { evidence, qualifications: recognition.qualifications };
}

function recognize(input: RecognitionInput): {
  evidence: FinanceResolvedSpendingEvidence;
  recognition: FinanceActivityRecognition;
} {
  const accountById = new Map(input.accounts.map((account) => [account.id, account]));
  const transactions = input.transactions.filter(
    (transaction) => transaction.userId === input.userId,
  );
  const selected = (id: string) =>
    !input.period?.accountIds || input.period.accountIds.includes(id);
  const inPeriod = (transaction: RecognitionTransaction) =>
    inRecognitionPeriod(transaction, input.period);
  const transactionById = new Map(transactions.map((transaction) => [transaction.id, transaction]));
  const activeAllocations = activeAllocationsByTransaction(input.allocations);
  const activeAllocationAccount = new Map(
    input.allocations.flatMap((allocation) => {
      if (allocation.state !== "active") return [];
      const transaction = transactionById.get(allocation.transactionId);
      const account = transaction ? accountById.get(transaction.accountId) : undefined;
      return transaction && account?.includeInPlanning && recognizedCurrency(transaction, account)
        ? [[allocation.id, account] as const]
        : [];
    }),
  );
  const allocationById = new Map(input.allocations.map((row) => [row.id, row]));
  const matchedClaims = new Set(input.matches.map((match) => match.reimbursementId));
  const validReimbursementIds = new Set(
    input.reimbursements
      .filter((reimbursement) => activeAllocationAccount.has(reimbursement.allocationId))
      .map((reimbursement) => reimbursement.id),
  );
  const receivedByAllocation = new Map<string, number>();
  for (const reimbursement of input.reimbursements) {
    if (validReimbursementIds.has(reimbursement.id))
      addCents(receivedByAllocation, reimbursement.allocationId, reimbursement.receivedAmount);
  }
  const matchedByCredit = matchedReimbursementCentsByCredit(
    input.matches.filter((match) => validReimbursementIds.has(match.reimbursementId)),
  );
  const replacedPendingIds = replacedPendingTransactionIds(
    transactions.filter((row) => row.pending),
    transactions.filter(
      (row) => !row.pending && (!input.period || row.transactionDate <= input.period.through),
    ),
  );
  const excludedTransactionIds = new Set<string>();
  const transferTransactionIds = new Set<string>();
  const transferDirectionUnknown = new Set<string>();
  const transferEvidenceIncomplete = new Set<string>();
  const refundTransactionIds = new Set<string>();
  const refundedPurchaseByCredit = new Map<string, string>();
  const reimbursementRelationships: RecognitionRelationship[] = [];
  const recognizedTransferSets = new Set<string>();
  let investmentContributionsCents = 0;
  const relationships = currentRelationships(input, transactionById);
  const recognizeTransfer = (sourceId: string, transactionIds: readonly string[]) => {
    // Off-scope transfers still reserve their legs against automatic
    // settlement. Only a relevant transfer can affect the selected totals.
    const relevant =
      !input.period ||
      transactionIds.some((id) => {
        const transaction = transactionById.get(id);
        return transaction !== undefined && inPeriod(transaction);
      });
    const key = relationshipSetKey(transactionIds);
    if (recognizedTransferSets.has(key)) return;
    recognizedTransferSets.add(key);
    const contribution = transferContribution(
      transactionIds,
      transactionById,
      accountById,
      input.period,
    );
    if (relevant && !contribution.directionKnown) transferDirectionUnknown.add(sourceId);
    if (
      !contribution.complete ||
      transactionIds.some((id) => transferTransactionIds.has(id) || matchedByCredit.has(id))
    ) {
      if (relevant) transferEvidenceIncomplete.add(sourceId);
      return;
    }
    for (const id of transactionIds) transferTransactionIds.add(id);
    if (relevant) investmentContributionsCents += contribution.amount;
  };
  // Only one copy of a duplicate counts, so keep the one whose category or split says the most.
  const categoryRank = (row: RecognitionTransaction) =>
    row.categorySource === "user"
      ? 0
      : row.category !== null || activeAllocations.get(row.id)?.length
        ? 1
        : 2;
  for (const relationship of relationships) {
    if (relationship.relationship === "split") {
      const [parent] = relationship.transactionIds;
      if (parent && relationship.transactionIds.every((id) => transactionById.has(id))) {
        excludedTransactionIds.add(parent);
      }
    }
    if (relationship.relationship === "duplicate") {
      const representative = relationship.transactionIds
        .flatMap((id) => {
          const transaction = transactionById.get(id);
          const account = transaction ? accountById.get(transaction.accountId) : undefined;
          return transaction &&
            account?.includeInPlanning &&
            recognizedCurrency(transaction, account)
            ? [transaction]
            : [];
        })
        .toSorted(
          (left, right) =>
            Number(left.pending) - Number(right.pending) ||
            categoryRank(left) - categoryRank(right) ||
            left.id.localeCompare(right.id),
        )[0]?.id;
      for (const duplicate of relationship.transactionIds) {
        if (representative && duplicate !== representative) excludedTransactionIds.add(duplicate);
      }
    }
    if (relationship.relationship === "transfer") {
      recognizeTransfer(relationship.eventId, relationship.transactionIds);
    }
    if (relationship.relationship === "refund" || relationship.relationship === "reversal") {
      const purchases = relationship.transactionIds.filter((id) => {
        const row = transactionById.get(id);
        return row && direction(row) === "expense";
      });
      if (paymentCameBack(relationship, transactionById)) {
        for (const id of relationship.transactionIds) excludedTransactionIds.add(id);
        continue;
      }
      for (const id of relationship.transactionIds) {
        refundTransactionIds.add(id);
        const [purchase] = purchases;
        if (purchase && purchases.length === 1 && id !== purchase)
          refundedPurchaseByCredit.set(id, purchase);
      }
    }
    if (relationship.relationship === "reimbursement") {
      reimbursementRelationships.push(relationship);
    }
  }
  const reconciledTransferGroups = new Map<string, string[]>();
  for (const transaction of transactions) {
    if (
      transaction.direction !== "transfer" ||
      !transaction.transferGroupId ||
      (transaction.reconciliationStatus !== "matched" &&
        transaction.reconciliationStatus !== "confirmed")
    ) {
      continue;
    }
    const ids = reconciledTransferGroups.get(transaction.transferGroupId) ?? [];
    ids.push(transaction.id);
    reconciledTransferGroups.set(transaction.transferGroupId, ids);
  }
  for (const [groupId, ids] of reconciledTransferGroups) recognizeTransfer(groupId, ids);

  // A payment linked to a copy of the card that is out of the plan or gone, such as one left
  // behind by a reconnection, still agrees it was a card payment. The live card's receipt can settle it.
  const linkedPayments = new Set(
    relationships.flatMap((item) =>
      item.relationship === "transfer" &&
      !item.transactionIds.some((id) => transferTransactionIds.has(id)) &&
      item.transactionIds.some((id) => {
        const row = transactionById.get(id);
        const account = row && accountById.get(row.accountId);
        return (
          !row ||
          (account?.kind === "debt" &&
            account.providerType === "credit" &&
            !account.includeInPlanning)
        );
      })
        ? item.transactionIds
        : [],
    ),
  );
  const explicitLegs = new Set(
    relationships.flatMap((item) => item.transactionIds).filter((id) => !linkedPayments.has(id)),
  );
  // A split intentionally leaves the parent category blank. The explicit
  // breakdown or reimbursable share must win over a bank's payment label,
  // even when a card receives the same amount later.
  const hasPurchaseBreakdown = (id: string) => {
    const allocations = activeAllocations.get(id);
    return (
      !!allocations &&
      (allocations.length > 1 || allocations.some((item) => item.treatment === "reimbursable"))
    );
  };
  const planned = transactions
    .filter((row) => accountById.get(row.accountId)?.includeInPlanning)
    .map((row) => ({
      ...row,
      currencyCode: row.currencyCode ?? accountById.get(row.accountId)?.currencyCode ?? null,
      linkedPayment: linkedPayments.has(row.id),
    }));
  const undecided = (row: { id: string }) =>
    !explicitLegs.has(row.id) && !hasPurchaseBreakdown(row.id) && !matchedByCredit.has(row.id);
  const cardPayments = settledCardPaymentIds(
    planned.filter((row) => undecided(row) && !transferTransactionIds.has(row.id)),
    new Set(input.accounts.filter(observesCardPurchases).map((account) => account.id)),
  );
  for (const id of repeatedCardPaymentIds(
    planned.filter((row) => transferTransactionIds.has(row.id) || undecided(row)),
    (id) => transferTransactionIds.has(id) || cardPayments.has(id),
  ))
    cardPayments.add(id);
  for (const id of cardPayments) excludedTransactionIds.add(id);
  // Some banks report only the sending side of a move between the person's own accounts,
  // so it can never be paired. The bank's own wording still proves where the money went.
  for (const row of transactions) {
    if (
      movementDirection(row) !== "expense" ||
      explicitLegs.has(row.id) ||
      hasPurchaseBreakdown(row.id) ||
      excludedTransactionIds.has(row.id) ||
      transferTransactionIds.has(row.id)
    )
      continue;
    const source = accountById.get(row.accountId);
    const destination = ownTransferDestination(row, source, input.ownAccounts ?? input.accounts);
    const invested = destination
      ? destination.kind === "investment"
      : row.providerCategoryDetailed === "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS";
    if (!source || (!destination && !isMoneyPutAway(row, source))) continue;
    transferTransactionIds.add(row.id);
    if (
      !row.pending &&
      source.kind === "cash" &&
      invested &&
      recognizedCurrency(row, source) &&
      inPeriod(row)
    )
      investmentContributionsCents += ownedCents(row.amount, source);
  }

  const relationshipReimbursementByCredit = new Map<string, number>();
  const relationshipReimbursementByExpense = new Map<string, number>();
  let relationshipReimbursementReceivedCents = 0;
  for (const relationship of reimbursementRelationships) {
    const related = relationship.transactionIds
      .map((id) => transactionById.get(id))
      .filter((transaction): transaction is RecognitionTransaction => transaction !== undefined);
    if (related.length !== relationship.transactionIds.length) continue;
    const expenses = related
      .filter(
        (transaction) =>
          movementDirection(transaction) === "expense" &&
          !transaction.pending &&
          !excludedTransactionIds.has(transaction.id) &&
          !transferTransactionIds.has(transaction.id) &&
          activeAllocations.get(transaction.id)?.length !== 0,
      )
      .toSorted((left, right) => left.id.localeCompare(right.id));
    const credits = related
      .filter(
        (transaction) =>
          movementDirection(transaction) === "income" &&
          !transaction.pending &&
          !excludedTransactionIds.has(transaction.id) &&
          !transferTransactionIds.has(transaction.id),
      )
      .toSorted((left, right) => left.id.localeCompare(right.id));
    if (expenses.length === 0 || credits.length === 0) continue;
    const expenseCapacity = expenses.map((transaction) => {
      const account = accountById.get(transaction.accountId);
      return {
        id: transaction.id,
        value:
          account?.includeInPlanning && recognizedCurrency(transaction, account)
            ? Math.max(
                0,
                ownedCents(transaction.amount, account) -
                  ownedCents(
                    (activeAllocations.get(transaction.id) ?? []).reduce(
                      (total, allocation) => total + (receivedByAllocation.get(allocation.id) ?? 0),
                      0,
                    ),
                    account,
                  ) -
                  (relationshipReimbursementByExpense.get(transaction.id) ?? 0),
              )
            : 0,
      };
    });
    const creditCapacity = credits.map((transaction) => {
      const account = accountById.get(transaction.accountId);
      const unmatched = Math.max(
        0,
        transaction.amount - (matchedByCredit.get(transaction.id) ?? 0),
      );
      return {
        id: transaction.id,
        value:
          account?.includeInPlanning && recognizedCurrency(transaction, account)
            ? Math.max(
                0,
                ownedCents(unmatched, account) -
                  (relationshipReimbursementByCredit.get(transaction.id) ?? 0),
              )
            : 0,
      };
    });
    let remaining = Math.min(
      expenseCapacity.reduce((total, item) => total + item.value, 0),
      creditCapacity.reduce((total, item) => total + item.value, 0),
    );
    const recognized = remaining;
    for (const item of expenseCapacity) {
      const amount = Math.min(item.value, remaining);
      addCents(relationshipReimbursementByExpense, item.id, amount);
      const expense = transactionById.get(item.id);
      if (expense && selected(expense.accountId)) relationshipReimbursementReceivedCents += amount;
      remaining -= amount;
    }
    remaining = recognized;
    for (const item of creditCapacity) {
      const amount = Math.min(item.value, remaining);
      addCents(relationshipReimbursementByCredit, item.id, amount);
      remaining -= amount;
    }
  }

  const evidence: FinanceResolvedSpendingEvidence = {
    cardPayments,
    excludedTransactionIds,
    transferTransactionIds,
    refundTransactionIds,
    refundedPurchaseByCredit,
    replacedPendingIds,
    matchedByCredit,
    relationshipReimbursementByCredit,
    relationshipReimbursementByExpense,
  };

  const unknownOwnershipIds = input.accounts
    .filter(
      (account) =>
        selected(account.id) && account.includeInPlanning && account.ownershipType === "unknown",
    )
    .map((account) => account.id)
    .toSorted();
  const unsupportedCurrencyIds = new Set<string>();
  const allocationMismatchIds = new Set<string>();
  const unresolvedAllocationTransactionIds = new Set(
    [...activeAllocations.entries()]
      .filter(([transactionId, allocations]) => {
        const transaction = transactionById.get(transactionId);
        return allocations.length === 0 && transaction !== undefined && inPeriod(transaction);
      })
      .map(([transactionId]) => transactionId),
  );
  const unresolvedReimbursementIds = new Set<string>();
  const reimbursementByAccount = new Map<
    string,
    { account: RecognitionAccount; expected: number; received: number }
  >();
  for (const reimbursement of input.reimbursements) {
    const account = activeAllocationAccount.get(reimbursement.allocationId);
    if (!account) {
      const allocation = allocationById.get(reimbursement.allocationId);
      // A zero-receipt cancellation is history when a new split replaced it.
      // Any surviving match, missing parent or missing replacement still needs review.
      if (
        allocation?.state === "invalidated" &&
        reimbursement.status === "cancelled" &&
        reimbursement.receivedAmount === 0 &&
        !matchedClaims.has(reimbursement.id) &&
        transactionById.has(allocation.transactionId) &&
        activeAllocations.get(allocation.transactionId)?.length
      )
        continue;
      const transaction = allocation ? transactionById.get(allocation.transactionId) : undefined;
      if (!transaction || inPeriod(transaction)) unresolvedReimbursementIds.add(reimbursement.id);
      continue;
    }
    if (!selected(account.id)) continue;
    const totals = reimbursementByAccount.get(account.id) ?? {
      account,
      expected: 0,
      received: 0,
    };
    totals.expected +=
      reimbursement.status === "cancelled"
        ? reimbursement.receivedAmount
        : reimbursement.expectedAmount;
    totals.received += reimbursement.receivedAmount;
    reimbursementByAccount.set(account.id, totals);
  }
  const reimbursementExpectedCents =
    [...reimbursementByAccount.values()].reduce(
      (total, item) => total + ownedCents(item.expected, item.account),
      0,
    ) + relationshipReimbursementReceivedCents;
  const reimbursementReceivedCents =
    [...reimbursementByAccount.values()].reduce(
      (total, item) => total + ownedCents(item.received, item.account),
      0,
    ) + relationshipReimbursementReceivedCents;
  let grossPostedExpenseCents = 0;
  let observedIncomeCents = 0;
  let pendingExposureCents = 0;
  let postedSpendCents = 0;
  let refundCreditsCents = 0;

  for (const transaction of transactions) {
    if (!inPeriod(transaction)) continue;
    const account = accountById.get(transaction.accountId);
    if (!account?.includeInPlanning || excludedTransactionIds.has(transaction.id)) continue;
    if (replacedPendingIds.has(transaction.id)) continue;
    if (!recognizedCurrency(transaction, account)) {
      unsupportedCurrencyIds.add(transaction.id);
      continue;
    }
    if (transferTransactionIds.has(transaction.id)) continue;

    const transactionDirection = direction(transaction);
    const ownedAmount = ownedCents(transaction.amount, account);
    const allocations = activeAllocations.get(transaction.id);
    const allocatedAmount = allocations?.reduce(
      (total, allocation) => total + allocation.amount,
      0,
    );
    if (allocations && allocations.length > 0 && allocatedAmount !== transaction.amount) {
      allocationMismatchIds.add(transaction.id);
    }
    const allocatedPersonalAmount = personalAllocationCents(
      transaction.id,
      transaction.amount,
      activeAllocations,
      receivedByAllocation,
    );
    const unallocatedAmount =
      allocations && allocations.length > 0 && allocatedAmount !== undefined
        ? Math.max(0, transaction.amount - allocatedAmount)
        : 0;
    const personalAmount = ownedCents(allocatedPersonalAmount + unallocatedAmount, account);
    if (transaction.pending) {
      if (transactionDirection === "expense") pendingExposureCents += ownedAmount;
      continue;
    }
    if (transactionDirection === "expense") {
      grossPostedExpenseCents += ownedAmount;
      postedSpendCents += Math.max(
        0,
        personalAmount - (relationshipReimbursementByExpense.get(transaction.id) ?? 0),
      );
      continue;
    }
    if (transactionDirection !== "income") continue;
    const matched =
      ownedCents(matchedByCredit.get(transaction.id) ?? 0, account) +
      (relationshipReimbursementByCredit.get(transaction.id) ?? 0);
    if (refundTransactionIds.has(transaction.id)) {
      refundCreditsCents += Math.max(0, ownedAmount - matched);
    } else {
      observedIncomeCents += Math.max(0, ownedAmount - matched);
    }
  }

  const qualifications: FinanceRecognitionQualification[] = [];
  if (unknownOwnershipIds.length > 0) {
    qualifications.push({ code: "ownership_unknown", sourceIds: unknownOwnershipIds });
  }
  if (unsupportedCurrencyIds.size > 0) {
    qualifications.push({
      code: "unsupported_currency",
      sourceIds: [...unsupportedCurrencyIds].toSorted(),
    });
  }
  if (allocationMismatchIds.size > 0) {
    qualifications.push({
      code: "allocation_sum_mismatch",
      sourceIds: [...allocationMismatchIds].toSorted(),
    });
  }
  if (unresolvedAllocationTransactionIds.size > 0) {
    qualifications.push({
      code: "allocation_evidence_unresolved",
      sourceIds: [...unresolvedAllocationTransactionIds].toSorted(),
    });
  }
  if (unresolvedReimbursementIds.size > 0) {
    qualifications.push({
      code: "reimbursement_allocation_unresolved",
      sourceIds: [...unresolvedReimbursementIds].toSorted(),
    });
  }
  if (transferEvidenceIncomplete.size > 0) {
    qualifications.push({
      code: "transfer_evidence_incomplete",
      sourceIds: [...transferEvidenceIncomplete].toSorted(),
    });
  }
  if (transferDirectionUnknown.size > 0) {
    qualifications.push({
      code: "transfer_direction_unknown",
      sourceIds: [...transferDirectionUnknown].toSorted(),
    });
  }

  return {
    evidence,
    recognition: {
      grossPostedExpenseCents,
      investmentContributionsCents,
      observedIncomeCents,
      pendingExposureCents,
      postedSpendCents,
      qualifications,
      refundCreditsCents,
      reimbursementExpectedCents,
      reimbursementOutstandingCents: Math.max(
        0,
        reimbursementExpectedCents - reimbursementReceivedCents,
      ),
      reimbursementReceivedCents,
    },
  };
}
