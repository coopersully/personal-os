import { ApiClientError } from "@personal-os/api-client";
import { nextAgentCheckLabel, splitDecisionReply } from "@personal-os/domain/texting";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useFocusEffect } from "expo-router";
import {
  type ComponentRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { actionToast, dismissToast, type ToastId } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import {
  answerFinanceDecisionReply,
  type DecisionContext,
  type FinanceDecisionReply,
  FinanceDecisions,
} from "../decisions/finance-decisions";
import { decisionPrefix, managerDraft, weeklyProposals, weeklyReply } from "./conversation-draft";
import { DraftInput } from "./draft-input";
import { ChatBubble } from "./message-body";
import { ManagerPaneVisibility } from "./pane-visibility";
import { AgentWaitStatus } from "./wait-status";
import { managerWorkspaceLink } from "./workspace-link";

export function ManagerConversation({
  embedded = false,
  keyboardVerticalOffset = 0,
}: {
  embedded?: boolean;
  keyboardVerticalOffset?: number;
} = {}) {
  const setOpen = useContext(ManagerPaneVisibility)?.setOpen;
  useEffect(() => {
    if (embedded && setOpen) {
      setOpen(true);
      return () => setOpen(false);
    }
  }, [embedded, setOpen]);
  return embedded ? (
    <Conversation focused embedded />
  ) : (
    <FocusedConversation keyboardVerticalOffset={keyboardVerticalOffset} />
  );
}
function FocusedConversation({ keyboardVerticalOffset }: { keyboardVerticalOffset: number }) {
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return <Conversation focused={focused} keyboardVerticalOffset={keyboardVerticalOffset} />;
}
function Conversation({
  focused,
  embedded = false,
  keyboardVerticalOffset = 0,
}: {
  focused: boolean;
  embedded?: boolean;
  keyboardVerticalOffset?: number;
}) {
  const { session, state } = useAuth();
  const theme = useTheme();
  const [decisionHeight, setDecisionHeight] = useState(0);
  const owner = state.user?.id;
  const timeZone = state.user?.planningTimezone ?? "UTC";
  const [active, setActive] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => setActive(next === "active"));
    return () => listener.remove();
  }, []);
  const client = useQueryClient();
  const history = useInfiniteQuery({
    queryKey: ["manager-conversation", owner, timeZone],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, queryKey, signal }) => {
      try {
        return await session.api().getManagerConversation(timeZone, pageParam);
      } catch (error) {
        if (
          !signal.aborted &&
          error instanceof ApiClientError &&
          [401, 403, 404].includes(error.status)
        ) {
          // Drop every page so a later network failure cannot reveal revoked history.
          client.setQueryData(queryKey, (data: unknown) =>
            data ? { pages: [], pageParams: [] } : undefined,
          );
        }
        throw error;
      }
    },
    getNextPageParam: (page) => page.before ?? undefined,
    enabled: Boolean(owner) && focused && active,
    refetchInterval: focused && active ? 2500 : false,
  });
  const retryingHistory = useRef(false);
  const historyToastId = "manager-history-" + owner;
  const historyNotice = useRef(false);
  useEffect(() => {
    if (!focused || !active || retryingHistory.current) return;
    if (history.isError && !historyNotice.current) {
      historyNotice.current = true;
      actionToast("Load chat").error("Couldn’t load the conversation.", { id: historyToastId });
    } else if (!history.isError && historyNotice.current) {
      historyNotice.current = false;
      dismissToast(historyToastId);
    }
  }, [focused, active, history.isError, historyToastId]);
  async function retryHistory() {
    if (retryingHistory.current) return;
    retryingHistory.current = true;
    actionToast("Load chat").loading("Loading conversation…", { id: historyToastId });
    try {
      const result =
        history.isFetchNextPageError && history.hasNextPage
          ? await history.fetchNextPage()
          : await history.refetch();
      if (result.isError) throw result.error;
      historyNotice.current = false;
      actionToast("Load chat").success("Conversation refreshed", { id: historyToastId });
    } catch {
      historyNotice.current = true;
      actionToast("Load chat").error("Couldn’t load the conversation.", { id: historyToastId });
    } finally {
      retryingHistory.current = false;
    }
  }
  // Pagination can observe disconnection before the next poll of the latest page.
  const latest = history.data?.pages.find((page) => !page.ready) ?? history.data?.pages[0];
  const messages = !latest?.ready
    ? []
    : (history.data?.pages
        .slice()
        .reverse()
        .flatMap((page) => page.messages) ?? []);
  const transcript = useRef<ComponentRef<typeof ScrollView>>(null);
  const follow = useRef(true);
  const currentDecision = useRef<FinanceDecisionReply>(null);
  const buffer = useMemo(() => managerDraft.forOwner(owner), [owner]);
  const draft = useSyncExternalStore(buffer.subscribe, buffer.read, buffer.read);
  const sending = buffer.busy();
  const ready = latest?.ready && !history.isError;
  const [weeklyOpen, setShowWeekly] = useState(() => draft.weekly.length > 0);
  const weekly = useQuery({
    queryKey: ["today", owner, "weekly", "latest"],
    enabled: Boolean(ready && focused && active && weeklyOpen),
    queryFn: () => session.api().getWeeklyReview(),
  });
  const proposals = weeklyOpen && !weekly.isError ? weeklyProposals(weekly.data) : [];
  const [decision, setDecision] = useState<DecisionContext | null>(null);
  const linked =
    !!decision && !draft.detached && (!draft.text.trim() || draft.decision?.key === decision.key);
  function anchor() {
    const ref = currentDecision.current;
    return ref && decision
      ? {
          id: ref.id,
          key: decision.key,
          label: decision.label,
          ...(ref.verb ? { verb: ref.verb } : {}),
        }
      : null;
  }
  function change(value: string) {
    buffer.change(value, linked ? anchor() : null, proposals);
  }
  async function send() {
    if (!ready) return;
    if (draft.decision && !draft.attempt && !linked) {
      actionToast("Review reply").info(
        "The decision changed. Unlink your draft or link it to the current decision.",
      );
      return;
    }
    const payload = decisionPrefix(draft.decision) + draft.text.trim();
    if (payload.length > 1600) {
      actionToast("Review reply").info("Shorten your reply or unlink the decision.");
      return;
    }
    const message = buffer.begin(randomUUID);
    if (!message) return;
    let sent = false;
    let posting = false;
    let toastId: ToastId | undefined;
    try {
      if (!message.applied) {
        const reply = draft.decision ? null : weeklyReply(message.text, draft.weekly, proposals);
        if (reply === "ambiguous" || reply === "stale") {
          actionToast("Review reply").info(
            reply === "ambiguous"
              ? "Choose tasks or reminders in Sunday follow-ups."
              : "Clear your reply and choose a current Sunday follow-up.",
          );
          return;
        }
        if (reply) {
          const api = session.api();
          toastId = actionToast("Create follow-up").loading("Creating follow-up…");
          const current = weeklyReply(
            message.text,
            draft.weekly,
            weeklyProposals(await api.getWeeklyReview()),
          );
          if (!current || typeof current === "string") {
            actionToast("Create follow-up").info(
              "The check-in changed. Clear your reply and choose again.",
              { id: toastId },
            );
            await weekly.refetch();
            return;
          }
          await api.acceptWeeklyFollowUp(current.periodStart, current.kind);
          message.applied = true;
          void client.invalidateQueries({ queryKey: ["tasks"] });
        } else {
          const result = await answerFinanceDecisionReply(
            message.text,
            draft.decision,
            currentDecision.current,
          );
          if (result === "stale") {
            actionToast("Create follow-up").info(
              "The decision changed. Check the latest proposal.",
            );
            return;
          }
          if (result === "unconfirmed") return;
          message.applied = result === "applied";
        }
      }
      toastId = actionToast("Send message").loading(
        "Sending message…",
        toastId === undefined ? undefined : { id: toastId },
      );
      posting = true;
      await session.api().postManagerMessage({
        id: message.id,
        text: payload,
        ...(message.applied ? { recordOnly: true } : {}),
      });
      sent = true;
      follow.current = true;
      actionToast("Send message").success(
        message.applied && weeklyReply(message.text, draft.weekly, draft.weekly)
          ? "Follow-up task ready"
          : "Message sent",
        { id: toastId },
      );
      await history.refetch();
    } catch {
      actionToast("Send message").error(
        "Couldn’t confirm your message. Try sending it again.",
        toastId === undefined ? undefined : { id: toastId },
      );
    } finally {
      buffer.finish(message, sent, posting || message.applied);
    }
  }
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={keyboardVerticalOffset}
      style={{
        flex: 1,
        minWidth: 0,
        backgroundColor: theme.canvas,
        padding: 12,
        ...(Platform.OS === "web" ? { containerType: "inline-size" } : {}),
      }}
    >
      {!embedded && Platform.OS !== "web" && <Stack.Screen options={{ gestureEnabled: !linked }} />}
      <ScrollView
        ref={transcript}
        {...(Platform.OS === "web" ? { dataSet: { fadingScroll: "" } } : {})}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 12, paddingVertical: 8 }}
        onScroll={({ nativeEvent: e }) => {
          follow.current =
            e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height < 80;
        }}
        scrollEventThrottle={32}
        onContentSizeChange={() => {
          if (follow.current) transcript.current?.scrollToEnd({ animated: false });
        }}
      >
        {history.isError && (
          <Pressable
            accessibilityRole="button"
            disabled={history.isFetching}
            onPress={() => void retryHistory()}
            style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: theme.information }}>Retry loading conversation</Text>
          </Pressable>
        )}
        {latest?.ready && history.hasNextPage && !history.isFetchNextPageError && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              follow.current = false;
              void history.fetchNextPage();
            }}
            style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: theme.secondary }}>Earlier messages</Text>
          </Pressable>
        )}
        {history.isPending && <ActivityIndicator accessibilityLabel="Loading conversation" />}
        {ready && !messages.length && (
          <Text style={{ color: theme.secondary, textAlign: "center" }}>
            Say hello to your agent.
          </Text>
        )}
        {messages.map((message) => {
          const mine = message.direction === "inbound";
          const { body: rawBody, destination } = mine
            ? { body: message.text, destination: null }
            : managerWorkspaceLink(message.text);
          const { reference, body } = mine
            ? splitDecisionReply(rawBody)
            : { reference: null, body: rawBody };
          return (
            <View
              key={message.id}
              style={{
                alignSelf: mine ? "flex-end" : "flex-start",
                maxWidth: "90%",
                minWidth: 0,
                gap: 4,
              }}
            >
              {reference && (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    alignSelf: "flex-end",
                    paddingHorizontal: 4,
                    maxWidth: "100%",
                  }}
                >
                  <Icon name="reply" size={13} color={theme.secondary} />
                  <Text style={{ flexShrink: 1, fontSize: 12, color: theme.secondary }}>
                    {reference}
                  </Text>
                </View>
              )}
              <ChatBubble mine={mine} text={body}>
                {destination && (
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => router.push(destination.path)}
                    style={{ minHeight: 44, justifyContent: "center" }}
                  >
                    <Text
                      style={{
                        color: theme.information,
                        textDecorationLine: "underline",
                        fontWeight: "600",
                      }}
                    >
                      Open {destination.title}
                    </Text>
                  </Pressable>
                )}
              </ChatBubble>
            </View>
          );
        })}
        {ready && (
          <View
            style={{
              gap: 4,
              borderRadius: 12,
              backgroundColor: theme.information + "12",
              paddingHorizontal: 10,
            }}
          >
            <Pressable
              accessibilityRole="button"
              aria-expanded={weeklyOpen}
              accessibilityState={{ expanded: weeklyOpen }}
              onPress={() => setShowWeekly(!weeklyOpen)}
              style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}
            >
              <Icon name="calendar" size={16} color={theme.information} />
              <Text style={{ flex: 1, fontWeight: "500", color: theme.ink }}>
                Sunday follow-ups
              </Text>
              <View style={{ transform: [{ rotate: weeklyOpen ? "-90deg" : "90deg" }] }}>
                <Icon name="chevron" size={14} color={theme.secondary} />
              </View>
            </Pressable>
            {weeklyOpen && weekly.isPending && (
              <ActivityIndicator accessibilityLabel="Loading check-in" />
            )}
            {weeklyOpen && weekly.isSuccess && !proposals.length && (
              <Text style={{ color: theme.secondary }}>
                No unfinished commitments in a saved check-in.
              </Text>
            )}
            {proposals.map((item) => (
              <View
                key={item.kind}
                style={{ padding: 10, gap: 4, borderRadius: 12, backgroundColor: theme.canvas }}
              >
                <Text style={{ color: theme.ink }}>
                  {item.unfinished} unfinished {item.kind} · week of {item.periodStart}
                </Text>
                <Text style={{ color: theme.secondary }}>
                  Create one follow-up task to review them?
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={sending || !!draft.text.trim()}
                  onPress={() => {
                    buffer.link(null);
                    buffer.change(`Carry forward ${item.kind}`, null, proposals);
                  }}
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <Text
                    style={{
                      color: theme.information,
                      textDecorationLine: "underline",
                      fontWeight: "600",
                    }}
                  >
                    Reply “Carry forward {item.kind}”
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
        {ready && (latest.thinking || !!latest.queued) && (
          <AgentWaitStatus
            thinking={latest.thinking}
            nextCheck={latest.thinking ? null : nextAgentCheckLabel(latest.nextCheckAt, timeZone)}
          />
        )}
      </ScrollView>
      <View
        style={{
          maxHeight: linked ? "65%" : undefined,
          flexShrink: 1,
          minHeight: 0,
          borderRadius: 28,
          borderCurve: "continuous",
          overflow: "hidden",
          borderWidth: linked ? 1 : 0,
          borderColor: decision?.color,
          backgroundColor: theme.surface,
        }}
      >
        {ready && !linked && (decision || draft.decision) && (
          <Pressable
            accessibilityRole="button"
            aria-expanded={linked}
            accessibilityState={{ expanded: linked, disabled: sending || !!draft.attempt }}
            accessibilityHint={
              linked ? "Collapse and send general replies" : "Expand to reply to this decision"
            }
            disabled={sending || !!draft.attempt}
            onPress={() => buffer.link(linked ? null : anchor())}
            style={{
              minHeight: 44,
              paddingHorizontal: 12,
              gap: 8,
              flexDirection: "row",
              alignItems: "center",
            }}
          >
            <Text numberOfLines={1} style={{ flex: 1, color: theme.information, fontSize: 13 }}>
              {decision
                ? decision.count === 1
                  ? "1 item needs your decision"
                  : decision.count + " items need your decision"
                : "Clear previous decision"}
            </Text>
            <View style={{ transform: [{ rotate: linked ? "-90deg" : "90deg" }] }}>
              <Icon name="chevron" size={14} color={theme.secondary} />
            </View>
          </Pressable>
        )}
        {ready && (
          <ScrollView
            style={{ height: linked || !decision ? decisionHeight : 0, flexGrow: 0, flexShrink: 1 }}
            accessibilityElementsHidden={!linked && !!decision}
            importantForAccessibility={linked || !decision ? "auto" : "no-hide-descendants"}
            directionalLockEnabled
            onContentSizeChange={(_width, height) => setDecisionHeight(height)}
            keyboardShouldPersistTaps="handled"
            {...(Platform.OS === "web" ? { dataSet: { fadingScroll: "" } } : {})}
          >
            <FinanceDecisions
              replyRef={currentDecision}
              onDecision={setDecision}
              joined={linked}
              headerTrailing={
                linked && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Collapse decision"
                    accessibilityState={{ expanded: true, disabled: sending || !!draft.attempt }}
                    disabled={sending || !!draft.attempt}
                    hitSlop={8}
                    onPress={() => buffer.link(null)}
                    style={{
                      width: 32,
                      height: 28,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <View style={{ transform: [{ rotate: "-90deg" }] }}>
                      <Icon name="chevron" size={16} color={theme.secondary} />
                    </View>
                  </Pressable>
                )
              }
            />
          </ScrollView>
        )}
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            gap: 8,
            borderRadius: 28,
            borderCurve: "continuous",
            ...(linked && { borderTopLeftRadius: 0, borderTopRightRadius: 0 }),
            paddingLeft: 12,
            backgroundColor: theme.surface,
            paddingVertical: 6,
            paddingRight: 6,
          }}
        >
          <DraftInput
            value={draft.text}
            enabled={!!ready && !sending}
            submit={() => void send()}
            change={change}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            disabled={!ready || sending || !draft.text.trim()}
            onPress={() => void send()}
            style={{
              width: 44,
              height: 44,
              alignItems: "center",
              justifyContent: "center",
              opacity: ready && !sending && draft.text.trim() ? 1 : 0.45,
            }}
          >
            <Icon name="send" color={theme.ink} size={26} filled />
          </Pressable>
        </View>
      </View>
      {latest && !latest.ready && !history.isError && (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            justifyContent: "center",
            padding: 12,
            backgroundColor: theme.dark ? "rgba(0,0,0,0.28)" : "rgba(255,255,255,0.28)",
            ...(Platform.OS === "web" ? { backdropFilter: "blur(5px)" } : {}),
          }}
        >
          <View
            style={{
              padding: 16,
              borderWidth: 1,
              borderColor: theme.line,
              borderRadius: 12,
              backgroundColor: theme.surface,
            }}
          >
            <Text style={{ color: theme.ink, fontWeight: "600" }}>Connect your agent</Text>
            <Text style={{ color: theme.secondary }}>
              Connect a Claude routine and enable automatic replies to start chatting.
            </Text>
            {Platform.OS !== "web" && (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({ pathname: "/guided-setup", params: { agent: "1" } })}
                style={{ paddingVertical: 12 }}
              >
                <Text style={{ color: theme.information }}>Set up your agent</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
