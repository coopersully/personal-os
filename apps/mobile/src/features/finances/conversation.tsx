import { ApiClientError } from "@personal-os/api-client";
import { financeReferenceLabel } from "@personal-os/client-features/finance";
import type { FinanceConversationMessage } from "@personal-os/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { type ComponentRef, Fragment, useCallback, useEffect, useRef, useState } from "react";
import { AppState, Keyboard, Platform, ScrollView, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { chatIsQuiet, chatLayout } from "../../components/chat/layout";
import { MessageBody } from "../../components/chat/message-body";
import {
  ChatMessage,
  ChatRecords,
  ChatTime,
  ChatWaiting,
  ChatWelcome,
} from "../../components/chat/parts";
import { chatTint } from "../../components/chat/voice";
import type { IconName } from "../../components/icons";
import { hasPictures } from "../../components/picture-screen";
import { useWorkspaceHeaderInset } from "../../components/workspace-header-inset";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import { ConversationComposer, DockedConversationComposer } from "./conversation-composer";
import { conversationUnreadKey, useConversationUnread } from "./conversation-unread";
import { useFinance, useFinanceRead } from "./data";
import { FinanceRow, ReadState, readShown } from "./ui";

const referenceLabels = {
  transaction: "Attached transaction",
  account: "View account",
  budget_plan: "View budget proposal",
  review_batch: "Review grouped decisions",
  review_case: "Open this charge",
  contextual_question: "View question",
} as const;

const referenceIcons: Record<keyof typeof referenceLabels, IconName> = {
  transaction: "receipt",
  account: "wallet",
  budget_plan: "target",
  review_batch: "check",
  review_case: "receipt",
  contextual_question: "info",
};

type RecordRef = NonNullable<FinanceConversationMessage["recordRefs"]>[number];
const refKey = (ref: RecordRef) =>
  `${ref.kind}:${ref.id}${ref.kind === "budget_plan" ? `:${ref.budgetVersionId}` : ""}`;
const refLabel = (ref: RecordRef, refs: RecordRef[]) =>
  financeReferenceLabel(ref, refs, referenceLabels[ref.kind as keyof typeof referenceLabels]);
/** Reference kinds this client cannot open yet are omitted. */
const openable = (refs: FinanceConversationMessage["recordRefs"] | undefined) =>
  refs?.filter((ref) => ref.kind in referenceLabels) ?? [];
function openRef(ref: RecordRef) {
  if (ref.kind === "transaction" || ref.kind === "account")
    return router.push({
      pathname: ref.kind === "transaction" ? "/finance-transaction" : "/finance-account",
      params: { id: ref.id },
    });
  router.push({
    pathname: "/finance-chat-reference",
    params: {
      kind: ref.kind,
      id: ref.id,
      ...(ref.kind === "budget_plan" ? { versionId: ref.budgetVersionId } : {}),
    },
  });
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
export function Conversation({ target }: { target?: string | undefined } = {}) {
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return <Transcript focused={focused} target={target} />;
}

/** The latest messages beside a page. A pane the person hid reads nothing and stays quiet. */
export const DockedConversation = ({ hidden }: { hidden: boolean }) => (
  <Transcript focused={!hidden} target={undefined} docked />
);

function Transcript({
  focused,
  target,
  docked = false,
}: {
  focused: boolean;
  target: string | undefined;
  docked?: boolean;
}) {
  const paused = docked && !focused;
  const { api, owner } = useFinance();
  const t = useTheme();
  const timeZone = useAuth().state.user?.planningTimezone ?? "UTC";
  const frame = useRef<ComponentRef<typeof View>>(null);
  const transcript = useRef<ComponentRef<typeof ScrollView>>(null);
  const nearBottom = useRef(!target);
  const targetShown = useRef(false);
  // On iPhone the page starts under the header, so messages scroll away beneath its fade.
  const header = useWorkspaceHeaderInset();
  const top = hasPictures && !docked ? header : 0;
  const [keyboardInset, setKeyboardInset] = useState(0);
  const client = useQueryClient();
  const unread = useConversationUnread();
  // Native tabs stay mounted, so a mounted transcript is not necessarily one being read.
  const [visible, setVisible] = useState(false);
  const marked = useRef(0n);
  const query = useInfiniteQuery({
    meta: { scopedReadFeedback: true },
    queryKey: ["finances", owner, "conversation"],
    enabled: !!owner && !paused,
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
      const feedback = actionToast("Loading source message…").loading();
      try {
        const context = await api.getFinanceConversationMessageContext(target ?? "");
        if (
          context.targetMessageId !== target ||
          !context.messages.some((message) => message.id === target)
        )
          throw new Error("Source message unavailable");
        actionToast("Source message loaded").success({ id: feedback });
        return context;
      } catch (error) {
        actionToast("Couldn’t load source message").error({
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
  useEffect(() => {
    if (!owner || !focused) return;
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
  }, [owner, focused, refresh]);
  const messages = withSourceMessages(
    query.data?.pages
      .slice()
      .reverse()
      .flatMap((page) => page.messages) ?? [],
    source.data?.messages,
  );
  const entries = messages.map(({ authorKind, createdAt }) => ({
    mine: authorKind === "user",
    at: createdAt,
  }));
  // Until the messages are known there is nothing to follow, so nothing is suggested.
  const quiet = !!query.data && chatIsQuiet(entries);
  const layout = chatLayout(entries, timeZone);
  // The composer reads this too. With no agent to answer, it offers to connect one instead.
  const answers = useFinanceRead(
    ["conversation-readiness"],
    (api) => api.getFinanceConversationReadiness(),
    !paused,
  ).data?.canSend;
  // Only what is written while the chat is open arrives. A page of older messages is just there.
  const settled = useRef(false);
  const loaded = !!query.data;
  useEffect(() => {
    if (loaded) settled.current = true;
  }, [loaded]);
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
        {/* What stands in for the transcript while it loads doesn't scroll, so it starts below. */}
        <View style={{ flex: 1, minHeight: 0, paddingTop: readShown(query) ? 0 : top }}>
          <ReadState
            query={{ ...query, feedbackKey: JSON.stringify(["finances", owner, "conversation"]) }}
            notifyErrors={!paused}
          >
            <ScrollView
              ref={transcript}
              accessibilityLabel="Finance conversation history"
              style={{ flex: 1 }}
              contentInsetAdjustmentBehavior="never"
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={32}
              scrollIndicatorInsets={{ top }}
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
                gap: 4,
                paddingTop: top + spacing.sm,
                paddingBottom: spacing.sm,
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
              {messages.map((message, index) => {
                const mine = message.authorKind === "user";
                const referenced = !!target && message.id === target && !!source.data;
                const refs = openable(message.recordRefs);
                const { time, first, last } = layout[index] ?? { first: true, last: true };
                const newest = index === messages.length - 1;
                return (
                  <Fragment key={message.id}>
                    {time && <ChatTime>{time}</ChatTime>}
                    <ChatMessage
                      channel="finances"
                      mine={mine}
                      first={first}
                      last={last}
                      joins={settled.current && newest}
                      marked={referenced}
                      label={referenced ? "Referenced message" : undefined}
                      onLayout={
                        referenced
                          ? ({ nativeEvent }) => {
                              if (targetShown.current) return;
                              targetShown.current = true;
                              transcript.current?.scrollTo({
                                y: Math.max(0, nativeEvent.layout.y - top - spacing.md),
                                animated: false,
                              });
                            }
                          : undefined
                      }
                    >
                      <MessageBody
                        text={message.text}
                        mine={mine}
                        color={mine ? chatTint(t, "finances").ink : t.ink}
                        tint={workspaceColor(t, "finances")}
                        brief={!newest && !referenced}
                      />
                      <ChatRecords
                        records={refs.map((ref) => ({
                          key: refKey(ref),
                          label: refLabel(ref, refs),
                          icon: referenceIcons[ref.kind as keyof typeof referenceIcons],
                          onPress: () => openRef(ref),
                        }))}
                      />
                    </ChatMessage>
                  </Fragment>
                );
              })}
              {!messages.length && (
                <View style={{ flexGrow: 1, justifyContent: "center" }}>
                  <ChatWelcome channel="finances" />
                </View>
              )}
              {answers && messages.at(-1)?.authorKind === "user" && (
                <ChatWaiting channel="finances" />
              )}
            </ScrollView>
          </ReadState>
        </View>
        <View
          style={{
            paddingTop: spacing.sm,
            paddingBottom: spacing.sm,
          }}
        >
          {docked ? (
            <DockedConversationComposer active={!paused} quiet={quiet} />
          ) : (
            <ConversationComposer quiet={quiet} />
          )}
        </View>
      </View>
    </View>
  );
}
