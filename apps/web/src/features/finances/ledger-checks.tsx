import { financeLedgerEvidence } from "@personal-os/client-features/finance";
import type { FinanceAccount, FinanceLedgerHealth } from "@personal-os/domain";
import { Badge as ShadcnBadge } from "@/components/ui/badge";
import { Button as ShadcnButton } from "@/components/ui/button";
import {
  Collapsible as ShadcnCollapsible,
  CollapsibleContent as ShadcnCollapsibleContent,
  CollapsibleTrigger as ShadcnCollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Item as ShadcnItem,
  ItemActions as ShadcnItemActions,
  ItemContent as ShadcnItemContent,
  ItemDescription as ShadcnItemDescription,
  ItemGroup as ShadcnItemGroup,
  ItemTitle as ShadcnItemTitle,
} from "@/components/ui/item";

export function FinanceLedgerHealthDisclosure({
  health,
  accounts,
}: {
  health: FinanceLedgerHealth;
  accounts: readonly (Pick<FinanceAccount, "id" | "name" | "currencyCode"> &
    Partial<Pick<FinanceAccount, "institution" | "accountMask">>)[];
}) {
  const evidence = financeLedgerEvidence(health, accounts);
  const affectedChecks = [
    health.unresolvedReviews,
    health.candidateTransfers,
    health.possibleDuplicates,
    health.pendingTransactions,
    health.staleAccounts,
    health.balanceOnlyAccounts,
    health.missingProvenance,
  ].filter((count) => count > 0).length;
  const brokenAccounts = evidence.balances.rows.filter((row) => row.state === "broken").length;
  const attentionCount = affectedChecks + brokenAccounts;
  const reconciledCount = evidence.balances.rows.filter((row) => row.state === "reconciled").length;
  const comparisonCount = evidence.balances.rows.length;

  return (
    <ShadcnCollapsible asChild>
      <section aria-label="Ledger health" className="rounded-xl border px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-sm font-medium">Ledger health</h2>
            <ShadcnBadge variant={attentionCount > 0 ? "destructive" : "secondary"}>
              {attentionCount > 0
                ? `${attentionCount} need attention`
                : evidence.coverage === "incomplete"
                  ? "Balance evidence incomplete"
                  : `${reconciledCount} of ${comparisonCount} assessed account balances reconciled`}
            </ShadcnBadge>
          </div>
          <ShadcnCollapsibleTrigger asChild>
            <ShadcnButton size="sm" variant="outline">
              Review ledger evidence
            </ShadcnButton>
          </ShadcnCollapsibleTrigger>
        </div>
        <ShadcnCollapsibleContent className="pt-4">
          <FinanceLedgerHealthCard health={health} />
          <section aria-label="Balance reconciliation" className="mt-4 grid gap-3">
            <h3 className="text-sm font-medium">Balance reconciliation</h3>
            {evidence.balances.message ? <p>{evidence.balances.message}</p> : null}
            {evidence.balances.rows.map((row) => (
              <article
                key={row.accountId}
                aria-label={`${row.title}: ${row.status}`}
                className="rounded-lg border p-3"
              >
                <h4 className="font-medium">{row.title}</h4>
                <p>{row.status}</p>
                <p className="text-sm text-muted-foreground">{row.description}</p>
              </article>
            ))}
          </section>
          <section aria-label="Forecast accuracy" className="mt-4 grid gap-3">
            <h3 className="text-sm font-medium">Forecast accuracy</h3>
            <dl className="grid grid-cols-2 gap-3">
              {evidence.forecast.counts.map((row) => (
                <div key={row.title}>
                  <dt>{row.title}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-muted-foreground">{evidence.forecast.description}</p>
          </section>
        </ShadcnCollapsibleContent>
      </section>
    </ShadcnCollapsible>
  );
}

function FinanceLedgerHealthCard({ health }: { health: FinanceLedgerHealth }) {
  const checks = [
    ["Needs review", health.unresolvedReviews, "Open decisions the system will not guess."],
    [
      "Transfer candidates",
      health.candidateTransfers,
      "Movements without a proven internal counterpart.",
    ],
    [
      "Possible duplicates",
      health.possibleDuplicates,
      "Exact same-account matches; never removed automatically.",
    ],
    [
      "Pending activity",
      health.pendingTransactions,
      "Excluded from posted spend until it settles.",
    ],
    [
      "Stale connections",
      health.staleAccounts,
      "Connected accounts not refreshed in the past 24 hours.",
    ],
    [
      "Balance-only accounts",
      health.balanceOnlyAccounts,
      "Accounts whose balance is tracked without transaction history.",
    ],
    [
      "Missing provenance",
      health.missingProvenance,
      "Historic classifications without a recorded source.",
    ],
  ] as const;
  return (
    <ShadcnItemGroup aria-label="Ledger integrity checks" className="gap-3">
      {checks.map(([label, count, description]) => (
        <ShadcnItem key={label} variant="outline">
          <ShadcnItemContent>
            <ShadcnItemTitle>{label}</ShadcnItemTitle>
            <ShadcnItemDescription>{description}</ShadcnItemDescription>
          </ShadcnItemContent>
          <ShadcnItemActions>
            <ShadcnBadge variant={count > 0 ? "destructive" : "secondary"}>{count}</ShadcnBadge>
          </ShadcnItemActions>
        </ShadcnItem>
      ))}
    </ShadcnItemGroup>
  );
}
