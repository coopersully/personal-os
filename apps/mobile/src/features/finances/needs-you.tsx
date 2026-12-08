import {
  applyFinanceDecision,
  type FinanceDecision,
  readFinanceDecisions,
} from "@personal-os/api-client/decisions";
import type { FinanceActionReview } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { toast } from "sonner-native";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { FinanceChoiceEditor } from "../decisions/finance-choice-editor";
import { categoryLabel } from "./category-presentation";
import { useFinance, useFinanceRead } from "./data";
import { Amount, dayWords, localToday, type MoneyDirection } from "./pieces";
import { actionReviewTitle, useActionReviewDecision } from "./review-approvals";

/** One thing in Finances that waits on the person, whatever kind of record it comes from. */
export type NeedsYouItem =
  | { key: string; kind: "category"; decision: FinanceDecision }
  | { key: string; kind: "approval"; review: FinanceActionReview; readAt: number };

export const needsYouDecisionsKey = (owner: string | undefined) =>
  ["decisions", owner, "finances"] as const;

/** Everything that needs the person, in the order it is shown: questions, then approvals. */
export function useNeedsYou() {
  const { api, owner } = useFinance();
  const decisions = useQuery({
    queryKey: needsYouDecisionsKey(owner),
    queryFn: () => readFinanceDecisions(api),
    enabled: !!owner,
    staleTime: 30_000,
    meta: { scopedReadFeedback: true },
  });
  const approvals = useFinanceRead(["action-reviews"], (api) => api.listFinanceActionReviews(200));
  const items: NeedsYouItem[] = [
    ...(decisions.data ?? []).map(
      (decision): NeedsYouItem => ({ key: `category:${decision.id}`, kind: "category", decision }),
    ),
    ...(approvals.data ?? [])
      .filter((review) => review.status === "pending")
      .map(
        (review): NeedsYouItem => ({
          key: `approval:${review.id}`,
          kind: "approval",
          review,
          readAt: approvals.dataUpdatedAt,
        }),
      ),
  ];
  return {
    items,
    /** Unknown until both sources answer; a failed source never reads as "nothing waiting". */
    settled: decisions.isSuccess && approvals.isSuccess,
    failed: decisions.isError || approvals.isError,
    refetch: () => Promise.all([decisions.refetch(), approvals.refetch()]),
  };
}

/** The tab badge: how many things wait, or nothing when that is zero or unknown. */
export function useNeedsYouBadge() {
  const { items, settled } = useNeedsYou();
  if (!settled || !items.length) return undefined;
  return {
    value: items.length > 99 ? "99+" : String(items.length),
    label: `${items.length} ${items.length === 1 ? "thing needs" : "things need"} you`,
  };
}

type Face = {
  title: string;
  question: string;
  detail: string;
  amount?: { value: number; currency: string | null; direction: MoneyDirection };
  yes: string;
  no: string;
};

const directions = { income: "in", expense: "out", transfer: "neutral" } as const;

export function needsYouFace(item: NeedsYouItem, today: string): Face {
  if (item.kind === "category") {
    const { transaction, category } = item.decision;
    return {
      title: transaction.merchant,
      question: `Is this ${categoryLabel(category)}?`,
      detail: `${transaction.accountName} · ${dayWords(transaction.date, today)}`,
      amount: {
        value: transaction.amount,
        currency: transaction.currencyCode,
        direction: directions[transaction.direction],
      },
      yes: "Yes",
      no: "No",
    };
  }
  const changes = item.review.changes.length;
  return {
    title: actionReviewTitle(item.review),
    question: "Approve this change?",
    detail: `${changes} ${changes === 1 ? "change" : "changes"} prepared by nohmi`,
    yes: "Approve",
    no: "Dismiss",
  };
}

/** What a chat message says it is about when a decision rides along as its attachment. */
export function needsYouAttachment(item: NeedsYouItem, today: string) {
  const face = needsYouFace(item, today);
  return item.kind === "category"
    ? {
        label: `${face.title} · ${face.question}`,
        caseId: item.decision.id,
        refs: [{ kind: "review_case" as const, id: item.decision.id }],
        preface: null,
      }
    : { label: face.title, caseId: null, refs: [], preface: `About “${face.title}”:` };
}

