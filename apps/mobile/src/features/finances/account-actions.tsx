import { ApiClientError } from "@personal-os/api-client";
import { type FinanceAccount, financeAccountRepairAvailable } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Alert } from "../../components/alert";
import { editorActionsOptions } from "../../components/editor-header";
import type { RowAction } from "../../components/row-action-button";
import { useTheme } from "../../theme";
import { useAccountRepair } from "./account-repair";
import { isCsvProvider } from "./csv-import";
import { useFinance } from "./data";
import { useManualCreation } from "./manual-creation";
import { confirmedRejection, trackingStopped } from "./mutations";

/** An account's actions: edit, provider sync, duplicate review, stop tracking and removal. */
export function useAccountActions(
  account: FinanceAccount | undefined,
  duplicate: boolean,
): RowAction[] {
  const { canAddTransaction } = useManualCreation();
  return useAccountMenu(account, duplicate, canAddTransaction);
}

const rowActions = ["sync", "add-transaction", "edit"];
/** What holding an account in the list does. The rest stays on its own page. */
export function useAccountHold(account: FinanceAccount, canAddTransaction: boolean): RowAction[] {
  const actions = useAccountMenu(account, false, canAddTransaction);
  return rowActions.flatMap((id) => actions.find((action) => action.id === id) ?? []);
}

/** `canAddTransaction` is read once for a whole list, not by each of its rows. */
function useAccountMenu(
  account: FinanceAccount | undefined,
  duplicate: boolean,
  canAddTransaction: boolean,
): RowAction[] {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const disconnectKey = useRef<string | null>(null);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);
  const repair = useAccountRepair();
  if (!account) return [];
  const tracked = account.provider === "plaid" && !trackingStopped(account);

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
      // Freshness, status and balances are re-read whatever the provider said.
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    }
  }
  const sync = () =>
    run("Syncing account…", async (id) => {
      try {
        const changed = await api.syncFinanceAccount(account.id);
        if (active.current !== owner) return void dismissToast(id);
        actionToast(
          changed
            ? `Account synced. ${changed} ${changed === 1 ? "record" : "records"} updated.`
            : "Account synced. Nothing new from the institution.",
        ).success({ id });
      } catch (error) {
        if (active.current !== owner) return void dismissToast(id);
        actionToast(
          confirmedRejection(error)
            ? "This account couldn’t sync. Check its status before retrying."
            : "Couldn’t confirm the sync. It may still finish; check Updated before retrying.",
        ).error({ id });
      }
    });
  const disconnect = () =>
    run("Stopping account tracking…", async (id) => {
      disconnectKey.current ??= randomUUID();
      try {
        const result = await api.disconnectFinanceAccount(account.id, {
          idempotencyKey: disconnectKey.current,
        });
        if (active.current !== owner) return void dismissToast(id);
        disconnectKey.current = null;
        if (result.outcome === "completed")
          actionToast("Account tracking stopped. History preserved.").success({ id });
        else if (result.outcome === "failed")
          actionToast(result.communication.headline).error({ id });
        else actionToast(result.communication.headline).info({ id });
      } catch (error) {
        if (active.current !== owner) return void dismissToast(id);
        if (confirmedRejection(error)) disconnectKey.current = null;
        actionToast(
          confirmedRejection(error)
            ? "Couldn’t stop tracking this account. It is still tracked."
            : "Couldn’t confirm tracking stopped. Check the account’s status before retrying.",
        ).error({ id });
      }
    });
  const remove = () =>
    run("Removing account…", async (id) => {
      try {
        await api.deleteFinanceAccount(account.id).catch((error: unknown) => {
          // An earlier attempt that couldn't be confirmed had removed it.
          if (!(error instanceof ApiClientError && error.status === 404)) throw error;
        });
        if (active.current !== owner) return void dismissToast(id);
        actionToast("Account removed").success({ id });
        router.back();
      } catch (error) {
        if (active.current !== owner) return void dismissToast(id);
        actionToast(
          error instanceof ApiClientError && error.status === 409
            ? "This account can’t be removed because a schedule, reimbursement or other record depends on it. You can exclude it under Planning instead."
            : confirmedRejection(error)
              ? "Couldn’t remove this account. Nothing was changed."
              : "Couldn’t confirm the account was removed. Check Accounts before retrying.",
        ).error({ id });
      }
    });
  const actions: RowAction[] = [
    {
      id: "edit",
      label: "Edit account",
      icon: "edit",
      disabled: pending,
      onPress: () => router.push({ pathname: "/finance-account-edit", params: { id: account.id } }),
    },
  ];
  if (canAddTransaction && account.provider === "manual")
    actions.push({
      id: "add-transaction",
      label: "Add transaction",
      icon: "add",
      disabled: pending,
      onPress: () =>
        router.push({ pathname: "/finance-transaction-edit", params: { accountId: account.id } }),
    });
  if (canAddTransaction && isCsvProvider(account.provider))
    actions.push({
      id: "import",
      label: "Import CSV",
      icon: "archive",
      disabled: pending,
      onPress: () =>
        router.push({ pathname: "/finance-import", params: { accountId: account.id } }),
    });
  if (tracked && account.status === "connected")
    actions.push({
      id: "sync",
      label: "Sync account",
      icon: "refresh",
      disabled: pending,
      onPress: () => void sync(),
    });
  if (financeAccountRepairAvailable(account))
    actions.push({
      id: "repair",
      label: "Repair account",
      icon: "history",
      disabled: pending || repair.pending,
      onPress: () => void repair.start(account.id),
    });
  if (duplicate)
    actions.push({
      id: "duplicate",
      label: "Review duplicate",
      icon: "categoryLayers",
      disabled: pending,
      onPress: () =>
        router.push({ pathname: "/finance-account-duplicate", params: { id: account.id } }),
    });
  if (tracked)
    actions.push({
      id: "disconnect",
      label: "Stop tracking account",
      icon: "disconnected",
      destructive: true,
      disabled: pending,
      onPress: () =>
        Alert.alert(
          `Stop tracking ${account.name}?`,
          "nohmi will stop using this account and keep its ledger history. Other accounts at this institution stay connected, and this does not revoke access at your institution. Reconnecting later requires your consent.",
          [
            { text: "Keep connected", style: "cancel" },
            { text: "Stop tracking", style: "destructive", onPress: () => void disconnect() },
          ],
        ),
    });
  if (account.provider === "manual")
    actions.push({
      id: "remove",
      label: "Remove account",
      icon: "trash",
      destructive: true,
      disabled: pending,
      onPress: () =>
        Alert.alert(
          `Remove ${account.name}?`,
          "This deletes the account, its balance and every transaction in it. It can’t be undone.",
          [
            { text: "Keep account", style: "cancel" },
            { text: "Remove", style: "destructive", onPress: () => void remove() },
          ],
        ),
    });
  return actions;
}

export function AccountActions({
  account,
  duplicate,
}: {
  account: FinanceAccount;
  duplicate: boolean;
}) {
  const t = useTheme();
  const actions = useAccountActions(account, duplicate);
  return <Stack.Screen options={editorActionsOptions("Account actions", actions, t)} />;
}
