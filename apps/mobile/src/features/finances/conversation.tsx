import { ApiClientError } from "@personal-os/api-client";
import type { FinanceConversationMessage } from "@personal-os/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { type ComponentRef, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AppState, Keyboard, Platform, ScrollView, Text, View } from "react-native";
import { toast } from "sonner-native";
import { agentMessageText } from "../../components/agent-message-text";
import { WorkspaceChatQueue } from "../../components/workspace-chat-queue";
import { radius, spacing, useTheme } from "../../theme";
import { type ComposerAttachment, ConversationComposer } from "./conversation-composer";
import { conversationUnreadKey, useConversationUnread } from "./conversation-unread";
import { useFinance } from "./data";
import { Copy, FinanceRow, ReadState } from "./ui";

const referenceLabels = {
  transaction: "Attached transaction",
  account: "View account",
  budget_plan: "View budget proposal",
  review_batch: "Review grouped decisions",
  review_case: "View review case",
  contextual_question: "View question",
} as const;

const bySequence = (a: FinanceConversationMessage, b: FinanceConversationMessage) => {
  const left = BigInt(a.sequence);
  const right = BigInt(b.sequence);
  return left < right ? -1 : left > right ? 1 : 0;
};

/**
 * Adds a referenced source message and its neighbours to the loaded transcript, in sequence
 * order. Messages that cannot be placed keep the loaded order and the source is left out.
 */
export function withSourceMessages(
  loaded: readonly FinanceConversationMessage[],
  source: readonly FinanceConversationMessage[] | undefined,
): FinanceConversationMessage[] {
  if (!source?.length) return [...loaded];
  const all = [...loaded, ...source];
  if (!all.every((message) => /^\d+$/.test(String(message.sequence)))) return [...loaded];
  return [...new Map(all.map((message) => [message.id, message])).values()].sort(bySequence);
}

/**
 * The transcript scrolls independently; composer and page controls never join its content.
 * `target` is a referenced source message (`/finances/chat?message=<id>`): it is loaded with its
 * neighbours, marked, and scrolled into view instead of the latest message.
 */