function FaceBody({ item, face, full }: { item: NeedsYouItem; face: Face; full: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: spacing.sm }}>
        <Text
          numberOfLines={full ? 2 : 1}
          style={{ flex: 1, minWidth: 0, color: t.ink, fontSize: 17, fontWeight: "600" }}
        >
          {face.title}
        </Text>
        {face.amount && (
          <Amount
            value={face.amount.value}
            currency={face.amount.currency}
            direction={face.amount.direction}
            size={17}
          />
        )}
      </View>
      <Text style={{ color: t.ink, fontSize: 22, lineHeight: 28, fontWeight: "700" }}>
        {face.question}
      </Text>
      <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>{face.detail}</Text>
      {item.kind === "approval" && (
        <View style={{ gap: 4 }}>
          <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
            {item.review.rationale}
          </Text>
          {(full ? item.review.changes : item.review.changes.slice(0, 2)).map((change, index) => (
            // Summaries are free text and may repeat; their order is the stable identity.
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is never reordered
            <Text key={index} style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>
              {change.summary}
            </Text>
          ))}
          {full && item.review.assumptions.length > 0 && (
            <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
              {`Assumes: ${item.review.assumptions.join(" ")}`}
            </Text>
          )}
        </View>
      )}
      {item.kind === "category" && item.decision.note && (
        <Text style={{ color: t.secondary, fontSize: 15 }}>Your note · {item.decision.note}</Text>
      )}
    </View>
  );
}

function Meta({ count, position }: { count: number; position?: number | undefined }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 }}>
      <Icon name="hand" color={workspaceColor(t, "finances")} size={16} />
      <Text style={{ color: t.secondary, fontSize: 13, fontWeight: "600" }}>
        {position && count > 1 ? `Needs you · ${position} of ${count}` : "Needs you"}
      </Text>
    </View>
  );
}

/** The cropped card and its fade into the page, shared by every kind of preview. */
export function PreviewShell({
  label,
  hint,
  height,
  onPress,
  children,
}: {
  label: string;
  hint: string;
  height: number;
  onPress: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={{ height, overflow: "hidden" }}
    >
      <View
        pointerEvents="none"
        style={{
          backgroundColor: t.surface,
          borderTopLeftRadius: radius.panel,
          borderTopRightRadius: radius.panel,
          padding: spacing.lg,
          gap: spacing.sm,
          minHeight: height + 40,
        }}
      >
        {children}
      </View>
      <Svg
        pointerEvents="none"
        width="100%"
        height={72}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
      >
        <Defs>
          <LinearGradient id="needs-you-fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={t.canvas} stopOpacity={0} />
            <Stop offset="1" stopColor={t.canvas} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={72} fill="url(#needs-you-fade)" />
      </Svg>
    </Pressable>
  );
}

/** A question about the accounts themselves, shown the way every other decision is. */
export function QuestionPreview({
  title,
  question,
  detail,
  height = 148,
  onPress,
}: {
  title: string;
  question: string;
  detail: string;
  height?: number;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <PreviewShell
      label={`Needs you: ${title}. ${question}`}
      hint="Opens this decision"
      height={height}
      onPress={onPress}
    >
      <Meta count={1} />
      <Text numberOfLines={1} style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>
        {title}
      </Text>
      <Text style={{ color: t.ink, fontSize: 22, lineHeight: 28, fontWeight: "700" }}>
        {question}
      </Text>
      <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>{detail}</Text>
    </PreviewShell>
  );
}

/**
 * A decision wherever it is not open: the real card, cropped, fading into the page. Tapping it
 * opens the decision in full above the chat.
 */
export function DecisionPreview({
  item,
  count,
  height = 164,
}: {
  item: NeedsYouItem;
  /** How many things wait in all, this one included. */
  count: number;
  height?: number;
}) {
  const { timezone } = useFinance();
  const face = needsYouFace(item, localToday(timezone));
  return (
    <PreviewShell
      label={`Needs you: ${face.title}. ${face.question}`}
      hint={count > 1 ? `Opens this decision. ${count - 1} more waiting.` : "Opens this decision"}
      height={height}
      onPress={() =>
        router.navigate({ pathname: "/finances/assistant", params: { decision: item.key } })
      }
    >
      <Meta count={count} position={count > 1 ? 1 : undefined} />
      <FaceBody item={item} face={face} full={false} />
    </PreviewShell>
  );
}

