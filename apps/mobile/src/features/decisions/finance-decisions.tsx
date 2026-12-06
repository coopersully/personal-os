import { ApiClientError } from "@personal-os/api-client";
import {
  applyFinanceDecision,
  applyMailDecision,
  applyScheduleDecision,
  applyTaskSuggestion,
  type FinanceDecision,
  type FinanceDecisionReply,
  readFinanceDecisions,
} from "@personal-os/api-client/decisions";
import { taskEditorRoute } from "@personal-os/client-features/tasks";
import type {
  MailRule,
  ManagedMailDecision,
  ScheduleProposal,
  TaskSuggestion,
  WorkspaceDecisionRef,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, ScrollView, Text, View } from "react-native";
import { toast } from "sonner-native";
import { CardHeaderActions } from "../../components/card-header-actions";
import { CardActionsDropdown } from "../../components/dashboard-ui";
import { Icon } from "../../components/icons";
import { useTheme, workspaceColor } from "../../theme";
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

type Decision = WorkspaceDecisionRef &
  (
    | { workspace: "mail"; managed: ManagedMailDecision }
    | { workspace: "mail"; rule: MailRule }
    | { workspace: "finances"; review: FinanceDecision }
    | { workspace: "tasks" | "calendar"; schedule: ScheduleProposal }
    | { workspace: "tasks"; suggestion: TaskSuggestion }
  );
export type DecisionContext = { key: string; label: string; color: string; count: number };
type Props = {
  onEmptyChange?: (empty: boolean) => void;
  onDecision?: (value: DecisionContext | null) => void;
  bounded?: boolean;
  joined?: boolean;
  replyRef?: Ref<FinanceDecisionReply>;
  list?: boolean;
  preferredMailThread?: string | undefined;
  workspace?: WorkspaceDecisionRef["workspace"] | undefined;
};
/** Undo stays available for ten seconds, per the Expo feedback rules. */
export const DECISION_UNDO_MS = 10_000;
function timeLabel(value: string, zone: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone,
    timeZoneName: "short",
  }).format(new Date(value));
}
function title(card: Decision) {
  if ("managed" in card) return card.managed.title;
  if ("suggestion" in card)
    return card.suggestion.kind === "create"
      ? "Add this task from Mail?"
      : "Still want to do this?";
  if ("schedule" in card)
    return `${card.workspace === "calendar" ? "Move" : "Schedule"} for ${timeLabel(card.schedule.scheduledAt, card.schedule.timezone)}?`;
  return card.workspace === "mail" ? `Turn on ${card.rule.name}?` : `Use ${card.review.category}?`;
}
export function FinanceDecisions(props: Props) {
  return (
    <WorkspaceDecisions
      {...props}
      workspace={props.workspace ?? (props.list ? "finances" : undefined)}
    />
  );
}

