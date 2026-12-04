import type { MailInboxStatus } from "@personal-os/domain";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { toast } from "sonner-native";
import { Icon } from "../../components/icons";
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
  top,
  onHeight,
}: {
  latest: MailInboxStatus;
  top: number;
  onHeight: (height: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const t = useTheme();
  return (
    <>
      <View pointerEvents="box-none" style={{ position: "absolute", top, left: 0, right: 0 }}>
        <StatusBackdrop />
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens inbox status history"
          onPress={() => setOpen(true)}
          onLayout={(e) => onHeight(Math.ceil(e.nativeEvent.layout.height))}
          style={{ gap: 5, paddingHorizontal: spacing.page, paddingTop: 8, paddingBottom: 12 }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon name="agent" size={15} color={t.secondary} />
            <Text style={{ fontSize: 13, fontWeight: "600", color: t.secondary }}>
              Agent status
            </Text>
            <Text style={{ marginLeft: "auto", fontSize: 12, color: t.secondary }}>
              {writtenTime(latest.writtenAt)}
            </Text>
            <Icon name="history" size={14} color={t.secondary} />
          </View>
          <Text style={{ fontSize: 17, fontWeight: "500", lineHeight: 23, color: t.ink }}>
            {latest.message}
          </Text>
        </Pressable>
      </View>
      {open && <StatusHistory latest={latest} close={() => setOpen(false)} />}
    </>
  );
}
function StatusHistory({ latest, close }: { latest: MailInboxStatus; close: () => void }) {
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
      toast.error("Couldn’t load inbox status history.", {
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
        <SheetHeader title="Agent status history" onClose={close} />
        <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.page, paddingBottom: 32 }}>
          {statuses.map((s) => (
            <View
              key={s.writtenAt}
              style={{ gap: 6, paddingVertical: 16, borderBottomWidth: 1, borderColor: t.line }}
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
