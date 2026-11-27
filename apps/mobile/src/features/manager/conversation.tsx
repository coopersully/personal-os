import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, useFocusEffect } from "expo-router";
import {
  type ComponentRef,
  useCallback,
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
import { toast } from "sonner-native";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import {
  answerFinanceDecisionReply,
  type FinanceDecisionReply,
  FinanceDecisions,
} from "../decisions/finance-decisions";
import { managerDraft, weeklyProposals, weeklyReply } from "./conversation-draft";
import { DraftInput } from "./draft-input";
import { MessageBody } from "./message-body";
import { managerWorkspaceLink } from "./workspace-link";

export function ManagerConversation({ embedded = false }: { embedded?: boolean } = {}) {
  return embedded ? <Conversation focused /> : <FocusedConversation />;
}
function FocusedConversation() {
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return <Conversation focused={focused} />;
}
function Conversation({ focused }: { focused: boolean }) {
  const { session, state } = useAuth();
  const theme = useTheme();
  const owner = state.user?.id;
  const timeZone = state.user?.planningTimezone ?? "UTC";
  const [active, setActive] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => setActive(next === "active"));
    return () => listener.remove();
  }, []);
  const history = useInfiniteQuery({
    queryKey: ["manager-conversation", owner, timeZone],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => session.api().getManagerConversation(timeZone, pageParam),
    getNextPageParam: (page) => page.before ?? undefined,
    enabled: Boolean(owner) && focused && active,
    refetchInterval: focused && active ? 2500 : false,
  });
  const latest = history.data?.pages[0];
  const messages =
    !latest?.ready || history.isError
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
  const client = useQueryClient();
  const [weeklyOpen, setShowWeekly] = useState(() => draft.weekly.length > 0);
  const weekly = useQuery({
    queryKey: ["today", owner, "weekly", "latest"],
    enabled: Boolean(ready && focused && active && weeklyOpen),
    queryFn: () => session.api().getWeeklyReview(),
  });
  const proposals = weeklyOpen && !weekly.isError ? weeklyProposals(weekly.data) : [];
  function change(value: string) {
    const ref = currentDecision.current;
    buffer.change(
      value,
      ref ? { id: ref.id, ...(ref.verb ? { verb: ref.verb } : {}) } : null,
      proposals,
    );
  }
  async function send() {
    if (!ready) return;
    const message = buffer.begin(randomUUID);
    if (!message) return;
    let sent = false;
    let toastId: ReturnType<typeof toast.loading> | undefined;
    try {
      if (!message.applied) {
        const reply = weeklyReply(message.text, draft.weekly, proposals);
        if (reply === "ambiguous" || reply === "stale") {
          toast.info(
            reply === "ambiguous"
              ? "Choose tasks or reminders in Sunday follow-ups."
              : "Clear your reply and choose a current Sunday follow-up.",
          );
          return;
        }
        if (reply) {
          const api = session.api();
          toastId = toast.loading("Creating follow-up…");
          const current = weeklyReply(
            message.text,
            draft.weekly,
            weeklyProposals(await api.getWeeklyReview()),
          );
          if (!current || typeof current === "string") {
            toast.info("The check-in changed. Clear your reply and choose again.", { id: toastId });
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
            toast.info("The decision changed. Check the latest proposal.");
            return;
          }
          if (result === "unconfirmed") return;
          message.applied = result === "applied";
        }
      }
      toastId = toast.loading(
        "Sending message…",
        toastId === undefined ? undefined : { id: toastId },
      );
      await session.api().postManagerMessage({
        id: message.id,
        text: message.text,
        ...(message.applied ? { recordOnly: true } : {}),
      });
      sent = true;
      follow.current = true;
      toast.success(
        message.applied && weeklyReply(message.text, draft.weekly, draft.weekly)
          ? "Follow-up task ready"
          : "Message sent",
        { id: toastId },
      );
      await history.refetch();
    } catch {
      toast.error(
        "Couldn’t confirm your message. Try sending it again.",
        toastId === undefined ? undefined : { id: toastId },
      );
    } finally {
      buffer.finish(message, sent);
    }
  }
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{
        flex: 1,
        minWidth: 0,
        backgroundColor: theme.canvas,
        padding: 12,
        ...(Platform.OS === "web" ? { containerType: "inline-size" } : {}),
      }}
    >
      <ScrollView
        ref={transcript}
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
        {history.hasNextPage && (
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
        {messages.map((message) => {
          const mine = message.direction === "inbound";
          const { body, destination } = mine
            ? { body: message.text, destination: null }
            : managerWorkspaceLink(message.text);
          return (
            <View
              key={message.id}
              style={{
                alignSelf: mine ? "flex-end" : "flex-start",
                maxWidth: "90%",
                minWidth: 0,
                paddingVertical: 8,
                paddingHorizontal: 12,
                borderRadius: 14,
                backgroundColor: mine ? theme.ink : theme.surface,
              }}
            >
              <MessageBody text={body} mine={mine} color={mine ? theme.canvas : theme.ink} />
              {destination && (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push(destination.path)}
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <Text style={{ color: theme.ink, fontWeight: "600" }}>
                    Open {destination.title}
                  </Text>
                </Pressable>
              )}
            </View>
          );
        })}
        {ready && (
          <View style={{ gap: 4 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: weeklyOpen }}
              onPress={() => setShowWeekly(!weeklyOpen)}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: theme.secondary }}>Sunday follow-ups</Text>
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
                style={{ padding: 10, gap: 4, borderRadius: 12, backgroundColor: theme.surface }}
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
                  onPress={() => change(`Carry forward ${item.kind}`)}
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <Text style={{ color: theme.ink, fontWeight: "600" }}>
                    Reply “Carry forward {item.kind}”
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
        {ready && <FinanceDecisions replyRef={currentDecision} />}
        {(latest?.thinking || !!latest?.queued) && (
          <Text accessibilityLiveRegion="polite" style={{ color: theme.secondary }}>
            {latest?.thinking ? "Agent is thinking…" : "Waiting for your agent…"}
          </Text>
        )}
      </ScrollView>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 8,
          borderRadius: 14,
          backgroundColor: theme.surface,
          padding: 6,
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
          <Icon name="send" color={theme.ink} size={26} />
        </Pressable>
      </View>
      {latest && !latest.ready && (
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
              Finish Texting setup and receive your first agent reply to unlock this conversation.
            </Text>
          </View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
