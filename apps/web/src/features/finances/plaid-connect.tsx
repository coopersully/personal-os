import type { ExchangePlaidTokenInput, FinancePlaidLink } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { usePlaidLink } from "react-plaid-link";
import { toast } from "sonner";
import { ActionButton as Button } from "@/components/action-button";
import { RefreshIcon } from "@/components/icons";
import { api } from "../../api.js";
import { InlineError } from "../../components/async-state.js";
import { MutationFeedback } from "../../components/mutation-feedback.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";
import {
  type PreferenceSession,
  sameSession,
  usePreferenceSession,
} from "../workspace-settings/account-save-session.js";
import { isConfirmedFinanceMutationFailure } from "./mutation-retry.js";

export function PlaidConnectButton({
  label = "Connect bank",
  onConnected,
  accountId,
  iconOnly = false,
}: {
  iconOnly?: boolean;
  label?: string;
  accountId?: string;
  onConnected: () => Promise<unknown>;
}) {
  const status = useQuery({ queryFn: api.getPlaidStatus, queryKey: ["plaid-status"] });

  if (status.isPending) {
    return (
      <Button
        disabled
        size={iconOnly ? "icon-sm" : "sm"}
        variant="outline"
        aria-label="Checking bank connection availability"
      >
        {iconOnly ? <RefreshIcon aria-hidden="true" /> : "Checking Plaid"}
      </Button>
    );
  }
  if (status.isError && iconOnly)
    return (
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Retry checking bank connection availability"
        onClick={() => status.refetch()}
      >
        <RefreshIcon aria-hidden="true" />
      </Button>
    );
  if (status.isError)
    return (
      <InlineError
        error={status.error}
        title="Couldn’t check bank connection availability."
        retry={() => status.refetch()}
      />
    );
  if (!status.data.available) {
    return (
      <Button
        disabled
        size={iconOnly ? "icon-sm" : "sm"}
        variant="outline"
        aria-label="Bank connection unavailable: Plaid needs keys"
      >
        {iconOnly ? <RefreshIcon aria-hidden="true" /> : "Plaid needs keys"}
      </Button>
    );
  }
  const environmentLabel =
    status.data.environment === "sandbox"
      ? "Sandbox test bank"
      : status.data.environment === "development"
        ? "Development test bank"
        : null;
  return (
    <AvailablePlaidConnectButton
      {...(accountId ? { accountId } : {})}
      label={environmentLabel ? `${label} · ${environmentLabel}` : label}
      onConnected={onConnected}
      iconOnly={iconOnly}
    />
  );
}

