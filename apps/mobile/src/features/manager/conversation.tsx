import { ApiClientError } from "@personal-os/api-client";
import {
  chatMessageParts,
  mailDecisionChatEvent,
  mailDecisionChatGlobal,
} from "@personal-os/client-features/navigation";
import { formatMailConversation, nextAgentCheckLabel } from "@personal-os/domain/texting";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { type Href, router, Stack, useFocusEffect } from "expo-router";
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
import { ChatComposer } from "../../components/chat/composer";
import { chatIsQuiet, chatLayout } from "../../components/chat/layout";
import { MessageBody } from "../../components/chat/message-body";
import {
  ChatConnect,
  ChatMessage,
  type ChatRecord,
  ChatRecords,
  ChatStarters,
  ChatTime,
  ChatWaiting,
  ChatWelcome,
} from "../../components/chat/parts";
import { chatTint, chatVoices } from "../../components/chat/voice";
import { Chevron } from "../../components/chevron";
import { Collapsible } from "../../components/dashboard-ui";
import { editorActionsOptions } from "../../components/editor-header";
import { Icon } from "../../components/icons";
import { KeyboardAvoidingPage } from "../../components/keyboard-avoiding-page";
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
import {
  channelRecords,
  channelSetup,
  type ManagedChannel,
  readChannel,
  sendToChannel,
} from "./channel";
import { channelDrafts, decisionPrefix, weeklyProposals, weeklyReply } from "./conversation-draft";
import { ManagerPaneVisibility } from "./pane-visibility";
import { useWeekPlan, WeekReply, weekReplyId } from "./week-reply";

type ChatWorkspace = Exclude<ManagedChannel, "coordinator">;

const phone = Platform.OS !== "web";

