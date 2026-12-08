import { ApiClientError } from "@personal-os/api-client";
import type { FinanceConversationMessage } from "@personal-os/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { type ComponentRef, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  AppState,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { toast } from "sonner-native";
import { agentMessageText } from "../../components/agent-message-text";
import { DecisionGlint } from "../../components/decision-glint";
import { Icon, type IconName } from "../../components/icons";
import { WorkspaceChatQueue } from "../../components/workspace-chat-queue";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { AttachmentChip } from "./attachment-chip";
import { categoryIcon } from "./category-presentation";
import { type ComposerAttachment, ConversationComposer } from "./conversation-composer";
import { conversationUnreadKey, useConversationUnread } from "./conversation-unread";
import { useFinance, useFinanceRead } from "./data";
import { DockJoin } from "./dock-join";
import { dayWords, localToday } from "./pieces";
import { recordAmount } from "./presentation";
import { Copy, FinanceRow, ReadState } from "./ui";

/**
 * Ask without its Finance assistant: no transcript and no composer, only the way to connect.
 * Beside a decision it shrinks to one line, so the decision keeps the weight.
 */
function ConnectAssistant({ compact }: { compact: boolean }) {
  const t = useTheme();
  const connect = () => router.navigate("/finance-automations");
  if (compact)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Connect your Finance assistant"
        accessibilityHint="Chat is off until it is connected"
        onPress={connect}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.sm,
          minHeight: 48,
          paddingHorizontal: spacing.lg,
          borderRadius: radius.panel,
          borderWidth: 1,
          borderColor: t.line,
          borderStyle: "dotted",
        }}
      >
        <Icon name="comment" color={t.secondary} size={18} />
        <Text style={{ flex: 1, color: t.secondary, fontSize: 15 }}>
          Chat needs your Finance assistant
        </Text>
        <Text style={{ color: workspaceColor(t, "finances"), fontSize: 15, fontWeight: "600" }}>
          Connect
        </Text>
      </Pressable>
    );
  return (
    <View style={{ alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg }}>
      <Icon name="comment" color={t.secondary} size={32} />
      <View style={{ gap: spacing.xs, alignItems: "center" }}>
        <Text style={{ color: t.ink, fontSize: 20, fontWeight: "700", textAlign: "center" }}>
          Connect your Finance assistant
        </Text>
        <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21, textAlign: "center" }}>
          Chat stays off until it is connected. Decisions still show up here.
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Connect your Finance assistant"
        onPress={connect}
        style={{
          minHeight: 48,
          paddingHorizontal: spacing.xl,
          borderRadius: 24,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: workspaceColor(t, "finances"),
        }}
      >
        <Text style={{ color: t.dark ? "#18181b" : "#ffffff", fontSize: 16, fontWeight: "600" }}>
          Connect
        </Text>
      </Pressable>
    </View>
  );
}

const referenceLabels = {
  transaction: "Transaction",
  account: "Account",
  budget_plan: "Budget proposal",
  review_batch: "Grouped decisions",
  review_case: "Decision",
  contextual_question: "Question",
} as const;
const referenceIcons = {
  transaction: "receipt",
  account: "finances",
  budget_plan: "target",
  review_batch: "categoryLayers",
  review_case: "categoryCircleHelp",
  contextual_question: "categoryCircleHelp",
} as const satisfies Record<keyof typeof referenceLabels, IconName>;
type Reference = NonNullable<FinanceConversationMessage["recordRefs"]>[number];

function openReference(ref: Reference) {
  if (ref.kind === "transaction" || ref.kind === "account") {
    router.push({
      pathname: ref.kind === "transaction" ? "/finance-transaction" : "/finance-account",
      params: { id: ref.id },
    });
    return;
  }
  router.push({
    pathname: "/finance-chat-reference",
    params: {
      kind: ref.kind,
      id: ref.id,
      ...(ref.kind === "budget_plan" ? { versionId: ref.budgetVersionId } : {}),
    },
  });
}

