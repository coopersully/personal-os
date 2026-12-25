import { ApiClientError } from "@personal-os/api-client";
import type { FinanceTransaction } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Alert } from "../../components/alert";
import { editorActionsOptions } from "../../components/editor-header";
import type { RowAction } from "../../components/row-action-button";
import { useTheme } from "../../theme";
import { useFinance } from "./data";
import { confirmedRejection } from "./mutations";
import { isSplit } from "./splits";
import { canBeRefund } from "./transaction-refund";

/**
 * One transaction's actions. Splitting is offered once a transaction has posted. Remove is offered only where the server allows it: on a
 * transaction whose account is known to be manual. Imported records keep their evidence.
 */
function useTransactionActions(
  item: FinanceTransaction,
  manualAccount: boolean,
  /** The record is gone, so its own page closes. */
  removed?: () => void,
): RowAction[] {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const removal = useRef<{ identity: string; key: string } | null>(null);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);

  async function remove() {
    if (!owner || active.current !== owner || !item.editRevision || busy.current) return;
    busy.current = true;
    setPending(true);
    const id = actionToast("Removing transaction…").loading();
    // An unconfirmed removal keeps its key, so trying again cannot act twice.
    const identity = JSON.stringify([owner, item.id, item.editRevision, item.updatedAt]);
    if (removal.current?.identity !== identity) removal.current = { identity, key: randomUUID() };
    const leave = async () => {
      removed?.();
      // Everything derived from the ledger is re-read except the removed record itself, which
      // this screen still shows until it closes and would only fail to load.
      await client.invalidateQueries({
        queryKey: ["finances", owner],
        predicate: (entry) =>
          !(entry.queryKey[2] === "transaction" && entry.queryKey[3] === item.id),
      });
    };
    try {
      const result = await api.removeFinanceTransaction(item.id, {
        idempotencyKey: removal.current.key,
        expectedEditRevision: item.editRevision,
        expectedTransactionUpdatedAt: item.updatedAt,
      });
      if (active.current !== owner) return void dismissToast(id);
      removal.current = null;
      if (result.outcome === "completed") {
        actionToast("Transaction removed").success({ id });
        await leave();
        return;
      }
      if (result.outcome === "failed") actionToast(result.communication.headline).error({ id });
      else actionToast(result.communication.headline).info({ id });
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    } catch (error) {
      if (active.current !== owner) return void dismissToast(id);
      if (confirmedRejection(error)) removal.current = null;
      if (error instanceof ApiClientError && error.status === 404) {
        actionToast("This transaction was already removed.").info({ id });
        await leave();
        return;
      }
      actionToast(
        error instanceof ApiClientError && error.status === 409
          ? "Couldn’t remove this transaction. Review the latest details before trying again."
          : confirmedRejection(error)
            ? "Couldn’t remove this transaction. It is still recorded."
            : "Couldn’t confirm the removal. Check Transactions before trying again.",
      ).error({ id });
      // Rejected or unknown, the cached record may be stale.
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
    }
  }

  const actions: RowAction[] = [
    {
      id: "edit",
      label: "Edit transaction",
      icon: "edit",
      disabled: pending,
      onPress: () =>
        router.push({ pathname: "/finance-transaction-edit", params: { id: item.id } }),
    },
  ];
  // The server gives a breakdown only to a posted transaction.
  if (!item.pending)
    actions.push({
      id: "split",
      label: isSplit(item) ? "Edit splits" : "Split transaction",
      icon: "categoryLayers",
      disabled: pending,
      onPress: () =>
        router.push({
          pathname: "/finance-transaction-edit",
          params: { id: item.id, field: "splits" },
        }),
    });
  if (canBeRefund(item))
    actions.push({
      id: "refund",
      label: "This is a refund",
      icon: "receipt",
      disabled: pending,
      onPress: () =>
        router.push({
          pathname: "/finance-transaction-edit",
          params: { id: item.id, field: "refund" },
        }),
    });
  if (manualAccount && item.editRevision)
    actions.push({
      id: "remove",
      label: "Remove transaction",
      icon: "trash",
      destructive: true,
      disabled: pending,
      onPress: () =>
        Alert.alert(
          `Remove ${item.merchant}?`,
          "This deletes the transaction from your records. It cannot be undone.",
          [
            { text: "Keep transaction", style: "cancel" },
            { text: "Remove", style: "destructive", onPress: () => void remove() },
          ],
        ),
    });
  return actions;
}

export function TransactionActions({
  item,
  manualAccount,
}: {
  item: FinanceTransaction;
  manualAccount: boolean;
}) {
  const t = useTheme();
  const actions = useTransactionActions(item, manualAccount, router.back);
  return <Stack.Screen options={editorActionsOptions("Transaction actions", actions, t)} />;
}

const rowOrder = ["split", "refund", "edit"];
/**
 * What holding a transaction in a list does. Changing its category comes first, because that is
 * what a list of transactions is mostly read for.
 */
export function useTransactionHold(
  item: FinanceTransaction,
  onSelect?: (() => void) | undefined,
): RowAction[] {
  const actions = useTransactionActions(item, item.manualEntry === true);
  return [
    // A split transaction has several categories, which its splits change.
    ...(isSplit(item)
      ? []
      : [
          {
            id: "category",
            label: "Change category",
            icon: "categoryTags" as const,
            onPress: () =>
              router.push({
                pathname: "/finance-transaction-edit",
                params: { id: item.id, field: "category" },
              }),
          },
        ]),
    ...rowOrder.flatMap((id) => actions.find((action) => action.id === id) ?? []),
    ...(onSelect
      ? [{ id: "select", label: "Select", icon: "check" as const, onPress: onSelect }]
      : []),
    ...actions.filter((action) => action.destructive),
  ];
}
