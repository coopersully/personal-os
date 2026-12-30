import {
  type FinanceProviderTransactionEvidence,
  type FinanceTransaction,
  financeMovementDirection,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api";
import { Button } from "@/components/ui/button";

export function isTransferCategory(category: { slug: string; name: string }) {
  return category.slug === "transfers" || category.name.trim().toLowerCase() === "transfers";
}

type Source = Pick<
  FinanceTransaction,
  | "id"
  | "accountId"
  | "updatedAt"
  | "amount"
  | "date"
  | "direction"
  | "providerDirection"
  | "currencyCode"
>;

// Transfers are stored as magnitudes. Never derive the sign from the display
// amount, a merchant string, a suggested category, or the other account.
export function recordedDirection(tx?: Source) {
  return tx ? (financeMovementDirection(tx) ?? undefined) : undefined;
}

export function matchedSource(
  tx: Source,
  current: Source & { version: number },
  evidence: FinanceProviderTransactionEvidence,
) {
  const [entry] = evidence.entries;
  if (
    evidence.coverage !== "complete" ||
    evidence.reason !== "exhausted" ||
    evidence.entries.length !== 1 ||
    !entry ||
    entry.status !== "found" ||
    tx.id !== current.id ||
    tx.accountId !== current.accountId ||
    tx.updatedAt !== current.updatedAt ||
    tx.amount !== current.amount ||
    tx.date !== current.date ||
    entry.transactionId !== tx.id ||
    entry.accountId !== tx.accountId ||
    !Number.isSafeInteger(current.version) ||
    entry.transactionRevision !== String(current.version) ||
    entry.date !== tx.date ||
    !entry.currencyCode ||
    !/^[A-Z]{3}$/.test(entry.currencyCode) ||
    (tx.currencyCode && entry.currencyCode !== tx.currencyCode) ||
    (current.currencyCode && entry.currencyCode !== current.currencyCode) ||
    !entry.sourceAmount ||
    !Number.isFinite(entry.sourceAmount) ||
    Math.abs(entry.sourceAmount) !== tx.amount ||
    entry.normalizedAmount !== tx.amount
  )
    return null;
  const income = entry.sourceAmount < 0;
  const direction = income ? "income" : "expense";
  if (
    entry.economicDirection !== (income ? "inflow" : "outflow") ||
    (current.providerDirection && current.providerDirection !== direction) ||
    (tx.providerDirection && tx.providerDirection !== direction)
  )
    return null;
  return { direction, currencyCode: entry.currencyCode } as const;
}

export function useTransferFacts(tx?: FinanceTransaction) {
  const recorded = recordedDirection(tx);
  const needed = !!tx && (!recorded || (tx.direction === "transfer" && !tx.currencyCode));
  const source = useQuery({
    queryKey: [
      "transfer-source",
      tx?.accountId,
      tx?.id,
      tx?.updatedAt,
      tx?.amount,
      tx?.date,
      tx?.currencyCode,
      tx?.providerDirection,
    ],
    enabled: needed,
    retry: false,
    staleTime: 120000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!tx) return null;
      try {
        const evidence = await api.readFinanceProviderTransactionEvidence({
          transactionIds: [tx.id],
        });
        if (evidence.coverage !== "complete") return null;
        const current = await api.getFinanceTransaction(tx.id);
        return current.outcome === "completed" ? matchedSource(tx, current.data, evidence) : null;
      } catch {
        // Advisory reads can be unavailable even when the session is valid.
        return null;
      }
    },
  });
  const matched = needed && !source.isFetching ? source.data : null;
  const direction = tx?.providerDirection ?? matched?.direction ?? recorded;
  return {
    direction,
    currencyCode: tx?.currencyCode ?? matched?.currencyCode ?? null,
    label:
      direction === "income"
        ? "Money in"
        : direction === "expense"
          ? "Money out"
          : source.isFetching
            ? "Checking direction…"
            : "Direction unavailable",
    checking: source.isFetching,
    retry: () => void source.refetch(),
  };
}

export function TransferDirection({ facts }: { facts: ReturnType<typeof useTransferFacts> }) {
  return (
    <span className="text-xs">
      {facts.label}
      {!facts.direction && !facts.checking && (
        <Button size="sm" variant="ghost" onClick={facts.retry}>
          Retry
        </Button>
      )}
    </span>
  );
}