export function WorkspaceDecisions(props: Props) {
  const { owner } = useFinance();
  return <DecisionQueue key={owner} {...props} />;
}
function DecisionQueue({
  replyRef,
  preferredMailThread,
  bounded = false,
  list = false,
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
    refetchInterval: 15_000,
    meta: { scopedReadFeedback: true },
  };
  const finance = useQuery({
    ...settings,
    enabled: !!owner && show("finances"),
    queryKey: ["decisions", owner, "finances"],
    queryFn: () => readFinanceDecisions(api),
  });
  const {
    mail,
    managed,
    deferrals,
    deferred,
    rows: mailRows,
  } = useMailQueue({ api, owner }, show("mail"));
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
  useEffect(() => {
    if (managed.isError && !unavailable)
      toast.error("Couldn’t load Mail decisions.", {
        id: `managed-mail-load-${owner}`,
        action: { label: "Retry", onClick: () => void managed.refetch() },
      });
  }, [managed.isError, managed.refetch, owner, unavailable]);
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
  // Yes/no Tasks cards an agent proposed: tasks found in Mail and stale tasks.
  const suggestions = useQuery({
    ...settings,
    enabled: !!owner && show("tasks"),
    queryKey: ["decisions", owner, "task-suggestions"],
    queryFn: () => api.listTaskSuggestions(),
  });
  const sources = [
    ...(show("calendar") ? [{ workspace: "calendar" as const, query: calendar }] : []),
    ...(show("tasks") ? [{ workspace: "tasks" as const, query: tasks }] : []),
    ...(show("tasks") ? [{ workspace: "tasks" as const, query: suggestions }] : []),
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
    if (!sourceFailure.signature) {
      toast.dismiss(`decisions-sources-${owner}`);
      return;
    }
    toast.error(sourceFailure.message, {
      id: `decisions-sources-${owner}`,
      ...(sourceFailure.retryable.length
        ? { action: { label: "Retry", onClick: () => retrySources.current() } }
        : {}),
    });
  }, [owner, sourceFailure.signature, sourceFailure.message, sourceFailure.retryable.length]);
  const [drafts] = useState(() => new Map<string, ReplyConfiguration>());
  const [replyPending, setReplyPending] = useState(false);
  const mailDeck = workspace === "mail" && !list;
  const [selected, setSelected] = useState("");
  useEffect(() => {
    if (preferredMailThread) setSelected(preferredMailThread);
  }, [preferredMailThread]);
  const [deferring, setDeferring] = useState(false);
  useEffect(() => {
    if (!owner || typeof BroadcastChannel !== "function") return;
    const channel = new BroadcastChannel("nohmi.decisions");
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
      const c = new BroadcastChannel("nohmi.decisions");
      c.postMessage(owner);
      c.close();
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["mail", owner] }),
      client.invalidateQueries({ queryKey: ["finances", owner] }),
      client.invalidateQueries({ queryKey: ["calendar", owner] }),
      client.invalidateQueries({ queryKey: ["tasks"] }),
    ]);
  }
  const rows: Decision[] = [
    ...mailRows.filter((card) => "managed" in card),
    ...(!show("finances") ? [] : (finance.data ?? [])).map((review) => ({
      workspace: "finances" as const,
      id: review.id,
      revision: review.revision,
      review,
    })),
    ...mailRows.filter((card) => "rule" in card),
    ...[
      ...(show("calendar") ? (calendar.data ?? []) : []),
      ...(show("tasks") ? (tasks.data ?? []) : []),
    ].map((schedule) => ({
      workspace: schedule.workspace,
      id: schedule.id,
      revision: "1",
      schedule,
    })),
    ...(show("tasks") ? (suggestions.data ?? []) : []).map((suggestion) => ({
      workspace: "tasks" as const,
      id: suggestion.id,
      revision: "1",
      suggestion,
    })),
  ].filter((card) => !deferred.has(refId(card)));
  const index = Math.max(
    0,
    rows.findIndex((row) => row.id === selected),
  );
  const top = rows[index],
    next = rows.length > 1 ? rows[(index + 1) % rows.length] : undefined;
  const key = top && refId(top);
  const label =
    top &&
    [
      title(top),
      "schedule" in top
        ? top.schedule.title
        : "suggestion" in top
          ? top.suggestion.title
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
    !rows.length &&
    deferrals.isSuccess &&
    (!show("finances") || sourceSettled(finance)) &&
    (!show("tasks") || (sourceSettled(tasks) && sourceSettled(suggestions))) &&
    (!show("calendar") || sourceSettled(calendar)) &&
    (!show("mail") || (mail.isSuccess && (managed.isSuccess || unavailable)));
  useEffect(() => {
    onEmptyChange?.(empty);
  }, [onEmptyChange, empty]);
  async function defer(card: Decision) {
    if (deferring || !deferrals.data) return;
    setDeferring(true);
    const id = toast.loading("Scheduling reminder…");
    try {
      await api.deferWorkspaceDecision({
        workspace: card.workspace,
        id: card.id,
        revision: card.revision,
        date: deferrals.data.date,
      });
      await refresh();
      toast.success("Hidden until tomorrow", { id });
    } catch {
      toast.error("Couldn’t confirm the reminder. Refresh and try again.", { id });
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
          transform: [{ rotate: direction === 1 ? "0deg" : "180deg" }],
        }}
      >
        <Icon name="chevron" size={16} color={t.secondary} />
      </Pressable>
    );
  }
  if (empty && bounded && mailDeck) {
    if (unavailable) return <InboxReview />;
    const checked = managed.data?.lastCheckInAt ?? managed.data?.latestStatus?.writtenAt;
    return (
      <View style={{ gap: 4, paddingVertical: 12 }}>
        <Text style={{ color: t.ink, fontSize: 18, fontWeight: "600" }}>No action required</Text>
        <Text style={{ color: t.secondary }}>
          {checked
            ? `Last check-in ${new Date(checked).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
            : "No check-in yet"}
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
          {(!list && top ? [top] : rows).map((card) => (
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
                    borderColor: t.line,
                    borderWidth: 1,
                  }}
                />
              )}
              {"managed" in card ? (
                <MailReplyCard
                  decision={card.managed}
                  refresh={refresh}
                  replyRef={replyRef}
                  configurations={drafts}
                  onPending={setReplyPending}
                />
              ) : (
                <DecisionCard
                  card={card}
                  joined={!!joined}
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
                        ...(!list && !mailDeck && next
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
        {!list && top && (mailDeck || "managed" in top) && (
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
  joined,
  replyRef,
  moreActions,
  refresh,
}: {
  card: Exclude<Decision, { managed: ManagedMailDecision }>;
  joined: boolean;
  moreActions: React.ReactNode;
  replyRef: Ref<FinanceDecisionReply> | undefined;
  refresh: () => Promise<void>;
}) {
  const { api, owner } = useFinance(),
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
  async function run(side: "accept" | "decline") {
    if (!owner || busy.current || (side === "accept" && !canAccept)) return "unconfirmed" as const;
    busy.current = true;
    setPending(true);
    const id = toast.loading("Saving decision…");
    try {
      const outcome =
        card.workspace === "finances"
          ? await applyFinanceDecision(api, card.review, side)
          : card.workspace === "mail"
            ? await applyMailDecision(api, card.rule, preview.data, side)
            : "suggestion" in card
              ? await applyTaskSuggestion(api, card, side)
              : await applyScheduleDecision(api, card, side);
      if (scope.current !== owner) {
        toast.dismiss(id);
        return outcome;
      }
      if (outcome === "applied" && "suggestion" in card)
        // Each answer has a faithful inverse, so it offers the ten-second Undo.
        toast.success(suggestionResult(card.suggestion, side), {
          id,
          duration: DECISION_UNDO_MS,
          action: { label: "Undo", onClick: () => void undo(card.id, true) },
        });
      else if (outcome === "applied" && card.workspace === "tasks")
        // A Tasks answer has a faithful inverse: a skip returns the card and an accept puts
        // the task's time back, so both offer the ten-second Undo.
        toast.success(side === "decline" ? "Skipped" : "Task scheduled", {
          id,
          duration: DECISION_UNDO_MS,
          action: { label: "Undo", onClick: () => void undo(card.id) },
        });
      else if (outcome === "applied")
        toast.success(
          side === "decline"
            ? "Proposal declined"
            : rule
              ? "Rule enabled"
              : "schedule" in card
                ? "Schedule updated"
                : "Category accepted",
          { id },
        );
      else if (outcome === "stale")
        toast.info("The decision changed. Check the latest proposal.", { id });
      else toast.error("Couldn’t confirm this decision. You can retry.", { id });
      await refresh();
      return outcome;
    } finally {
      drag.setValue(0);
      busy.current = false;
      setPending(false);
    }
  }
  async function undo(proposalId: string, suggestion = false) {
    const started = owner;
    const id = toast.loading("Undoing…");
    try {
      if (suggestion) await api.undoTaskSuggestion(proposalId);
      else await api.undoScheduleProposal("tasks", proposalId);
      if (scope.current !== started) return void toast.dismiss(id);
      toast.success("Undone", { id });
    } catch (error) {
      if (scope.current !== started) return void toast.dismiss(id);
      toast.error(
        error instanceof ApiClientError && error.status === 409
          ? "The task changed since, so nothing was undone."
          : "Couldn’t confirm the undo. Refresh and check the task.",
        { id },
      );
    }
    await refresh();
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
    run,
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
            borderWidth: joined ? 0 : 1,
            borderColor: color,
            borderRadius: 14,
            backgroundColor: drag.interpolate({
              inputRange: [-90, 0, 90],
              outputRange: [
                t.dark ? "#442932" : "#ffebec",
                t.surface,
                t.dark ? "#173b2a" : "#e4f1e8",
              ],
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
          ) : "suggestion" in card ? (
            <SuggestionBody suggestion={card.suggestion} color={color} />
          ) : "schedule" in card ? (
            <>
              <Text style={{ color: t.ink, fontWeight: "600" }}>{card.schedule.title}</Text>
              {card.workspace === "tasks" && card.schedule.endsAt && (
                <Text style={{ color: t.secondary }}>
                  Free on your calendars until{" "}
                  {new Intl.DateTimeFormat(undefined, {
                    hour: "numeric",
                    minute: "2-digit",
                    timeZone: card.schedule.timezone,
                  }).format(new Date(card.schedule.endsAt))}
                </Text>
              )}
              {card.schedule.previousAt && (
                <Text style={{ color: t.secondary }}>
                  Currently {timeLabel(card.schedule.previousAt, card.schedule.timezone)}
                </Text>
              )}
              <Text style={{ color: t.secondary }}>{card.schedule.reason}</Text>
              {card.workspace === "tasks" && (
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={`Open task ${card.schedule.title}`}
                  onPress={() =>
                    router.push(
                      taskEditorRoute({
                        kind: "task",
                        id: card.schedule.sourceId,
                        origin: { view: "today" },
                      }),
                    )
                  }
                  style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
                >
                  <Text style={{ color: color, fontWeight: "600" }}>Open task</Text>
                </Pressable>
              )}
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
                  {sideLabel(card, side)}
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
                {sideLabel(card, side)}
              </Text>
            </Animated.View>
          ))}
        </Animated.View>
      </View>
    </View>
  );
}

/** The answer buttons' words. A no to a stale task is "Someday", because that is where it goes. */
function sideLabel(card: Decision, side: "accept" | "decline") {
  if ("suggestion" in card)
    return card.suggestion.kind === "create"
      ? side === "accept"
        ? "Add task"
        : "Skip"
      : side === "accept"
        ? "Keep"
        : "Someday";
  if (side === "accept")
    return card.workspace === "tasks"
      ? "Schedule"
      : card.workspace === "calendar"
        ? "Move"
        : "Accept";
  return card.workspace === "tasks" ? "Skip" : "schedule" in card ? "Keep" : "Decline";
}
function suggestionResult(suggestion: TaskSuggestion, side: "accept" | "decline") {
  if (suggestion.kind === "create") return side === "accept" ? "Task added" : "Skipped";
  return side === "accept" ? "Kept" : "Moved to Someday";
}
function SuggestionBody({ suggestion, color }: { suggestion: TaskSuggestion; color: string }) {
  const t = useTheme();
  return (
    <>
      <Text style={{ color: t.ink, fontWeight: "600" }}>{suggestion.title}</Text>
      {suggestion.kind === "create" && (
        <Text style={{ color: t.secondary }} numberOfLines={2}>
          From {suggestion.source.sender} · {suggestion.source.subject}
        </Text>
      )}
      <Text style={{ color: t.secondary }}>{suggestion.reason}</Text>
      {suggestion.kind === "stale" && (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Open task ${suggestion.title}`}
          onPress={() =>
            router.push(
              taskEditorRoute({ kind: "task", id: suggestion.taskId, origin: { view: "today" } }),
            )
          }
          style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
        >
          <Text style={{ color, fontWeight: "600" }}>Open task</Text>
        </Pressable>
      )}
    </>
  );
}
