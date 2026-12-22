import {
  type FinanceAccount,
  financeAccountDropped,
  financeAccountFeedsSpending,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Action, Actions } from "../../components/forms/form-rows";
import { useBankLink } from "./bank-link";
import { useFinance } from "./data";
import { confirmChoice } from "./goal-confirm";
import { confirmedRejection } from "./mutations";
import { canLinkBank } from "./plaid-link";
import { Card, Copy } from "./ui";

/** Accounts a bank stopped sharing that still count in planning, so an answer is still needed. */
export function droppedAccounts(accounts: readonly FinanceAccount[] | undefined) {
  return (accounts ?? []).filter(
    (account) => account.includeInPlanning && financeAccountDropped(account),
  );
}

/**
 * "Closed or reconnect?" for an account the bank stopped sharing. Only the person knows, and the
 * rest of Finances keeps working until they say. One question shows at a time.
 */
export function DroppedAccountQuestion({
  account,
  waiting = 1,
}: {
  account: FinanceAccount;
  waiting?: number;
}) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const link = useBankLink();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const key = useRef<string | null>(null);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);

  async function close() {
    if (!owner || busy.current) return;
    busy.current = true;
    setPending(true);
    const id = actionToast("Marking account closed…").loading();
    key.current ??= randomUUID();
    try {
      const result = await api.disconnectFinanceAccount(account.id, {
        idempotencyKey: key.current,
        closed: true,
      });
      if (active.current !== owner) return void dismissToast(id);
      key.current = null;
      if (result.outcome === "completed")
        actionToast("Account closed. History preserved.").success({ id });
      else if (result.outcome === "failed")
        actionToast(result.communication.headline).error({ id });
      else actionToast(result.communication.headline).info({ id });
    } catch (error) {
      if (active.current !== owner) return void dismissToast(id);
      if (confirmedRejection(error)) key.current = null;
      actionToast(
        confirmedRejection(error)
          ? "Couldn’t mark this account closed. Nothing changed."
          : "Couldn’t confirm the account was closed. Check its status before retrying.",
      ).error({ id });
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    }
  }

  const disabled = pending || link.pending;
  const mask = account.accountMask && !account.name.includes(account.accountMask);
  const name = mask ? `${account.name} ••${account.accountMask}` : account.name;
  return (
    <Card>
      <Copy>{`${account.institution} stopped sharing ${name}. Is it closed?`}</Copy>
      <Copy secondary>
        {[
          financeAccountFeedsSpending(account)
            ? "Your spending, Safe to spend and net worth wait for this answer."
            : "Your net worth waits for this answer.",
          canLinkBank() ? null : "To reconnect it, open nohmi on your iPhone.",
          waiting > 1 ? `${waiting - 1} more to answer after this.` : null,
        ]
          .filter(Boolean)
          .join(" ")}
      </Copy>
      <Actions inset={false}>
        <Action
          label="It’s closed"
          accessibilityLabel={`${name} is closed`}
          disabled={disabled}
          onPress={() =>
            confirmChoice({
              title: `Is ${name} closed?`,
              message:
                "nohmi will stop tracking it and leave it, with its past activity, out of your totals and plans. Its history stays saved.",
              cancel: "Cancel",
              accept: "It’s closed",
              onAccept: () => void close(),
            })
          }
        />
        {canLinkBank() && (
          <Action
            label="Reconnect"
            accessibilityLabel={`Reconnect ${name}`}
            disabled={disabled}
            onPress={() => void link.start(account)}
          />
        )}
      </Actions>
    </Card>
  );
}
