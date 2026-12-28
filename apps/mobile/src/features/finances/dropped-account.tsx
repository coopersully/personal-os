import { type FinanceAccount, financeAccountDropped } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { ThingPicture } from "../decisions/decision-pictures";
import { DecisionStack, decideOwn, type OwnDecision } from "../decisions/decision-stack";
import { useBankLink } from "./bank-link";
import { useFinance } from "./data";
import { confirmChoice } from "./goal-confirm";
import { InstitutionLogo } from "./institution-logo";
import { wholeMoney } from "./money-pictures";
import { confirmedRejection } from "./mutations";
import { canLinkBank } from "./plaid-link";

/** Accounts a bank stopped sharing that still count in planning, so an answer is still needed. */
export function droppedAccounts(accounts: readonly FinanceAccount[] | undefined) {
  return (accounts ?? []).filter(
    (account) => account.includeInPlanning && financeAccountDropped(account),
  );
}

/**
 * "Closed or reconnect?" for each account the bank stopped sharing. Only the person knows, and the
 * rest of Finances keeps working until they say. Both answers open something first: the check
 * before closing, or the bank's own sign-in.
 */
export function useDroppedDecisions(
  accounts: readonly FinanceAccount[],
  /** The last amount the bank gave for it, when nohmi has one. */
  lastBalance: (account: FinanceAccount) => number | null = () => null,
): OwnDecision[] {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const link = useBankLink();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  // One close is sent again under its own key until the server has confirmed or refused it.
  const sent = useRef(new Map<string, string>());
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);

  async function close(account: FinanceAccount) {
    if (!owner || busy.current) return;
    busy.current = true;
    setPending(true);
    const id = actionToast("Marking account closed…").loading();
    const idempotencyKey = sent.current.get(account.id) ?? randomUUID();
    sent.current.set(account.id, idempotencyKey);
    try {
      const result = await api.disconnectFinanceAccount(account.id, {
        idempotencyKey,
        closed: true,
      });
      if (active.current !== owner) return void dismissToast(id);
      sent.current.delete(account.id);
      if (result.outcome === "completed")
        actionToast("Account closed. History preserved.").success({ id });
      else if (result.outcome === "failed")
        actionToast(result.communication.headline).error({ id });
      else actionToast(result.communication.headline).info({ id });
    } catch (error) {
      if (active.current !== owner) return void dismissToast(id);
      if (confirmedRejection(error)) sent.current.delete(account.id);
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

  const ready = !pending && !link.pending;
  return accounts.map((account) => {
    const mask = account.accountMask && !account.name.includes(account.accountMask);
    const name = mask ? `${account.name} ••${account.accountMask}` : account.name;
    const seen = account.lastSyncedAt
      ? new Date(account.lastSyncedAt).toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
        })
      : null;
    const last = lastBalance(account);
    return {
      key: `dropped:${account.id}`,
      workspace: "finances",
      question: `Did you close ${name}?`,
      reason: [
        `${account.institution} stopped sharing it.`,
        last !== null && `It last had ${wholeMoney(last, account.currencyCode)}.`,
        canLinkBank()
          ? "Your totals wait for this answer."
          : "Your totals wait for this answer. To reconnect it, open nohmi on your iPhone.",
      ]
        .filter(Boolean)
        .join(" "),
      detail: seen ? `${name}, last updated ${seen}` : name,
      picture: (
        <ThingPicture
          leading={<InstitutionLogo account={account} />}
          title={name}
          sub={seen ? `Last updated ${seen}` : account.institution}
        />
      ),
      still: true,
      quiet: true,
      canYes: ready,
      canNo: canLinkBank(),
      yesLabel: "Yes, closed",
      noLabel: "Reconnect",
      decide: async (side) => {
        if (side === "no") void link.start(account);
        else
          confirmChoice({
            title: `Is ${name} closed?`,
            message:
              "nohmi will stop tracking it and leave it, with its past activity, out of your totals and plans. Its history stays saved.",
            cancel: "Cancel",
            accept: "It’s closed",
            onAccept: () => void close(account),
          });
        // The card stays until the account itself says it was closed or came back.
        return { outcome: "abandoned" };
      },
    };
  });
}

/** The same question on a page about the account itself. */
export function DroppedAccounts({
  accounts,
  lastBalance,
}: {
  accounts: readonly FinanceAccount[];
  lastBalance?: (account: FinanceAccount) => number | null;
}) {
  return (
    <DecisionStack decisions={useDroppedDecisions(accounts, lastBalance)} decide={decideOwn} />
  );
}
