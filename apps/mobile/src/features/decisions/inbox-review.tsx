import type { MailThreadSummary } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { decodeHTMLStrict } from "entities";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Action } from "../../components/forms/form-rows";
import { separatorWidth } from "../../components/separator";
import { spacing, useTheme } from "../../theme";
import { retryMailRead, useMail, useMailThreadRead, useMailThreads } from "../mail/data";
import { MailLoading } from "../mail/loading";
import { inboxScope, mergeMailPages, senderName } from "../mail/logic";
import { decodeMailPreview } from "../mail/message-content";
import { MailReader } from "../mail/reader";
import { SenderAvatar } from "../mail/sender-avatar";
import { useMailTriage } from "../mail/triage";

/** Use the deployed stewardship interface when the managed reply-decision route is absent. */
export function InboxReview() {
  const { api, owner } = useMail();
  const t = useTheme();
  const [manual, setManual] = useState(false);
  const [opened, setOpened] = useState<MailThreadSummary | null>(null);
  const [kept, setKept] = useState<string[]>([]);
  const read = useMailThreadRead();
  const triage = useMailTriage();
  const status = useQuery({
    queryKey: ["mail", owner, "review-status"],
    queryFn: () => api.getMailStatus(),
    enabled: !!owner,
    meta: { scopedReadFeedback: true },
    staleTime: 15000,
  });
  const { threads } = useMailThreads(inboxScope, "", [], manual);
  const question = status.data?.details.openQuestions.find((q) => q.status === "open");
  const thread = mergeMailPages(threads.data?.pages).find((row) => !kept.includes(row.id));
  const card = {
    backgroundColor: t.surface,
    borderRadius: 20,
    padding: spacing.page,
    gap: spacing.md,
  };
  if (opened)
    return (
      <MailReader
        thread={opened}
        compose
        close={() => {
          setOpened(null);
          if (question) void status.refetch();
        }}
      />
    );
  if (!manual) {
    if (status.isPending) return <MailLoading kind="decision" label="Loading review" />;
    if (status.isError)
      return (
        <Action
          label="Retry Mail review"
          onPress={() => void retryMailRead(() => status.refetch())}
        />
      );
    return (
      <View style={card}>
        <Text style={{ fontSize: 19, fontWeight: "600", color: t.ink }}>
          {question?.reason ?? "No action required"}
        </Text>
        <Text style={{ color: t.secondary }}>
          {status.data?.details.latestReview
            ? `Last checked ${new Date(status.data.details.latestReview.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
            : "No check-in yet"}
        </Text>
        {question && (
          <Action
            label="Review question"
            onPress={() => void read(question.threadId).then(setOpened)}
          />
        )}
        <Action label="Review inbox" onPress={() => setManual(true)} />
      </View>
    );
  }
  if (threads.isPending) return <MailLoading kind="decision" label="Loading inbox review" />;
  if (threads.isError)
    return (
      <Action
        label="Retry inbox review"
        onPress={() => void retryMailRead(() => threads.refetch())}
      />
    );
  return (
    <View style={card}>
      <Text style={{ color: t.secondary, fontSize: 13, fontWeight: "600" }}>Inbox review</Text>
      {thread ? (
        <>
          <View style={{ flexDirection: "row", gap: spacing.md, alignItems: "center" }}>
            <SenderAvatar from={thread.from} />
            <Text numberOfLines={1} style={{ flex: 1, color: t.ink, fontWeight: "600" }}>
              {senderName(thread.from)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Opens the conversation"
            onPress={() => setOpened(thread)}
            style={{ gap: spacing.sm, minHeight: 44 }}
          >
            <Text numberOfLines={3} style={{ fontSize: 21, fontWeight: "600", color: t.ink }}>
              {decodeHTMLStrict(thread.subject) || "No subject"}
            </Text>
            <Text numberOfLines={3} style={{ fontSize: 16, lineHeight: 22, color: t.secondary }}>
              {decodeMailPreview(thread.snippet)}
            </Text>
          </Pressable>
          <Text style={{ color: t.ink }}>Keep this conversation in your inbox?</Text>
          <View
            style={{
              flexDirection: "row",
              borderTopWidth: separatorWidth(0.5),
              borderColor: t.line,
              justifyContent: "space-between",
            }}
          >
            <Action
              label="Archive"
              disabled={triage.pending || !triage.allows("archive", thread)}
              onPress={() =>
                triage.bulk("archive", [thread], (failed) => {
                  if (!failed.length) setKept((ids) => [...ids, thread.id]);
                })
              }
            />
            <Action
              label="Keep"
              disabled={triage.pending}
              onPress={() => setKept((ids) => [...ids, thread.id])}
            />
          </View>
        </>
      ) : threads.hasNextPage ? (
        <Action
          label="Review more"
          disabled={threads.isFetchingNextPage}
          onPress={() => void retryMailRead(() => threads.fetchNextPage())}
        />
      ) : (
        <Text style={{ color: t.secondary }}>Inbox review complete.</Text>
      )}
      <Action
        label="Done"
        disabled={triage.pending}
        onPress={() => {
          setManual(false);
          setKept([]);
        }}
      />
    </View>
  );
}