function AnswerButton({
  label,
  primary,
  disabled,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  primary: boolean;
  disabled: boolean;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const accent = workspaceColor(t, "finances");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 48,
        borderRadius: 24,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? accent : t.canvas,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text
        style={{
          color: primary ? (t.dark ? "#18181b" : "#ffffff") : t.ink,
          fontSize: 16,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * The open card. Swiping right gives the main answer, left the other one; swiping down or the
 * close button keeps the decision for later.
 */
function OpenShell({
  item,
  count,
  position,
  locked,
  extra,
  onAnswer,
  onClose,
}: {
  item: NeedsYouItem;
  count: number;
  position: number;
  locked: boolean;
  extra?: ReactNode;
  onAnswer: (side: "yes" | "no") => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const { timezone } = useFinance();
  const face = needsYouFace(item, localToday(timezone));
  const [drag] = useState(() => new Animated.ValueXY());
  const width = useRef(320);
  const latest = useRef({ locked, onAnswer, onClose });
  latest.current = { locked, onAnswer, onClose };
  const restore = () =>
    Animated.spring(drag, { toValue: { x: 0, y: 0 }, useNativeDriver: false }).start();
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        !latest.current.locked &&
        (Math.abs(g.dx) > 12 || g.dy > 12) &&
        Math.abs(g.dx) + Math.abs(g.dy) > 16,
      onPanResponderMove: (_, g) => {
        const sideways = Math.abs(g.dx) > Math.abs(g.dy);
        drag.setValue({ x: sideways ? g.dx : 0, y: sideways ? 0 : Math.max(0, g.dy) });
      },
      onPanResponderTerminate: restore,
      onPanResponderRelease: (_, g) => {
        const sideways = Math.abs(g.dx) > Math.abs(g.dy);
        if (sideways && Math.abs(g.dx) >= Math.min(100, width.current * 0.28)) {
          const side = g.dx > 0 ? "yes" : "no";
          Animated.timing(drag, {
            toValue: { x: Math.sign(g.dx) * (width.current + 32), y: 0 },
            duration: 180,
            useNativeDriver: false,
          }).start(({ finished }) => {
            if (finished) latest.current.onAnswer(side);
            drag.setValue({ x: 0, y: 0 });
          });
          return;
        }
        if (!sideways && g.dy >= 72) {
          drag.setValue({ x: 0, y: 0 });
          latest.current.onClose();
          return;
        }
        restore();
      },
    }),
  );
  return (
    <View
      onLayout={(event) => {
        width.current = event.nativeEvent.layout.width;
      }}
    >
      <Animated.View
        {...pan.panHandlers}
        style={{
          borderRadius: radius.panel,
          padding: spacing.lg,
          gap: spacing.md,
          backgroundColor: drag.x.interpolate({
            inputRange: [-90, 0, 90],
            outputRange: [
              t.dark ? "#442932" : "#ffebec",
              t.surface,
              t.dark ? "#1d3a2c" : "#e4f1e8",
            ],
            extrapolate: "clamp",
          }),
          transform: [{ translateX: drag.x }, { translateY: drag.y }],
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <View style={{ flex: 1 }}>
            <Meta count={count} position={position} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Keep this decision for later"
            onPress={onClose}
            hitSlop={10}
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: t.canvas,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="cancel" color={t.secondary} size={16} />
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: 260 }} bounces={false}>
          <FaceBody item={item} face={face} full />
        </ScrollView>
        {extra}
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <AnswerButton
            label={face.no}
            primary={false}
            disabled={locked}
            accessibilityLabel={`${face.no}: ${face.title}`}
            onPress={() => onAnswer("no")}
          />
          <AnswerButton
            label={face.yes}
            primary
            disabled={locked}
            accessibilityLabel={`${face.yes}: ${face.title}`}
            onPress={() => onAnswer("yes")}
          />
        </View>
      </Animated.View>
    </View>
  );
}

type OpenProps = { count: number; position: number; onClose: () => void; onAnswered: () => void };

function OpenCategory({
  item,
  ...rest
}: OpenProps & { item: Extract<NeedsYouItem, { kind: "category" }> }) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const scope = useRef(owner);
  useEffect(() => {
    scope.current = owner;
    return () => {
      scope.current = undefined;
    };
  }, [owner]);
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["finances", owner] }),
    ]);
  };
  async function answer(side: "yes" | "no") {
    if (!owner || busy.current) return;
    busy.current = true;
    setPending(true);
    const id = toast.loading("Saving decision…");
    try {
      const outcome = await applyFinanceDecision(
        api,
        item.decision,
        side === "yes" ? "accept" : "decline",
      );
      if (scope.current !== owner) return void toast.dismiss(id);
      if (outcome === "applied") {
        toast.success(side === "yes" ? "Category accepted" : "Proposal declined", { id });
        rest.onAnswered();
      } else if (outcome === "stale")
        toast.info("The decision changed. Check the latest proposal.", { id });
      else toast.error("Couldn’t confirm this decision. You can retry.", { id });
      await refresh();
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <OpenShell
      item={item}
      count={rest.count}
      position={rest.position}
      locked={pending}
      onClose={rest.onClose}
      onAnswer={(side) => void answer(side)}
      extra={
        <FinanceChoiceEditor
          key={item.decision.transaction.revision}
          review={item.decision}
          refresh={refresh}
        />
      }
    />
  );
}

function OpenApproval({
  item,
  ...rest
}: OpenProps & { item: Extract<NeedsYouItem, { kind: "approval" }> }) {
  const { decide, locked } = useActionReviewDecision(item.review, item.readAt);
  return (
    <OpenShell
      item={item}
      count={rest.count}
      position={rest.position}
      locked={locked}
      onClose={rest.onClose}
      onAnswer={(side) => void decide(side === "yes" ? "approve" : "dismiss")}
    />
  );
}

/** The decision in full, as it sits above the chat. */
export function OpenDecision({ item, ...rest }: OpenProps & { item: NeedsYouItem }) {
  return item.kind === "category" ? (
    <OpenCategory key={item.key} item={item} {...rest} />
  ) : (
    <OpenApproval key={item.key} item={item} {...rest} />
  );
}
