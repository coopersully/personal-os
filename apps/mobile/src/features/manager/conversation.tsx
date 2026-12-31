import { ApiClientError } from "@personal-os/api-client";
import {
  ChatBubble,
  chatMessageParts,
  mailDecisionChatEvent,
  mailDecisionChatGlobal,
} from "@personal-os/client-features/navigation";
import type { TextMessage } from "@personal-os/domain";
import { formatMailConversation, nextAgentCheckLabel } from "@personal-os/domain/texting";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useFocusEffect } from "expo-router";
import {
  type ComponentRef,
  Fragment,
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
  Platform,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { actionToast, dismissToast, type ToastId } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { Collapsible } from "../../components/dashboard-ui";
import { editorActionsOptions } from "../../components/editor-header";
import { Icon } from "../../components/icons";
import { KeyboardAvoidingPage } from "../../components/keyboard-avoiding-page";
import { WorkspaceChatQueue } from "../../components/workspace-chat-queue";
import { inOwnApp } from "../../navigation/app-words";
import { useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import {
  answerFinanceDecisionReply,
  type DecisionContext,
  type FinanceDecisionReply,
  FinanceDecisions,
} from "../decisions/finance-decisions";
import { offerLink } from "../links/pending";
import { MailLoading } from "../mail/loading";
import { AgentByline, AnsweredByLabel } from "./agent-attribution";
import {
  decisionPrefix,
  mailChatDraft,
  managerDraft,
  weeklyProposals,
  weeklyReply,
} from "./conversation-draft";
import { DraftInput } from "./draft-input";
import { MessageBody } from "./message-body";
import { messageTime, showsTime } from "./message-time";
import { ManagerPaneVisibility } from "./pane-visibility";
import { AgentWaitStatus } from "./wait-status";
import { useWeekPlan, WeekReply, weekReplyId } from "./week-reply";

/** The iPhone conversation. The browser and the Mac keep their pane's own size and shapes. */
const phone = Platform.OS !== "web";

export function ManagerConversation({
  embedded = false,
  hidden = false,
  workspace,
}: {
  embedded?: boolean;
  /** A docked pane the person hid stays mounted for its draft, but polls and reports nothing. */
  hidden?: boolean;
  workspace?: "mail";
} = {}) {
  const setOpen = useContext(ManagerPaneVisibility)?.setOpen;
  useEffect(() => {
    if (embedded && !hidden && setOpen) {
      setOpen(true);
      return () => setOpen(false);
    }
  }, [embedded, hidden, setOpen]);
  return embedded ? (
    <Conversation embedded focused={!hidden} workspace={workspace} />
  ) : (
    <FocusedConversation workspace={workspace} />
  );
}
function FocusedConversation({ workspace }: { workspace: "mail" | undefined }) {
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return <Conversation focused={focused} workspace={workspace} />;
}
function Conversation({
  embedded = false,
  focused,
  workspace,
}: {
  embedded?: boolean;
  focused: boolean;
  workspace: "mail" | undefined;
}) {
  const { session, state } = useAuth();
  const theme = useTheme();
  const owner = state.user?.id;
  const epoch = session.epoch();
  const timeZone = state.user?.planningTimezone ?? "UTC";
  const [active, setActive] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => setActive(next === "active"));
    return () => listener.remove();
  }, []);
  const client = useQueryClient();
  const history = useInfiniteQuery({
    queryKey: ["manager-conversation", owner, timeZone, ...(workspace ? [workspace] : [])],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, queryKey, signal }) => {
      try {
        return await session.api().getManagerConversation(timeZone, pageParam, workspace);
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
      actionToast("Couldn’t load the conversation.").error({ id: historyToastId });
    } else if (!history.isError && historyNotice.current) {
      historyNotice.current = false;
      dismissToast(historyToastId);
    }
  }, [focused, active, history.isError, historyToastId]);
  async function retryHistory() {
    if (retryingHistory.current) return;
    retryingHistory.current = true;
    actionToast("Loading conversation…").loading({ id: historyToastId });
    try {
      const result =
        history.isFetchNextPageError && history.hasNextPage
          ? await history.fetchNextPage()
          : await history.refetch();
      if (result.isError) throw result.error;
      historyNotice.current = false;
      actionToast("Conversation refreshed").success({ id: historyToastId });
    } catch {
      historyNotice.current = true;
      actionToast("Couldn’t load the conversation.").error({ id: historyToastId });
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
  const buffer = useMemo(
    () => (workspace ? mailChatDraft.forOwner(owner) : managerDraft.forOwner(owner, epoch)),
    [owner, workspace, epoch],
  );
  const draft = useSyncExternalStore(buffer.subscribe, buffer.read, buffer.read);
  const sending = buffer.busy();
  const ready = latest?.ready && !history.isError;
  const [weeklyOpen, setShowWeekly] = useState(() => draft.weekly.length > 0);
  const weekly = useQuery({
    queryKey: ["today", owner, "weekly", "latest"],
    enabled: Boolean(!workspace && ready && focused && active && weeklyOpen),
    queryFn: () => session.api().getWeeklyReview(),
  });
  const proposals = weeklyOpen && !weekly.isError ? weeklyProposals(weekly.data) : [];
  const [decision, setDecision] = useState<DecisionContext | null>(null);
  const [taggedThread, setTaggedThread] = useState<string>(
    () => buffer.read().decision?.key.match(/^mail-decision:([^@]+)@/)?.[1] ?? "",
  );
  useEffect(() => {
    if (workspace !== "mail" || !owner || Platform.OS !== "web" || typeof window === "undefined")
      return;
    const host = window as Window & {
      [mailDecisionChatGlobal]?: { threadId: string; version: number; title: string };
    };
    const consume = () => {
      const tag = host[mailDecisionChatGlobal];
      if (!tag) return;
      delete host[mailDecisionChatGlobal];
      setTaggedThread(tag.threadId);
      buffer.link({
        key: `mail-decision:${tag.threadId}@${tag.version}`,
        id: `managed-mail:${owner}:${tag.threadId}:${tag.version}`,
        label: tag.title,
      });
    };
    consume();
    window.addEventListener(mailDecisionChatEvent, consume);
    return () => window.removeEventListener(mailDecisionChatEvent, consume);
  }, [buffer, owner, workspace]);
  useEffect(() => {
    const tag = draft.decision?.key.match(/^mail-decision:([^@]+)@/);
    if (workspace && tag?.[1]) setTaggedThread(tag[1]);
  }, [workspace, draft.decision?.key]);
  // Beside a page the decision waits as one line until it is opened; full screen it leads.
  // On iPhone it always waits: the page opens on the conversation.
  const [opened, setOpened] = useState(!embedded && !phone);
  const linked =
    !!decision &&
    !draft.detached &&
    (draft.decision
      ? draft.decision.key === decision.key
      : opened && !workspace && !draft.text.trim());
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
    buffer.change(value, draft.decision ?? (linked ? anchor() : null), proposals);
  }
  const pendingNotice = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      if (session.epoch() !== epoch) pendingNotice.current?.();
    },
    [epoch, session],
  );
  async function send() {
    if (!ready || session.epoch() !== epoch || draft !== buffer.read()) return;
    if (draft.decision && !draft.attempt && !linked) {
      actionToast(
        "The decision changed. Unlink your draft or link it to the current decision.",
      ).info();
      return;
    }
    const payload = draft.conversation
      ? formatMailConversation(draft.conversation, draft.text)
      : decisionPrefix(draft.decision) + draft.text.trim();
    if (payload.length > 1600) {
      actionToast("Shorten your reply or unlink the decision.").info();
      return;
    }
    const message = buffer.begin(randomUUID);
    if (!message) return;
    let sent = false;
    let posting = false;
    let toastId: ToastId | undefined;
    const current = () => session.epoch() === epoch && buffer.read().attempt === message;
    const dismiss = () => {
      if (toastId !== undefined) dismissToast(toastId);
      toastId = undefined;
    };
    pendingNotice.current = dismiss;
    try {
      // A decision can disappear during refresh. Keep the original authenticated
      // client and attempt even when the visible card advances.
      const api = session.api();
      if (!workspace && !message.applied && !draft.conversation) {
        const reply = draft.decision ? null : weeklyReply(message.text, draft.weekly, proposals);
        if (reply === "ambiguous" || reply === "stale") {
          actionToast(
            reply === "ambiguous"
              ? "Choose tasks or reminders in Sunday follow-ups."
              : "Clear your reply and choose a current Sunday follow-up.",
          ).info();
          return;
        }
        if (reply) {
          toastId = actionToast("Creating follow-up…").loading();
          const followUp = weeklyReply(
            message.text,
            draft.weekly,
            weeklyProposals(await api.getWeeklyReview()),
          );
          if (!current()) return;
          if (!followUp || typeof followUp === "string") {
            actionToast("The check-in changed. Clear your reply and choose again.").info({
              id: toastId,
            });
            await weekly.refetch();
            return;
          }
          await api.acceptWeeklyFollowUp(followUp.periodStart, followUp.kind);
          if (!current()) return;
          message.applied = true;
          void client.invalidateQueries({ queryKey: ["tasks"] });
        } else if (!draft.decision?.id.startsWith("managed-mail:")) {
          const result = await answerFinanceDecisionReply(
            message.text,
            draft.decision,
            currentDecision.current,
          );
          if (!current()) return;
          if (result === "stale") {
            actionToast("The decision changed. Check the latest proposal.").info();
            return;
          }
          // The decision card owns the error toast. A rejected answer is never a chat message.
          if (result === "unconfirmed" || result === "denied") return;
          message.applied = result === "applied";
        }
      }
      if (!current()) return;
      toastId = actionToast("Sending message…").loading(
        toastId === undefined ? undefined : { id: toastId },
      );
      posting = true;
      await api.postManagerMessage({
        id: message.id,
        text: payload,
        ...(workspace ? { workspace } : {}),
        ...(message.applied ? { recordOnly: true } : {}),
      });
      if (!current()) return;
      sent = true;
      if (draft.conversation) void client.invalidateQueries({ queryKey: ["mail", owner] });
      follow.current = true;
      actionToast(
        message.applied && weeklyReply(message.text, draft.weekly, draft.weekly)
          ? "Follow-up task ready"
          : "Message sent",
      ).success({ id: toastId });
      await history.refetch();
    } catch {
      if (!current()) return;
      actionToast("Couldn’t confirm your message. Try sending it again.").error(
        toastId === undefined ? undefined : { id: toastId },
      );
    } finally {
      if (pendingNotice.current === dismiss) pendingNotice.current = null;
      if (!current()) dismiss();
      buffer.finish(message, sent, posting || message.applied);
    }
  }
  const shortWindow = useWindowDimensions().height < 500;
  const plan = useWeekPlan(phone && !workspace && !!ready && focused && active);
  // Mail's channel sends no times, so there this is empty.
  const timed = workspace ? [] : (messages as unknown as TextMessage[]);
  const weekMessage = weekReplyId(timed, plan);
  const page = phone && !embedded;
  const name = page
    ? workspace === "mail"
      ? inOwnApp("mail", "Ask your agent", "Mail")
      : "Coordinator"
    : undefined;
  return (
    <KeyboardAvoidingPage
      gap={page ? 8 : 0}
      style={{
        flex: 1,
        minWidth: 0,
        backgroundColor: theme.canvas,
        padding: page ? 18 : workspace === "mail" && !embedded ? 0 : 12,
        ...(page ? { paddingTop: 0, paddingBottom: 34 } : {}),
        ...(Platform.OS === "web" ? { containerType: "inline-size" } : {}),
      }}
    >
      {page && !workspace && (
        <Stack.Screen
          options={{
            title: name,
            ...editorActionsOptions(
              "More",
              [
                {
                  id: "sunday",
                  label: weeklyOpen ? "Hide Sunday follow-ups" : "Sunday follow-ups",
                  icon: "calendar",
                  disabled: !ready,
                  onPress: () => {
                    follow.current = true;
                    setShowWeekly(!weeklyOpen);
                  },
                },
                {
                  id: "agent",
                  label: "Agent settings",
                  icon: "settings",
                  onPress: () => router.push("/settings/agents"),
                },
              ],
              theme,
            ),
          }}
        />
      )}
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
        {history.isPending &&
          (workspace === "mail" ? (
            <MailLoading kind="chat" label="Loading conversation" />
          ) : (
            <ActivityIndicator accessibilityLabel="Loading conversation" />
          ))}
        {ready && !messages.length && (
          <Text style={{ color: theme.secondary, textAlign: "center" }}>
            {workspace ? "Ask your agent about your mail." : "Say hello to your agent."}
          </Text>
        )}
        {messages.map((message, index) => {
          const mine = message.direction === "inbound";
          const { body, reference, destination, attachment } = chatMessageParts(message.text, mine);
          // Workspace channels name the agent that spoke and the run that answered.
          const speaker =
            !mine && "author" in message && message.author
              ? { author: message.author, answeredBy: message.answeredBy ?? null }
              : null;
          const bubble = (
            <View
              key={message.id}
              style={{
                alignSelf: mine ? "flex-end" : "flex-start",
                maxWidth: phone ? "84%" : "90%",
                minWidth: 0,
                gap: 4,
              }}
            >
              {speaker && <AgentByline {...speaker} />}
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
              <ChatBubble
                mine={mine}
                ink={theme.ink}
                canvas={theme.canvas}
                subtle={`${theme.ink}0C`}
                render={(style, color) => (
                  <View
                    style={{
                      ...style,
                      maxWidth: "100%",
                      ...(phone && {
                        borderRadius: 20,
                        borderCurve: "continuous",
                        paddingVertical: 10,
                        paddingHorizontal: 14,
                        backgroundColor: mine ? theme.ink : theme.surface,
                      }),
                    }}
                  >
                    {attachment?.tag && (
                      <Pressable
                        accessibilityRole="link"
                        accessibilityLabel={`Open ${attachment.tag.subject}`}
                        onPress={() =>
                          attachment.tag &&
                          offerLink({ kind: "conversation", id: attachment.tag.id })
                        }
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 8,
                          minHeight: 44,
                        }}
                      >
                        <Icon name="mail" size={16} color={theme.canvas} />
                        <Text
                          numberOfLines={2}
                          style={{ color: theme.canvas, flexShrink: 1, fontWeight: "600" }}
                        >
                          {attachment.tag.subject}
                        </Text>
                      </Pressable>
                    )}
                    {!!body && (
                      <MessageBody
                        text={body}
                        mine={mine}
                        color={color}
                        {...(phone && { fontSize: 15 })}
                      />
                    )}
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
                  </View>
                )}
              />
              {speaker && <AnsweredByLabel answeredBy={speaker.answeredBy} />}
            </View>
          );
          if (!phone) return bubble;
          const sent = timed[index];
          const time =
            sent && showsTime(timed, index) ? messageTime(sent.occurredAt, timeZone) : null;
          const drawing = plan && message.id === weekMessage;
          if (!time && !drawing) return bubble;
          return (
            <Fragment key={message.id}>
              {bubble}
              {time && (
                <Text
                  style={{
                    color: theme.secondary,
                    fontSize: 12,
                    alignSelf: mine ? "flex-end" : "flex-start",
                  }}
                >
                  {time}
                </Text>
              )}
              {drawing && (
                <WeekReply
                  plan={plan}
                  onReply={
                    sending || draft.text.trim()
                      ? undefined
                      : (text) => buffer.change(text, null, [])
                  }
                />
              )}
            </Fragment>
          );
        })}
        {ready && !workspace && (!page || weeklyOpen) && (
          <View
            style={{
              gap: 4,
              borderRadius: 12,
              backgroundColor: theme.surface,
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
              <Icon name="calendar" size={16} color={theme.secondary} />
              <Text style={{ flex: 1, fontWeight: "500", color: theme.ink }}>
                Sunday follow-ups
              </Text>
              <Chevron direction={weeklyOpen ? "up" : "down"} size="text" />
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
                  style={({ pressed }) => ({
                    minHeight: 44,
                    justifyContent: "center",
                    backgroundColor: pressed ? theme.surface : "transparent",
                  })}
                >
                  <Text
                    style={{
                      color: theme.information,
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
        {ready && workspace && !!latest.queued && (
          <WorkspaceChatQueue
            workspace="Mail"
            needsSetup={latest.upkeepConnected === false}
            onSetup={() => router.push("/mail/managed?view=automation")}
          />
        )}
        {ready && !workspace && (latest.thinking || !!latest.queued) && (
          <AgentWaitStatus
            thinking={latest.thinking}
            nextCheck={latest.thinking ? null : nextAgentCheckLabel(latest.nextCheckAt, timeZone)}
          />
        )}
      </ScrollView>
      <View
        style={{
          // A landscape phone with its keyboard open has no room to share with the transcript.
          // On a small phone it still leaves room for a whole decision card and its title.
          maxHeight: linked && !shortWindow ? "75%" : undefined,
          flexShrink: 1,
          minHeight: 0,
          // Anything that still cannot fit is cut from the top, never the message box.
          justifyContent: "flex-end",
          overflow: "hidden",
          borderRadius: 16,
          backgroundColor: linked ? theme.surface : undefined,
        }}
      >
        {ready && !draft.conversation && (decision || draft.decision) && (
          <Pressable
            accessibilityRole="button"
            aria-expanded={linked}
            accessibilityState={{ expanded: linked, disabled: sending || !!draft.attempt }}
            accessibilityHint={
              linked ? "Collapse and send general replies" : "Expand to reply to this decision"
            }
            disabled={sending || !!draft.attempt}
            onPress={() => {
              setOpened(!linked);
              buffer.link(linked ? null : anchor());
            }}
            style={{
              minHeight: 44,
              paddingHorizontal: 12,
              gap: 8,
              flexDirection: "row",
              alignItems: "center",
            }}
          >
            <Icon name="hand" size={16} color={theme.secondary} />
            <Text numberOfLines={1} style={{ flex: 1, color: theme.ink, fontSize: 13 }}>
              {linked && draft.decision
                ? draft.decision.label
                : decision
                  ? decision.count === 1
                    ? "1 item needs your decision"
                    : decision.count + " items need your decision"
                  : "Clear previous decision"}
            </Text>
            <Chevron direction={linked ? "up" : "down"} size="text" />
          </Pressable>
        )}
        {ready && (
          <Collapsible
            expanded={!draft.conversation && (linked || !decision)}
            keyboardShouldPersistTaps="handled"
            {...(Platform.OS === "web" ? { dataSet: { fadingScroll: "" } } : {})}
          >
            <FinanceDecisions
              workspace={workspace}
              preferredMailThread={taggedThread}
              replyRef={currentDecision}
              onDecision={setDecision}
            />
          </Collapsible>
        )}
        <View
          style={{
            backgroundColor: theme.surface,
            borderRadius: page ? 24 : 18,
            overflow: "hidden",
          }}
        >
          {(draft.conversation || (linked && draft.decision)) && (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 6, gap: 6 }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  draft.conversation ? "Remove attached conversation" : "Remove attached decision"
                }
                disabled={sending || !!draft.attempt}
                onPress={() => (draft.conversation ? buffer.attach(null) : buffer.link(null))}
                style={{
                  maxWidth: 260,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  borderRadius: 14,
                  paddingHorizontal: 10,
                  minHeight: 30,
                  backgroundColor:
                    (draft.conversation
                      ? workspaceColor(theme, "mail")
                      : (decision?.color ?? theme.information)) + "20",
                }}
              >
                <Icon
                  name={draft.conversation ? "mail" : "hand"}
                  size={14}
                  color={
                    draft.conversation
                      ? workspaceColor(theme, "mail")
                      : (decision?.color ?? theme.information)
                  }
                />
                <Text
                  numberOfLines={1}
                  style={{ flexShrink: 1, fontSize: 13, fontWeight: "600", color: theme.ink }}
                >
                  {draft.conversation?.subject ?? draft.decision?.label}
                </Text>
                <Icon name="cancel" size={12} color={theme.secondary} />
              </Pressable>
            </ScrollView>
          )}
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-end",
              gap: 8,
              borderRadius: page ? 24 : 14,
              backgroundColor: theme.surface,
              minHeight: page ? 48 : 44,
              ...(page && { alignItems: "center", paddingLeft: 8, paddingRight: 2 }),
            }}
          >
            <DraftInput
              value={draft.text}
              enabled={!!ready && !sending}
              submit={() => void send()}
              change={change}
              name={name && workspace === "mail" ? inOwnApp("mail", "your agent", name) : name}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              disabled={!ready || sending || (!draft.text.trim() && !draft.conversation)}
              onPress={() => void send()}
              style={{
                width: 44,
                height: 44,
                alignItems: "center",
                justifyContent: "center",
                opacity: ready && !sending && (draft.text.trim() || draft.conversation) ? 1 : 0.45,
              }}
            >
              <Icon name="send" color={theme.ink} size={page ? 42 : 26} filled />
            </Pressable>
          </View>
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
              borderRadius: 12,
              backgroundColor: theme.surface,
            }}
          >
            <Text style={{ color: theme.ink, fontWeight: "600" }}>Connect your agent</Text>
            <Text style={{ color: theme.secondary }}>
              Connect a Claude routine and enable automatic replies to start chatting.
            </Text>
          </View>
        </View>
      )}
    </KeyboardAvoidingPage>
  );
}
