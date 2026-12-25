import { ApiClientError } from "@personal-os/api-client";
import {
  applyFinanceDecision,
  applyMailDecision,
  applyScheduleDecision,
  composeWorkspaceDecisions,
  type FinanceDecisionReply,
  readFinanceDecisions,
  type WorkspaceDecision,
} from "@personal-os/api-client/decisions";
import {
  isPreparedManagedReply,
  type ManagedMailDecision,
  type WorkspaceDecisionRef,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, ScrollView, Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { CardHeaderActions } from "../../components/card-header-actions";
import { Chevron } from "../../components/chevron";
import { CardActionsDropdown } from "../../components/dashboard-ui";
import { Icon } from "../../components/icons";
import { isReadFailureOwned } from "../../components/read-feedback-scope";
import { dayAndTimeInSentence, relativeTime } from "../../components/when";
import { useShown, useShownInterval } from "../../navigation/shown";
import { useTheme, withAlpha, workspaceColor } from "../../theme";
import { useFinance } from "../finances/data";
import { formatMoney } from "../finances/presentation";
import { ReadState } from "../finances/ui";
import { managedMailKey } from "../mail/data";
import { MailLoading } from "../mail/loading";
import { FinanceChoiceEditor } from "./finance-choice-editor";
import { InboxReview } from "./inbox-review";
import { refId, useMailQueue } from "./mail-queue";
import { MailReplyCard, type ReplyConfiguration } from "./mail-reply-card";
import { RuleEvidence } from "./mail-rule";
import { decisionSourceFailure, sourceSettled } from "./source-feedback";

export {
  answerFinanceDecisionReply,
  type FinanceDecisionReply,
} from "@personal-os/api-client/decisions";

type Decision = WorkspaceDecision;
export type DecisionContext = { key: string; label: string; color: string; count: number };
type ReplyTarget = { thread: string; revision?: string | undefined };
type Props = {
  onEmptyChange?: (empty: boolean) => void;
  onDecision?: (value: DecisionContext | null) => void;
  bounded?: boolean;
  joined?: boolean;
  replyRef?: Ref<FinanceDecisionReply>;
  preferredMailThread?: string | undefined;
  requestedMailReply?: ReplyTarget;
  /** A Mail rule a review link named: shown and focused even when deferred until tomorrow. */
  requestedMailRule?: string | undefined;
  workspace?: WorkspaceDecisionRef["workspace"] | undefined;
};
const timeLabel = (value: string, zone: string) => dayAndTimeInSentence(value, Date.now(), zone);
function title(card: Decision) {
  if ("managed" in card) return card.managed.title;
  if ("schedule" in card)
    return `${card.workspace === "calendar" ? "Move to" : "Schedule for"} ${timeLabel(card.schedule.scheduledAt, card.schedule.timezone)}?`;
  return card.workspace === "mail" ? `Turn on ${card.rule.name}?` : `Use ${card.review.category}?`;
}
export function FinanceDecisions(props: Props) {
  return <WorkspaceDecisions {...props} />;
}

export function WorkspaceDecisions(props: Props) {
  const { owner } = useFinance();
  return <DecisionQueue key={owner} {...props} />;
}
function DecisionQueue({
  replyRef,
  preferredMailThread,
  requestedMailReply,
  requestedMailRule,
  bounded = false,
  workspace,
  onEmptyChange,
  onDecision,
  joined,
}: Props) {
  const { api, owner } = useFinance();
  const client = useQueryClient(),
    t = useTheme();
  const show = (w: WorkspaceDecisionRef["workspace"]) => !workspace || workspace === w;
  const settings = {
    enabled: Boolean(owner),
    refetchInterval: useShownInterval(15_000),
    meta: { scopedReadFeedback: true },
  };
  const finance = useQuery({
    ...settings,
    enabled: !!owner && show("finances"),
    queryKey: ["decisions", owner, "finances"],
    queryFn: () => readFinanceDecisions(api),
  });
  const { mail, managed, deferrals } = useMailQueue(
    { api, owner },
    show("mail"),
    !!requestedMailReply,
  );
  const [legacyHost, setLegacyHost] = useState(false);
  const missingRoute =
    managed.error instanceof ApiClientError &&
    managed.error.status === 404 &&
    managed.error.code === "not_found" &&
    managed.error.message === "The requested endpoint does not exist.";
  useEffect(() => {
    if (managed.isSuccess || managed.isError) setLegacyHost(missingRoute);
  }, [managed.isSuccess, managed.isError, missingRoute]);
  const unavailable = missingRoute || (managed.isPending && legacyHost);
  // Only the page on screen says what failed. Opened again, it says so then.
  const shown = useShown();
  useEffect(() => {
    if (shown && managed.isError && !unavailable && !isReadFailureOwned(managed.error))
      actionToast("Couldn’t load Mail decisions.").problem({
        id: `managed-mail-load-${owner}`,
        action: { label: "Retry", onClick: () => void managed.refetch() },
      });
  }, [managed.isError, managed.error, managed.refetch, owner, unavailable, shown]);
  const calendar = useQuery({
    ...settings,
    enabled: !!owner && show("calendar"),
    queryKey: ["decisions", owner, "calendar"],
    queryFn: () => api.listScheduleProposals("calendar"),
  });
  const tasks = useQuery({
    ...settings,
    enabled: !!owner && show("tasks"),
    queryKey: ["decisions", owner, "tasks"],
    queryFn: () => api.listScheduleProposals("tasks"),
  });
  const sources = [
    ...(show("calendar") ? [{ workspace: "calendar" as const, query: calendar }] : []),
    ...(show("tasks") ? [{ workspace: "tasks" as const, query: tasks }] : []),
    ...(show("finances") ? [{ workspace: "finances" as const, query: finance }] : []),
  ];
  const sourceFailure = decisionSourceFailure(
    sources.map(({ workspace, query }) => ({ workspace, ...query })),
  );
  const retrySources = useRef<() => void>(() => {});
  retrySources.current = () => {
    for (const { workspace, query } of sources)
      if (sourceFailure.retryable.includes(workspace)) void query.refetch();
  };
  useEffect(() => {
    if (!shown) return;
    if (!sourceFailure.signature) {
      dismissToast(`decisions-sources-${owner}`);
      return;
    }
    if (sourceFailure.announced) return;
    actionToast(sourceFailure.message).problem({
      id: `decisions-sources-${owner}`,
      ...(sourceFailure.retryable.length
        ? { action: { label: "Retry", onClick: () => retrySources.current() } }
        : {}),
    });
  }, [
    owner,
    sourceFailure.signature,
    sourceFailure.announced,
    sourceFailure.message,
    sourceFailure.retryable.length,
    shown,
  ]);
  const [drafts] = useState(() => new Map<string, ReplyConfiguration>());
  const [replyPending, setReplyPending] = useState(false);
  const mailDeck = workspace === "mail";
  const [localReply, setLocalReply] = useState<ReplyTarget>();
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const preferred = requestedMailRule ?? preferredMailThread;
    if (preferred) setSelected(preferred);
  }, [requestedMailRule, preferredMailThread]);
  const [deferring, setDeferring] = useState(false);
  useEffect(() => {
    if (!owner || typeof BroadcastChannel !== "function") return;
    const channel = new BroadcastChannel("personal-os.decisions");
    channel.onmessage = ({ data }) => {
      if (data === owner) {
        void client.invalidateQueries({ queryKey: ["decisions", owner] });
        void client.invalidateQueries({ queryKey: managedMailKey(owner) });
      }
    };
    return () => channel.close();
  }, [client, owner]);
  async function refresh() {
    if (typeof BroadcastChannel === "function") {
      const c = new BroadcastChannel("personal-os.decisions");
      c.postMessage(owner);
      c.close();
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["today", owner] }),
      client.invalidateQueries({ queryKey: ["mail", owner] }),
      client.invalidateQueries({ queryKey: ["finances", owner] }),
      client.invalidateQueries({ queryKey: ["calendar", owner] }),
      client.invalidateQueries({ queryKey: ["tasks"] }),
    ]);
  }
  // A focused link waits for its own authorized read. A cached card must not
  // substitute for a failed read or an absent, closed or superseded target.
  const replies =
    show("mail") && managed.isSuccess && (!requestedMailReply || managed.isFetchedAfterMount)
      ? managed.data.decisions.filter((row) => row.state === "open")
      : [];
  const prepared = replies.filter(isPreparedManagedReply);
  const rows: Decision[] = composeWorkspaceDecisions({
    managed: replies,
    finance: show("finances") ? finance.data : undefined,
    rules: show("mail") ? mail.data : undefined,
    calendar: show("calendar") ? calendar.data : undefined,
    tasks: show("tasks") ? tasks.data : undefined,
    // A rule the person explicitly asked to review is not hidden by an earlier "tomorrow".
    deferred: deferrals.data?.deferred.filter(
      (ref) => !(requestedMailRule && ref.workspace === "mail" && ref.id === requestedMailRule),
    ),
  });
  // A refresh can rank a new choice first. Keep the card being read until it is answered.
  const reading = useRef<string>(undefined);
  const chosen = rows.findIndex((row) => row.id === selected);
  const index = Math.max(
    0,
    chosen >= 0 ? chosen : rows.findIndex((row) => row.id === reading.current),
  );
  const target = localReply ?? requestedMailReply;
  const focused = target
    ? replies.find(
        (row) =>
          row.threadId === target.thread &&
          (!target.revision || String(row.version) === target.revision),
      )
    : mailDeck && !rows.length && prepared.length === 1
      ? prepared[0]
      : undefined;
  const direct = focused && isPreparedManagedReply(focused);
  const top: Decision | undefined = focused
    ? {
        workspace: "mail",
        id: focused.threadId,
        revision: String(focused.version),
        managed: focused,
      }
    : requestedMailReply
      ? undefined
      : rows[index];
  const topId = focused ? undefined : top?.id;
  useLayoutEffect(() => {
    reading.current = topId;
  }, [topId]);
  const next =
    !focused && !requestedMailReply && rows.length > 1
      ? rows[(index + 1) % rows.length]
      : undefined;
  const key = top && !direct ? refId(top) : undefined;
  const label =
    top &&
    [
      title(top),
      "schedule" in top
        ? top.schedule.title
        : "review" in top
          ? top.review.transaction.merchant
          : "",
    ]
      .filter(Boolean)
      .join(" · ");
  const color = top && workspaceColor(t, top.workspace);
  useLayoutEffect(() => {
    onDecision?.(key && label && color ? { key, label, color, count: rows.length } : null);
    return () => onDecision?.(null);
  }, [onDecision, key, label, color, rows.length]);
  const empty =
    !top &&
    !(mailDeck && prepared.length) &&
    !rows.length &&
    deferrals.isSuccess &&
    (!show("finances") || sourceSettled(finance)) &&
    (!show("tasks") || sourceSettled(tasks)) &&
    (!show("calendar") || sourceSettled(calendar)) &&
    (!show("mail") || (mail.isSuccess && (managed.isSuccess || unavailable)));
  useEffect(() => {
    onEmptyChange?.(empty);
  }, [onEmptyChange, empty]);
  async function defer(card: Decision) {
    if (deferring || !deferrals.data) return;
    setDeferring(true);
    const id = actionToast("Scheduling reminder…").loading();
    try {
      await api.deferWorkspaceDecision({
        workspace: card.workspace,
        id: card.id,
        revision: card.revision,
        date: deferrals.data.date,
      });
      await refresh();
      actionToast("Hidden until tomorrow").success({ id });
    } catch {
      actionToast("Couldn’t confirm the reminder. Refresh and try again.").error({ id });
      void refresh();
    } finally {
      setDeferring(false);
    }
  }
  const CardArea = bounded ? ScrollView : View;
  function pageButton(direction: -1 | 1) {
    const label = direction === 1 ? "Next decision" : "Previous decision";
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={!next || replyPending}
        onPress={() => {
          const target = rows[(index + direction + rows.length) % rows.length];
          if (target) setSelected(target.id);
        }}
        style={{
          width: 44,
          height: 44,
          alignItems: "center",
          justifyContent: "center",
          opacity: next && !replyPending ? 1 : 0.35,
        }}
      >
        <Chevron direction={direction === 1 ? "right" : "left"} />
      </Pressable>
    );
  }
  if (requestedMailReply && !focused) {
    if (managed.isPending || !managed.isFetchedAfterMount)
      return <MailLoading kind="decision" label="Loading reply" />;
    return <Text style={{ color: t.secondary }}>This reply is no longer available.</Text>;
  }
  if (empty && bounded && mailDeck) {
    if (unavailable) return <InboxReview />;
    const checked = managed.data?.lastCheckInAt ?? managed.data?.latestStatus?.writtenAt;
    return (
      <View style={{ gap: 4, paddingVertical: 12 }}>
        <Text style={{ color: t.ink, fontSize: 18, fontWeight: "600" }}>No action required</Text>
        <Text style={{ color: t.secondary }}>
          {checked ? `Last check-in ${relativeTime(checked)}` : "No check-in yet"}
        </Text>
      </View>
    );
  }
  if (
    bounded &&
    mailDeck &&
    !rows.length &&
    [mail, managed, deferrals].some((q) => q.isPending) &&
    ![mail, managed, deferrals].some((q) => q.isError)
  ) {
    return <MailLoading kind="decision" label="Loading decisions" />;
  }
  return (
    <ReadState query={{ ...deferrals, feedbackKey: `decisions-deferred-${owner}` }}>
      {show("mail") && (
        <ReadState query={{ ...mail, feedbackKey: `decisions-mail-${owner}` }}>{null}</ReadState>
      )}
      <View style={{ gap: 8, ...(bounded ? { flexShrink: 1, minHeight: 0 } : {}) }}>
        <CardArea
          key={bounded ? top?.id : "cards"}
          style={bounded ? { flexGrow: 0, flexShrink: 1 } : undefined}
          {...(bounded
            ? {
                bounces: false,
                keyboardShouldPersistTaps: "handled" as const,
                contentContainerStyle: { paddingBottom: 6 },
              }
            : {})}
        >
          {(top ? [top] : []).map((card) => (
            <View key={"managed" in card ? `managed:${card.id}` : refId(card)} style={{ gap: 4 }}>
              {mailDeck && next && (
                <View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: 10,
                    right: 10,
                    top: 10,
                    bottom: -5,
                    borderRadius: 18,
                    backgroundColor: t.surface,
                    opacity: 0.6,
                  }}
                />
              )}
              {"managed" in card ? (
                <MailReplyCard
                  decision={card.managed}
                  onEdited={(updated) => {
                    setLocalReply(
                      requestedMailReply || isPreparedManagedReply(updated)
                        ? { thread: updated.threadId, revision: String(updated.version) }
                        : undefined,
                    );
                  }}
                  refresh={refresh}
                  replyRef={replyRef}
                  configurations={drafts}
                  onPending={setReplyPending}
                />
              ) : (
                <DecisionCard
                  card={card}
                  replyRef={replyRef}
                  refresh={refresh}
                  moreActions={
                    <CardActionsDropdown
                      label="More decision actions"
                      actions={[
                        {
                          id: "tomorrow",
                          label: "Remind me tomorrow",
                          icon: "clock",
                          disabled: deferring,
                          onPress: () => void defer(card),
                        },
                        ...(!mailDeck && next
                          ? [
                              {
                                id: "next",
                                label: `Next · ${index + 1} of ${rows.length}`,
                                icon: "chevron" as const,
                                onPress: () => setSelected(next.id),
                              },
                            ]
                          : []),
                      ]}
                    />
                  }
                />
              )}
            </View>
          ))}
        </CardArea>
        {mailDeck &&
          !requestedMailReply &&
          prepared
            .filter((row) => row.threadId !== focused?.threadId)
            .map((row) => (
              <Pressable
                key={row.threadId}
                accessibilityRole="button"
                disabled={replyPending}
                onPress={() =>
                  setLocalReply({ thread: row.threadId, revision: String(row.version) })
                }
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <Text style={{ color: t.ink }}>Review reply · {row.title}</Text>
              </Pressable>
            ))}
        {direct && !requestedMailReply && rows.length > 0 && (
          <Pressable
            accessibilityRole="button"
            disabled={replyPending}
            onPress={() => setLocalReply(undefined)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: t.ink }}>Back to decisions</Text>
          </Pressable>
        )}
        {!focused && top && (mailDeck || "managed" in top) && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
              marginTop: 4,
            }}
          >
            {pageButton(-1)}
            <Text
              accessibilityLabel={`Decision ${index + 1} of ${rows.length}`}
              style={{ color: t.secondary, fontVariant: ["tabular-nums"] }}
            >
              {index + 1} of {rows.length}
            </Text>
            {pageButton(1)}
          </View>
        )}
        {empty && !replyRef && (
          <Text style={{ color: t.secondary, padding: 8 }}>No decisions waiting.</Text>
        )}
      </View>
    </ReadState>
  );
}