/** A record a message carries, drawn as the same attachment the composer shows. */
function MessageAttachment({ reference }: { reference: Reference }) {
  const { timezone } = useFinance();
  const kind = reference.kind as keyof typeof referenceLabels;
  const transaction = useFinanceRead(
    ["transaction", reference.id],
    (api) => api.getFinanceTransaction(reference.id),
    kind === "transaction",
  ).data?.data;
  const [name, ...rest] =
    reference.kind === "account" && reference.displayLabel
      ? reference.displayLabel.split(" · ")
      : [referenceLabels[kind]];
  const detail = rest.length ? rest.join(" · ") : undefined;
  return transaction ? (
    <AttachmentChip
      icon={categoryIcon(transaction.category ?? "Uncategorized")}
      title={transaction.merchant}
      detail={`${recordAmount(transaction.amount, transaction.currencyCode)} · ${dayWords(transaction.date, localToday(timezone))}`}
      hint="Opens this transaction"
      onPress={() => openReference(reference)}
    />
  ) : (
    <AttachmentChip
      icon={referenceIcons[kind]}
      title={name ?? referenceLabels[kind]}
      detail={detail}
      hint="Opens this record"
      onPress={() => openReference(reference)}
    />
  );
}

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
  docked,
  below,
  empty,
  placeholder,
  subject,
  onDraftChange,
  onComposerFocus,
}: {
  target?: string | undefined;
  /**
   * The decision that is open. It sits on the composer with the transcript hidden; the screen
   * folds it into an attachment, and the transcript returns, once the person turns to the chat.
   */
  docked?: ReactNode;
  /** The last thing in the transcript: decisions that still wait, as previews. */
  below?: ReactNode;
  /** Shown in place of the transcript while there are no messages. */
  empty?: ReactNode;
  placeholder?: string | undefined;
  subject?: ComposerAttachment | undefined;
  onDraftChange?: ((text: string) => void) | undefined;
  onComposerFocus?: (() => void) | undefined;
} = {}) {
  const { api, owner } = useFinance();
  const readiness = useFinanceRead(["conversation-readiness"], (api) =>
    api.getFinanceConversationReadiness(),
  );
  // Without the assistant there is no chat at all: no transcript to read, nothing to send.
  const blocked = readiness.data?.canSend === false;
  const t = useTheme();
  const frame = useRef<ComponentRef<typeof View>>(null);
  const transcript = useRef<ComponentRef<typeof ScrollView>>(null);
  const nearBottom = useRef(!target);
  const targetShown = useRef(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  // An open decision and the composer under it join into one shape; folding it apart animates.
  const joined = !!docked && !blocked;
  const [join] = useState(() => new Animated.Value(joined ? 1 : 0));
  const [dockTop, setDockTop] = useState(0);
  useEffect(() => {
    const animation = Animated.timing(join, {
      toValue: joined ? 1 : 0,
      duration: 220,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [joined, join]);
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
  const shown = visible && !docked && !blocked;
  const markSeen = useCallback(() => {
    if (!shown || !placed || !nearBottom.current || readThrough === undefined) return;
    if (newest <= readThrough || newest <= marked.current) return;
    marked.current = newest;
    void api
      .markFinanceConversationRendered(newest.toString())
      .then(() => client.invalidateQueries({ queryKey: conversationUnreadKey(owner) }))
      // Unconfirmed, so the next chance to mark these messages is taken again.
      .catch(() => {
        if (marked.current === newest) marked.current = 0n;
      });
  }, [api, client, owner, shown, placed, newest, readThrough]);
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
        {blocked ? (
          <View
            style={{
              flex: 1,
              minHeight: 0,
              justifyContent: docked || below ? "flex-end" : "center",
              gap: spacing.md,
              paddingBottom: spacing.sm,
            }}
          >
            {docked ?? below}
            <ConnectAssistant compact={!!(docked || below)} />
          </View>
        ) : docked ? (
          <View style={{ flex: 1, minHeight: 0, justifyContent: "flex-end" }}>
            <View onLayout={(event) => setDockTop(event.nativeEvent.layout.y)}>
              <DockJoin.Provider value={join}>{docked}</DockJoin.Provider>
            </View>
          </View>
        ) : (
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
                contentContainerStyle={{
                  flexGrow: 1,
                  gap: spacing.md,
                  paddingVertical: spacing.sm,
                }}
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
                        {message.recordRefs?.length ? (
                          <View style={{ gap: spacing.xs, marginTop: spacing.sm }}>
                            {message.recordRefs.map((ref) =>
                              // Reference kinds this client cannot open yet are omitted.
                              ref.kind in referenceIcons ? (
                                <MessageAttachment
                                  key={`${ref.kind}:${ref.id}${ref.kind === "budget_plan" ? `:${ref.budgetVersionId}` : ""}`}
                                  reference={ref}
                                />
                              ) : null,
                            )}
                          </View>
                        ) : null}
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
        )}
        {!blocked && (
          <Animated.View
            style={{
              paddingTop: join.interpolate({ inputRange: [0, 1], outputRange: [spacing.sm, 0] }),
              paddingBottom: spacing.sm,
              borderTopWidth: joined ? 0 : 1,
              borderTopColor: t.line,
            }}
          >
            <ConversationComposer
              {...(placeholder ? { placeholder } : {})}
              subject={subject}
              joinedAbove={join}
              onDraftChange={onDraftChange}
              onFocus={onComposerFocus}
            />
          </Animated.View>
        )}
        {joined && (
          // One glint around the decision and the composer together, so they read as one.
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: dockTop,
              bottom: keyboardInset + spacing.sm,
              opacity: join,
            }}
          >
            <DecisionGlint color={workspaceColor(t, "finances")} radius={radius.panel} />
          </Animated.View>
        )}
      </View>
    </View>
  );
}
