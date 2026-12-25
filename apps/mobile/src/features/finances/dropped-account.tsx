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
import { spacing, useTheme, withAlpha, workspaceColor } from "../../theme";
import { useBankLink } from "./bank-link";
import { useFinance } from "./data";
import { confirmChoice } from "./goal-confirm";
import { wholeMoney } from "./money-pictures";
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
  lastBalance = null,
}: {
  account: FinanceAccount;
  waiting?: number;
  /** The last amount the bank gave for it, when nohmi has one. */
  lastBalance?: number | null;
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
  if (Platform.OS !== "web") {
    const seen = account.lastSyncedAt
      ? new Date(account.lastSyncedAt).toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
        })
      : null;
    return (
      <QuestionCard
        question={`Did you close ${name}?`}
        reason={[
          `${account.institution} stopped sharing it.`,
          seen && `It last updated on ${seen}.`,
          lastBalance !== null && `It last had ${wholeMoney(lastBalance, account.currencyCode)}.`,
          !reconnect && "Your totals wait for this answer.",
        ]
          .filter(Boolean)
          .join(" ")}
        disabled={disabled}
        waiting={waiting}
        answers={
          reconnect
            ? [reconnect, { ...closed, label: "Yes, closed" }]
            : [{ ...closed, label: "Yes, closed" }]
        }
      />
    );
  }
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
  waiting,
}: {
  question: string;
  reason: string;
  /** The last one is the main answer, at the bottom right. */
  answers: Answer[];
  disabled: boolean;
  waiting: number;
}) {
  const t = useTheme();
  const behind = Math.min(2, waiting - 1);
  return (
    <View style={{ paddingBottom: behind * 8 }}>
      {Array.from({ length: behind }, (_, index) => behind - index).map((depth) => (
        <View
          key={depth}
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 13 * depth,
            right: 13 * depth,
            height: 40,
            bottom: (behind - depth) * 8,
            borderRadius: 22,
            overflow: "hidden",
            backgroundColor: t.canvas,
            boxShadow: `0 0 0 1.5px ${t.canvas}`,
          }}
        >
          <View style={{ flex: 1, backgroundColor: withAlpha(t.ink, 0.04 + depth * 0.08) }} />
        </View>
      ))}
      <View
        style={{
          paddingHorizontal: 18,
          paddingVertical: spacing.lg,
          borderRadius: 24,
          backgroundColor: t.surface,
          ...(behind ? { boxShadow: `0 0 0 1.5px ${t.canvas}` } : {}),
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
          <Icon name="finances" color={workspaceColor(t, "finances")} size={16} />
          <Text style={{ flex: 1, color: t.secondary, fontSize: 14 }}>Finances</Text>
          {waiting > 1 && (
            <Text style={{ color: t.secondary, fontSize: 14 }}>{`1 of ${waiting}`}</Text>
          )}
        </View>
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.8}
          style={{
            color: t.ink,
            fontSize: 23,
            lineHeight: 28,
            fontWeight: "700",
            letterSpacing: -0.4,
            marginTop: spacing.sm,
            marginBottom: 4,
          }}
        >
          {question}
        </Text>
        <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 20 }}>{reason}</Text>
        <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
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
                  minHeight: 48,
                  paddingHorizontal: spacing.sm,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 24,
                  backgroundColor: main ? t.finances : t.canvas,
                  opacity: disabled ? 0.5 : 1,
                }}
              >
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={{ color: main ? t.white : t.ink, fontSize: 16, fontWeight: "600" }}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
