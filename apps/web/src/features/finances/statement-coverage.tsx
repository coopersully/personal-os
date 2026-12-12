import {
  type FinanceStatementAction,
  type FinanceStatementResult,
  isFinanceExportProvider,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/api";
import { QueryFeedback } from "@/components/async-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { formatMoney } from "./format";
import { spendingToday } from "./spending-period";

export function StatementCoverage({ owner, timezone }: { owner: string; timezone: string }) {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState<string | null>(null);
  const accounts = useQuery({
    queryKey: ["finance-statement-accounts", owner],
    enabled: open,
    queryFn: () => api.listFinanceAccounts(),
  });
  const chosen = accounts.data?.accounts.find((row) => row.id === selected);
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Button
        variant="ghost"
        className="self-start"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          select(null);
        }}
      >
        {open ? "Close statements" : "Check a statement"}
      </Button>
      {open && (
        <>
          <p>
            Compare all posted transactions with a USD statement or complete CSV export. Dates use{" "}
            {timezone}.
          </p>
          <QueryFeedback query={accounts} title="Couldn’t load accounts." />
          {chosen ? (
            <>
              <Button className="self-start" variant="outline" onClick={() => select(null)}>
                {chosen.name} · Change account
              </Button>
              {isFinanceExportProvider(chosen.provider) && chosen.currencyCode === null ? (
                <Button asChild variant="outline" className="self-start">
                  <Link to={`/finances/accounts?accountId=${chosen.id}`}>
                    Set the export currency first
                  </Link>
                </Button>
              ) : (
                <StatementForm
                  key={chosen.id}
                  owner={owner}
                  timezone={timezone}
                  accountId={chosen.id}
                />
              )}
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
              {accounts.data?.accounts
                .toSorted((a, b) =>
                  a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
                )
                .map((row) => (
                  <Button variant="outline" key={row.id} onClick={() => select(row.id)}>
                    {[row.name, row.institution, row.accountMask].filter(Boolean).join(" · ")}
                  </Button>
                ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
function StatementForm({
  owner,
  accountId,
  timezone,
}: {
  owner: string;
  accountId: string;
  timezone: string;
}) {
  const today = spendingToday(timezone);
  const client = useQueryClient();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [through, setThrough] = useState(today);
  const [ref, setRef] = useState("");
  const [before, setBefore] = useState<string>();
  const [retiring, retire] = useState<string | null>(null);
  const [preview, setPreview] = useState<FinanceStatementResult["preview"]>(null);
  const rows = useQuery({
    queryKey: ["finance-statements", owner, accountId, before],
    queryFn: () =>
      api.manageFinanceStatementCoverage({
        action: "list",
        accountId,
        ...(before ? { before } : {}),
      }),
  });
  const scope = {
    accountId,
    from,
    through,
    timezone,
    currencyCode: "USD" as const,
    evidenceRef: ref.trim(),
  };
  const compare = useFeedbackMutation({
    feedback: {
      action: "compare the statement",
      pending: "Comparing statement…",
      success: "Statement totals ready",
      safeToRetry: true,
    },
    mutationFn: () => api.manageFinanceStatementCoverage({ ...scope, action: "preview" }),
    onSuccess: (result) => setPreview(result.preview),
  });
  const update = useFeedbackMutation({
    feedback: {
      action: "update statement coverage",
      pending: "Updating coverage…",
      success: "Statement coverage updated",
      safeToRetry: false,
    },
    mutationFn: (input: FinanceStatementAction) => api.manageFinanceStatementCoverage(input),
    onError: () => setPreview(null),
    onSuccess: () => {
      setPreview(null);
      setBefore(undefined);
      retire(null);
      void client.invalidateQueries({
        predicate: (query) => String(query.queryKey[0]).startsWith("finance"),
      });
    },
  });
  const busy = compare.isPending || update.isPending;
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <label htmlFor="statement-from">
          From
          <Input
            id="statement-from"
            type="date"
            value={from}
            max={through}
            disabled={busy}
            onChange={(e) => {
              setFrom(e.target.value);
              setPreview(null);
            }}
          />
        </label>
        <label htmlFor="statement-through">
          Through
          <Input
            id="statement-through"
            type="date"
            value={through}
            min={from}
            max={today}
            disabled={busy}
            onChange={(e) => {
              setThrough(e.target.value);
              setPreview(null);
            }}
          />
        </label>
        <label htmlFor="statement-statement-label">
          Statement label
          <Input
            id="statement-statement-label"
            placeholder="Leave out account numbers"
            value={ref}
            maxLength={100}
            disabled={busy}
            onChange={(e) => {
              setRef(e.target.value);
              setPreview(null);
            }}
          />
        </label>
      </div>
      {preview ? (
        <>
          <p>
            {preview.postedCount} posted · {formatMoney(preview.debitsCents / 100)} out ·{" "}
            {formatMoney(preview.creditsCents / 100)} in
          </p>
          <p>Confirm only if every entry matches, including days with no activity.</p>
          <Button
            className="self-start"
            disabled={busy}
            onClick={() =>
              update.mutate({
                ...scope,
                action: "confirm",
                id: preview.id,
                reviewRevision: preview.reviewRevision,
                allPostingsMatch: true,
              })
            }
          >
            All posted transactions match
          </Button>
        </>
      ) : (
        <Button
          className="self-start"
          disabled={
            busy || !from || !through || !scope.evidenceRef || from > through || through > today
          }
          onClick={() => compare.mutate()}
        >
          Compare statement
        </Button>
      )}
      <QueryFeedback query={rows} title="Couldn’t load existing statements." />
      {rows.data?.statements.map((row) => (
        <div key={row.id} className="flex flex-wrap items-center gap-2">
          {row.evidenceRef} · {row.from} – {row.through}
          {retiring === row.id ? (
            <>
              <span>These dates may lose verification.</span>
              <Button
                disabled={busy}
                onClick={() => update.mutate({ action: "revoke", accountId, id: row.id })}
              >
                Revoke statement
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => retire(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="ghost" disabled={busy} onClick={() => retire(row.id)}>
              Revoke
            </Button>
          )}
        </div>
      ))}
      {rows.data?.next && (
        <Button variant="ghost" onClick={() => setBefore(rows.data?.next ?? undefined)}>
          More statements
        </Button>
      )}
      {before && (
        <Button variant="ghost" onClick={() => setBefore(undefined)}>
          First page
        </Button>
      )}
    </>
  );
}