export function Conversation({
  target,
  above,
  below,
  empty,
  placeholder,
  subject,
  onDraftChange,
}: {
  target?: string | undefined;
  /** Held above the transcript and never scrolled away: the decision that is open. */
  above?: ReactNode;
  /** The last thing in the transcript: decisions that still wait, as previews. */
  below?: ReactNode;
  /** Shown in place of the transcript while there are no messages. */
  empty?: ReactNode;
  placeholder?: string | undefined;
  subject?: ComposerAttachment | undefined;
  onDraftChange?: ((text: string) => void) | undefined;
} = {}) {
  const { api, owner } = useFinance();
  const t = useTheme();
  const frame = useRef<ComponentRef<typeof View>>(null);
  const transcript = useRef<ComponentRef<typeof ScrollView>>(null);
  const nearBottom = useRef(!target);
  const targetShown = useRef(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const client = useQueryClient();
  const unread = useConversationUnread();
  // Native tabs stay mounted, so a mounted transcript is not necessarily one being read.
  const [visible, setVisible] = useState(false);
  const marked = useRef(0n);
  const query = useInfiniteQuery({
    meta: { scopedReadFeedback: true },
    queryKey: ["finances", owner, "conversation"],
    enabled: !!owner,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.getFinanceConversationHistory(
        pageParam ? { before: pageParam, limit: 50 } : { latest: true, limit: 50 },
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const source = useQuery({
    meta: { scopedReadFeedback: true },
    queryKey: ["finances", owner, "conversation-message", target],
    enabled: !!owner && !!target,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const feedback = toast.loading("Loading source message…");
      try {
        const context = await api.getFinanceConversationMessageContext(target ?? "");
        if (
          context.targetMessageId !== target ||
          !context.messages.some((message) => message.id === target)
        )
          throw new Error("Source message unavailable");
        toast.success("Source message loaded", { id: feedback });
        return context;
      } catch (error) {
        toast.error("Couldn’t load source message", {
          id: feedback,
          description:
            error instanceof ApiClientError && error.status === 404
              ? "It was not found. The latest messages are shown instead."
              : "Check access and try again. The latest messages are shown instead.",
        });
        throw error;
      }
    },
  });
  // Without a loadable source, the transcript follows the latest message as usual.
  useEffect(() => {
    if (source.isError) {
      nearBottom.current = true;
      transcript.current?.scrollToEnd({ animated: false });
    }
  }, [source.isError]);
  // Replies arrive after the send receipt. Refresh only while this transcript is visible.
  const refresh = query.refetch;
  useFocusEffect(
    useCallback(() => {
      if (!owner) return;
      let active = AppState.currentState === "active";
      setVisible(active);
      const poll = () => {
        if (active) void refresh();
      };
      const timer = setInterval(poll, 5_000);
      const listener = AppState.addEventListener("change", (state) => {
        active = state === "active";
        setVisible(active);
        if (active) poll();
      });
      return () => {
        setVisible(false);
        clearInterval(timer);
        listener.remove();
      };
    }, [owner, refresh]),
  );
  const messages = withSourceMessages(
    query.data?.pages
      .slice()
      .reverse()
      .flatMap((page) => page.messages) ?? [],
    source.data?.messages,
  );
  // A message without a usable sequence cannot be placed, so nothing is marked read around it.
  const sequences = messages.map((message) =>
    /^\d+$/.test(String(message.sequence)) ? BigInt(message.sequence) : null,
  );
  const placed = sequences.every((value) => value !== null);
  const newest = sequences.reduce<bigint>((max, value) => (value && value > max ? value : max), 0n);
  const readThrough = unread?.readThrough;
  /**
   * Records the conversation as read through its latest message. Opening the tab alone never
   * does; showing the transcript does, however many earlier messages are still unloaded, so a
   * read mark far behind the latest page cannot leave the unread badge standing.
   */
  const markSeen = useCallback(() => {
    if (!visible || !placed || !nearBottom.current || readThrough === undefined) return;
    if (newest <= readThrough || newest <= marked.current) return;
    marked.current = newest;
    void api
      .markFinanceConversationRendered(newest.toString())
      .then(() => client.invalidateQueries({ queryKey: conversationUnreadKey(owner) }))
      // Unconfirmed, so the next chance to mark these messages is taken again.
      .catch(() => {
        if (marked.current === newest) marked.current = 0n;
      });
  }, [api, client, owner, visible, placed, newest, readThrough]);
  useEffect(markSeen, [markSeen]);
  // Measure the actual composer region, accounting for the native tab bar and workspace header.
  useEffect(() => {
    let active = true;
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillChangeFrame" : "keyboardDidShow",
      (event) => {
        frame.current?.measureInWindow((_x, y, _width, height) => {
          if (active) setKeyboardInset(Math.max(0, y + height - event.endCoordinates.screenY));
        });
      },
    );
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardInset(0));
    return () => {
      active = false;
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <View ref={frame} style={{ flex: 1, minHeight: 0 }}>
      <View style={{ flex: 1, minHeight: 0, paddingBottom: keyboardInset }}>
        {above}
        <View style={{ flex: 1, minHeight: 0 }}>
          <ReadState
            query={{ ...query, feedbackKey: JSON.stringify(["finances", owner, "conversation"]) }}
          >
            <ScrollView
              ref={transcript}
              accessibilityLabel="Finance conversation history"
              style={{ flex: 1 }}
              contentInsetAdjustmentBehavior="never"
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={32}
              maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
              onScroll={({ nativeEvent: { contentOffset, layoutMeasurement, contentSize } }) => {
                nearBottom.current =
                  contentSize.height - layoutMeasurement.height - contentOffset.y < 80;
                markSeen();
              }}
              onContentSizeChange={() => {
                if (nearBottom.current) transcript.current?.scrollToEnd({ animated: false });
              }}
              onLayout={() => {
                if (nearBottom.current) transcript.current?.scrollToEnd({ animated: false });
              }}
              contentContainerStyle={{ flexGrow: 1, gap: spacing.md, paddingVertical: spacing.sm }}
            >
              <View key="older-messages">
                {query.hasNextPage && (
                  <FinanceRow
                    title={query.isFetchingNextPage ? "Loading…" : "Load older messages"}
                    onPress={
                      query.isFetchingNextPage ? undefined : () => void query.fetchNextPage()
                    }
                  />
                )}
              </View>
              {messages.map((message) => {
                const mine = message.authorKind === "user";
                const referenced = !!target && message.id === target && !!source.data;
                return (
                  <View
                    key={message.id}
                    accessibilityLabel={referenced ? "Referenced message" : undefined}
                    onLayout={
                      referenced
                        ? ({ nativeEvent }) => {
                            if (targetShown.current) return;
                            targetShown.current = true;
                            transcript.current?.scrollTo({
                              y: Math.max(0, nativeEvent.layout.y - spacing.md),
                              animated: false,
                            });
                          }
                        : undefined
                    }
                    style={{
                      alignSelf: mine ? "flex-end" : "flex-start",
                      maxWidth: "88%",
                      gap: spacing.xs,
                    }}
                  >
                    <Text
                      style={{
                        color: t.secondary,
                        fontSize: 12,
                        textAlign: mine ? "right" : "left",
                      }}
                    >
                      {mine ? "You" : "nohmi"} ·{" "}
                      {new Date(message.createdAt).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </Text>
                    <View
                      style={{
                        padding: spacing.md,
                        borderRadius: radius.panel,
                        backgroundColor: mine ? (t.dark ? "#173b2a" : "#e4f1e8") : t.surface,
                        ...(referenced ? { borderWidth: 2, borderColor: t.ink } : {}),
                      }}
                    >
                      <Text selectable style={{ color: t.ink, fontSize: 16, lineHeight: 23 }}>
                        {mine ? message.text : agentMessageText(message.text)}
                      </Text>
                      {message.recordRefs?.map((ref) => {
                        // Reference kinds this client cannot open yet are omitted.
                        if (!(ref.kind in referenceLabels)) return null;
                        return (
                          <FinanceRow
                            key={`${ref.kind}:${ref.id}${ref.kind === "budget_plan" ? `:${ref.budgetVersionId}` : ""}`}
                            title={
                              ref.kind === "account" && ref.displayLabel
                                ? ref.displayLabel
                                : referenceLabels[ref.kind as keyof typeof referenceLabels]
                            }
                            onPress={() => {
                              if (ref.kind === "transaction" || ref.kind === "account") {
                                router.push({
                                  pathname:
                                    ref.kind === "transaction"
                                      ? "/finance-transaction"
                                      : "/finance-account",
                                  params: { id: ref.id },
                                });
                                return;
                              }
                              router.push({
                                pathname: "/finance-chat-reference",
                                params: {
                                  kind: ref.kind,
                                  id: ref.id,
                                  ...(ref.kind === "budget_plan"
                                    ? { versionId: ref.budgetVersionId }
                                    : {}),
                                },
                              });
                            }}
                          />
                        );
                      })}
                    </View>
                  </View>
                );
              })}
              {!messages.length &&
                (empty ?? <Copy secondary>Your Finance conversation will appear here.</Copy>)}
              {messages.at(-1)?.authorKind === "user" && (
                <WorkspaceChatQueue workspace="Finances" />
              )}
              {below}
            </ScrollView>
          </ReadState>
        </View>
        <View
          style={{
            paddingTop: spacing.sm,
            paddingBottom: spacing.sm,
            borderTopWidth: 1,
            borderTopColor: t.line,
          }}
        >
          <ConversationComposer
            {...(placeholder ? { placeholder } : {})}
            subject={subject}
            onDraftChange={onDraftChange}
          />
        </View>
      </View>
    </View>
  );
}
