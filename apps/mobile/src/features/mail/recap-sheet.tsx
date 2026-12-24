import { type MailHandledKind, type MailRecapItem, mailRecapLine } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Modal } from "../../components/modal";
import { separatorWidth } from "../../components/separator";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import { useMail } from "./data";
import { messageTime, senderName } from "./logic";

const heading: Record<MailHandledKind, string> = {
  filed: "Filed",
  archived: "Archived",
  snoozed: "Snoozed",
  drafted: "Drafted",
};
const undoCopy: Record<MailHandledKind, { done: string; failed: string }> = {
  filed: { done: "Moved to inbox", failed: "Couldn’t move to inbox" },
  archived: { done: "Moved back to inbox", failed: "Couldn’t move it back" },
  snoozed: { done: "Snooze ended", failed: "Couldn’t end the snooze" },
  drafted: { done: "Draft deleted", failed: "Couldn’t delete the draft" },
};

/**
 * Today's "handled for you" recap: what the rules filed and what an agent archived, snoozed or
 * drafted, grouped and counted. Each conversation is one tap away and each item has Undo.
 */
export function RecapSheet({
  close,
  open,
}: {
  close: () => void;
  open: (threadId: string) => void;
}) {
  const t = useTheme();
  const { api, owner } = useMail();
  const cache = useQueryClient();
  const recap = useQuery({
    queryKey: ["mail", owner, "recap"],
    queryFn: () => api.getMailRecap(),
    enabled: !!owner,
    meta: { scopedReadFeedback: true },
  });
  // An item's Undo takes one request at a time; its button is disabled until that settles.
  const inFlight = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const mark = (key: string, on: boolean) => {
    if (on) inFlight.current.add(key);
    else inFlight.current.delete(key);
    setPending(new Set(inFlight.current));
  };
  async function undo(item: MailRecapItem) {
    const key = `${item.kind}-${item.id}`;
    if (inFlight.current.has(key)) return;
    mark(key, true);
    try {
      await send(item);
    } finally {
      mark(key, false);
    }
  }
  async function send(item: MailRecapItem) {
    const copy = undoCopy[item.kind];
    const id = actionToast("Undoing").loading();
    try {
      await api.undoMailRecapItem(item.kind, item.id);
    } catch (error) {
      dismissToast(id);
      actionToast(copy.failed).error(
        error instanceof Error && error.message ? error.message : "Nothing changed. Try again.",
      );
      return;
    }
    actionToast(copy.done).success({ id });
    await cache.invalidateQueries({ queryKey: ["mail", owner] });
  }
  const items = recap.data?.items ?? [];
  const kinds = (["filed", "archived", "snoozed", "drafted"] as const).filter((kind) =>
    items.some((item) => item.kind === kind),
  );
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title="Handled for you" onClose={close} />
        <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.page, paddingBottom: 32 }}>
          {recap.data && (
            <Text style={{ color: t.secondary, fontSize: 15, marginBottom: spacing.sm }}>
              {mailRecapLine(recap.data.counts) || "Nothing handled today."}
            </Text>
          )}
          {kinds.map((kind) => (
            <View key={kind} style={{ marginTop: spacing.md }}>
              <Text
                accessibilityRole="header"
                style={{ color: t.secondary, fontSize: 13, fontWeight: "600" }}
              >
                {heading[kind]}
              </Text>
              {items
                .filter((item) => item.kind === kind)
                .map((item) => (
                  <View
                    key={`${item.kind}-${item.id}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.sm,
                      minHeight: 52,
                      borderBottomWidth: separatorWidth(0.5),
                      borderColor: t.line,
                    }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${item.subject || "conversation"}`}
                      disabled={!item.threadId}
                      onPress={() => item.threadId && open(item.threadId)}
                      style={{ flex: 1, paddingVertical: 8 }}
                    >
                      <Text numberOfLines={1} style={{ color: t.ink, fontSize: 15 }}>
                        {item.subject || "(no subject)"}
                      </Text>
                      <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 13 }}>
                        {[item.from ? senderName(item.from) : null, messageTime(item.at)]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </Pressable>
                    {item.undone ? (
                      <Text style={{ color: t.secondary, fontSize: 13 }}>Undone</Text>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Undo ${heading[kind].toLowerCase()} ${item.subject}`}
                        accessibilityState={{ disabled: pending.has(`${item.kind}-${item.id}`) }}
                        disabled={pending.has(`${item.kind}-${item.id}`)}
                        onPress={() => void undo(item)}
                        style={{ minHeight: 44, minWidth: 44, justifyContent: "center" }}
                      >
                        <Text style={{ color: t.information, fontWeight: "600" }}>Undo</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
            </View>
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
