import {
  applyFinanceDecision,
  applyMailDecision,
  applyScheduleDecision,
  type FinanceDecision,
  type FinanceDecisionReply,
  readFinanceDecisions,
  readMailDecisions,
} from "@personal-os/api-client/decisions";
import type { MailRule, ScheduleProposal, WorkspaceDecisionRef } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Animated, PanResponder, Platform, Pressable, Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { CardHeaderActions } from "../../components/card-header-actions";
import { CardActionsDropdown, CardOptions } from "../../components/dashboard-ui";
import { Icon } from "../../components/icons";
import { useTheme, workspaceColor } from "../../theme";
import { useFinance } from "../finances/data";
import { formatMoney } from "../finances/presentation";
import { ReadState } from "../finances/ui";
import { FinanceChoiceEditor } from "./finance-choice-editor";
import { RuleEvidence, ruleAccountLabels } from "./mail-rule";
import { MailProposalEditor, ScheduleProposalEditor } from "./proposal-editor";

export {
  answerFinanceDecisionReply,
  type FinanceDecisionReply,
} from "@personal-os/api-client/decisions";

type Decision = WorkspaceDecisionRef &
  (
    | { workspace: "mail"; rule: MailRule }
    | { workspace: "finances"; review: FinanceDecision }
    | { workspace: "tasks" | "calendar"; schedule: ScheduleProposal }
  );
export type DecisionContext = { key: string; label: string; color: string; count: number };
type Props = {
  onEmptyChange?: (empty: boolean) => void;
  onDecision?: (value: DecisionContext | null) => void;
  joined?: boolean;
  headerTrailing?: React.ReactNode;
  replyRef?: Ref<FinanceDecisionReply>;
  list?: boolean;
  workspace?: WorkspaceDecisionRef["workspace"] | undefined;
};
function refId(card: WorkspaceDecisionRef) {
  return [card.workspace, card.id, card.revision].join(":");
}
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

