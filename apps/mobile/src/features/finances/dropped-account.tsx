import {
  type FinanceAccount,
  financeAccountDropped,
  financeAccountFeedsSpending,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Action, Actions } from "../../components/forms/form-rows";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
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
  const question = `${account.institution} stopped sharing ${name}. Is it closed?`;
  const reason = [
    financeAccountFeedsSpending(account)
      ? "Your spending, Safe to spend and net worth wait for this answer."
      : "Your net worth waits for this answer.",
    canLinkBank() ? null : "To reconnect it, open nohmi on your iPhone.",
    waiting > 1 ? `${waiting - 1} more to answer after this.` : null,
  ]
    .filter(Boolean)
    .join(" ");
  const closed = {
    label: "It’s closed",
    accessibilityLabel: `${name} is closed`,
    onPress: () =>
      confirmChoice({
        title: `Is ${name} closed?`,
        message:
          "nohmi will stop tracking it and leave it, with its past activity, out of your totals and plans. Its history stays saved.",
        cancel: "Cancel",
        accept: "It’s closed",
        onAccept: () => void close(),
      }),
  };
  const reconnect = canLinkBank() && {
    label: "Reconnect",
    accessibilityLabel: `Reconnect ${name}`,
    onPress: () => void link.start(account),
  };
  if (Platform.OS !== "web")
    return (
      <QuestionCard
        question={question}
        reason={reason}
        disabled={disabled}
        answers={reconnect ? [reconnect, closed] : [closed]}
      />
    );
  return (
    <Card>
      <Copy>{question}</Copy>
      <Copy secondary>{reason}</Copy>
      <Actions inset={false}>
        <Action {...closed} disabled={disabled} />
        {reconnect && <Action {...reconnect} disabled={disabled} />}
      </Actions>
    </Card>
  );
}

type Answer = { label: string; accessibilityLabel: string; onPress: () => void };
/** Looks like the shared decision stack's top card. Its answers open a sheet, so it has no swipe. */
function QuestionCard({
  question,
  reason,
  answers,
  disabled,
}: {
  question: string;
  reason: string;
  /** The last one is the main answer, at the bottom right. */
  answers: Answer[];
  disabled: boolean;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        padding: spacing.lg,
        gap: spacing.sm,
        borderRadius: radius.panel,
        backgroundColor: t.surface,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        <Icon name="finances" color={workspaceColor(t, "finances")} size={16} />
        <Text style={{ color: t.secondary, fontSize: 13, fontWeight: "600" }}>Finances</Text>
      </View>
      <Text
        accessibilityRole="header"
        style={{ color: t.ink, fontSize: 17, fontWeight: "600", lineHeight: 22 }}
      >
        {question}
      </Text>
      <Text style={{ color: t.secondary }}>{reason}</Text>
      <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs }}>
        {answers.map(({ label, accessibilityLabel, onPress }, index) => {
          const main = index === answers.length - 1;
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={accessibilityLabel}
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={onPress}
              style={{
                flex: 1,
                minHeight: 44,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 99,
                backgroundColor: main ? t.finances : t.canvas,
                opacity: disabled ? 0.5 : 1,
              }}
            >
              <Text style={{ color: main ? t.white : t.ink, fontWeight: "600" }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
