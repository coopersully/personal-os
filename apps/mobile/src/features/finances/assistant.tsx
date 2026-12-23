import { financeActionTarget } from "@personal-os/client-features/navigation";
import type { FinanceActivityEntry } from "@personal-os/domain";
import { useInfiniteQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { AgentPortrait } from "../../components/agent-portrait";
import { ActivityEvidence } from "./activity-evidence";
import { useCategoryIcon } from "./category-look";
import { categoryLabel } from "./category-presentation";
import { Conversation } from "./conversation";
import { unreadMessages, useConversationUnread } from "./conversation-unread";
import { useFinance, useFinanceRead } from "./data";
import { financeLabel, recordAmount } from "./presentation";
import { ActionReviews } from "./review-approvals";
import { ReviewDestinations } from "./reviews";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section, Segments } from "./ui";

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
  const query = useFinanceRead(["reviews"], (api) => api.getFinanceReviewQueue());
  return (
    <Section title="Needs your input">
      <ReadState query={query}>
        <View style={{ gap: 12 }}>
          {query.data?.length ? (
            query.data.map((review) => (
              <Card key={review.id}>
                <View style={{ flex: 1 }}>
                  <FinanceRow
                    title={review.transaction.merchant}
                    value={recordAmount(review.transaction.amount, review.transaction.currencyCode)}
                    subtitle={
                      review.transaction.category || review.suggestedCategory?.name
                        ? categoryLabel(
                            review.transaction.category ?? review.suggestedCategory?.name,
                          )
                        : "Choose a category"
                    }
                    icon={categoryIcon(
                      review.transaction.category ??
                        review.suggestedCategory?.name ??
                        "Uncategorized",
                    )}
                    onPress={() =>
                      router.push({
                        pathname: "/finance-transaction",
                        params: { id: review.transaction.id },
                      })
                    }
                  />
                </View>
              </Card>
            ))
          ) : (
            <Copy secondary>No transaction reviews waiting.</Copy>
          )}
        </View>
      </ReadState>
    </Section>
  );
}
export function FinanceAssistantScreen() {
  const { owner } = useFinance();
  const [mode, setMode] = useState<"For you" | "Conversation" | "Activity">("For you");
  const { view, review } = useLocalSearchParams<{ view?: string; review?: string }>();
  const target = financeActionTarget(review);
  const unread = useConversationUnread();
  const openConversation = () => {
    setMode("Conversation");
    router.setParams({ view: "Conversation" });
  };
  useEffect(() => {
    setMode(view === "Activity" || view === "Conversation" ? view : "For you");
  }, [view]);
  return (
    <FinanceScreen title="Assistant" scroll={mode !== "Conversation"} tabBar>
      <Segments
        value={mode}
        options={["For you", "Conversation", "Activity"]}
        onChange={(next) => {
          setMode(next);
          router.setParams({ view: next });
        }}
      />
      {mode === "Conversation" ? (
        <Conversation key={owner} />
      ) : mode === "Activity" ? (
        <Activity key={owner} onConversation={openConversation} />
      ) : (
        <>
          {target && (
            <>
              <ActionReviews key={owner} {...target} />
              <FinanceRow
                title="All Finance reviews"
                onPress={() => router.replace("/finances/assistant")}
              />
            </>
          )}
          <Attention />
          {!target && <ActionReviews key={owner} />}
          <ReviewDestinations />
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
              onPress={() => router.push("/finance-automations")}
            />
            <FinanceRow
              title="Recorded activity"
              subtitle="Actions, explanations, and outcomes"
              icon="history"
              onPress={() => {
                setMode("Activity");
                router.setParams({ view: "Activity" });
              }}
            />
          </Card>
        </>
      )}
    </FinanceScreen>
  );
}
