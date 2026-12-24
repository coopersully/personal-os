import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { Icon } from "../../components/icons";
import { hasPictures } from "../../components/picture-screen";
import { radius, spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { useCategoryIcon } from "./category-look";
import { useFinance, useFinanceRead } from "./data";
import { financeLabel, recordAmount } from "./presentation";
import { ReadState } from "./ui";

type Attachment = {
  transactionId: string | undefined;
  onAttach: (transactionId: string | undefined) => void;
};

/** The conversation page's composer: its attached transaction lives in the address. */
export function ConversationComposer() {
  const { transactionId } = useLocalSearchParams<{ transactionId?: string }>();
  return (
    <OwnedDraft
      transactionId={transactionId}
      onAttach={(next) => router.setParams({ transactionId: next })}
      active
    />
  );
}

/**
 * The composer beside another page. That page's address may name a transaction it is showing,
 * so this composer keeps its own attachment and never reads or changes the address.
 */
export function DockedConversationComposer({ active }: { active: boolean }) {
  const [transactionId, setTransactionId] = useState<string>();
  return <OwnedDraft transactionId={transactionId} onAttach={setTransactionId} active={active} />;
}

/** Keep the delivery key on uncertain retries; only a server receipt clears the draft. */
function OwnedDraft({ transactionId, ...props }: Attachment & { active: boolean }) {
  const { owner } = useFinance();
  const { session } = useAuth();
  // Navigation is never consent to retarget an unsent or uncertain message.
  // A remount also isolates a late success callback from the next attachment.
  return (
    <MessageDraft
      key={JSON.stringify([owner, session.epoch(), transactionId])}
      transactionId={transactionId}
      {...props}
    />
  );
}

function MessageDraft({
  transactionId,
  onAttach,
  active: shown,
}: Attachment & { active: boolean }) {
  const categoryIcon = useCategoryIcon();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const attachment = useFinanceRead(
    ["transaction", transactionId],
    (api) => {
      if (!transactionId) throw new Error("No transaction selected");
      return api.getFinanceTransaction(transactionId);
    },
    shown && !!transactionId,
  );
  const attached = attachment.data?.data;
  const attachmentBlocked =
    !!transactionId && (!attached || attachment.isError || attached.id !== transactionId);

  const readiness = useFinanceRead(
    ["conversation-readiness"],
    (api) => api.getFinanceConversationReadiness(),
    shown,
  );
  const t = useTheme();
  const { session } = useAuth();
  const epoch = session.epoch();
  // The authenticated QueryClient is cleared on sign-out. Do not put a message in storage.
  const scope = ["finance-message-draft", owner, epoch];
  const draftKey = [...scope, transactionId ?? null];
  type Draft = { text: string; keys: Record<string, string> };
  const local = useQuery<Draft>({
    queryKey: draftKey,
    queryFn: skipToken,
    enabled: false,
    gcTime: Infinity,
    initialData: () => ({ text: "", keys: {} }),
  });
  // Keep the controlled input synchronous with keystrokes. Query observers publish in batches.
  const [text, setValue] = useState(local.data?.text ?? "");
  const setText = (value: string) => {
    setValue(value);
    client.setQueryData<Draft>(draftKey, (old) => (old ? { ...old, text: value } : undefined));
  };
  useEffect(() => {
    if (local.data?.text === "") setValue("");
  }, [local.data?.text]);
  const identity = JSON.stringify([text.trim(), transactionId]);
  const retryKey = client.getQueryData<Draft>(draftKey)?.keys[identity];
  const [pending, setPending] = useState(false);
  // Removing the chip is an explicit change of intent. Only carry the text
  // across here, never the delivery key or a draft from another context.
  const detach = () => {
    if (text) {
      const generalKey = [...scope, null];
      const general = client.getQueryData<Draft>(generalKey);
      if (general?.text && general.text !== text) {
        actionToast("Finish your other draft before removing this attachment.").error();
        return;
      }
      client.setQueryData<Draft>(generalKey, { text, keys: general?.keys ?? {} });
      if (!retryKey) setText("");
    }
    onAttach(undefined);
  };
  const previous = client
    .getQueriesData<Draft>({ queryKey: scope })
    .find(
      ([key, draft]) =>
        key.length === draftKey.length && key.at(-1) !== (transactionId ?? null) && draft?.text,
    );
  const previousId = previous?.[0].at(-1);
  const settle = (key: string) => {
    if (session.epoch() !== epoch) return;
    client.setQueryData<Draft>(draftKey, (old) => {
      if (!old || old.keys[identity] !== key) return old;
      const keys = { ...old.keys };
      delete keys[identity];
      return { keys, text: old.text === text ? "" : old.text };
    });
    void client.invalidateQueries({ queryKey: ["finances", owner, "conversation"] });
  };
  // A lost response can be recovered even after fifty newer messages. A miss or
  // failed read never authorizes creating a second key for the same draft.
  useQuery({
    queryKey: [...draftKey, "receipt", retryKey],
    enabled: shown && !!retryKey && !pending,
    queryFn: async () => {
      if (!retryKey) return false;
      const message = await api.getFinanceConversationReceipt(retryKey);
      const ref = message?.recordRefs[0];
      if (
        !message ||
        message.text !== text.trim() ||
        message.caseId !== null ||
        (transactionId
          ? message.recordRefs.length !== 1 ||
            ref?.kind !== "transaction" ||
            ref.id !== transactionId
          : message.recordRefs.length > 0)
      )
        return false;
      settle(retryKey);
      return true;
    },
    retry: false,
    staleTime: 0,
  });
  const busy = useRef(false);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);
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
    const current = { key: retryKey ?? randomUUID(), text: text.trim(), transactionId };
    client.setQueryData<Draft>(draftKey, (old) =>
      old ? { ...old, keys: { ...old.keys, [identity]: current.key } } : undefined,
    );
    busy.current = true;
    setPending(true);
    const id = actionToast("Sending message…").loading();
    try {
      await api.sendFinanceConversationMessage({
        text: current.text,
        idempotencyKey: current.key,
        caseId: null,
        recordRefs: current.transactionId
          ? [{ kind: "transaction", id: current.transactionId }]
          : [],
      });
      settle(current.key);
      if (active.current !== owner || session.epoch() !== epoch) {
        dismissToast(id);
        return;
      }
      setValue("");
      if (current.transactionId) onAttach(undefined);
      actionToast("Message sent").success({ id });
    } catch {
      if (active.current === owner)
        actionToast(
          "Couldn’t confirm delivery. Your draft is saved here; try sending again.",
        ).error({
          id,
        });
      else dismissToast(id);
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
    }
  };
  return (
    <ReadState query={readiness} notifyErrors={shown}>
      <View style={{ gap: spacing.sm }}>
        {readiness.data && !readiness.data.canSend && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Connect your Finance assistant"
            accessibilityHint={financeLabel(readiness.data.reason)}
            onPress={() => router.navigate("/settings")}
            {...(hasPictures && { hitSlop: 6 })}
            style={
              hasPictures
                ? {
                    alignSelf: "flex-start",
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 16,
                    backgroundColor: t.surface,
                  }
                : { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 }
            }
          >
            {!hasPictures && <Icon name="settings" color={t.secondary} size={18} />}
            <Text
              style={{
                ...(hasPictures ? { fontSize: 14.5 } : { flex: 1, fontSize: 14 }),
                color: t.secondary,
              }}
            >
              Connect your Finance assistant
            </Text>
            {!hasPictures && <Chevron />}
          </Pressable>
        )}
        {previous && !text && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Resume previous draft"
            onPress={() => onAttach(typeof previousId === "string" ? previousId : undefined)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: t.ink, fontSize: 16 }}>Resume previous draft</Text>
          </Pressable>
        )}
        {!!transactionId && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingLeft: 12,
              backgroundColor: t.surface,
              borderRadius: radius.panel,
            }}
          >
            <Icon
              name={categoryIcon(attached?.category ?? "Uncategorized")}
              color={t.secondary}
              size={20}
            />
            <Text numberOfLines={2} style={{ flex: 1, color: t.ink, fontSize: 14 }}>
              {attached && !attachmentBlocked
                ? `${attached.merchant} · ${recordAmount(attached.amount, attached.currencyCode)}`
                : attachment.isPending
                  ? "Loading transaction…"
                  : "Transaction unavailable"}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove transaction attachment"
              disabled={pending}
              onPress={detach}
              style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
            >
              <Icon name="cancel" color={t.secondary} size={18} />
            </Pressable>
          </View>
        )}
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            backgroundColor: t.surface,
            borderRadius: hasPictures ? 24 : radius.panel,
            paddingRight: 4,
          }}
        >
          <TextInput
            accessibilityLabel="Message nohmi"
            placeholder={
              hasPictures ? "Ask about your money" : "How much did I spend on groceries this month?"
            }
            multiline
            maxLength={10000}
            value={text}
            editable={!pending}
            onChangeText={setText}
            placeholderTextColor={t.secondary}
            style={{
              color: t.ink,
              paddingHorizontal: hasPictures ? spacing.lg : spacing.md,
              // A multiline field centers one line only through equal insets.
              paddingTop: hasPictures ? 14 : spacing.md,
              paddingBottom: hasPictures ? 14 : spacing.md,
              flex: 1,
              minHeight: hasPictures ? 48 : 44,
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
              <ActivityIndicator color={t.ink} />
            ) : hasPictures ? (
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: t.finances,
                }}
              >
                <Icon name="arrowUp" size={18} color={t.white} />
              </View>
            ) : (
              <Icon name="send" filled size={32} color={t.ink} />
            )}
          </Pressable>
        </View>
      </View>
    </ReadState>
  );
}
