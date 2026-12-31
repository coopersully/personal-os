import { ApiClientError } from "@personal-os/api-client";
import {
  type FinanceAccount,
  type FinancePlaidLink,
  financeBankRecoveryMessage,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { connectionProblemsKey } from "../../components/connection-problems";
import { useRepairFromAlert } from "../../components/connection-repair";
import { Action, Actions } from "../../components/forms/form-rows";
import { hasPictures } from "../../components/picture-screen";
import { relativeTime } from "../../components/when";
import { openMainApp, workspaceApp } from "../../navigation/workspace-app";
import { useAuth } from "../auth/context";
import { useFinance } from "./data";
import {
  confirmedRejection,
  financeWriteFailure,
  revokedAccess,
  trackingStopped,
} from "./mutations";
import { canLinkBank, type LinkedBank, openBankLink } from "./plaid-link";
import { IconTile, moneyTone, SheetRow } from "./sheet";
import { FinanceRow } from "./ui";

/** The server's own reason for a refusal, when it gave one. */
function reason(error: { message?: string }) {
  const text = error.message?.trim();
  return text ? ` ${text}` : "";
}

/**
 * A reconnect whose outcome is unknown keeps its key, so a retry cannot verify twice. Keys live
 * outside the screen, per person and account, because the screen may be left mid-attempt.
 */
const reconnectKeys = new Map<string, string>();

/**
 * Connects a bank, or signs in again for one account, through Plaid's native Link. One Sonner
 * toast follows the attempt from opening to the outcome the server confirmed, whether or not the
 * screen that started it is still open.
 */
export function useBankLink() {
  const { session } = useAuth();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  /** The session the attempt began in; a result for someone who has since signed out is dropped. */
  const began = useRef(session.epoch());
  const stale = () => session.epoch() !== began.current;

  async function exchange(id: string | number, bank: LinkedBank, intentId: string) {
    try {
      // A public token is exchanged once. An unconfirmed exchange is never sent again.
      const accounts = await api.exchangePlaidToken({
        intentId,
        publicToken: bank.publicToken,
        institution: bank.institution,
        metadata: { institutionId: bank.institutionId, accounts: bank.accounts },
      });
      if (stale()) return void dismissToast(id);
      actionToast(
        accounts.length
          ? `Connected ${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}.`
          : "Bank connected. It shared no accounts.",
      ).success({ id });
    } catch (error) {
      if (stale()) return void dismissToast(id);
      const bankMessage =
        error instanceof ApiClientError ? financeBankRecoveryMessage(error.details) : null;
      if (bankMessage) return void actionToast(bankMessage).error({ id });
      actionToast(
        financeWriteFailure(error) === "revoked"
          ? revokedAccess
          : confirmedRejection(error)
            ? `Nothing was connected.${reason(error)}`
            : "Couldn’t confirm the connection. Check Accounts before connecting again.",
      ).error({ id });
    }
  }

  async function verify(id: string | number, account: FinanceAccount) {
    const slot = `${owner}:${account.id}`;
    const key = reconnectKeys.get(slot) ?? randomUUID();
    reconnectKeys.set(slot, key);
    try {
      await api.completePlaidReconnect(account.id, key);
      reconnectKeys.delete(slot);
      if (stale()) return void dismissToast(id);
      actionToast("Bank sign-in verified. A sync is scheduled.").unseen({ id });
    } catch (error) {
      if (confirmedRejection(error)) reconnectKeys.delete(slot);
      if (stale()) return void dismissToast(id);
      actionToast(
        financeWriteFailure(error) === "revoked"
          ? "Bank sign-in finished, but nohmi couldn’t record it: you no longer have permission to change finances. Check the account’s status."
          : confirmedRejection(error)
            ? `Couldn’t verify this bank sign-in.${reason(error)}`
            : "Couldn’t confirm the bank sign-in was verified. Check the account’s status before trying again.",
      ).error({ id });
    }
  }

  /** Without an account this connects a new bank; with one it signs in again for that account. */
  async function start(account?: FinanceAccount) {
    if (!owner || busy.current) return;
    // A bank that signs in through its own app returns to the main app, so it starts there too.
    if (workspaceApp) {
      const place = account
        ? `finance-account?id=${encodeURIComponent(account.id)}`
        : "finances/accounts";
      if (!(await openMainApp(place)))
        actionToast("Couldn’t open nohmi").error("Banks connect in the main nohmi app.");
      return;
    }
    busy.current = true;
    began.current = session.epoch();
    setPending(true);
    const unchanged = account ? "Nothing changed." : "Nothing was connected.";
    const id = actionToast("Opening bank sign-in…").loading();
    try {
      let link: FinancePlaidLink;
      try {
        const status = await api.getPlaidStatus();
        if (stale()) return void dismissToast(id);
        if (!status.available)
          return void actionToast(
            `Bank connections aren’t set up on this server. ${unchanged}`,
          ).error({
            id,
          });
        link = await api.getPlaidLinkToken(account?.id, "ios");
      } catch (error) {
        if (stale()) return void dismissToast(id);
        return void actionToast(
          confirmedRejection(error)
            ? `Couldn’t start bank sign-in.${reason(error)}`
            : `Couldn’t start bank sign-in. ${unchanged}`,
        ).error({ id });
      }
      if (stale()) return void dismissToast(id);
      let outcome: Awaited<ReturnType<typeof openBankLink>>;
      try {
        outcome = await openBankLink(link.linkToken);
      } catch {
        if (stale()) return void dismissToast(id);
        return void actionToast(`Bank sign-in couldn’t open on this iPhone. ${unchanged}`).error({
          id,
        });
      }
      if (stale()) return void dismissToast(id);
      if (outcome.kind === "cancelled")
        return void actionToast(`Bank sign-in cancelled. ${unchanged}`).info({ id });
      if (outcome.kind === "failed")
        return void actionToast(`Bank sign-in didn’t finish. ${unchanged}`).error({ id });
      actionToast(account ? "Verifying bank sign-in…" : "Connecting accounts…").loading({ id });
      if (account) await verify(id, account);
      else if (link.intentId) await exchange(id, outcome.bank, link.intentId);
      else actionToast("Start bank sign-in again to connect this account.").error({ id });
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
      // Accounts, status and freshness are re-read whatever the outcome was.
      void client.invalidateQueries({ queryKey: ["finances", owner] });
      void client.invalidateQueries({ queryKey: connectionProblemsKey(owner) });
    }
  }
  async function resume(connectionId: string) {
    if (!owner || busy.current) return;
    busy.current = true;
    began.current = session.epoch();
    setPending(true);
    const id = actionToast("Saving bank accounts…").loading();
    try {
      const result = await api.completeFinanceAccountConnection(connectionId);
      if (stale()) return void dismissToast(id);
      if (result.data.status === "connected") actionToast("Bank connected.").success({ id });
      else actionToast("Check this connection before trying again.").error({ id });
    } catch (error) {
      if (stale()) return void dismissToast(id);
      actionToast(
        confirmedRejection(error)
          ? `Couldn’t save this bank.${reason(error)}`
          : "Check Accounts before trying again.",
      ).error({ id });
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    }
  }
  return { pending, start, resume };
}

/**
 * Accounts tab entry: connect a bank or card through Plaid without leaving the app. With `connect`
 * off, the page has its own Connect and this only shows connections still waiting to be saved.
 */
export function ConnectBank({ connect = true }: { connect?: boolean } = {}) {
  const link = useBankLink();
  const { api, owner } = useFinance();
  const receipts = useQuery({
    queryKey: ["finances", owner, "bank-recovery"],
    enabled: Boolean(owner),
    queryFn: () => api.listRecoverableFinanceConnections(),
    refetchInterval: (query) => (query.state.data?.some((receipt) => receipt.busy) ? 5000 : false),
  });
  if (!(connect && canLinkBank()) && !receipts.data?.length && !(canLinkBank() && receipts.isError))
    return null;
  return (
    <Actions inset={false}>
      {receipts.isError && (
        <Action label="Check saved bank connections" onPress={() => void receipts.refetch()} />
      )}
      {receipts.data?.map((receipt) => (
        <Action
          key={receipt.id}
          label={`${receipt.busy ? "Saving bank accounts" : "Finish connecting bank"} · ${relativeTime(receipt.createdAt)} · ${receipt.id.slice(-8)}`}
          disabled={receipt.busy || link.pending}
          onPress={() => void link.resume(receipt.id)}
        />
      ))}
      {connect && canLinkBank() && (
        <Action
          label="Connect a bank"
          accessibilityLabel="Connect a bank or card with Plaid"
          disabled={link.pending}
          onPress={() => void link.start()}
        />
      )}
    </Actions>
  );
}

/** Whether this account's bank sign-in has lapsed and can be renewed here. */
export function needsBankSignIn(account: FinanceAccount) {
  return (
    account.provider === "plaid" && account.status === "needs_reauth" && !trackingStopped(account)
  );
}

/** Account page row: sign in again with the bank for an account that needs it. */
export function ReconnectBank({ account }: { account: FinanceAccount }) {
  const link = useBankLink();
  const wanted = canLinkBank() && needsBankSignIn(account);
  useRepairFromAlert(wanted ? () => void link.start(account) : undefined);
  if (!wanted) return null;
  if (hasPictures)
    return (
      <SheetRow
        title="Reconnect account"
        detail={`Sign in with ${account.institution} again to resume updates.`}
        leading={<IconTile icon="refresh" tone={moneyTone.gold} />}
        onPress={() => void link.start(account)}
      />
    );
  return (
    <FinanceRow
      centered
      title="Reconnect account"
      subtitle={`Sign in with ${account.institution} again to resume updates.`}
      icon="refresh"
      onPress={() => void link.start(account)}
    />
  );
}
