import type { FinanceAccount, FinanceLedgerHealth } from "@personal-os/domain";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { FinanceLedgerHealthDisclosure } from "./ledger-checks";

export function FinanceTransactionChecks({
  health,
  accounts,
  error,
  retry,
}: {
  health?: FinanceLedgerHealth | undefined;
  accounts: readonly FinanceAccount[];
  error: boolean;
  retry: () => void;
}) {
  const [params] = useSearchParams();
  if (error)
    return (
      <p>
        Transaction checks could not load.{" "}
        <Button variant="ghost" onClick={retry}>
          Retry
        </Button>
      </p>
    );
  if (!health) return null;
  const hasEvidence =
    health.balanceReconciliation !== undefined || health.forecastAccuracy !== undefined;
  const hasChecks =
    health.candidateTransfers > 0 || health.possibleDuplicates > 0 || health.missingProvenance > 0;
  if (!hasEvidence && !hasChecks && !params.has("checks")) return null;
  return (
    <div className="grid gap-3">
      <FinanceLedgerHealthDisclosure
        health={health}
        accounts={accounts}
        defaultOpen={params.has("checks")}
      />
      <Button asChild variant="ghost" size="sm">
        <Link to="/finances/accounts">Account connections and balance coverage</Link>
      </Button>
    </div>
  );
}
