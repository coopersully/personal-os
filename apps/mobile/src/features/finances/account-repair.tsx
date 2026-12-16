import {
  type FinanceAccountRepair,
  type FinanceLedgerHealth,
  financeAccountRepairCoverageNotice,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Action, Actions } from "../../components/forms/form-rows";
import { useFinance, useFinanceRead } from "./data";
import { confirmedRejection } from "./mutations";
import { Card, Copy, Section } from "./ui";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A ready preview past its expiry may no longer match the bank; the server refuses it. */
export function repairPreviewExpired(repair: FinanceAccountRepair, at = Date.now()) {
  return repair.previewExpiresAt ? Date.parse(repair.previewExpiresAt) <= at : false;
}

/** What the latest repair holds: a durable record's state, never an action's result. */
export function repairState(repair: FinanceAccountRepair | null | undefined) {
  if (!repair) return null;
  if (repair.status === "preview_ready" && repairPreviewExpired(repair))
    return "The last preview is more than a day old. Repair the account again to read the bank’s current history.";
  if (repair.status === "queued" || repair.status === "running")
    return `Reading the bank’s history${repair.progress.readThrough ? ` (through ${repair.progress.readThrough})` : ""}.`;
  if (repair.status === "failed") return repair.failure?.message ?? "The last repair stopped.";
  if (repair.status === "applied" && repair.result)
    return `Last repair added ${plural(repair.result.added, "transaction")}, filled in ${plural(repair.result.filledIn, "transaction")} and sent ${plural(repair.result.reviewItems, "item")} to Review.`;
  const f = repair.findings;
  const ready = `Ready to apply: ${plural(f.missing.length, "missing transaction")} to add, ${plural(f.fillIns.length, "transaction")} to fill in, ${plural(f.conflicts.length + f.notReturned.length, "difference")} for Review. Nothing you reviewed is changed.`;
  const coverage = financeAccountRepairCoverageNotice(f);
  return coverage ? `${ready} ${coverage}` : ready;
}

/** Start a bank re-read or apply its preview, each with one Sonner toast from loading to outcome. */
export function useAccountRepair() {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const applyKeys = useRef(new Map<string, string>());
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);

  async function run(loading: string, action: (id: string | number) => Promise<void>) {
    if (!owner || busy.current) return;
    busy.current = true;
    setPending(true);
    const id = actionToast(loading).loading();
    try {
      await action(id);
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    }
  }
  const start = (accountId: string) =>
    run("Starting repair…", async (id) => {
      try {
        await api.requestFinanceAccountRepair(accountId);
        if (active.current !== owner) return void dismissToast(id);
        actionToast(
          "Repair started. nohmi is reading the bank’s history; Ledger checks shows what it finds.",
        ).success({ id });
      } catch (error) {
        if (active.current !== owner) return void dismissToast(id);
        actionToast(
          confirmedRejection(error)
            ? "This account can’t be repaired now. Reconnect it if the bank asks you to sign in."
            : "Couldn’t confirm the repair started. Check Ledger checks before trying again.",
        ).error({ id });
      }
    });
  const apply = (repair: FinanceAccountRepair) =>
    run("Applying repair…", async (id) => {
      const key = applyKeys.current.get(repair.id) ?? randomUUID();
      applyKeys.current.set(repair.id, key);
      try {
        const applied = await api.applyFinanceAccountRepair(repair.id, {
          revision: repair.revision as string,
          idempotencyKey: key,
        });
        if (active.current !== owner) return void dismissToast(id);
        applyKeys.current.delete(repair.id);
        const result = applied.result;
        actionToast(
          result
            ? `Repair applied. ${plural(result.added, "transaction")} added, ${plural(result.filledIn, "transaction")} filled in.`
            : "Repair applied.",
        ).success({ id });
      } catch (error) {
        if (active.current !== owner) return void dismissToast(id);
        if (confirmedRejection(error)) applyKeys.current.delete(repair.id);
        actionToast(
          confirmedRejection(error)
            ? "The repair preview changed. Nothing was applied; review it again."
            : "Couldn’t confirm the repair was applied. Check the account before trying again.",
        ).error({ id });
      }
    });
  return { apply, pending, start };
}

function Suggestion({
  suggestion,
  disabled,
  repair,
}: {
  suggestion: FinanceLedgerHealth["repairSuggestions"][number];
  disabled: boolean;
  repair: ReturnType<typeof useAccountRepair>;
}) {
  const latest = useFinanceRead(["account-repair", suggestion.accountId], (api) =>
    api.getLatestFinanceAccountRepair(suggestion.accountId),
  );
  const state = repairState(latest.data);
  const ready =
    latest.data?.status === "preview_ready" && !repairPreviewExpired(latest.data)
      ? latest.data
      : null;
  const running = latest.data?.status === "queued" || latest.data?.status === "running";
  return (
    <Card>
      <Copy>{suggestion.name}</Copy>
      <Copy secondary>{suggestion.message}</Copy>
      {state ? <Copy secondary>{state}</Copy> : null}
      <Actions inset={false}>
        {ready ? (
          <Action
            label="Apply repair"
            accessibilityLabel={`Apply repair to ${suggestion.name}`}
            disabled={disabled}
            onPress={() => void repair.apply(ready)}
          />
        ) : (
          <Action
            label="Repair account"
            accessibilityLabel={`Repair ${suggestion.name}`}
            disabled={disabled || running}
            onPress={() => void repair.start(suggestion.accountId)}
          />
        )}
      </Actions>
    </Card>
  );
}

/** Ledger-health suggestions for drift the ordinary sync cannot fix on its own. */
export function RepairSuggestions({
  suggestions,
  disabled,
}: {
  suggestions: FinanceLedgerHealth["repairSuggestions"];
  disabled: boolean;
}) {
  const repair = useAccountRepair();
  if (!suggestions.length) return null;
  return (
    <Section title="Suggested repairs">
      <View style={{ gap: 12 }}>
        {suggestions.map((suggestion) => (
          <Suggestion
            key={suggestion.accountId}
            suggestion={suggestion}
            disabled={disabled || repair.pending}
            repair={repair}
          />
        ))}
      </View>
    </Section>
  );
}