export function WorkspaceDecisions({
  replyRef,
  list = false,
  workspace,
  onEmptyChange,
  onDecision,
  headerTrailing,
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
  const mail = useQuery({
    ...settings,
    enabled: !!owner && show("mail"),
    queryKey: ["decisions", owner, "mail"],
    queryFn: () => readMailDecisions(api),
  });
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
  const deferrals = useQuery({
    ...settings,
    queryKey: ["decisions", owner, "deferred"],
    queryFn: () => api.listDecisionDeferrals(),
  });
  const [selected, setSelected] = useState("");
  const [deferring, setDeferring] = useState(false);
  useEffect(() => {
    if (!owner || typeof BroadcastChannel !== "function") return;
    const channel = new BroadcastChannel("nohmi.decisions");
    channel.onmessage = ({ data }) => {
      if (data === owner) void client.invalidateQueries({ queryKey: ["decisions", owner] });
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
      client.invalidateQueries({ queryKey: ["finances", owner] }),
      client.invalidateQueries({ queryKey: ["calendar", owner] }),
      client.invalidateQueries({ queryKey: ["tasks"] }),
    ]);
  }
  const deferred = new Set(deferrals.data?.deferred.map(refId));
  const rows: Decision[] = [
    ...(!show("finances") ? [] : (finance.data ?? [])).map((review) => ({
      workspace: "finances" as const,
      id: review.id,
      revision: review.revision,
      review,
    })),
    ...(!show("mail") ? [] : (mail.data ?? [])).map((rule) => ({
      workspace: "mail" as const,
      id: rule.id,
      revision: String(rule.version),
      rule,
    })),
    ...[
      ...(show("calendar") ? (calendar.data ?? []) : []),
      ...(show("tasks") ? (tasks.data ?? []) : []),
    ].map((schedule) => ({
      workspace: schedule.workspace,
      id: schedule.id,
      revision: "1",
      schedule,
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
    (!show("finances") || finance.isSuccess) &&
    (!show("tasks") || tasks.isSuccess) &&
    (!show("calendar") || calendar.isSuccess) &&
    (!show("mail") || mail.isSuccess);
  useEffect(() => {
    onEmptyChange?.(empty);
  }, [onEmptyChange, empty]);
  async function defer(card: Decision) {
    if (deferring || !deferrals.data) return;
    setDeferring(true);
    const id = actionToast("Set reminder").loading("Scheduling reminder…");
    try {
      await api.deferWorkspaceDecision({
        workspace: card.workspace,
        id: card.id,
        revision: card.revision,
        date: deferrals.data.date,
      });
      await refresh();
      actionToast("Set reminder").success("Hidden until tomorrow", { id });
    } catch {
      actionToast("Set reminder").error("Couldn’t confirm the reminder. Refresh and try again.", {
        id,
      });
      void refresh();
    } finally {
      setDeferring(false);
    }
  }
  return (
    <ReadState query={{ ...deferrals, feedbackKey: `decisions-deferred-${owner}` }}>
      {show("calendar") && <ReadState query={calendar}>{null}</ReadState>}
      {show("tasks") && <ReadState query={tasks}>{null}</ReadState>}
      {show("finances") && (
        <ReadState query={{ ...finance, feedbackKey: `decisions-finance-${owner}` }}>
          {null}
        </ReadState>
      )}
      {show("mail") && (
        <ReadState query={{ ...mail, feedbackKey: `decisions-mail-${owner}` }}>{null}</ReadState>
      )}
      <View style={{ gap: 8 }}>
        {(!list && top ? [top] : rows).map((card) => (
          <View key={refId(card)} style={{ gap: 4 }}>
            <DecisionCard
              card={card}
              joined={!!joined}
              replyRef={replyRef}
              refresh={refresh}
              onSnooze={() => void defer(card)}
              deferring={deferring}
              headerTrailing={headerTrailing}
              moreActions={
                !list &&
                next && (
                  <CardActionsDropdown
                    label="More decision actions"
                    actions={[
                      {
                        id: "next",
                        label: `Next · ${index + 1} of ${rows.length}`,
                        icon: "chevron",
                        onPress: () => setSelected(next.id),
                      },
                    ]}
                  />
                )
              }
            />
          </View>
        ))}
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
  headerTrailing,
  onSnooze,
  deferring,
  refresh,
}: {
  card: Decision;
  joined: boolean;
  moreActions: React.ReactNode;
  headerTrailing: React.ReactNode;
  onSnooze: () => void;
  deferring: boolean;
  replyRef: Ref<FinanceDecisionReply> | undefined;
  refresh: () => Promise<void>;
}) {
  const { api, owner } = useFinance(),
    t = useTheme(),
    color = workspaceColor(t, card.workspace);
  const [editing, setEditing] = useState(false);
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
    queryKey: ["decisions", owner, "mail-profile"],
    enabled: !!rule,
    queryFn: () => api.getDomainProfile("mail"),
    staleTime: 60_000,
  });
  const linkedProfile = profile.data && profile.data.id === rule?.profileId ? profile.data : null;
  const draftProfile = linkedProfile?.status === "draft" ? linkedProfile : null;
  const blockReason = !rule
    ? null
    : !preview.isSuccess || !mailSetup.isSuccess || !profile.isSuccess
      ? "Waiting for rule details."
      : preview.data.ruleId !== rule.id || preview.data.ruleVersion !== rule.version
        ? "Waiting for the latest rule preview."
        : !linkedProfile
          ? "Link a Mail profile to activate this rule."
          : !rule.sourceIds.length
            ? "Select an account in Edit."
            : rule.sourceIds.some(
                  (id) =>
                    !linkedProfile.sourceContexts.some((source) => source.sourceId === id) ||
                    !mailSetup.data.accounts.some(
                      (account) => account.accountId === id && account.automaticRuleExecution,
                    ),
                )
              ? "Choose a connected Gmail account in your Mail profile."
              : null;
  const canAccept = !blockReason;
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
  const [review, setReview] = useState(false);
  async function run(side: "accept" | "decline") {
    if (!owner || busy.current || (side === "accept" && !canAccept)) return "unconfirmed" as const;
    busy.current = true;
    setPending(true);
    const activating = side === "accept" && !!rule;
    const notice = actionToast(activating ? "Activate rule" : "Review proposal");
    const id = notice.loading(activating ? "Activating rule…" : "Saving decision…");
    let profileActivated = false;
    try {
      if (activating && draftProfile) {
        const {
          domain,
          categories,
          instructions,
          preferences,
          sourceContexts,
          objective,
          summary,
          version,
        } = draftProfile;
        const active = await api.upsertDomainProfile({
          domain,
          categories,
          instructions,
          preferences,
          sourceContexts,
          objective,
          summary,
          expectedVersion: version,
          status: "active",
        });
        if (scope.current !== owner) {
          dismissToast(id);
          return "unconfirmed" as const;
        }
        if (active.status !== "active" || active.id !== draftProfile.id)
          throw Error("Profile activation was not confirmed.");
        profileActivated = true;
      }
      const outcome =
        card.workspace === "finances"
          ? await applyFinanceDecision(api, card.review, side)
          : card.workspace === "mail"
            ? await applyMailDecision(api, card.rule, preview.data, side)
            : await applyScheduleDecision(api, card, side);
      if (scope.current !== owner) {
        dismissToast(id);
        return outcome;
      }
      if (outcome === "applied")
        notice.success(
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
        notice.info("The decision changed. Check the latest proposal.", {
          id,
        });
      else
        notice.error(
          profileActivated
            ? "Mail profile active. Rule activation wasn’t confirmed. Try again."
            : "Couldn’t confirm this decision. You can retry.",
          {
            id,
          },
        );
      return outcome;
    } catch {
      if (scope.current === owner)
        notice.error("Couldn’t confirm activation. Review the current rule and try again.", { id });
      else dismissToast(id);
      return "unconfirmed" as const;
    } finally {
      try {
        await refresh();
      } finally {
        drag.setValue(0);
        busy.current = false;
        setPending(false);
      }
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
    run,
  }));
  const restore = () => Animated.spring(drag, { toValue: 0, useNativeDriver: false }).start();
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      !editing &&
      !review &&
      !busy.current &&
      !deferring &&
      Math.abs(g.dx) > 12 &&
      Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderTerminationRequest: () => false,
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
      style={{
        minWidth: 0,
        ...(joined &&
          Platform.OS === "web" && { touchAction: "pan-y", overscrollBehaviorX: "contain" }),
      }}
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
            ...(joined && { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }),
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
              {headerTrailing}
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
              <View
                style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: 4 }}
              >
                {blockReason ? (
                  <Text style={{ color: t.secondary }}>{blockReason}</Text>
                ) : draftProfile ? (
                  <Text style={{ color: t.secondary }}>Also activates your Mail profile.</Text>
                ) : null}
                <Pressable accessibilityRole="link" hitSlop={5} onPress={() => setReview(true)}>
                  <Text style={{ color: t.information, textDecorationLine: "underline" }}>
                    See details
                  </Text>
                </Pressable>
              </View>
            </>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit proposal"
            disabled={pending || deferring || (!!rule && !mailSetup.isSuccess)}
            onPress={() => setEditing(true)}
            style={{
              alignSelf: "flex-start",
              minHeight: 44,
              flexDirection: "row",
              gap: 6,
              alignItems: "center",
            }}
          >
            <Icon name="edit" size={15} color={t.information} />
            <Text style={{ color: t.information, fontWeight: "600" }}>Edit</Text>
          </Pressable>
          {editing &&
            (card.workspace === "mail" ? (
              mailSetup.data && (
                <MailProposalEditor
                  rule={card.rule}
                  setup={mailSetup.data}
                  close={() => setEditing(false)}
                  refresh={refresh}
                />
              )
            ) : card.workspace === "finances" ? (
              <FinanceChoiceEditor
                key={card.review.transaction.revision}
                review={card.review}
                close={() => setEditing(false)}
                refresh={refresh}
              />
            ) : (
              <ScheduleProposalEditor
                proposal={card.schedule}
                close={() => setEditing(false)}
                refresh={refresh}
              />
            ))}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                borderRadius: 8,
                backgroundColor: t.canvas,
              }}
            >
              <Pressable
                accessibilityRole="button"
                disabled={pending || deferring}
                onPress={() => void run("decline")}
                style={{ flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center" }}
              >
                <Text style={{ color: t.ink, fontWeight: "600" }}>
                  {"schedule" in card ? "Keep" : "Decline"}
                </Text>
              </Pressable>
              <View style={{ height: 20, width: 1, backgroundColor: t.line }} />
              <CardActionsDropdown
                label={"schedule" in card ? "Keep options" : "Decline options"}
                disclosure
                actions={[
                  {
                    id: "snooze",
                    label: "Snooze until tomorrow",
                    icon: "clock",
                    disabled: pending || deferring,
                    onPress: onSnooze,
                  },
                ]}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={pending || deferring || !canAccept}
              onPress={() => void run("accept")}
              style={{
                flex: 1,
                minHeight: 44,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 8,
                backgroundColor: color,
                opacity: pending || deferring || !canAccept ? 0.5 : 1,
              }}
            >
              <Text style={{ color: t.white, fontWeight: "600" }}>
                {card.workspace === "tasks"
                  ? "Schedule"
                  : card.workspace === "calendar"
                    ? "Move"
                    : rule
                      ? "One Click Activate"
                      : "Accept"}
              </Text>
            </Pressable>
          </View>
          {review && rule && (
            <CardOptions
              title="Rule details"
              description="Applies to future matching mail in the selected accounts."
              close={() => setReview(false)}
            >
              <Text accessibilityRole="header" style={{ color: t.secondary, fontWeight: "600" }}>
                {rule.sourceIds.length === 1 ? "Selected account" : "Selected accounts"}
              </Text>
              {ruleAccountLabels(rule, mailSetup.data).map((label, i) => (
                <Text key={rule.sourceIds[i]} style={{ color: t.ink }}>
                  {label}
                </Text>
              ))}
              {!rule.sourceIds.length && (
                <Text style={{ color: t.secondary }}>No accounts selected</Text>
              )}
              <Pressable
                accessibilityRole="button"
                disabled={!mailSetup.isSuccess}
                onPress={() => {
                  setReview(false);
                  setEditing(true);
                }}
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <Text style={{ color: t.information }}>Edit rule</Text>
              </Pressable>
            </CardOptions>
          )}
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
