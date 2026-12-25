import { type MailHandledKind, type MailRecapItem, mailRecapLine } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { Modal } from "../../components/modal";
import { Picture } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { separatorWidth } from "../../components/separator";
import { spacing, touchTarget, useTheme } from "../../theme";
import { retryMailRead, useMail } from "./data";
import { RecapArt, recapArtHeight } from "./inbox-picture";
import { useAnswerMailLearning, useMailLearning } from "./learning";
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
  const learning = useMailLearning();
  const answer = useAnswerMailLearning();
  const learned = [...(learning.data?.rules ?? []), ...(learning.data?.habits ?? [])];
  const counts = recap.data?.counts;
  const handled = counts ? counts.filed + counts.archived + counts.snoozed + counts.drafted : 0;
  const items = recap.data?.items ?? [];
  const kinds = (["filed", "archived", "snoozed", "drafted"] as const).filter((kind) =>
    items.some((item) => item.kind === kind),
  );
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: t.canvas }}>
        <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
          <Picture
            palette={handled ? picturePalette.okay : picturePalette.fog}
            lead={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={close}
                style={({ pressed }) => ({
                  alignSelf: "flex-end",
                  width: touchTarget,
                  height: touchTarget,
                  alignItems: "flex-end",
                  justifyContent: "center",
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Icon name="cancel" size={20} color="#ffffff" />
              </Pressable>
            }
            title={
              !recap.data
                ? "Handled for you"
                : handled
                  ? `${handled} handled today`
                  : "Nothing handled today"
            }
            detail={recap.data && mailRecapLine(recap.data.counts)}
            art={<RecapArt handled={handled} />}
            artHeight={recapArtHeight(handled)}
          />
          <View style={{ paddingHorizontal: spacing.page }}>
            {recap.isError && !recap.data && (
              <View style={{ marginTop: spacing.lg }}>
                <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>
                  Today’s list isn’t available
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void retryMailRead(() => recap.refetch())}
                  style={{
                    alignSelf: "flex-start",
                    minHeight: touchTarget,
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: t.information, fontWeight: "600" }}>Try again</Text>
                </Pressable>
              </View>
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
            {learned.length > 0 && (
              <View style={{ marginTop: spacing.lg }}>
                <Text
                  accessibilityRole="header"
                  style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}
                >
                  Learned
                </Text>
                {learned.map(({ key, summary }) => (
                  <View
                    key={key}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.sm,
                      minHeight: 52,
                      borderBottomWidth: separatorWidth(0.5),
                      borderColor: t.line,
                    }}
                  >
                    <Text style={{ flex: 1, color: t.ink, fontSize: 15, paddingVertical: 8 }}>
                      {summary}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Undo: ${summary}`}
                      accessibilityState={{ disabled: answer.busy(key) }}
                      disabled={answer.busy(key)}
                      onPress={() => void answer(key, "remove")}
                      style={{ minHeight: 44, minWidth: 44, justifyContent: "center" }}
                    >
                      <Text style={{ color: t.information, fontWeight: "600" }}>Undo</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
