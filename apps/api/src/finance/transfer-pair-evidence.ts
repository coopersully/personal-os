import { createHash } from "node:crypto";
import {
  auditEvents,
  financeAccounts,
  financeProviderItems,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import type { FinanceTransferPairDecision } from "@personal-os/domain";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { lockReimbursementTopology } from "../finance-reimbursement-locks.js";
import { isSoFiVaultTransfer } from "../finance-service.js";
import { isFinanceAccountSourceCurrent } from "./account-source-current.js";
import type { FinanceTransaction } from "./context.js";
import { assertTransferLegsAvailable } from "./ledger-relationships.js";
import { ownerTransactionColumns } from "./posting-day.js";

/** Exact candidate evidence; owner confirmation is required before treating a candidate as a transfer. */
export async function readTransferPairEvidence(
  tx: Pick<FinanceTransaction, "select" | "execute">,
  userId: string,
  decision: FinanceTransferPairDecision,
  at: Date,
  lock: boolean,
) {
  if (lock) await lockReimbursementTopology(tx, userId);
  const accountsQuery = tx
    .select()
    .from(financeAccounts)
    .where(eq(financeAccounts.userId, userId))
    .orderBy(financeAccounts.id);
  const accounts = await (lock ? accountsQuery.for("update") : accountsQuery);
  const pairQuery = tx
    .select(ownerTransactionColumns(userId))
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.userId, userId),
        inArray(financeTransactions.id, [
          decision.transactionId,
          decision.counterpartTransactionId,
        ]),
      ),
    )
    .orderBy(financeTransactions.id);
  const pair = await (lock ? pairQuery.for("update") : pairQuery);
  const left = pair.find((row) => row.id === decision.transactionId);
  const right = pair.find((row) => row.id === decision.counterpartTransactionId);
  if (!left || !right) throw new AppError("not_found", "A transfer transaction was not found.");
  if (
    left.contextualRevision.toString() !== decision.expectedTransactionRevision ||
    left.updatedAt.toISOString() !== decision.expectedTransactionUpdatedAt ||
    right.contextualRevision.toString() !== decision.expectedCounterpartRevision ||
    right.updatedAt.toISOString() !== decision.expectedCounterpartUpdatedAt
  )
    throw new AppError("conflict", "The transfer pair changed; prepare a new preview.");
  const candidatesQuery = tx
    .select(ownerTransactionColumns(userId))
    .from(financeTransactions)
    .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.amount, left.amount)))
    .orderBy(financeTransactions.id)
    .limit(1001);
  const candidates = await (lock ? candidatesQuery.for("share") : candidatesQuery);
  if (candidates.length > 1000)
    throw new AppError("conflict", "Counterpart evidence exceeds the qualification bound.", {
      qualificationReason: "counterpart_evidence_limit",
    });
  const items = await tx
    .select()
    .from(financeProviderItems)
    .where(eq(financeProviderItems.userId, userId));
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const providerTransfer = (row: typeof left) => {
    const expected = row.providerDirection === "income" ? "TRANSFER_IN" : "TRANSFER_OUT";
    return (
      row.providerCategory === expected &&
      (row.providerCategoryDetailed === null ||
        row.providerCategoryDetailed === expected ||
        row.providerCategoryDetailed === `${expected}_ACCOUNT_TRANSFER`)
    );
  };
  // Some internal moves carry a transfer category whose detail names a savings or other
  // transfer rather than an account transfer: a round-up from checking into a vault is
  // TRANSFER_OUT_SAVINGS on the checking leg and TRANSFER_IN_SAVINGS or
  // TRANSFER_IN_OTHER_TRANSFER_IN on the vault leg. These details also describe moves to
  // outside parties, so they are a hint only, never provider transfer evidence on their own:
  // the pair must also share one provider connection (see `corroborated`). Peer-to-peer
  // app, deposit, wire, withdrawal and investment details are never accepted here.
  const internalTransferHint = (row: typeof left) => {
    const expected = row.providerDirection === "income" ? "TRANSFER_IN" : "TRANSFER_OUT";
    return (
      row.providerCategory === expected &&
      (row.providerCategoryDetailed === `${expected}_SAVINGS` ||
        row.providerCategoryDetailed === `${expected}_OTHER_${expected}`)
    );
  };
  // A bank vault movement ("To Tithes Vault", "From Rent & Utilities Vault") names the
  // movement itself, while its provider category describes the vault's purpose (rent,
  // giving). It is transfer evidence only inside one provider connection, where both
  // legs come from the same bank's signed records, and only when its wording agrees with
  // the signed direction.
  const vaultMovement = (row: typeof left) => {
    const item = accountById.get(row.accountId)?.providerItemRecordId;
    const wording = /^\s*(to|from)\b/i.exec(row.merchant)?.[1]?.toLowerCase();
    return (
      !!item &&
      isSoFiVaultTransfer(row.merchant) &&
      ((wording === "to" && row.providerDirection === "expense") ||
        (wording === "from" && row.providerDirection === "income"))
    );
  };
  // Legacy heuristics marked single legs "confirmed" without binding a counterpart. A
  // confirmation receipt binds the leg it names (as the confirmed leg or as its counterpart)
  // while that leg still has the receipt's revision; an exact undo moves the revision on and
  // releases it. A receipt without pair details stays binding. An unbound legacy
  // confirmation stays available for the owner to pair.
  const revisionById = new Map(
    candidates.map((row) => [row.id, row.contextualRevision.toString()]),
  );
  const confirmedIds = candidates
    .filter((row) => row.reconciliationStatus === "confirmed")
    .map((row) => row.id);
  const receipts = !confirmedIds.length
    ? []
    : await tx
        .select({ transactionId: auditEvents.entityId, after: auditEvents.after })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.userId, userId),
            eq(auditEvents.action, "finance.transfer_confirmed"),
            eq(auditEvents.entityType, "finance_transaction"),
            or(
              inArray(auditEvents.entityId, confirmedIds),
              inArray(
                sql<string>`${auditEvents.after}->'confirmedTransferPair'->>'counterpartTransactionId'`,
                confirmedIds,
              ),
            ),
          ),
        );
  const bound = new Set<string>();
  for (const receipt of receipts) {
    const pair = receipt.after?.confirmedTransferPair as
      | {
          transactionRevision?: unknown;
          counterpartTransactionId?: unknown;
          counterpartRevision?: unknown;
        }
      | undefined;
    if (!pair || typeof pair !== "object") {
      bound.add(receipt.transactionId);
      continue;
    }
    if (revisionById.get(receipt.transactionId) === pair.transactionRevision)
      bound.add(receipt.transactionId);
    if (
      typeof pair.counterpartTransactionId === "string" &&
      revisionById.get(pair.counterpartTransactionId) === pair.counterpartRevision
    )
      bound.add(pair.counterpartTransactionId);
  }
  const eligible = (row: typeof left) =>
    !row.pending &&
    row.amount > 0 &&
    row.currencyCode === "USD" &&
    !!row.providerDirection &&
    !row.transferGroupId &&
    row.reconciliationStatus !== "matched" &&
    (row.reconciliationStatus !== "confirmed" || !bound.has(row.id)) &&
    (providerTransfer(row) || vaultMovement(row) || internalTransferHint(row));
  const sameConnection = (row: typeof left, other: typeof left) => {
    const item = accountById.get(row.accountId)?.providerItemRecordId;
    return !!item && item === accountById.get(other.accountId)?.providerItemRecordId;
  };
  const corroborated = (row: typeof left, other: typeof left) =>
    (providerTransfer(row) || sameConnection(row, other)) &&
    (providerTransfer(other) || sameConnection(row, other));
  const counterparts = (row: typeof left) =>
    candidates.filter(
      (other) =>
        eligible(other) &&
        other.id !== row.id &&
        other.accountId !== row.accountId &&
        other.providerDirection !== row.providerDirection &&
        corroborated(row, other) &&
        Math.abs(Date.parse(other.transactionDate) - Date.parse(row.transactionDate)) <=
          3 * 86400000,
    );
  // Repeated bank movements (round-ups into a vault, two identical same-day moves between
  // checking and savings) leave several counterparts that are interchangeable: pairing any
  // one with any other gives the same ledger. Accept the requested pair only when both
  // legs share one provider connection, every candidate on each side shares the requested
  // leg's account, signed direction, amount, currency and posting date, and the group is
  // closed: every leg on one side sees exactly the other side's legs as its counterparts.
  // A closed group is complete bipartite, so any 1:1 choice keeps the most legs pairable
  // and a surplus leg stays unpaired under every choice.
  const ids = (rows: (typeof left)[]) =>
    rows
      .map((row) => row.id)
      .sort()
      .join();
  const interchangeable = (row: typeof left, other: typeof left) =>
    row.accountId === other.accountId &&
    row.providerDirection === other.providerDirection &&
    row.amount === other.amount &&
    row.currencyCode === other.currencyCode &&
    row.transactionDate === other.transactionDate;
  const pairable = (find: typeof counterparts) => {
    const leftCounterparts = find(left);
    const rightCounterparts = find(right);
    const unique =
      leftCounterparts.length === 1 &&
      leftCounterparts[0]?.id === right.id &&
      rightCounterparts.length === 1 &&
      rightCounterparts[0]?.id === left.id;
    const interchangeableDuplicates =
      sameConnection(left, right) &&
      leftCounterparts.some((row) => row.id === right.id) &&
      rightCounterparts.some((row) => row.id === left.id) &&
      leftCounterparts.every((row) => interchangeable(row, right)) &&
      rightCounterparts.every((row) => interchangeable(row, left)) &&
      leftCounterparts.every((row) => ids(find(row)) === ids(rightCounterparts)) &&
      rightCounterparts.every((row) => ids(find(row)) === ids(leftCounterparts));
    return unique || interchangeableDuplicates;
  };
  // Within one bank connection both legs of an internal move post on the same day, so an
  // exact same-day match is the strongest candidate (not a bank pairing id; the agent
  // confirms it under the owner's standing consent). When repeated equal moves on nearby
  // days (a daily $100 checking-to-savings move, daily equal round-ups) make the 3-day
  // window ambiguous, decide a same-connection, same-day pair over same-day,
  // same-connection counterparts only. Legs on other days stay pairable with their own
  // same-day partners, and a cross-day pair still needs the 3-day decision.
  const sameDayCounterparts = (row: typeof left) =>
    counterparts(row).filter(
      (other) => sameConnection(row, other) && other.transactionDate === row.transactionDate,
    );
  const paired =
    pairable(counterparts) ||
    (sameConnection(left, right) &&
      left.transactionDate === right.transactionDate &&
      pairable(sameDayCounterparts));
  if (!eligible(left) || !eligible(right) || left.amount !== right.amount || !paired)
    throw new AppError(
      "invalid_request",
      "This transfer needs a unique, posted, equal-amount USD counterpart with signed provider evidence.",
    );
  await assertTransferLegsAvailable(tx, userId, [left.id, right.id]);
  const selectedAccounts = pair.map((row) =>
    accounts.find((account) => account.id === row.accountId),
  );
  for (const account of selectedAccounts) {
    if (account?.ownershipType !== "individual" || account.ownershipShareBps !== 10000)
      throw new AppError(
        "invalid_request",
        "Confirm account ownership before resolving this transfer.",
      );
    const item = items.find((item) => item.id === account.providerItemRecordId);
    const fresh = isFinanceAccountSourceCurrent(account, item, at);
    if (!fresh)
      throw new AppError("conflict", "Refresh the transfer's account sources before resolving it.");
  }
  const [first, second] = selectedAccounts;
  if (
    first?.providerPersistentAccountId &&
    first.providerPersistentAccountId === second?.providerPersistentAccountId
  )
    throw new AppError(
      "invalid_request",
      "Duplicate account representations do not prove a transfer.",
    );
  const casesQuery = tx
    .select()
    .from(financeReviewCases)
    .where(
      and(
        eq(financeReviewCases.userId, userId),
        inArray(
          financeReviewCases.transactionId,
          pair.map((row) => row.id),
        ),
        inArray(financeReviewCases.status, ["open", "deferred"]),
      ),
    )
    .orderBy(financeReviewCases.id);
  const cases = await (lock ? casesQuery.for("update") : casesQuery);
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify(
        {
          pair,
          accounts: selectedAccounts,
          items: items
            .filter((item) =>
              selectedAccounts.some((account) => account?.providerItemRecordId === item.id),
            )
            .map(({ encryptedCredentials: _credentials, ...item }) => item),
          cases,
        },
        (_key, value) => (typeof value === "bigint" ? value.toString() : value),
      ),
    )
    .digest("hex");
  return {
    pair,
    cases,
    fingerprint,
    transferCounterpart: {
      transactionId: right.id,
      revision: right.contextualRevision.toString(),
      summary: {
        merchant: right.merchant,
        amountCents: right.amount,
        currencyCode: right.currencyCode,
        date: right.transactionDate,
      },
    },
  };
}
