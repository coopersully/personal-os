import { createHash } from "node:crypto";
import {
  classifyFinanceSpendingAccounts,
  type FinanceAccountRole,
  type FinanceMoneyFact,
  type FinanceMoneyFactReasonCode,
  type FinancePositionEvidence,
  type FinanceRevisionRef,
  financeMoneyFactSchema,
  financeOwnedBalanceCents,
  financePositionEvidenceSchema,
  financeRevisionRefSchema,
  financeSpendingAccount,
  isFinanceExportProvider,
} from "@personal-os/domain";
import type { PendingReservations } from "./balance-reservations.js";
import { type RecognitionInput, recognizeFinanceActivity } from "./recognition.js";

export type PositionAccount = RecognitionInput["accounts"][number] & {
  balance: number | null;
  /** Spending-account inputs; see classifyFinanceSpendingAccounts. */
  name?: string | null;
  /** Bank connection, manually tracked account or imported wallet. */
  provider: string;
  confirmedRole?: FinanceAccountRole | null;
  providerSubtype?: string | null;
  connectionId?: string | null;
  reasons: FinanceMoneyFactReasonCode[];
  source: FinanceRevisionRef;
};

export type PositionInput = Omit<RecognitionInput, "accounts"> & {
  accounts: PositionAccount[];
  asOf: string;
  scope: FinancePositionEvidence["scope"];
  activitySource: FinanceRevisionRef;
  /** Current cash holds, independent of period spending. Null means reflection could not be established. */
  pendingReservations?: PendingReservations | null;
  /** Independently confirmed floor on the spending accounts in this read. */
  basisFloor?: { cents: number | null; revision: string };
  committed?: FinanceMoneyFact;
  protected?: FinanceMoneyFact;
  activityCoverageReasons?: FinanceMoneyFactReasonCode[];
};

