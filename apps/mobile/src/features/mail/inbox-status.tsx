import type { MailInboxStatus } from "@personal-os/domain";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { PageProblems } from "../../components/feedback-places";
import { Icon } from "../../components/icons";
import { Modal } from "../../components/modal";
import { separatorWidth } from "../../components/separator";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import { useMail } from "./data";
import { StatusBackdrop } from "./status-backdrop";

function writtenTime(value: string) {
  const date = new Date(value);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, {
    ...(today ? {} : { month: "short", day: "numeric", year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}
export function InboxStatus({
  latest,
  inset,
  dismiss,
}: {
  latest: MailInboxStatus | null;
  /** Where the summary starts when it floats over the list. Without it, it sits in the page. */
  inset?: number;
  dismiss: () => void;
}) {
  const [open, setOpen] = useState(false);
  const t = useTheme();
  return (
    <>
      <View
        style={
          inset === undefined
            ? {
                backgroundColor: t.surface,
                borderRadius: 22,
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.xs,
                paddingBottom: spacing.lg,
              }
            : {
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                paddingTop: inset,
                paddingHorizontal: spacing.page,
                paddingBottom: spacing.sm,
              }
        }
      >
        {inset !== undefined && <StatusBackdrop />}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={{ flex: 1, color: t.secondary, fontWeight: "600", fontSize: 13 }}>
            Inbox summary
          </Text>
          {latest && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View summary history"
              onPress={() => setOpen(true)}
              style={{ minHeight: 44, flexDirection: "row", gap: 5, alignItems: "center" }}
            >
              <Text style={{ color: t.secondary, fontSize: 12 }}>
                {writtenTime(latest.writtenAt)}
              </Text>
              <Icon name="history" size={14} color={t.secondary} />
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss inbox summary"
            onPress={dismiss}
            style={{ width: 44, height: 44, justifyContent: "center", alignItems: "center" }}
          >
            <Icon name="cancel" size={19} color={t.secondary} />
          </Pressable>
        </View>
        <Pressable
          accessibilityRole={latest ? "button" : undefined}
          disabled={!latest}
          accessibilityHint={latest ? "Opens summary history" : undefined}
          onPress={() => setOpen(true)}
        >
          <Text style={{ fontSize: 17, fontWeight: "500", lineHeight: 23, color: t.ink }}>
            {latest?.message ?? "Your agent will post an update after its first inbox review."}
          </Text>
        </Pressable>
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
