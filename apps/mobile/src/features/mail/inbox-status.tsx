import type { MailInboxStatus } from "@personal-os/domain";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { PageProblems } from "../../components/feedback-places";
import { Icon } from "../../components/icons";
import { Modal } from "../../components/modal";
import { separatorWidth } from "../../components/separator";
import { SheetHeader } from "../../components/sheet-header";
import { SummaryBackdrop } from "../../components/summary-backdrop";
import { useWorkspaceListPadding } from "../../components/workspace-clearance";
import { spacing, touchTarget, useTheme } from "../../theme";
import { useMail } from "./data";

export function writtenTime(value: string) {
  const date = new Date(value);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, {
    ...(today ? {} : { month: "short", day: "numeric", year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}
/**
 * The browser and the Mac's summary, over the whole inbox with the inbox blurred behind it. Its first row lies
 * exactly over the page's own, so the X takes the place of the options button.
 */
export function InboxStatus({
  latest,
  inset,
  dismiss,
}: {
  latest: MailInboxStatus | null;
  /** Where the page's first row starts. */
  inset: number;
  dismiss: () => void;
}) {
  const [open, setOpen] = useState(false);
  const t = useTheme();
  const bottom = useWorkspaceListPadding();
  return (
    <>
      <View
        accessibilityViewIsModal
        style={[StyleSheet.absoluteFill, { paddingTop: inset, zIndex: 2 }]}
      >
        <SummaryBackdrop />
        <View
          style={{
            minHeight: touchTarget,
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: spacing.page,
          }}
        >
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            maxFontSizeMultiplier={1.6}
            style={{ flex: 1, color: t.ink, fontSize: 28, fontWeight: "700" }}
          >
            Summary
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss inbox summary"
            onPress={dismiss}
            style={({ pressed }) => ({
              width: touchTarget,
              height: touchTarget,
              justifyContent: "center",
              alignItems: "center",
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Icon name="cancel" size={22} color={t.ink} />
          </Pressable>
        </View>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: spacing.page, paddingBottom: bottom }}
        >
          <Text selectable style={{ fontSize: 20, lineHeight: 28, color: t.ink }}>
            {latest?.message ?? "Your agent will post an update after its first inbox review."}
          </Text>
          {latest && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View summary history"
              onPress={() => setOpen(true)}
              style={({ pressed }) => ({
                minHeight: touchTarget,
                alignSelf: "flex-start",
                flexDirection: "row",
                gap: 6,
                alignItems: "center",
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Icon name="history" size={16} color={t.secondary} />
              <Text style={{ color: t.secondary, fontSize: 14 }}>
                {writtenTime(latest.writtenAt)}
              </Text>
            </Pressable>
          )}
        </ScrollView>
      </View>
      {open && latest && <StatusHistory latest={latest} close={() => setOpen(false)} />}
    </>
  );
}
export function StatusHistory({ latest, close }: { latest: MailInboxStatus; close: () => void }) {
  const t = useTheme();
  const { api, owner } = useMail();
  const history = useInfiniteQuery({
    queryKey: ["mail", owner, "status-history", latest.writtenAt],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.listMailInboxStatuses(pageParam),
    getNextPageParam: (page) => page.nextBefore ?? undefined,
    meta: { scopedReadFeedback: true },
  });
  useEffect(() => {
    if (history.isError)
      actionToast("Couldn’t load summary history.").problem({
        id: "mail-status-history",
        action: {
          label: "Retry",
          onClick: () =>
            void (history.isFetchNextPageError ? history.fetchNextPage() : history.refetch()),
        },
      });
  }, [history.isError, history.isFetchNextPageError, history.fetchNextPage, history.refetch]);
  const statuses = history.data?.pages.flatMap((page) => page.statuses) ?? [latest];
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title="Summary history" onClose={close} />
        <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.page, paddingBottom: 32 }}>
          <PageProblems />
          {statuses.map((s) => (
            <View
              key={s.writtenAt}
              style={{
                gap: 6,
                paddingVertical: 16,
                borderBottomWidth: separatorWidth(1),
                borderColor: t.line,
              }}
            >
              <Text style={{ color: t.secondary, fontSize: 13 }}>{writtenTime(s.writtenAt)}</Text>
              <Text selectable style={{ fontSize: 17, lineHeight: 24, color: t.ink }}>
                {s.message}
              </Text>
            </View>
          ))}
          {history.hasNextPage && (
            <Pressable
              accessibilityRole="button"
              disabled={history.isFetchingNextPage}
              onPress={() => void history.fetchNextPage()}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: t.information }}>Earlier updates</Text>
            </Pressable>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