export function ManagerConversation({
  embedded = false,
  hidden = false,
  workspace,
}: {
  embedded?: boolean;
  /** A docked pane the person hid stays mounted for its draft, but polls and reports nothing. */
  hidden?: boolean;
  /** Whose chat this is. Without one it is the coordinator's, which speaks as nohmi. */
  workspace?: ChatWorkspace | undefined;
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
function FocusedConversation({ workspace }: { workspace: ChatWorkspace | undefined }) {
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
  workspace: ChatWorkspace | undefined;
}) {
  const channel: ManagedChannel = workspace ?? "coordinator";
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
        return await readChannel(session.api(), channel, timeZone, pageParam);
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
    () => channelDrafts[channel].forOwner(owner, channel === "coordinator" ? epoch : undefined),
    [owner, channel, epoch],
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
    if (workspace === "mail" && tag?.[1]) setTaggedThread(tag[1]);
  }, [workspace, draft.decision?.key]);
  // Beside a page the decision waits as one line until it is opened; full screen it leads.
  // On a phone it always waits: there the page opens on the conversation.
  const wide = useWindowDimensions().width >= 700;
  const [opened, setOpened] = useState(!embedded && !phone && wide);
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
      await sendToChannel(api, channel, {
        id: message.id,
        text: payload,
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
  const weekMessage = weekReplyId(
    messages.map(({ id, direction, at }) => ({ id, direction, occurredAt: at ?? "" })),
    plan,
  );
  const page = phone && !embedded;
  const name = chatVoices[channel].name;
  const entries = messages.map(({ direction, at, answeredBy }) => ({
    mine: direction === "inbound",
    at,
    run: answeredBy,
  }));
  const layout = chatLayout(entries, timeZone);
  const waiting = !!latest?.thinking || !!latest?.queued;
  const unanswerable = latest?.upkeepConnected === false;
  // Words that are on their way out are not asked for again, and a question from nohmi comes first.
  // Tasks and Calendar ask on their own pages, so their chats are only for talking.
  const unasked = workspace === "tasks" || workspace === "calendar";
  const suggests =
    !!ready &&
    !unanswerable &&
    !draft.text &&
    !waiting &&
    !draft.conversation &&
    !decision &&
    chatIsQuiet(entries);
  // Only what is written while the chat is open arrives. A page of older messages is just there.
  const settled = useRef(false);
  useEffect(() => {
    if (ready) settled.current = true;
  }, [ready]);
  return (
    <KeyboardAvoidingPage
      gap={page ? 8 : 0}
      style={{
        flex: 1,
        minWidth: 0,
        backgroundColor: theme.canvas,
        // Mail's page brings its own margins; the others match them.
        padding: page ? 18 : embedded ? 12 : workspace === "mail" ? 0 : 20,
        ...(page ? { paddingTop: 0, paddingBottom: 34 } : {}),
        // On a wide page the lines stay short enough to read.
        ...(embedded ? {} : { width: "100%", maxWidth: 944, alignSelf: "center" as const }),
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
        contentContainerStyle={{ flexGrow: 1, gap: 4, paddingVertical: 8 }}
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
        {latest && !history.isError && !messages.length && (
          <View style={{ flexGrow: 1, justifyContent: "center" }}>
            <ChatWelcome channel={channel} />
            {!latest.ready && <ChatConnect channel={channel} href={channelSetup(channel)} />}
          </View>
        )}
        {messages.map((message, index) => {
          const mine = message.direction === "inbound";
          const { body, reference, destination, attachment } = chatMessageParts(message.text, mine);
          const { time, first, last } = layout[index] ?? { time: null, first: true, last: true };
          const newest = index === messages.length - 1;
          const tag = attachment?.tag;
          const records: ChatRecord[] = [
            ...(tag
              ? [
                  {
                    key: "conversation",
                    label: tag.subject,
                    icon: "mail" as const,
                    accessibilityLabel: `Open ${tag.subject}`,
                    link: true,
                    onPress: () => offerLink({ kind: "conversation", id: tag.id }),
                  },
                ]
              : []),
            ...channelRecords(message).map(({ href, ...record }) => ({
              ...record,
              onPress: () => router.push(href as Href),
            })),
            ...(destination
              ? [
                  {
                    key: "workspace",
                    label: `Open ${destination.title}`,
                    icon: "link" as const,
                    link: true,
                    onPress: () => router.push(destination.path),
                  },
                ]
              : []),
          ];
          return (
            <Fragment key={message.id}>
              {time && <ChatTime>{time}</ChatTime>}
              <ChatMessage
                channel={channel}
                mine={mine}
                first={first}
                last={last}
                joins={settled.current && newest}
                run={message.answeredBy}
                above={
                  reference && (
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 4,
                        paddingHorizontal: 4,
                        maxWidth: "84%",
                      }}
                    >
                      <Icon name="reply" size={13} color={theme.secondary} />
                      <Text style={{ flexShrink: 1, fontSize: 12, color: theme.secondary }}>
                        {reference}
                      </Text>
                    </View>
                  )
                }
                below={
                  plan &&
                  message.id === weekMessage && (
                    <WeekReply
                      plan={plan}
                      onReply={
                        sending || draft.text.trim()
                          ? undefined
                          : (text) => buffer.change(text, null, [])
                      }
                    />
                  )
                }
              >
                {!!body && (
                  <MessageBody
                    text={body}
                    mine={mine}
                    color={mine ? chatTint(theme, channel).ink : theme.ink}
                    tint={workspace ? workspaceColor(theme, workspace) : theme.ink}
                    brief={!newest}
                  />
                )}
                <ChatRecords records={records} />
              </ChatMessage>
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
        {ready &&
          (unanswerable ? (
            <ChatConnect
              channel={channel}
              href={channelSetup(channel)}
              saved={!!latest.queued}
              onAskNohmi={() => router.push(phone ? "/agent-chat" : "/messages")}
            />
          ) : (
            waiting && (
              <ChatWaiting
                channel={channel}
                working={latest.thinking}
                nextCheck={nextAgentCheckLabel(latest.nextCheckAt, timeZone)}
              />
            )
          ))}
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
        {ready && !unasked && (
          <Collapsible
            expanded={!draft.conversation && (linked || !decision)}
            keyboardShouldPersistTaps="handled"
            {...(Platform.OS === "web" ? { dataSet: { fadingScroll: "" } } : {})}
          >
            <FinanceDecisions
              workspace={workspace === "mail" ? workspace : undefined}
              preferredMailThread={taggedThread}
              replyRef={currentDecision}
              onDecision={setDecision}
            />
          </Collapsible>
        )}
        {suggests && (
          <ChatStarters
            channel={channel}
            onPick={(text) => {
              follow.current = true;
              buffer.change(text, null, []);
            }}
          />
        )}
        <ChatComposer
          channel={channel}
          value={draft.text}
          enabled={!!ready && !sending}
          canSend={!!ready && !sending && (!!draft.text.trim() || !!draft.conversation)}
          pending={sending}
          maxLength={1600}
          onChange={change}
          onSend={() => void send()}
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
        </ChatComposer>
      </View>
    </KeyboardAvoidingPage>
  );
}