function DecisionCard({
  card,
  replyRef,
  moreActions,
  refresh,
}: {
  card: Exclude<Decision, { managed: ManagedMailDecision }>;
  moreActions: React.ReactNode;
  replyRef: Ref<FinanceDecisionReply> | undefined;
  refresh: () => Promise<void>;
}) {
  const { api, owner, currentSession } = useFinance(),
    t = useTheme(),
    color = workspaceColor(t, card.workspace);
  const rule = card.workspace === "mail" ? card.rule : undefined;
  const preview = useQuery({
    queryKey: ["decisions", owner, "preview", card.id, card.revision],
    enabled: !!rule,
    queryFn: () => api.previewSavedMailRule(card.id),
    staleTime: 120_000,
    refetchInterval: 240_000,
  });
  const mailSetup = useQuery({
    queryKey: ["decisions", owner, "mail-setup"],
    enabled: !!rule,
    queryFn: () => api.getMailSetupContext(),
    staleTime: 60_000,
  });
  const profile = useQuery({
    queryKey: ["decisions", owner, "setup"],
    enabled: !!rule,
    queryFn: () => api.getAssistantSetupStatus(),
    staleTime: 60_000,
  });
  const canAccept =
    !rule ||
    !!(
      preview.data &&
      preview.data.ruleVersion === rule.version &&
      !preview.isError &&
      mailSetup.isSuccess &&
      profile.data?.domains.find((d) => d.domain === "mail")?.profileStatus === "active"
    );
  const [pending, setPending] = useState(false),
    busy = useRef(false);
  const [drag] = useState(() => new Animated.Value(0)),
    width = useRef(300);
  const scope = useRef(owner);
  useEffect(() => {
    scope.current = owner;
    return () => {
      scope.current = undefined;
    };
  }, [owner]);
  async function run(side: "accept" | "decline", financeReply = false) {
    if (
      !owner ||
      scope.current !== owner ||
      !currentSession() ||
      busy.current ||
      (side === "accept" && !canAccept)
    )
      return "unconfirmed" as const;
    busy.current = true;
    setPending(true);
    const id = actionToast("Saving decision…").loading();
    try {
      const outcome =
        card.workspace === "finances"
          ? await applyFinanceDecision(api, card.review, side)
          : card.workspace === "mail"
            ? await applyMailDecision(api, card.rule, preview.data, side)
            : await applyScheduleDecision(api, card, side);
      // A typed Finance reply follows the Manager draft across navigation.
      // Other closed cards still dismiss their own feedback.
      const signedIn = currentSession();
      if (!signedIn || (!financeReply && scope.current !== owner)) {
        dismissToast(id);
        return signedIn ? outcome : ("unconfirmed" as const);
      }
      if (outcome === "applied")
        actionToast(
          side === "decline"
            ? "Proposal declined"
            : rule
              ? "Rule enabled"
              : "schedule" in card
                ? "Schedule updated"
                : "Category accepted",
        ).success({ id });
      else if (outcome === "denied")
        actionToast("Decision access required").error({
          id,
          description: "Check your signed-in account and workspace permissions.",
        });
      else if (outcome === "stale")
        actionToast("The decision changed. Check the latest proposal.").info({ id });
      else actionToast("Couldn’t confirm this decision. You can retry.").error({ id });
      await refresh();
      // A successful refresh normally unmounts the card. Only a session change
      // invalidates the original reply at this point.
      if (!currentSession()) {
        dismissToast(id);
        return "unconfirmed" as const;
      }
      return outcome;
    } finally {
      drag.setValue(0);
      busy.current = false;
      setPending(false);
    }
  }
  // A reviewed candidate's evidence is part of a typed answer's target. Refreshing an
  // unchanged preview only renews its signed timestamp and does not invalidate a draft.
  useImperativeHandle(replyRef, () => ({
    id: JSON.stringify([
      owner,
      refId(card),
      "review" in card ? card.review.transaction.revision : null,
      preview.data?.candidates,
    ]),
    ...("schedule" in card
      ? { verb: card.workspace === "calendar" ? ("move" as const) : ("schedule" as const) }
      : {}),
    run: (side: "accept" | "decline") => run(side, card.workspace === "finances"),
  }));
  const restore = () => Animated.spring(drag, { toValue: 0, useNativeDriver: false }).start();
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      !busy.current && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderMove: (_, g) => drag.setValue(g.dx),
    onPanResponderTerminate: restore,
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) < Math.min(100, width.current * 0.28) || (g.dx > 0 && !canAccept))
        return restore();
      const side = g.dx > 0 ? "accept" : "decline";
      Animated.timing(drag, {
        toValue: Math.sign(g.dx) * (width.current + 32),
        duration: 180,
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished) void run(side);
      });
    },
  });
  return (
    <View
      onLayout={(e) => {
        width.current = e.nativeEvent.layout.width;
      }}
    >
      <View style={{ overflow: "hidden" }}>
        <Animated.View
          {...pan.panHandlers}
          style={{
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: 12,
            gap: 8,
            borderRadius: 14,
            backgroundColor: drag.interpolate({
              inputRange: [-90, 0, 90],
              outputRange: [withAlpha(t.destructive, 0.14), t.surface, withAlpha(t.success, 0.14)],
              extrapolate: "clamp",
            }),
            transform: [{ translateX: drag }],
          }}
        >
          <View
            style={{
              flexDirection: "row",
              gap: 8,
              alignItems: "flex-start",
            }}
          >
            <View style={{ height: 28, justifyContent: "center" }}>
              <Icon name={card.workspace} color={color} size={18} />
            </View>
            <Text
              accessibilityRole="header"
              style={{
                color: t.secondary,
                fontWeight: "600",
                fontSize: 14,
                paddingVertical: 4,
                lineHeight: 20,
                flex: 1,
              }}
            >
              {title(card)}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              {moreActions}
              <CardHeaderActions />
            </View>
          </View>
          {card.workspace === "finances" ? (
            <>
              <Text style={{ color: t.ink }}>
                {card.review.transaction.merchant} ·{" "}
                {formatMoney(card.review.transaction.amount, card.review.transaction.currencyCode)}
              </Text>
              <Text style={{ color: t.secondary }}>
                {card.review.transaction.accountName} · {card.review.transaction.date}
              </Text>
              {card.review.note && (
                <Text style={{ color: t.secondary }}>Your note · {card.review.note}</Text>
              )}
              <FinanceChoiceEditor
                key={card.review.transaction.revision}
                review={card.review}
                refresh={refresh}
              />
              {card.review.proposal.type === "classify_transaction" && (
                <Text style={{ color: t.secondary }}>{card.review.proposal.meaning}</Text>
              )}
            </>
          ) : "schedule" in card ? (
            <>
              <Text style={{ color: t.ink, fontWeight: "600" }}>{card.schedule.title}</Text>
              {card.schedule.previousAt && (
                <Text style={{ color: t.secondary }}>
                  Currently {timeLabel(card.schedule.previousAt, card.schedule.timezone)}
                </Text>
              )}
              <Text style={{ color: t.secondary }}>{card.schedule.reason}</Text>
            </>
          ) : (
            <>
              <RuleEvidence rule={card.rule} preview={preview.data} setup={mailSetup.data} />
              <ReadState query={preview}>{null}</ReadState>
              <ReadState query={mailSetup}>{null}</ReadState>
              <ReadState query={profile}>{null}</ReadState>
              {profile.isSuccess && !canAccept && preview.isSuccess && mailSetup.isSuccess && (
                <Text style={{ color: t.secondary }}>
                  Check the Mail profile and rule preview before enabling.
                </Text>
              )}
            </>
          )}
          <View style={{ flexDirection: "row", gap: 8, justifyContent: "space-between" }}>
            {(["decline", "accept"] as const).map((side) => (
              <Pressable
                key={side}
                accessibilityRole="button"
                disabled={pending || (side === "accept" && !canAccept)}
                onPress={() => void run(side)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  alignItems: "center",
                  paddingHorizontal: 10,
                  minHeight: 44,
                  justifyContent: "center",
                  borderRadius: 8,
                  backgroundColor: side === "accept" ? color : t.canvas,
                  opacity: side === "accept" && !canAccept ? 0.5 : 1,
                }}
              >
                <Text style={{ color: side === "accept" ? t.white : t.ink, fontWeight: "600" }}>
                  {side === "accept"
                    ? card.workspace === "tasks"
                      ? "Schedule"
                      : card.workspace === "calendar"
                        ? "Move"
                        : "Accept"
                    : "schedule" in card
                      ? "Keep"
                      : "Decline"}
                </Text>
              </Pressable>
            ))}
          </View>
          {(["decline", "accept"] as const).map((side) => (
            <Animated.View
              key={side}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 12,
                ...(side === "accept" ? { left: 12 } : { right: 12 }),
                padding: 8,
                borderRadius: 8,
                backgroundColor: t.canvas,
                opacity: drag.interpolate({
                  inputRange: side === "accept" ? [12, 70] : [-70, -12],
                  outputRange: side === "accept" ? [0, 1] : [1, 0],
                  extrapolate: "clamp",
                }),
              }}
            >
              <Text
                style={{ fontWeight: "700", color: side === "accept" ? t.success : t.destructive }}
              >
                {side === "accept"
                  ? card.workspace === "tasks"
                    ? "Schedule"
                    : card.workspace === "calendar"
                      ? "Move"
                      : "Accept"
                  : "schedule" in card
                    ? "Keep"
                    : "Decline"}
              </Text>
            </Animated.View>
          ))}
        </Animated.View>
      </View>
    </View>
  );
}
