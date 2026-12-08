import type { FinanceActivityEntry } from "@personal-os/domain";
import { useInfiniteQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Keyboard, Text, View } from "react-native";
import { AgentPortrait } from "../../components/agent-portrait";
import { spacing, useTheme } from "../../theme";
import { ActivityEvidence } from "./activity-evidence";
import { Conversation } from "./conversation";
import { useFinance } from "./data";
import { DecisionPreview, needsYouAttachment, useNeedsYou } from "./needs-you";
import { OpenDecision } from "./open-decision";
import { EmptyRegion, localToday, TitleRow } from "./pieces";
import { financeLabel } from "./presentation";
import { Card, FinanceRow, FinanceScreen, ReadState } from "./ui";

/** Everything Finances did and why, newest first. Reached from Finances settings. */
export function FinanceActivity({ onConversation }: { onConversation: () => void }) {
  const { api, owner } = useFinance();
  const [opened, setOpened] = useState<FinanceActivityEntry | null>(null);
  const query = useInfiniteQuery({
    meta: { scopedReadFeedback: true },
    queryKey: ["finances", owner, "activity"],
    enabled: !!owner,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.listFinanceActivity({ cursor: pageParam, limit: 25 }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const rows = query.data?.pages.flatMap((page) => page.entries) ?? [];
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
    <ReadState query={{ ...query, feedbackKey: JSON.stringify(["finances", owner, "activity"]) }}>
      {!rows.length && <EmptyRegion>No recorded activity yet.</EmptyRegion>}
      <Card rows>
        {rows.length
          ? rows.map((entry) => (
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
          : null}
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

/**
 * Ask: the Finance conversation. A decision opened from anywhere docks on the composer with the
 * transcript hidden. Turning to the chat folds it into an attachment and brings the transcript
 * back; tapping the attachment opens it again. Closing it leaves it as a preview in the chat.
 */
export function FinanceAssistantScreen() {
  const { owner, timezone } = useFinance();
  const t = useTheme();
  const { decision, view } = useLocalSearchParams<{ decision?: string; view?: string }>();
  // Older links name the Activity page that used to live here; it now sits behind settings.
  useEffect(() => {
    if (view !== "Activity") return;
    router.setParams({ view: undefined });
    router.push("/finance-activity");
  }, [view]);
  const { items, queryFor } = useNeedsYou();
  const [chatting, setChatting] = useState(false);
  // Each newly opened decision starts docked, whatever happened to the last one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the decision changes
  useEffect(() => setChatting(false), [decision]);
  const opened = decision ? items.find((item) => item.key === decision) : undefined;
  const position = opened ? items.indexOf(opened) + 1 : 0;
  const close = () => router.setParams({ decision: undefined });
  // Answering one decision brings up the next, so a run of them needs no return trip.
  const next = () => {
    const following = items.find((item) => item.key !== decision);
    router.setParams({ decision: following?.key });
  };
  const folded = !!opened && chatting;
  const waiting = items.filter((item) => item.key !== opened?.key);
  return (
    <FinanceScreen title="Ask" scroll={false} tabBar bare>
      <TitleRow title="Ask" />
      <Conversation
        key={owner}
        placeholder={opened ? "Ask about this decision" : "Ask about your money"}
        onComposerFocus={() => setChatting(true)}
        subject={
          opened && folded
            ? {
                ...needsYouAttachment(opened, localToday(timezone)),
                onPress: () => {
                  Keyboard.dismiss();
                  setChatting(false);
                },
                onRemove: close,
                onSent: close,
              }
            : undefined
        }
        docked={
          opened && !folded ? (
            <View style={{ paddingBottom: spacing.sm }}>
              <ReadState query={queryFor(opened)}>
                <OpenDecision
                  item={opened}
                  count={items.length}
                  position={position}
                  onClose={close}
                  onAnswered={next}
                />
              </ReadState>
            </View>
          ) : null
        }
        empty={
          waiting.length ? null : (
            <EmptyRegion>
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
                Ask anything about your money
              </Text>
              <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
                “How much did I spend on groceries this month?”
              </Text>
            </EmptyRegion>
          )
        }
        below={
          waiting[0] ? (
            <DecisionPreview item={waiting[0]} count={waiting.length} height={132} />
          ) : null
        }
      />
    </FinanceScreen>
  );
}
