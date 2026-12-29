import { financeActionTarget } from "@personal-os/client-features/navigation";
import type { FinanceActivityEntry } from "@personal-os/domain";
import { useInfiniteQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { type PropsWithChildren, useEffect, useState } from "react";
import { View } from "react-native";
import { AgentPortrait } from "../../components/agent-portrait";
import { useWorkspaceHeader } from "../../components/header-page";
import { hasPictures } from "../../components/picture-screen";
import { Screen } from "../../components/screen";
import { ActivityEvidence } from "./activity-evidence";
import { useCategoryIcon } from "./category-look";
import { categoryLabel } from "./category-presentation";
import { Conversation } from "./conversation";
import { unreadMessages, useConversationUnread } from "./conversation-unread";
import { useFinance } from "./data";
import { financeLabel, recordAmount } from "./presentation";
import { ActionReviews } from "./review-approvals";
import { ReviewDestinations } from "./reviews";
import { SheetPage } from "./sheet";
import {
  Card,
  Copy,
  FinanceRow,
  FinanceScreen,
  ReadState,
  Section,
  Segments,
  useFinancePageRefresh,
} from "./ui";

function Activity({ onConversation }: { onConversation: () => void }) {
  const { api, owner } = useFinance();
  const [deliveries, setDeliveries] = useState(false);
  const [opened, setOpened] = useState<FinanceActivityEntry | null>(null);
  const query = useInfiniteQuery({
    meta: { scopedReadFeedback: true },
    queryKey: ["finances", owner, "activity", deliveries],
    enabled: !!owner,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.listFinanceActivity({
        cursor: pageParam,
        limit: 25,
        ...(deliveries ? { includeNotificationDeliveries: true } : {}),
      }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const rows = query.data?.pages.flatMap((page) => page.entries) ?? [];
  const partial = query.data?.pages.some((page) => page.coverage?.state === "partial");
  const incomplete = query.data?.pages.some((page) =>
    page.coverage?.reasons.includes("committed_receipts_with_incomplete_evidence_not_projected"),
  );
  // The opened entry is the one that was read; a later refresh does not swap its evidence.
  if (opened)
    return (
      <ActivityEvidence
        key={opened.id}
        entry={opened}
        onClose={() => setOpened(null)}
        onConversation={onConversation}
      />
    );
  return (
    <ReadState
      query={{ ...query, feedbackKey: JSON.stringify(["finances", owner, "activity", deliveries]) }}
    >
      <Card>
        <FinanceRow
          title={deliveries ? "Hide notification deliveries" : "Include notification deliveries"}
          onPress={() => setDeliveries(!deliveries)}
        />
        {partial && (
          <Copy secondary>
            Some activity is missing. This history covers supported records with source evidence.
          </Copy>
        )}
        {incomplete && (
          <Copy secondary>Some saved changes have incomplete evidence and are omitted.</Copy>
        )}
        {rows.length ? (
          rows.map((entry) => (
            <FinanceRow
              key={entry.id}
              title={financeLabel(entry.action)}
              subtitle={
                entry.agentAccount
                  ? `${entry.agentAccount.displayName} · ${entry.explanation}`
                  : entry.explanation
              }
              leading={entry.agentAccount && <AgentPortrait account={entry.agentAccount} />}
              value={financeLabel(entry.status)}
              icon="history"
              accessibilityHint="Shows the evidence for this activity"
              onPress={() => setOpened(entry)}
            />
          ))
        ) : (
          <Copy secondary>
            {query.hasNextPage
              ? "No entries to show on this page. Older activity may be available."
              : partial
                ? "No entries in the available history."
                : "No recorded activity yet."}
          </Copy>
        )}
        {query.hasNextPage && (
          <FinanceRow
            title={query.isFetchingNextPage ? "Loading…" : "Load more activity"}
            onPress={query.isFetchingNextPage ? undefined : () => void query.fetchNextPage()}
          />
        )}
      </Card>
    </ReadState>
  );
}
function Attention() {
  const categoryIcon = useCategoryIcon();
  const { owner, api } = useFinance();
  const queryKey = ["finances", owner, "reviews", "pages"];
  const query = useInfiniteQuery({
    meta: { scopedReadFeedback: true },
    queryKey,
    enabled: !!owner,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.getFinanceReviewQueuePage({ limit: 50, offset: pageParam }),
    getNextPageParam: (page) => page.nextOffset ?? undefined,
  });
  const reviews = [
    ...new Map(
      query.data?.pages.flatMap((page) =>
        page.reviews.map((review) => [review.id, review] as const),
      ),
    ).values(),
  ];
  return (
    <Section title="Needs your input">
      <ReadState query={{ ...query, feedbackKey: JSON.stringify(queryKey) }}>
        <View style={{ gap: 12 }}>
          {reviews.length ? (
            reviews.map((review) => (
              <Card key={review.id}>
                <View style={{ flex: 1 }}>
                  <FinanceRow
                    title={review.transaction.merchant}
                    value={recordAmount(review.transaction.amount, review.transaction.currencyCode)}
                    subtitle={[
                      financeLabel(review.reason),
                      review.transaction.category || review.suggestedCategory?.name
                        ? categoryLabel(
                            review.transaction.category ?? review.suggestedCategory?.name,
                          )
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    icon={categoryIcon(
                      review.transaction.category ??
                        review.suggestedCategory?.name ??
                        "Uncategorized",
                    )}
                    onPress={() =>
                      router.push({
                        pathname: "/finance-chat-reference",
                        params: { kind: "review_case", id: review.id },
                      })
                    }
                  />
                </View>
              </Card>
            ))
          ) : (
            <Copy secondary>No transaction reviews waiting.</Copy>
          )}
          {query.hasNextPage && (
            <FinanceRow
              title={query.isFetchingNextPage ? "Loading…" : "Load more reviews"}
              onPress={query.isFetchingNextPage ? undefined : () => void query.fetchNextPage()}
            />
          )}
        </View>
      </ReadState>
    </Section>
  );
}
const pageNames = {
  Conversation: "Ask Finances",
  "For you": "Reviews and approvals",
  Activity: "What changed",
} as const;
type AssistantMode = keyof typeof pageNames;

function AssistantSheet({ children }: PropsWithChildren) {
  useFinancePageRefresh("Assistant");
  return <SheetPage>{children}</SheetPage>;
}

/** `message` opens the conversation at a referenced source message. */
export function FinanceAssistantScreen({ message }: { message?: string | undefined } = {}) {
  const { owner } = useFinance();
  // On iPhone the round button asks for a conversation; the browser's tab opens on what waits.
  const home: AssistantMode = hasPictures ? "Conversation" : "For you";
  const [mode, setMode] = useState<AssistantMode>(home);
  const [fromChat, setFromChat] = useState(false);
  const { view, review } = useLocalSearchParams<{ view?: string; review?: string }>();
  const target = financeActionTarget(review);
  const unread = useConversationUnread();
  const show = (next: AssistantMode) => {
    setFromChat(mode === "Conversation" && next !== "Conversation");
    setMode(next);
    router.setParams({ view: next });
  };
  const openConversation = () => show("Conversation");
  useEffect(() => {
    setMode(view && view in pageNames ? (view as AssistantMode) : review ? "For you" : home);
  }, [view, review, home]);
  const automations = () => router.push("/finance-automations");
  useWorkspaceHeader({
    menu: [
      ...(["Conversation", "For you", "Activity"] as const)
        .filter((item) => item !== mode)
        .map((item) => ({
          id: item,
          label: pageNames[item],
          icon: ({ Conversation: "comment", "For you": "check", Activity: "history" } as const)[
            item
          ],
          onPress: () => show(item),
        })),
      { id: "automations", label: "Automations", icon: "agent", onPress: automations },
    ],
    detail: { title: pageNames[mode], ...(fromChat && { onBack: openConversation }) },
  });
  const page =
    mode === "Conversation" ? (
      <Conversation key={`${owner}:${message ?? "latest"}`} target={message} />
    ) : mode === "Activity" ? (
      <Activity key={owner} onConversation={openConversation} />
    ) : (
      <>
        {target && (
          <>
            <ActionReviews key={owner} {...target} />
            <FinanceRow
              title="All Finance reviews"
              onPress={() => router.replace("/finances/assistant?view=For+you")}
            />
          </>
        )}
        <Attention />
        {!target && <ActionReviews key={owner} />}
        <ReviewDestinations />
        {!hasPictures && (
          <Card>
            <FinanceRow
              title="Your Finance conversation"
              subtitle={
                unread && unread.count > 0n
                  ? unreadMessages(unread.count)
                  : "Ask a question or continue your conversation"
              }
              icon="mail"
              onPress={openConversation}
            />
            <FinanceRow
              title="Automations"
              subtitle="Hosts registered to run Finance maintenance"
              icon="agent"
              onPress={automations}
            />
            <FinanceRow
              title="Recorded activity"
              subtitle="Actions, explanations, and outcomes"
              icon="history"
              onPress={() => show("Activity")}
            />
          </Card>
        )}
      </>
    );
  if (hasPictures && mode !== "Conversation") return <AssistantSheet>{page}</AssistantSheet>;
  if (hasPictures)
    return (
      <Screen chrome edgeToEdge scroll={false}>
        {page}
      </Screen>
    );
  return (
    <FinanceScreen title="Assistant" scroll={mode !== "Conversation"} tabBar>
      <Segments value={mode} options={["For you", "Conversation", "Activity"]} onChange={show} />
      {page}
    </FinanceScreen>
  );
}