export function positionRevision(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function fact(
  cents: number | null,
  reasons: FinanceMoneyFactReasonCode[],
  sources: FinanceRevisionRef[],
): FinanceMoneyFact {
  return financeMoneyFactSchema.parse({
    cents,
    currency: "USD",
    quality: cents === null ? "unavailable" : reasons.length ? "qualified" : "verified",
    reasons: [...new Set(reasons)].toSorted(),
    sources,
  });
}

const qualificationReasons = {
  allocation_evidence_unresolved: "unresolved_allocation",
  allocation_sum_mismatch: "unresolved_allocation",
  ownership_unknown: "incomplete_evidence",
  reimbursement_allocation_unresolved: "unresolved_reimbursement",
  transfer_evidence_incomplete: "incomplete_evidence",
  transfer_direction_unknown: "incomplete_evidence",
  unsupported_currency: "unsupported_account_type",
} as const;

/** One immutable snapshot feeds every fact; callers cannot drop qualification at the seam. */
export function buildFinancePosition(
  input: PositionInput,
  capture?: (input: RecognitionInput) => void,
) {
  const scope = financePositionEvidenceSchema.shape.scope.parse({
    ...input.scope,
    accountIds: [...new Set(input.scope.accountIds)].toSorted(),
  });
  if (scope.from > scope.through) throw new Error("Position scope dates are reversed.");
  const accountIds = new Set(scope.accountIds);
  const accounts = input.accounts
    .filter((account) => accountIds.has(account.id) && account.includeInPlanning)
    .toSorted((a, b) => a.id.localeCompare(b.id));
  const includedIds = new Set(accounts.map((account) => account.id));
  // Resolve settlements against every planning account in the dependency
  // closure. Restrict totals, balances and coverage to the requested scope.
  const planning = input.accounts
    .filter((account) => account.includeInPlanning)
    .toSorted((a, b) => a.id.localeCompare(b.id));
  const planningIds = new Set(planning.map((row) => row.id));
  const transactions = input.transactions.filter(
    (transaction) => transaction.userId === input.userId && planningIds.has(transaction.accountId),
  );
  const transactionIds = new Set(transactions.map((transaction) => transaction.id));
  const allocationById = new Map(
    input.allocations.map((allocation) => [allocation.id, allocation]),
  );
  const allocations = input.allocations.filter((allocation) =>
    transactionIds.has(allocation.transactionId),
  );
  const reimbursements = input.reimbursements.filter((reimbursement) => {
    const allocation = allocationById.get(reimbursement.allocationId);
    return !allocation || transactionIds.has(allocation.transactionId);
  });
  const activityInput = {
    ...input,
    accounts: planning,
    ownAccounts: input.accounts,
    transactions,
    allocations,
    reimbursements,
    period: { ...(input.period ?? scope), accountIds: [...includedIds] },
  };
  const activity = recognizeFinanceActivity(activityInput);
  capture?.(activityInput);
  const evidenceIds = new Set([...includedIds, ...transactions.map((row) => row.accountId)]);
  const activitySources = [
    {
      id: input.userId,
      revision: positionRevision({
        activity: financeRevisionRefSchema.parse(input.activitySource),
        accounts: planning
          .filter((row) => evidenceIds.has(row.id))
          .map((account) => account.source),
        scope,
      }),
    },
  ];
  const activityReasons = [
    ...activity.qualifications.map((q) => qualificationReasons[q.code]),
    ...(input.activityCoverageReasons ?? []),
  ];
  const sourceReasons = accounts.flatMap((account) => account.reasons);
  if (accounts.length === 0) sourceReasons.push("source_unavailable");
  // Classify over every planning account so a vault in scope still sees its checking sibling.
  const split = classifyFinanceSpendingAccounts(input.accounts.map(financeSpendingAccount));
  const balanceFact = (
    kinds: PositionAccount["kind"][],
    only?: readonly string[],
    extraReasons: FinanceMoneyFactReasonCode[] = [],
  ) => {
    const selected = accounts.filter(
      (account) => kinds.includes(account.kind) && (!only || only.includes(account.id)),
    );
    const reasons = [...selected.flatMap((account) => account.reasons), ...extraReasons];
    let cents = 0;
    let supported = true;
    for (const account of selected) {
      if (isFinanceExportProvider(account.provider)) reasons.push("stale_evidence");
      if (account.balance === null || account.currencyCode !== "USD") {
        supported = false;
        reasons.push(account.balance === null ? "source_unavailable" : "unsupported_account_type");
        continue;
      }
      if (!Number.isSafeInteger(account.balance)) throw new Error("Invalid balance in cents.");
      const owned = financeOwnedBalanceCents(
        account.balance,
        account.ownershipType === "unknown" ? null : account.ownershipShareBps,
      );
      if (owned === null || !Number.isSafeInteger(cents + owned)) {
        reasons.push("incomplete_evidence");
        supported = false;
        continue;
      }
      cents += owned;
    }
    if (only && accounts.every((account) => isFinanceExportProvider(account.provider))) {
      supported = false;
      reasons.push("source_unavailable");
    }
    if (accounts.length === 0) reasons.push("source_unavailable");
    return fact(
      supported && accounts.length ? cents : null,
      reasons,
      selected.map((a) => a.source),
    );
  };
  // `cash` is every cash account, reserves included, for net worth. Spendable starts from
  // spending accounts only; a guess about an account type qualifies it rather than hiding.
  const cash = balanceFact(["cash"]);
  const scopedAssumptions = split.assumptions.filter((row) => includedIds.has(row.accountId));
  const spendingCash = balanceFact(
    ["cash"],
    split.spendingIds,
    scopedAssumptions.length ? ["incomplete_evidence"] : [],
  );
  const debt = balanceFact(["debt"]);
  const investments = balanceFact(["investment"]);
  const other = balanceFact(["other"]);
  const postedSpend = fact(
    accounts.length ? activity.postedSpendCents : null,
    [...sourceReasons, ...activityReasons],
    activitySources,
  );
  const grossPendingExposure = fact(
    accounts.length ? activity.pendingExposureCents : null,
    [
      ...sourceReasons,
      ...activityReasons,
      ...(activity.pendingExposureCents ? ["pending_transactions" as const] : []),
    ],
    activitySources,
  );
  // Person facts cover the owner's entire spending pool. Never apply them
  // to just the selected subset or expose owner-wide facts in a partial read.
  const fullFunding =
    split.spendingIds.length > 0 && split.spendingIds.every((id) => includedIds.has(id));
  const committed =
    fullFunding && input.committed
      ? financeMoneyFactSchema.parse(input.committed)
      : fact(null, ["missing_commitments"], []);
  const suppliedFloor =
    fullFunding && input.protected
      ? financeMoneyFactSchema.parse(input.protected)
      : fact(null, ["missing_protection_policy"], []);
  const floorConflict =
    input.basisFloor !== undefined &&
    suppliedFloor.cents !== null &&
    input.basisFloor.cents !== suppliedFloor.cents;
  // A conflicting basis may tighten an advisory figure only. Preserve the supplied
  // fact verbatim and qualify spendable so a policy cannot act on the comparison.
  const protectedFact =
    floorConflict && input.basisFloor && suppliedFloor.cents !== null
      ? {
          ...suppliedFloor,
          cents:
            input.basisFloor.cents === null
              ? null
              : Math.max(suppliedFloor.cents, input.basisFloor.cents),
        }
      : suppliedFloor;
  // Gross pending activity remains observable even when it already reduced cash.
  // Use only the separately evidenced reserve for funding, including unsettled credits.
  const holds = input.pendingReservations;
  const missingReflection =
    holds === null ||
    (holds === undefined &&
      transactions.some((row) => row.pending && includedIds.has(row.accountId)));
  const evidence = [...(holds ?? [])].sort(([a], [b]) => a.localeCompare(b));
  // A current inclusion proves the exact cash adjustment. The result is still
  // qualified by pending activity, so it can be displayed but cannot authorize action.
  const hasPending =
    evidence.length > 0 || grossPendingExposure.reasons.includes("pending_transactions");
  const pendingExposure =
    missingReflection || hasPending
      ? fact(
          missingReflection ? null : evidence.reduce((sum, [, row]) => sum + row.cents, 0),
          [
            ...grossPendingExposure.reasons.filter((reason) => reason !== "pending_transactions"),
            ...(missingReflection ? ["incomplete_evidence" as const] : []),
          ],
          [{ id: input.userId, revision: positionRevision({ activitySources, evidence }) }],
        )
      : grossPendingExposure;
  const spendableDependencies = [spendingCash, pendingExposure, committed, protectedFact];
  const commitmentSourceIds = new Set(committed.sources.map((source) => source.id));
  const reservationOverlap = protectedFact.sources.some((source) =>
    commitmentSourceIds.has(source.id),
  );
  const reservationEvidenceMissing = [committed, protectedFact].some(
    (item) => item.cents !== null && item.sources.length === 0,
  );
  // Spendable is computed whenever every input has a value, and carries each input's
  // qualification: stale funding, pending transactions or nohmi's estimate of a person fact make it
  // qualified, never verified. Consumers that act on it (budget room, budget policy) require
  // verified, so a qualified figure cannot authorize an optimistic spending recommendation; it
  // also keeps a qualification from reading as missing evidence that blocks upkeep.
  const spendable = fact(
    !reservationOverlap &&
      !reservationEvidenceMissing &&
      spendableDependencies.every((item) => item.cents !== null)
      ? (spendingCash.cents as number) -
          (pendingExposure.cents as number) -
          (committed.cents as number) -
          (protectedFact.cents as number)
      : null,
    [
      ...spendableDependencies.flatMap((item) => item.reasons),
      ...(hasPending ? ["pending_transactions" as const] : []),
      ...(floorConflict ? ["incomplete_evidence" as const] : []),
      ...(reservationOverlap || reservationEvidenceMissing ? ["incomplete_evidence" as const] : []),
    ],
    [
      {
        id: input.userId,
        revision: positionRevision(
          input.basisFloor
            ? { spendableDependencies, basisFloor: input.basisFloor }
            : spendableDependencies,
        ),
      },
    ],
  );
  const wealthDependencies = [cash, debt, investments, other];
  const netWorth = fact(
    wealthDependencies.every((item) => item.cents !== null)
      ? (cash.cents as number) +
          (investments.cents as number) +
          (other.cents as number) -
          (debt.cents as number)
      : null,
    wealthDependencies.flatMap((item) => item.reasons),
    accounts.map((account) => account.source),
  );
  const values = {
    cash,
    spendingCash,
    postedSpend,
    pendingExposure: grossPendingExposure,
    committed,
    protected: suppliedFloor,
    spendable,
    debt,
    investments,
    netWorth,
  };
  const position = financePositionEvidenceSchema.parse({
    ...values,
    asOf: input.asOf,
    revision: positionRevision({ scope, ...values }),
    scope: { ...scope, accountIds: [...accountIds].toSorted() },
  });
  return { activity, position, pendingReserve: pendingExposure };
}
