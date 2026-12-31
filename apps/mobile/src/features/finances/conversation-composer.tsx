import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { ChatComposer } from "../../components/chat/composer";
import { ChatConnect, ChatStarters } from "../../components/chat/parts";
import { Icon } from "../../components/icons";
import { spacing, textStyle, touchTarget, useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import { useCategoryIcon } from "./category-look";
import { useFinance, useFinanceRead } from "./data";
import { financeLabel, recordAmount } from "./presentation";
import { ReadState } from "./ui";

type Attachment = {
  transactionId: string | undefined;
  onAttach: (transactionId: string | undefined) => void;
};

/** `quiet`: nothing has been said for a while, so questions to start with are offered. */
type Shown = { quiet: boolean };

/** The conversation page's composer: its attached transaction lives in the address. */
export function ConversationComposer({ quiet }: Shown) {
  const { transactionId } = useLocalSearchParams<{ transactionId?: string }>();
  return (
    <OwnedDraft
      transactionId={transactionId}
      onAttach={(next) => router.setParams({ transactionId: next })}
      active
      quiet={quiet}
    />
  );
}

/**
 * The composer beside another page. That page's address may name a transaction it is showing,
 * so this composer keeps its own attachment and never reads or changes the address.
 */
export function DockedConversationComposer({ active, quiet }: Shown & { active: boolean }) {
  const [transactionId, setTransactionId] = useState<string>();
  return (
    <OwnedDraft
      transactionId={transactionId}
      onAttach={setTransactionId}
      active={active}
      quiet={quiet}
    />
  );
}

/** Keep the delivery key on uncertain retries; only a server receipt clears the draft. */
function OwnedDraft({ transactionId, ...props }: Attachment & Shown & { active: boolean }) {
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
  quiet,
}: Attachment & Shown & { active: boolean }) {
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
  const canWrite = !!readiness.data?.canSend && !readiness.isError;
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
    if (!owner || !text.trim() || busy.current || !canWrite || attachmentBlocked) return;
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
          <ChatConnect
            channel="finances"
            href="/settings/agents"
            hint={financeLabel(readiness.data.reason)}
          />
        )}
        {quiet && canWrite && !text && !transactionId && !previous && (
          <ChatStarters channel="finances" onPick={setText} />
        )}
        {previous && !text && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Resume previous draft"
            onPress={() => onAttach(typeof previousId === "string" ? previousId : undefined)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={[textStyle.subheadline, { color: t.ink, fontWeight: "600" }]}>
              Resume previous draft
            </Text>
          </Pressable>
        )}
        <ChatComposer
          channel="finances"
          value={text}
          enabled={!pending}
          canSend={!pending && !!text.trim() && canWrite && !attachmentBlocked}
          pending={pending}
          maxLength={10000}
          onChange={setText}
          onSend={() => void send()}
        >
          {!!transactionId && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 16 }}>
              <Icon
                name={categoryIcon(attached?.category ?? "Uncategorized")}
                color={workspaceColor(t, "finances")}
                size={18}
              />
              <Text
                numberOfLines={2}
                style={[textStyle.subheadline, { flex: 1, fontWeight: "600", color: t.ink }]}
              >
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
                style={{
                  width: touchTarget,
                  height: touchTarget,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon name="cancel" color={t.secondary} size={16} />
              </Pressable>
            </View>
          )}
        </ChatComposer>
      </View>
    </ReadState>
  );
}