function AvailablePlaidConnectButton({
  accountId,
  label,
  onConnected,
  iconOnly,
}: {
  accountId?: string;
  label: string;
  iconOnly: boolean;
  onConnected: () => Promise<unknown>;
}) {
  const [link, setLink] = useState<
    (FinancePlaidLink & { session: PreferenceSession; accountId: string | undefined }) | null
  >(null);
  const [reconnectKey, setReconnectKey] = useState(() => crypto.randomUUID());
  const client = useQueryClient();
  const session = usePreferenceSession(client);
  const receipts = useQuery({
    queryKey: ["finance-bank-recovery", session.owner, session.epoch],
    queryFn: api.listRecoverableFinanceConnections,
    enabled: !!session.owner && !accountId && !iconOnly,
    refetchInterval: (query) => (query.state.data?.some((receipt) => receipt.busy) ? 5000 : false),
  });
  const refresh = async () => {
    if (!sameSession(client, session)) return;
    await Promise.all([receipts.refetch(), onConnected()]);
  };
  const resume = useFeedbackMutation({
    feedback: {
      action: "finish connecting this bank",
      pending: "Saving bank accounts…",
      success: "Bank connected.",
      safeToRetry: true,
      form: false,
    },
    mutationFn: async (id: string) => {
      if (!sameSession(client, session)) throw new Error("Sign in again to finish connecting.");
      const result = await api.completeFinanceAccountConnection(id);
      if (result.data.status !== "connected")
        throw new Error("Check this connection before trying again.");
    },
    onSettled: refresh,
  });
  const linkToken = useFeedbackMutation({
    feedback: { action: "open bank connection", safeToRetry: true, form: false },
    mutationFn: async (opened: PreferenceSession) => {
      if (!sameSession(client, opened)) throw new Error("Sign in again to connect a bank.");
      return { ...(await api.getPlaidLinkToken(accountId)), session: opened, accountId };
    },
    onSuccess: (created) => {
      if (sameSession(client, created.session)) setLink(created);
    },
  });
  const exchange = useFeedbackMutation({
    feedback: { action: "connect this bank", safeToRetry: false, form: false },
    mutationFn: ({
      input,
      opened,
    }: {
      input: ExchangePlaidTokenInput;
      opened: PreferenceSession;
    }) => {
      if (!sameSession(client, opened)) throw new Error("Sign in again to connect a bank.");
      return api.exchangePlaidToken(input);
    },
    onSuccess: async (_, attempt) => {
      if (sameSession(client, attempt.opened)) await onConnected();
    },
    onError: refresh,
  });
  const reconnect = useFeedbackMutation({
    feedback: {
      action: "verify bank authorization and schedule synchronization",
      pending: "Verifying bank authorization…",
      success: "Bank authorization verified; synchronization scheduled.",
      safeToRetry: true,
      form: false,
    },
    mutationFn: (opened: PreferenceSession) => {
      if (!sameSession(client, opened)) throw new Error("Sign in again to connect a bank.");
      if (!accountId) throw new Error("Choose an account to reconnect.");
      return api.completePlaidReconnect(accountId, reconnectKey);
    },
    onError: (error) => {
      if (isConfirmedFinanceMutationFailure(error)) setReconnectKey(crypto.randomUUID());
    },
    onSuccess: async () => {
      setReconnectKey(crypto.randomUUID());
      await onConnected();
    },
  });
  const token =
    link && link.accountId === accountId && sameSession(client, link.session)
      ? link.linkToken
      : null;
  const { open, ready } = usePlaidLink({
    onSuccess: (publicToken, metadata) => {
      // The cookie may change while a bank window is still open. Keep the
      // original owner and epoch with this exact Link, including update mode.
      if (!link || link.accountId !== accountId || !sameSession(client, link.session)) return;
      if (accountId) {
        reconnect.mutate(link.session);
        return;
      }
      if (!publicToken || !link.intentId) {
        toast.error("Plaid completed without a bank connection. Try connecting again.");
        return;
      }
      exchange.mutate({
        opened: link.session,
        input: {
          intentId: link.intentId,
          publicToken,
          institution: metadata?.institution?.name ?? null,
          metadata: {
            institutionId: metadata?.institution?.institution_id ?? null,
            accounts: (metadata?.accounts ?? []).map((account) => ({
              name: account.name,
              mask: account.mask,
            })),
          },
        },
      });
    },
    token,
  });

  useEffect(() => {
    if (token && ready) open();
  }, [open, ready, token]);

  return (
    <div className="plaid-connect">
      {receipts.isError && (
        <Button variant="outline" size="sm" onClick={() => void receipts.refetch()}>
          Check saved bank connections
        </Button>
      )}
      {receipts.data?.map((receipt) => (
        <Button
          key={receipt.id}
          variant="outline"
          size="sm"
          disabled={receipt.busy || resume.isPending || exchange.isPending || linkToken.isPending}
          onClick={() => resume.mutate(receipt.id)}
        >
          {receipt.busy ? "Saving bank accounts" : "Finish connecting bank"} ·{" "}
          {new Date(receipt.createdAt).toLocaleString()} · {receipt.id.slice(-8)}
        </Button>
      ))}
      <Button
        disabled={
          resume.isPending || linkToken.isPending || exchange.isPending || reconnect.isPending
        }
        onClick={() => {
          linkToken.mutate(session);
        }}
        size={iconOnly ? "icon-sm" : "sm"}
        variant={iconOnly ? "ghost" : "default"}
        aria-label={
          linkToken.isPending || exchange.isPending || reconnect.isPending
            ? "Connecting bank"
            : label
        }
      >
        {iconOnly ? (
          <RefreshIcon aria-hidden="true" />
        ) : linkToken.isPending || exchange.isPending || reconnect.isPending ? (
          "Connecting bank"
        ) : (
          label
        )}
      </Button>
      <MutationFeedback feedback={linkToken.feedback} />
      <MutationFeedback feedback={exchange.feedback} />
      <MutationFeedback feedback={reconnect.feedback} />
    </div>
  );
}
