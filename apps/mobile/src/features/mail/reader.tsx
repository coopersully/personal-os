import type {
  MailAddress,
  MailBriefEvent,
  MailDraft,
  MailThreadSummary,
} from "@personal-os/domain";
import { decodeHTMLStrict } from "entities";
import { router } from "expo-router";
import {
  type ComponentRef,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { Action, Actions } from "../../components/forms/form-rows";
import { GlassSurface } from "../../components/glass-surface";
import { Icon } from "../../components/icons";
import { Modal } from "../../components/modal";
import { Arrive } from "../../components/motion";
import {
  PageRefreshIndicator,
  PageRefreshMark,
  usePageRefresh,
} from "../../components/page-refresh";
import { Placeholder } from "../../components/placeholder";
import { type RowAction, RowActionButton } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { relativeTime } from "../../components/when";
import { WorkspaceClearance } from "../../components/workspace-clearance";
import { useWorkspaceAccess } from "../../navigation/access";
import { spacing, touchTarget, useTheme } from "../../theme";
import { useCalendarScope } from "../calendar/data";
import { FoundEventSheet } from "../calendar/event-editor";
import { mailChatDraft } from "../manager/conversation-draft";
import { newNote } from "../notes/open";
import { mailAvailability } from "./account-identity";
import { listedAttachments, MessageAttachments } from "./attachments";
import { MailEventLine, MailSummary, useSummaryFirst } from "./brief";
import { MailComposer } from "./composer";
import { type ComposerGuard, guardConversationComposer, leaveConversation } from "./composer-guard";
import {
  confirmMailRead,
  retryMailRead,
  useMail,
  useMailAccounts,
  useMailBrief,
  useMailMessages,
  useMailStewardship,
  useMailUpkeep,
} from "./data";
import {
  type ComposeStart,
  draftStage,
  draftStart,
  forwardStart,
  mailtoStart,
  replyAllStart,
  replyStart,
} from "./draft-logic";
import { sendUnconfirmed, useMailDrafts, useUnconfirmedSendsRestored } from "./drafts";
import { EARLIER_SHOWN, EarlierMessages, FoldedMessage } from "./folded-message";
import { useHeldSends } from "./held-send";
import { senderName } from "./logic";
import { MailMessageBody } from "./message-body";
import { readableMail } from "./message-content";
import { useExpectNoReply } from "./rules";
import { SenderAvatar } from "./sender-avatar";
import { ThreadStewardship } from "./stewardship";
import { useMailTriage } from "./triage";

const people = (addresses: MailAddress[]) => addresses.map(senderName).join(", ");

/**
 * Reads one conversation. Its messages live in memory only while this sheet is open. A caller
 * that cannot change the conversation passes no `actions`, and the header shows no control.
 * With `compose`, the loaded conversation also offers Reply and Forward; the composer opens
 * inside this sheet, so closing it returns to the conversation. `sheet` is a further sheet the
 * opener wants over the conversation, such as the time to snooze it until.
 */
type ReaderProps = {
  thread: MailThreadSummary;
  sourceMessageId?: string;
  actions?: readonly RowAction[];
  compose?: boolean;
  /**
   * A reply held in the address, as the browser does: `open` opens the reply composer once the
   * conversation and the person's own address are known, and closing it calls `set(false)`.
   */
  replying?: {
    open: boolean;
    set: (open: boolean) => void;
    draft?: MailDraft;
    /**
     * Reports what became of `draft`: `opened` once its composer started, `blocked` when
     * unsettled sends could not be restored, `kept` when the person kept the composer already
     * open. With it, the opener owns the feedback; without it, the reader reports a failure.
     */
    onStarted?: (outcome: DraftStart) => void;
  };
  inline?: boolean;
  sheet?: ReactNode;
  /** The conversation waits on the person, so it opens on what it says rather than all of it. */
  needsYou?: boolean;
  /** Moves on once the person is done with this conversation; without it the reader closes. */
  leave?: () => void;
  close: () => void;
};
const hints: Record<string, string> = {
  "add-event": "Opens the event to check before it is added",
  done: "Archives this and opens the next conversation",
  "no-reply": "Takes it off Waiting on and opens the next conversation",
};
/** The unsent reply waiting under a conversation. Nothing in it has been sent. */
function WaitingDraft({ body }: { body: string }) {
  const t = useTheme();
  return (
    <View
      style={{
        backgroundColor: t.surface,
        borderRadius: 22,
        padding: spacing.lg,
        gap: spacing.sm,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: t.secondary, fontSize: 14, fontWeight: "600" }}
      >
        Draft reply, not sent
      </Text>
      <Text style={{ color: t.ink, fontSize: 16, lineHeight: 23 }}>{body.trim()}</Text>
    </View>
  );
}

/** One of the buttons at the bottom of a conversation; the filled one is the main action. */
function BarButton({
  action,
  filled,
  icon,
}: {
  action: RowAction;
  filled: boolean;
  icon: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityHint={hints[action.id]}
      accessibilityState={{ disabled: !!action.disabled }}
      disabled={action.disabled}
      onPress={action.onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: touchTarget,
        borderRadius: touchTarget / 2,
        paddingHorizontal: spacing.sm,
        flexDirection: "row",
        gap: spacing.sm,
        alignItems: "center",
        justifyContent: "center",
        ...(filled && { backgroundColor: t.primary }),
        opacity: action.disabled ? 0.4 : pressed ? 0.65 : 1,
      })}
    >
      {icon && (
        <View style={{ transform: [{ scaleX: action.id === "forward" ? -1 : 1 }] }}>
          <Icon name="reply" color={t.ink} size={17} />
        </View>
      )}
      <Text
        numberOfLines={1}
        style={{ color: filled ? t.onPrimary : t.ink, fontSize: 15, fontWeight: "600" }}
      >
        {action.label}
      </Text>
    </Pressable>
  );
}
export type DraftStart = "opened" | "blocked" | "kept";
type Viewed = (thread: MailThreadSummary) => void;
export function MailReader(props: ReaderProps & { onViewed?: Viewed }) {
  // Each conversation starts fresh, inside one sheet that stays up while it moves to the next.
  const conversation = props.onViewed ? (
    <ConversationReader key={props.thread.id} {...props} onViewed={props.onViewed} />
  ) : (
    <StandaloneReader key={props.thread.id} {...props} />
  );
  return props.inline ? (
    conversation
  ) : (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={props.close}>
      {conversation}
    </Modal>
  );
}
function StandaloneReader(props: ReaderProps) {
  const triage = useMailTriage();
  return <ConversationReader {...props} onViewed={triage.markViewed} />;
}
const eventKey = (event: MailBriefEvent) => `${event.startsAt}\n${event.title}`;
/** Which message a composer holds, so asking for the same one again keeps what was typed. */
const composeKey = ({ draft, form, title }: ComposeStart) => draft?.id ?? `${title}\n${form.to}`;
function ConversationReader({
  thread,
  sourceMessageId,
  actions,
  compose = false,
  replying,
  inline,
  sheet,
  needsYou,
  leave,
  close,
  onViewed,
}: ReaderProps & { onViewed: Viewed }) {
  const t = useTheme();
  const large = useWindowDimensions().fontScale > 1.4;
  const clearance = useContext(WorkspaceClearance);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const userScrolled = useRef(false);
  const messages = useMailMessages(thread.id);
  const accounts = useMailAccounts();
  // Shared with the findings section below; here only so a pull re-reads it with the messages.
  const found = useMailStewardship(thread.id);
  const { data: readBrief, isError: noBrief, refetch: rereadBrief } = useMailBrief(thread.id);
  // The pull answers for both reads, so a failure of either is one toast.
  const refresh = usePageRefresh(undefined, () => {
    // The summary is extra: without it the email itself is shown, so nothing waits on it.
    void rereadBrief();
    return Promise.all([confirmMailRead(messages.refetch()), confirmMailRead(found.reread())]);
  });
  const agentSeenAt = found.data?.agentSeenAt;
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [showEarlier, setShowEarlier] = useState(false);
  const [composing, setComposing] = useState<ComposeStart | null>(null);
  const loaded = messages.data;
  // A brief describes one message. Once a newer one is here, it is not about what is shown.
  const newestId = loaded?.at(-1)?.id;
  const brief = newestId && readBrief?.messageId !== newestId ? undefined : readBrief;
  const outdated = !!readBrief && !brief;
  const rereadMessages = messages.refetch;
  const loadedIds = loaded?.map(({ id }) => id).join("\n") ?? "";
  const briefId = readBrief?.messageId;
  useEffect(() => {
    if (!outdated) return;
    // Read again whichever of the two is behind.
    if (!briefId || loadedIds.split("\n").includes(briefId)) void rereadBrief();
    else void rereadMessages();
  }, [outdated, briefId, loadedIds, rereadBrief, rereadMessages]);
  const { view: decided, showEmail } = useSummaryFirst({
    brief,
    failed: noBrief,
    needsYou,
    // A link to one message, or a reply to write, needs the email itself.
    skip: !!sourceMessageId || !!replying?.open,
  });
  const { timeZone } = useCalendarScope();
  const view = decided === "summary" && !brief ? "email" : decided;
  const [added, setAdded] = useState<string | null>(null);
  // The event being reviewed stays the same even if the conversation changes under the sheet.
  const [adding, setAdding] = useState<MailBriefEvent | null>(null);
  const event = timeZone && brief?.event ? brief.event : null;
  const saved = !!event && (added === eventKey(event) || !!event.onCalendar);
  const readable = useMemo(
    () => new Map(loaded?.map((m) => [m.id, readableMail(m.bodyText, m.bodyHtml)] as const)),
    [loaded],
  );
  // A failed/empty read leaves the flag alone. Marking unread manually in this sheet
  // remains effective until the person opens the conversation again.
  const viewed = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded?.length || viewed.current === thread.id || !accounts.data) return;
    const account = accounts.data.find((row) => row.accountId === thread.accountId);
    if (!account || !mailAvailability(account).markRead) return;
    viewed.current = thread.id;
    if (thread.unread) onViewed(thread);
  }, [accounts.data, loaded, thread, onViewed]);
  const own = accounts.data?.find((account) => account.accountId === thread.accountId)?.email;
  // A composer in this conversation is lost with it, so leaving the conversation asks it first.
  const composerGuard = useRef<ComposerGuard | null>(null);
  const writingHere = !!composing;
  useEffect(() => {
    if (!writingHere) return;
    return guardConversationComposer((proceed) =>
      composerGuard.current ? composerGuard.current(proceed) : proceed(),
    );
  }, [writingHere]);
  // The address's reply opens once per request; closing it clears the address. When the address
  // stops asking (browser Back), a reply it opened closes through the composer's own guard, so
  // unsaved text is confirmed first. A forward or reply-all opened here is left alone.
  const replyOpened = useRef(false);
  const handledRequest = useRef<unknown>(undefined);
  const addressReply = useRef(false);
  const endReply = useRef(() => {});
  endReply.current = () => replying?.set(false);
  const writing = useRef(composing);
  writing.current = composing;
  const replyRequested = !!replying?.open;
  // A saved draft to review opens as itself rather than as a new reply.
  const replyDraft = replying?.draft;
  // Like the Drafts list, a saved draft opens only once the device's record of unsettled sends is
  // back, so one with an unconfirmed send still shows its delivery warning after a restart.
  const marks = useUnconfirmedSendsRestored();
  const onStarted = replying?.onStarted;
  const reportsStart = !!onStarted;
  const marksFailed = !!replyRequested && !!replyDraft && marks.state === "failed" && !reportsStart;
  const retryMarks = useRef(marks.retry);
  retryMarks.current = marks.retry;
  useEffect(() => {
    if (!marksFailed) return;
    const retry = () =>
      void retryMailRead(async () => ({ isError: !(await retryMarks.current()) }));
    actionToast("Couldn’t load mail.").problem({
      id: "mail-read-retry",
      action: { label: "Retry", onClick: retry },
    });
  }, [marksFailed]);
  useEffect(() => {
    if (!replyRequested) {
      replyOpened.current = false;
      if (addressReply.current) {
        addressReply.current = false;
        const close = () => setComposing(null);
        if (composerGuard.current) composerGuard.current(close);
        else close();
      }
      return;
    }
    // Each request the opener makes (such as a draft Retry) is handled once, on its own.
    const request = onStarted ?? replyDraft;
    if (request !== handledRequest.current) {
      handledRequest.current = request;
      replyOpened.current = false;
    }
    if (replyOpened.current || !compose) return;
    if (!replyDraft) {
      // A new reply needs the conversation and the person's own address.
      if (!loaded?.length || !own) return;
      replyOpened.current = true;
      const reply = replyStart(thread, loaded, own);
      const open = () => {
        addressReply.current = true;
        setComposing(reply);
      };
      // A reply already open here stays with its text. Another kind of message is asked first,
      // and keeping it withdraws the request, so Reply can ask again.
      if (
        composerGuard.current &&
        writing.current &&
        composeKey(writing.current) !== composeKey(reply)
      )
        composerGuard.current(open, () => endReply.current());
      else open();
      return;
    }
    // A saved draft is complete in itself, but opens only once unsettled sends are restored.
    if (marks.state === "pending") return;
    if (marks.state === "failed") {
      // The opener reports this request's outcome, so the restore is tried again for it.
      const report = onStarted;
      if (!report) return;
      replyOpened.current = true;
      void retryMarks.current().then((ok) => {
        if (ok) replyOpened.current = false;
        else report("blocked");
      });
      return;
    }
    replyOpened.current = true;
    const report = onStarted;
    const open = () => {
      addressReply.current = true;
      setComposing(draftStart(replyDraft));
      report?.("opened");
    };
    // A composer already open here (a reply started by hand) is asked first, as leaving is.
    if (composerGuard.current) composerGuard.current(open, () => report?.("kept"));
    else open();
  }, [replyRequested, replyDraft, onStarted, compose, loaded, own, thread, marks.state]);
  const closeComposer = () => {
    addressReply.current = false;
    setComposing(null);
    if (replying?.open) replying.set(false);
  };
  /** Opens a message beside this conversation; one already being written is asked first. */
  const write = (start: ComposeStart) => {
    const open = () => {
      addressReply.current = false;
      setComposing(start);
      if (replying?.open) replying.set(false);
    };
    if (composerGuard.current && composing && composeKey(composing) !== composeKey(start))
      composerGuard.current(open);
    else open();
  };
  // A reply needs the person's own address to tell their messages from the other party's, so
  // it waits for that; a forward needs only the loaded conversation.
  const groupReply =
    compose && own && loaded
      ? replyAllStart(
          thread,
          loaded,
          accounts.data?.flatMap((account) => (account.email ? [account.email] : [])) ?? [own],
        )
      : null;
  const groupAction: RowAction[] = groupReply
    ? [
        {
          id: "reply-all",
          label: "Reply all",
          icon: "people",
          onPress: () => write(groupReply),
        },
      ]
    : [];
  // The newest message is what the person came to read, so the ones before it fold to a line.
  const last = loaded?.at(-1);
  const newest = last?.id;
  const folded = (id: string) => id !== newest && id !== sourceMessageId && !unfolded.has(id);
  const earlier = loaded?.findIndex((message) => !folded(message.id)) ?? 0;
  const foldedAway = !showEarlier && earlier > EARLIER_SHOWN ? earlier : 0;
  const { owner } = useMail();
  const expectNoReply = useExpectNoReply();
  const held = useHeldSends();
  const { data: drafts } = useMailDrafts();
  // An unsent reply to this conversation, the agent's or the person's own, waits under the email.
  const waiting =
    compose && marks.state === "ready"
      ? drafts?.find(
          (draft) =>
            draft.threadId === thread.id &&
            draftStage(draft) === "editable" &&
            !!draft.body.trim() &&
            !held.has(draft.id) &&
            !sendUnconfirmed(owner, draft.id),
        )
      : undefined;
  const agent = useMailUpkeep().data?.schedules.some((s) => s.state === "active");
  const discussion: RowAction = {
    id: "discuss",
    label: "Ask agent",
    icon: "comment",
    onPress: () =>
      leaveConversation(() => {
        if (
          !mailChatDraft
            .forOwner(owner)
            .attach({ id: thread.id, subject: decodeHTMLStrict(thread.subject) || "No subject" })
        ) {
          actionToast("Finish sending your Mail chat message first.").info();
          return;
        }
        // In the browser the reader is part of the page this leaves, so only a sheet closes.
        if (!inline) close();
        router.navigate("/mail/chat");
      }),
  };
  const discuss = agent ? [discussion] : [];
  const access = useWorkspaceAccess();
  const note: RowAction = {
    id: "note",
    label: "Add note",
    icon: "note",
    onPress: () =>
      leaveConversation(() => {
        if (!inline) close();
        newNote({ about: { kind: "mail", id: thread.id } });
      }),
  };
  const offered: readonly RowAction[] = [
    ...(compose && loaded?.length && own
      ? [
          {
            id: "reply",
            label: "Reply",
            icon: "reply" as const,
            onPress: () =>
              replying ? replying.set(true) : setComposing(replyStart(thread, loaded, own)),
          },
        ]
      : []),
    ...(compose && loaded?.length
      ? [
          {
            id: "forward",
            label: "Forward",
            icon: "send" as const,
            onPress: () => write(forwardStart(thread, loaded)),
          },
        ]
      : []),
    ...discuss,
    ...groupAction,
    ...(actions ?? []),
  ];
  const native = Platform.OS === "ios";
  const wroteLast =
    compose &&
    !!loaded?.length &&
    accounts.data?.some(
      ({ email }) => email?.toLowerCase() === loaded.at(-1)?.from.address.toLowerCase(),
    );
  const noReply: RowAction | undefined = wroteLast
    ? {
        id: "no-reply",
        label: "Not expecting a reply",
        icon: "check",
        onPress: () => {
          void expectNoReply(thread.id, thread.receivedAt);
          (leave ?? close)();
        },
      }
    : undefined;
  // One tap says "I've seen this": it leaves the inbox and the next conversation opens.
  const archive = actions?.find((action) => action.id === "archive");
  const done: RowAction | undefined = archive
    ? { ...archive, id: "done", label: "Got it", icon: "check" }
    : noReply;
  const other = archive && noReply ? [noReply] : [];
  const add: RowAction | undefined =
    event && !saved
      ? {
          id: "add-event",
          label: "Add to calendar",
          icon: "calendar",
          onPress: () => setAdding(event),
        }
      : undefined;
  const toolbar = (actions ?? []).filter((action) => action.id === "unread");
  const reply = offered.find((action) => action.id === "reply");
  const forward = offered.find((action) => action.id === "forward");
  // One button is filled and last: the step most likely to finish this email.
  const lead = brief?.next === "add_to_calendar" ? add : undefined;
  const replyLeads = !lead && brief?.next === "reply" && done !== noReply && !!done && !!reply;
  const draftActions: RowAction[] = waiting
    ? [
        {
          id: "edit-draft",
          label: "Edit",
          icon: "edit",
          onPress: () => setComposing(draftStart(waiting)),
        },
        {
          id: "review-draft",
          label: "Review and send",
          icon: "send",
          onPress: () => setComposing({ ...draftStart(waiting), review: true }),
        },
      ]
    : [];
  const primary = draftActions[1] ?? lead ?? (replyLeads ? reply : done);
  const buttons = (
    waiting
      ? draftActions
      : replyLeads
        ? [done, reply]
        : // Forward stands alone only when there is no Reply, or nothing else beside it.
          [reply, reply && done ? undefined : forward, done, lead]
  ).filter((action) => !!action);
  // Reply holds a menu while there is room for it; otherwise its choices join the ones on top.
  const replyMenu =
    !waiting && reply && !replyLeads && !lead
      ? [...groupAction, ...(forward && done ? [forward] : []), ...discuss]
      : [];
  const extra = [
    ...(waiting && done ? [done] : []),
    ...other,
    ...discuss,
    ...(replyMenu.length ? [] : groupAction),
    ...(forward && !replyMenu.length && !buttons.includes(forward) ? [forward] : []),
    ...(own && access.full ? [note] : []),
    ...(actions ?? []).filter((action) => action !== archive && !toolbar.includes(action)),
  ];
  const bar = !composing && (native ? buttons.length > 0 : !!primary);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }}>
      <View style={{ flex: 1 }}>
        {native ? (
          <View
            pointerEvents="box-none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 4,
              zIndex: 2,
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: spacing.md,
              minHeight: 52,
            }}
          >
            {(toolbar.length > 0 || extra.length > 0) && (
              <GlassSurface style={{ flexDirection: "row", borderRadius: touchTarget / 2 }}>
                {toolbar.map((action) => (
                  <RowActionButton key={action.id} placement="header" action={action} />
                ))}
                {extra.length > 0 && (
                  <RowActions placement="header" label="Conversation actions" actions={extra} />
                )}
              </GlassSurface>
            )}
            <View style={{ flex: 1 }} />
            <GlassSurface isInteractive style={{ borderRadius: touchTarget / 2 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={close}
                style={{
                  width: touchTarget,
                  height: touchTarget,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon name="cancel" size={20} color={t.ink} />
              </Pressable>
            </GlassSurface>
          </View>
        ) : (
          <SheetHeader
            title="Conversation"
            onClose={close}
            leading={
              offered.length ? (
                <RowActions
                  key={thread.id}
                  placement="header"
                  label="Conversation actions"
                  actions={[...offered, ...(waiting && done ? [done] : []), ...other]}
                />
              ) : undefined
            }
          />
        )}
        <ScrollView
          ref={scroll}
          onScrollBeginDrag={() => {
            userScrolled.current = true;
          }}
          alwaysBounceVertical
          refreshControl={<PageRefreshIndicator refresh={refresh} offset={native ? 68 : 0} />}
          contentContainerStyle={{
            padding: spacing.page,
            gap: spacing.xl,
            ...(native && { paddingTop: 68, paddingBottom: bar ? 84 : 24 }),
          }}
        >
          <PageRefreshMark refreshing={refresh.refreshing} top={68} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={1.6}
              style={{ flex: 1, color: t.ink, fontWeight: "700", fontSize: 26 }}
            >
              {decodeHTMLStrict(thread.subject) || "No subject"}
            </Text>
            {agentSeenAt && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Seen by agent"
                onPress={() => actionToast(`Seen by agent · ${relativeTime(agentSeenAt)}`).info()}
                style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
              >
                <Icon name="agent" size={17} color={t.secondary} />
              </Pressable>
            )}
          </View>
          <ThreadStewardship threadId={thread.id} />
          {messages.isPending && <Placeholder label="Loading conversation" />}
          {messages.isError && !messages.data && (
            <View style={{ gap: spacing.sm }}>
              <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>
                This conversation isn’t available
              </Text>
              <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
                Message text is never stored on this device, so reading it needs a connection.
              </Text>
              <SettingsAccentProvider workspace="mail">
                {/* The row sizes the line to its label, so the label starts on the copy's edge. */}
                <View style={{ flexDirection: "row" }}>
                  <Actions inset={false}>
                    <Action
                      label="Try again"
                      onPress={() => void retryMailRead(() => messages.refetch())}
                    />
                  </Actions>
                </View>
              </SettingsAccentProvider>
            </View>
          )}
          {messages.data?.length === 0 && (
            <Text style={{ color: t.secondary, fontSize: 15 }}>
              This conversation has no messages to show.
            </Text>
          )}
          {event && timeZone && (
            <Arrive>
              <MailEventLine
                event={event}
                saved={saved}
                timeZone={timeZone}
                add={() => setAdding(event)}
              />
            </Arrive>
          )}
          {!!loaded?.length && view === "deciding" && <Placeholder label="Loading conversation" />}
          {view === "summary" && brief && last && (
            <Arrive style={{ gap: spacing.xl }}>
              <MailSummary brief={brief} message={last} showEmail={showEmail} />
              <MessageAttachments message={last} />
            </Arrive>
          )}
          {view === "email" && foldedAway > 0 && (
            <EarlierMessages count={foldedAway} show={() => setShowEarlier(true)} />
          )}
          {(view === "email" ? messages.data : undefined)?.slice(foldedAway).map((message) =>
            folded(message.id) ? (
              <Arrive key={message.id}>
                <FoldedMessage
                  message={message}
                  open={() => setUnfolded((current) => new Set(current).add(message.id))}
                />
              </Arrive>
            ) : (
              <Arrive
                key={message.id}
                style={{ gap: spacing.md }}
                onLayout={
                  sourceMessageId === message.id
                    ? ({ nativeEvent }) => {
                        if (!userScrolled.current)
                          scroll.current?.scrollTo({
                            y: Math.max(0, nativeEvent.layout.y - (native ? 68 : spacing.md)),
                            animated: false,
                          });
                      }
                    : undefined
                }
              >
                <View style={{ gap: spacing.xs }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                    <SenderAvatar from={message.from} size={32} />
                    {/* At a large text size the time takes its own line, so the name keeps its width. */}
                    <View
                      style={
                        large
                          ? { flex: 1 }
                          : { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm }
                      }
                    >
                      <Text
                        style={{
                          flex: large ? undefined : 1,
                          color: t.ink,
                          fontSize: 17,
                          fontWeight: "600",
                        }}
                      >
                        {senderName(message.from)}
                      </Text>
                      <Text style={{ color: t.secondary, fontSize: 13 }}>
                        {new Date(message.receivedAt).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </Text>
                    </View>
                  </View>
                  {Boolean(message.from.name?.trim()) && (
                    <Text selectable style={{ color: t.secondary, fontSize: 14 }}>
                      {message.from.address}
                    </Text>
                  )}
                  {message.to.length > 0 && (
                    <Text style={{ color: t.secondary, fontSize: 14 }}>
                      To {people(message.to)}
                    </Text>
                  )}
                  {message.cc.length > 0 && (
                    <Text style={{ color: t.secondary, fontSize: 14 }}>
                      Cc {people(message.cc)}
                    </Text>
                  )}
                </View>
                {readable.get(message.id) === "blank" ? (
                  // A file sent with no message is the message, so nothing stands in for the text.
                  !listedAttachments(message).length && (
                    <Text style={{ color: t.secondary, fontSize: 15 }}>
                      This email has no text.
                    </Text>
                  )
                ) : (
                  <MailMessageBody
                    source={message.bodyText}
                    html={readable.get(message.id) === "html" ? message.bodyHtml : undefined}
                    message={message}
                    onComposeEmail={
                      compose
                        ? (url) => {
                            try {
                              write(mailtoStart(thread.accountId, url));
                            } catch {
                              actionToast("Couldn’t open this email address.").error();
                            }
                          }
                        : undefined
                    }
                  />
                )}
                <MessageAttachments message={message} />
                {Platform.OS !== "web" && <View style={{ height: 0.5, backgroundColor: t.line }} />}
              </Arrive>
            ),
          )}
          {waiting && !composing && !!loaded?.length && <WaitingDraft body={waiting.body} />}
        </ScrollView>
        {bar && (
          <View
            pointerEvents="box-none"
            style={{
              ...(native
                ? { position: "absolute", bottom: 4, left: 0, right: 0 }
                : {
                    maxWidth: 480,
                    width: "100%",
                    alignSelf: "flex-end",
                    // A narrow browser draws the page row over the end of the page.
                    marginBottom: clearance,
                  }),
              flexDirection: "row",
              gap: spacing.sm,
              paddingHorizontal: spacing.page,
              paddingVertical: spacing.sm,
            }}
          >
            {buttons.map((action) => {
              const filled = action === primary;
              const icon = !filled && !lead && (action.id === "reply" || action.id === "forward");
              const button = <BarButton key="button" action={action} filled={filled} icon={icon} />;
              return filled ? (
                <View
                  key={action.id}
                  style={{ flex: action.id === "done" ? 1 : 1.4, flexDirection: "row" }}
                >
                  {button}
                </View>
              ) : (
                <GlassSurface
                  key={action.id}
                  isInteractive
                  style={{ flex: 1, flexDirection: "row", borderRadius: touchTarget / 2 }}
                >
                  {button}
                  {native && action.id === "reply" && replyMenu.length > 0 && (
                    <RowActions
                      placement="header"
                      chevron
                      label="Reply and conversation options"
                      actions={[action, ...replyMenu]}
                    />
                  )}
                </GlassSurface>
              );
            })}
          </View>
        )}
      </View>
      {composing && (
        <MailComposer
          // Another draft or kind of message starts a fresh composer with its own fields.
          key={composeKey(composing)}
          start={composing}
          close={closeComposer}
          onGuard={(guard) => {
            composerGuard.current = guard;
          }}
        />
      )}
      {adding && (
        <Modal
          visible
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setAdding(null)}
        >
          <FoundEventSheet
            found={adding}
            close={() => setAdding(null)}
            saved={() => {
              setAdded(eventKey(adding));
              void rereadBrief();
            }}
          />
        </Modal>
      )}
      {sheet}
    </SafeAreaView>
  );
}
