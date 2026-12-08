import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Pressable, TextInput, View } from "react-native";
import { toast } from "sonner-native";
import { Icon, type IconName } from "../../components/icons";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { AttachmentChip } from "./attachment-chip";
import { categoryIcon } from "./category-presentation";
import { useFinance, useFinanceRead } from "./data";
import { dayWords, localToday } from "./pieces";
import { recordAmount } from "./presentation";
import { ReadState } from "./ui";

/** Something a message is about, carried with it and shown above the field until it is sent. */
export type ComposerAttachment = {
  icon: IconName;
  title: string;
  detail: string;
  caseId: string | null;
  refs: { kind: "review_case"; id: string }[];
  /** Written before the message when no record reference can carry the subject. */
  preface: string | null;
  /** Opens what the attachment stands for again, when it can be opened. */
  onPress?: (() => void) | undefined;
  onRemove: () => void;
  onSent: () => void;
};

/** Keep the delivery key on uncertain retries; only a server receipt clears the draft. */
export function ConversationComposer({
  placeholder = "How much did I spend on groceries this month?",
  subject,
  joinedAbove,
  onDraftChange,
  onFocus,
}: {
  placeholder?: string;
  subject?: ComposerAttachment | undefined;
  /** How far an open decision above has joined this field; its top corners square off as it does. */
  joinedAbove?: Animated.Value | undefined;
  onDraftChange?: ((text: string) => void) | undefined;
  onFocus?: (() => void) | undefined;
} = {}) {
  const { api, owner, timezone } = useFinance();
  const client = useQueryClient();
  const { transactionId } = useLocalSearchParams<{ transactionId?: string }>();
  const attachment = useFinanceRead(
    ["transaction", transactionId],
    (api) => {
      if (!transactionId) throw new Error("No transaction selected");
      return api.getFinanceTransaction(transactionId);
    },
    !!transactionId,
  );
  const attached = attachment.data?.data;
  const attachmentBlocked =
    !!transactionId && (!attached || attachment.isError || attached.id !== transactionId);
  const removeAttachment = () => router.setParams({ transactionId: undefined });
  const readiness = useFinanceRead(["conversation-readiness"], (api) =>
    api.getFinanceConversationReadiness(),
  );
  const t = useTheme();
  const [text, setDraft] = useState("");
  const setText = (value: string) => {
    setDraft(value);
    onDraftChange?.(value);
  };
  const [pending, setPending] = useState(false);
  const attempt = useRef<{
    text: string;
    key: string;
    transactionId?: string;
    subject?: string | undefined;
  } | null>(null);
  const busy = useRef(false);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);
  const subjectKey = subject ? `${subject.title}\n${subject.detail}` : undefined;
  const send = async () => {
    if (
      !owner ||
      !text.trim() ||
      busy.current ||
      !readiness.data?.canSend ||
      readiness.isError ||
      attachmentBlocked
    )
      return;
    if (
      !attempt.current ||
      attempt.current.text !== text.trim() ||
      attempt.current.transactionId !== transactionId ||
      attempt.current.subject !== subjectKey
    )
      attempt.current = {
        text: text.trim(),
        key: randomUUID(),
        transactionId,
        subject: subjectKey,
      };
    const current = attempt.current;
    busy.current = true;
    setPending(true);
    const id = toast.loading("Sending message…");
    try {
      await api.sendFinanceConversationMessage({
        text: subject?.preface ? `${subject.preface} ${current.text}` : current.text,
        idempotencyKey: current.key,
        caseId: subject?.caseId ?? null,
        recordRefs: [
          ...(current.transactionId
            ? [{ kind: "transaction" as const, id: current.transactionId }]
            : []),
          ...(subject?.refs ?? []),
        ],
      });
      if (active.current !== owner) {
        toast.dismiss(id);
        return;
      }
      setText("");
      if (current.transactionId) removeAttachment();
      subject?.onSent();
      attempt.current = null;
      toast.success("Message sent", { id });
      void client.invalidateQueries({ queryKey: ["finances", owner, "conversation"] });
    } catch {
      if (active.current === owner)
        toast.error("Couldn’t confirm delivery. Your draft is saved here; try sending again.", {
          id,
        });
      else toast.dismiss(id);
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
    }
  };
  return (
    <ReadState query={readiness}>
      <View style={{ gap: spacing.sm }}>
        {!!transactionId && (
          <AttachmentChip
            icon={categoryIcon(attached?.category ?? "Uncategorized")}
            title={
              attached && !attachmentBlocked
                ? attached.merchant
                : attachment.isPending
                  ? "Loading transaction…"
                  : "Transaction unavailable"
            }
            detail={
              attached && !attachmentBlocked
                ? `${recordAmount(attached.amount, attached.currencyCode)} · ${dayWords(attached.date, localToday(timezone))}`
                : null
            }
            disabled={pending}
            onRemove={removeAttachment}
            removeLabel="Remove transaction attachment"
          />
        )}
        {subject && (
          <AttachmentChip
            icon={subject.icon}
            title={subject.title}
            detail={subject.detail}
            hint="Opens this decision again"
            disabled={pending}
            onPress={subject.onPress}
            onRemove={subject.onRemove}
            removeLabel="Remove decision attachment"
          />
        )}
        <Animated.View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            backgroundColor: t.surface,
            borderRadius: radius.panel,
            ...(joinedAbove
              ? {
                  borderTopLeftRadius: joinedAbove.interpolate({
                    inputRange: [0, 1],
                    outputRange: [radius.panel, 0],
                  }),
                  borderTopRightRadius: joinedAbove.interpolate({
                    inputRange: [0, 1],
                    outputRange: [radius.panel, 0],
                  }),
                  borderTopWidth: joinedAbove.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, 1],
                  }),
                  borderTopColor: t.line,
                }
              : {}),
            paddingRight: 4,
          }}
        >
          <TextInput
            accessibilityLabel="Message nohmi"
            placeholder={placeholder}
            multiline
            maxLength={10000}
            value={text}
            editable={!pending}
            onChangeText={setText}
            onFocus={onFocus}
            placeholderTextColor={t.secondary}
            style={{
              color: t.ink,

              paddingHorizontal: spacing.md,
              paddingVertical: spacing.md,
              flex: 1,
              minHeight: 44,
              maxHeight: 120,
              fontSize: 16,
              textAlignVertical: "top",
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            disabled={
              pending ||
              !text.trim() ||
              !readiness.data?.canSend ||
              readiness.isError ||
              attachmentBlocked
            }
            onPress={() => void send()}
            style={{
              alignSelf: "flex-end",
              width: 44,
              height: 44,
              alignItems: "center",
              marginBottom: 2,
              justifyContent: "center",
              borderRadius: 22,
              opacity:
                pending ||
                !text.trim() ||
                !readiness.data?.canSend ||
                readiness.isError ||
                attachmentBlocked
                  ? 0.5
                  : 1,
            }}
          >
            {pending ? (
              <ActivityIndicator color={workspaceColor(t, "finances")} />
            ) : (
              <Icon name="send" filled size={32} color={workspaceColor(t, "finances")} />
            )}
          </Pressable>
        </Animated.View>
      </View>
    </ReadState>
  );
}
