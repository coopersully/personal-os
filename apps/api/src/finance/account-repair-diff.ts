import type { PlaidTransactionSnapshot } from "@personal-os/connectors";
import type { FinanceAccountRepairFindings } from "@personal-os/domain";

/** The ledger fields a repair compares; nothing here is ever overwritten. */
export type RepairLedgerRow = {
  id: string;
  amount: number;
  contextualRevision: bigint | string;
  currencyCode: string | null;
  merchant: string;
  pending: boolean;
  pendingTransactionId: string | null;
  providerDirection: "income" | "expense" | null;
  providerTransactionId: string | null;
  transactionDate: string;
};

export const repairFindingLimits = {
  missing: 500,
  fillIns: 2_000,
  conflicts: 200,
  notReturned: 200,
} as const;

const currencies = new Set(Intl.supportedValuesOf("currency"));

/** Exact cents from a provider decimal, or null when the amount is not whole cents. */
export function exactCents(amount: number): number | null {
  const cents = Math.round(Math.abs(amount) * 100);
  return Number.isSafeInteger(cents) && Math.abs(Math.abs(amount) * 100 - cents) < 1e-6
    ? cents
    : null;
}

function bankFacts(remote: PlaidTransactionSnapshot) {
  return {
    cents: exactCents(remote.amount),
    currency:
      remote.currencyCode && currencies.has(remote.currencyCode) ? remote.currencyCode : null,
    direction:
      remote.amount === 0 ? null : remote.amount < 0 ? ("income" as const) : ("expense" as const),
  };
}

/** Provider ids the repair preview stores verbatim (see the domain findings schema). */
const maxProviderIdLength = 256;
function providerIdFits(id: string) {
  return id.length > 0 && id.length <= maxProviderIdLength;
}

function push<K extends "missing" | "fillIns" | "conflicts" | "notReturned">(
  findings: FinanceAccountRepairFindings,
  key: K,
  value: FinanceAccountRepairFindings[K][number],
) {
  const list = findings[key] as Array<FinanceAccountRepairFindings[K][number]>;
  if (list.length >= repairFindingLimits[key]) {
    findings.truncated = true;
    return;
  }
  list.push(value);
}

/**
 * Compare one bank window with the ledger and record what differs. Additions and fill-ins are
 * proposals; changed or vanished rows are only ever reported, never corrected here.
 */
export function diffRepairWindow(input: {
  findings: FinanceAccountRepairFindings;
  remote: readonly PlaidTransactionSnapshot[];
  ledger: readonly RepairLedgerRow[];
  window: { start: string; end: string; complete: boolean };
}): void {
  const { findings, ledger, remote, window } = input;
  const byProviderId = new Map<string, RepairLedgerRow>();
  const byPendingId = new Map<string, RepairLedgerRow>();
  for (const row of ledger) {
    if (row.providerTransactionId) byProviderId.set(row.providerTransactionId, row);
    if (row.pendingTransactionId) byPendingId.set(row.pendingTransactionId, row);
  }
  const seen = new Set<string>();
  for (const transaction of remote) {
    const row =
      byProviderId.get(transaction.transactionId) ??
      (transaction.pendingTransactionId
        ? byProviderId.get(transaction.pendingTransactionId)
        : undefined) ??
      byPendingId.get(transaction.transactionId);
    if (row) seen.add(row.id);
    const facts = bankFacts(transaction);
    if (!row) {
      if (transaction.pending) {
        findings.pendingSkipped += 1;
        continue;
      }
      if (facts.cents === null || facts.direction === null) continue;
      // An id the preview cannot hold exactly is never truncated or saved; nor is a posted row
      // whose stated predecessor cannot be checked. An empty predecessor means there is none.
      const pendingId = transaction.pendingTransactionId || null;
      if (!providerIdFits(transaction.transactionId) || (pendingId && !providerIdFits(pendingId)))
        continue;
      push(findings, "missing", {
        providerTransactionId: transaction.transactionId,
        pendingTransactionId: pendingId,
        date: transaction.date,
        amountCents: facts.cents,
        direction: facts.direction,
        currencyCode: facts.currency,
        merchant: (transaction.merchantName ?? transaction.name).slice(0, 500),
        sourceAmount: transaction.amount,
        category: transaction.personalFinanceCategory
          ? {
              primary: transaction.personalFinanceCategory.primary.slice(0, 200),
              detailed: transaction.personalFinanceCategory.detailed?.slice(0, 200) ?? null,
              confidenceLevel: transaction.personalFinanceCategory.confidenceLevel,
            }
          : null,
      });
      continue;
    }
    // A pending row the bank has since posted belongs to the next ordinary sync.
    if (row.providerTransactionId !== transaction.transactionId || row.pending) continue;
    let conflicted = false;
    const conflict = (
      field: "amount" | "date" | "currency" | "direction",
      ledgerValue: string,
      bankValue: string,
    ) => {
      conflicted = true;
      push(findings, "conflicts", {
        transactionId: row.id,
        date: row.transactionDate,
        field,
        ledger: ledgerValue,
        bank: bankValue,
      });
    };
    if (facts.cents !== null && facts.cents !== Math.abs(row.amount))
      conflict("amount", String(Math.abs(row.amount)), String(facts.cents));
    if (row.transactionDate !== transaction.date && !transaction.pending)
      conflict("date", row.transactionDate, transaction.date);
    if (row.currencyCode && facts.currency && row.currencyCode !== facts.currency)
      conflict("currency", row.currencyCode, facts.currency);
    if (row.providerDirection && facts.direction && row.providerDirection !== facts.direction)
      conflict("direction", row.providerDirection, facts.direction);
    if (
      !conflicted &&
      (row.currencyCode === null || row.providerDirection === null) &&
      facts.cents !== null &&
      facts.currency !== null &&
      facts.direction !== null
    )
      push(findings, "fillIns", {
        transactionId: row.id,
        transactionRevision: String(row.contextualRevision),
        date: row.transactionDate,
        currencyCode: row.currencyCode ?? facts.currency,
        providerDirection: row.providerDirection ?? facts.direction,
      });
  }
  // Absence proves nothing unless the whole window was read.
  if (!window.complete) return;
  for (const row of ledger) {
    if (
      seen.has(row.id) ||
      row.pending ||
      !row.providerTransactionId ||
      row.transactionDate < window.start ||
      row.transactionDate > window.end
    )
      continue;
    push(findings, "notReturned", {
      transactionId: row.id,
      date: row.transactionDate,
      amountCents: Math.abs(row.amount),
      merchant: row.merchant.slice(0, 500),
    });
  }
}
