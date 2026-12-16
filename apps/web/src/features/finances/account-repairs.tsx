import {
  type FinanceAccount,
  type FinanceAccountRepair,
  financeAccountRepairAvailable,
  financeAccountRepairCoverageNotice,
} from "@personal-os/domain";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { ActionButton as Button } from "@/components/action-button";
import { MutationFeedback } from "@/components/mutation-feedback";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { api } from "../../api.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";
import { isConfirmedFinanceMutationFailure } from "./mutation-retry.js";
import { refreshFinancePosition } from "./position-material.js";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A ready preview past its expiry may no longer match the bank; the server refuses it. */
export function repairPreviewExpired(repair: FinanceAccountRepair, at = Date.now()) {
  return repair.previewExpiresAt ? Date.parse(repair.previewExpiresAt) <= at : false;
}

/** What the latest repair holds: a durable record's state, never an action's result. */
export function repairState(repair: FinanceAccountRepair | null | undefined) {
  if (!repair) return null;
  if (repair.status === "queued" || repair.status === "running")
    return `Reading the bank’s history${repair.progress.readThrough ? ` (through ${repair.progress.readThrough})` : ""}.`;
  if (repair.status === "failed") return repair.failure?.message ?? "The last repair stopped.";
  if (repair.status === "applied")
    return repair.result
      ? `Last repair added ${plural(repair.result.added, "transaction")}, filled in ${plural(repair.result.filledIn, "transaction")} and sent ${plural(repair.result.reviewItems, "item")} to Review.`
      : "The last repair was applied.";
  if (repairPreviewExpired(repair))
    return "The last preview is more than a day old. Repair the account again to read the bank’s current history.";
  const f = repair.findings;
  const ready = `Ready to apply: ${plural(f.missing.length, "missing transaction")} to add, ${plural(f.fillIns.length, "transaction")} to fill in, ${plural(f.conflicts.length + f.notReturned.length, "difference")} for Review. Nothing you reviewed is changed.`;
  const coverage = financeAccountRepairCoverageNotice(f);
  return coverage ? `${ready} ${coverage}` : ready;
}

function RepairRow({
  name,
  repair,
  disabled,
  onApply,
}: {
  name: string;
  repair: FinanceAccountRepair;
  disabled: boolean;
  onApply: (repair: FinanceAccountRepair) => void;
}) {
  return (
    <Item variant="outline" size="sm">
      <ItemContent>
        <ItemTitle>{name}</ItemTitle>
        <ItemDescription>{repairState(repair)}</ItemDescription>
      </ItemContent>
      {repair.status === "preview_ready" ? (
        <ItemActions>
          <Button
            size="sm"
            aria-label={`Apply repair to ${name}`}
            disabled={disabled}
            onClick={() => onApply(repair)}
          >
            Apply repair
          </Button>
        </ItemActions>
      ) : null}
    </Item>
  );
}

/** Whether an account's latest repair still needs the person: reading, or ready to apply. */
export function repairInFlight(repair: FinanceAccountRepair | null | undefined) {
  if (!repair) return false;
  if (repair.status === "queued" || repair.status === "running") return true;
  return repair.status === "preview_ready" && !repairPreviewExpired(repair);
}

/** Whether Accounts shows an account's latest repair: one in flight, or one that stopped. */
export function repairShown(repair: FinanceAccountRepair | null | undefined) {
  return repairInFlight(repair) || repair?.status === "failed";
}

/**
 * Every connected bank account's repair that is still reading, ready to apply, or stopped with a
 * reason, wherever it was started. A preview is applied here; each action reports once through
 * Sonner, and the account's Repair action starts a new read after a stopped one.
 */
export function AccountRepairs({ accounts }: { accounts: readonly FinanceAccount[] }) {
  const client = useQueryClient();
  const keys = useRef(new Map<string, string>());
  const repairable = accounts.filter(financeAccountRepairAvailable);
  const latest = useQueries({
    queries: repairable.map((account) => ({
      queryKey: ["finance-account-repair", account.id],
      queryFn: () => api.getLatestFinanceAccountRepair(account.id),
      // A repair status that cannot load must not take over the Accounts page.
      meta: { optional: true },
      // A running repair advances in the background; look again while it reads.
      refetchInterval: (query: { state: { data?: FinanceAccountRepair | null | undefined } }) =>
        query.state.data?.status === "queued" || query.state.data?.status === "running"
          ? 30_000
          : false,
    })),
  });
  const apply = useFeedbackMutation({
    feedback: { action: "apply this repair", safeToRetry: false },
    mutationFn: (repair: FinanceAccountRepair) => {
      const key = keys.current.get(repair.id) ?? crypto.randomUUID();
      keys.current.set(repair.id, key);
      return api.applyFinanceAccountRepair(repair.id, {
        revision: repair.revision as string,
        idempotencyKey: key,
      });
    },
    resultFeedback: (applied) => ({
      resolved: true,
      message: applied.result
        ? `Repair applied. ${plural(applied.result.added, "transaction")} added, ${plural(applied.result.filledIn, "transaction")} filled in.`
        : "Repair applied.",
    }),
    onSuccess: (_applied, repair) => {
      keys.current.delete(repair.id);
    },
    onError: (error, repair) => {
      if (isConfirmedFinanceMutationFailure(error)) keys.current.delete(repair.id);
    },
    onSettled: () => refreshFinancePosition(client),
  });
  const rows = repairable.flatMap((account, index) => {
    const repair = latest[index]?.data;
    return repair && repairShown(repair) ? [{ account, repair }] : [];
  });
  return (
    <>
      <MutationFeedback feedback={apply.feedback} />
      {rows.length ? (
        <section aria-label="Account repairs" className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm font-medium">Account repairs</h2>
          <ItemGroup className="gap-2">
            {rows.map(({ account, repair }) => (
              <RepairRow
                key={repair.id}
                name={account.name}
                repair={repair}
                disabled={apply.isPending}
                onApply={(value) => apply.mutate(value)}
              />
            ))}
          </ItemGroup>
        </section>
      ) : null}
    </>
  );
}
