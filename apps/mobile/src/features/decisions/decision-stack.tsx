import type { WorkspaceDecisionRef } from "@personal-os/domain";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, Text, View } from "react-native";
import {
  actionToast,
  confirmWithUndo,
  dismissToast,
  type UndoOutcome,
} from "../../components/action-toast";
import { Icon, type IconName } from "../../components/icons";
import { playMotion, settle } from "../../components/motion";
import {
  motion,
  spacing,
  tabular,
  useReduceMotion,
  useTheme,
  withAlpha,
  workspaceColor,
} from "../../theme";

export type DecisionWorkspace = WorkspaceDecisionRef["workspace"];
export type DecisionSide = "yes" | "no";

/** One yes/no question from a workspace, as the shared stack shows it. */
export type StackDecision = {
  /** Stable for this revision of the question; an answered key stays hidden until it changes. */
  key: string;
  workspace: DecisionWorkspace;
  /** Who asks, for a question that no workspace owns. Its card is drawn in ink. */
  from?: { label: string; icon: IconName } | undefined;
  question: string;
  /** Follows the workspace's name, for example "with Calendar". */
  helper?: string | undefined;
  /** Takes the workspace's place on a page that is already about it, such as the shop asked about. */
  about?: string | undefined;
  /** Opens a conversation about this question, as a quiet line under the answers. */
  onAsk?: (() => void) | undefined;
  /** One line of what the question is about, for example "Market · $22.00". */
  detail?: string | null | undefined;
  /** The owner's short reason for asking. */
  reason?: string | null | undefined;
  /** Extra material that lets the person correct the proposal instead of only judging it. */
  body?: ReactNode;
  /** Header actions such as "Remind me tomorrow". */
  menu?: ReactNode;
  yesLabel?: string | undefined;
  noLabel?: string | undefined;
  /** False while Yes cannot be honored yet; No stays available. */
  canYes?: boolean | undefined;
};

/**
 * What one answer did. `applied` names the confirmed result; `undo` is offered only when a real
 * server inverse exists. `abandoned` means the signed-in scope changed while saving.
 */
export type DecisionResult =
  | {
      outcome: "applied";
      title: string;
      undo?: (() => Promise<UndoOutcome>) | undefined;
    }
  /** Some of a batch was saved. `title` says how much; the rest stays in the stack. */
  | { outcome: "partial"; title: string }
  | { outcome: "stale" | "denied" | "unconfirmed" | "abandoned" };

const workspaceName: Record<DecisionWorkspace, string> = {
  tasks: "Tasks",
  calendar: "Calendar",
  mail: "Mail",
  finances: "Finances",
};

/** How many waiting cards peek out behind the top one. */
const PEEK = 2;
const CARD_RADIUS = 24;

/**
 * The one decision stack every workspace uses (docs/design/principles.md, "Make every decision a
 * boolean"). The top card asks one yes/no question; swipe right or press Yes to accept, swipe left
 * or press No to skip. Each answer ends in one Sonner toast, with Undo only where the caller
 * supplies a real inverse; a failure is one Sonner error and the card comes back.
 */
export function DecisionStack<T extends StackDecision>({
  decisions,
  decide,
  current,
  count,
}: {
  decisions: readonly T[];
  /**
   * Whether the signed-in session that answered is still the one showing. A stack inside a sheet
   * passes it so closing the sheet keeps the result and its Undo; otherwise both end with the
   * stack.
   */
  current?: () => boolean;
  /**
   * Where this card is, such as "2 of 7". Left out, the stack counts what waits; null when a title
   * beside the stack already says it.
   */
  count?: string | null | undefined;
  decide: (decision: T, side: DecisionSide) => Promise<DecisionResult>;
}) {
  const t = useTheme();
  const reduceMotion = useReduceMotion();
  // Answered cards leave the stack at once; the caller's refresh then drops them for good.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const reporting = current ?? (() => mounted.current);
  const keys = decisions.map((decision) => decision.key).join("\n");
  useEffect(() => {
    // Forget answers whose question is gone, so a later question with the same key shows.
    const live = new Set(keys.split("\n"));
    setAnswered((current) => {
      const kept = [...current].filter((key) => live.has(key));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [keys]);
  const waiting = decisions.filter((decision) => !answered.has(decision.key));
  // A refresh may change the order while the person reads or edits a card.
  // Keep that exact revision at the front only while the owner still offers it.
  const [activeKey, setActiveKey] = useState<string>();
  const index = waiting.findIndex((decision) => decision.key === activeKey);
  if (index > 0) waiting.unshift(...waiting.splice(index, 1));
  const top = waiting[0];
  const presented = useRef<T | undefined>(undefined);
  useLayoutEffect(() => {
    presented.current = top;
    setActiveKey(top?.key);
    return () => {
      presented.current = undefined;
    };
  }, [top]);
  const behind = waiting.length - 1;
  const place = count === undefined ? (behind > 0 ? `1 of ${waiting.length}` : null) : count;
  const [drag] = useState(() => new Animated.Value(0));
  const width = useRef(320);
  /** The front card coming forward out of the stack. */
  const [forward] = useState(() => new Animated.Value(1));
  const topKey = top?.key;
  const front = useRef(topKey);
  useLayoutEffect(() => {
    const before = front.current;
    if (before === topKey) return;
    front.current = topKey;
    // The last card may have left the stack sideways; the next one starts in its place.
    drag.setValue(0);
    if (reduceMotion || before === undefined || topKey === undefined) return;
    forward.setValue(0);
    const stop = playMotion(
      Animated.timing(forward, {
        toValue: 1,
        duration: motion.arrive,
        easing: settle,
        // The same card also follows the finger, which the native driver can't.
        useNativeDriver: false,
      }),
      () => forward.setValue(1),
    );
    return () => {
      stop();
      forward.setValue(1);
    };
  }, [topKey, reduceMotion, drag, forward]);

  function hide(key: string, hidden: boolean) {
    if (!mounted.current) return;
    setAnswered((current) => {
      const next = new Set(current);
      if (hidden) next.add(key);
      else next.delete(key);
      return next;
    });
  }
  function restore() {
    if (reduceMotion) drag.setValue(0);
    else Animated.spring(drag, { toValue: 0, useNativeDriver: false }).start();
  }

  async function answer(decision: T, side: DecisionSide) {
    // Animation callbacks can arrive after a refresh or an account change.
    if (
      presented.current?.key !== decision.key ||
      presented.current.workspace !== decision.workspace ||
      presented.current.question !== decision.question ||
      presented.current.detail !== decision.detail ||
      presented.current.reason !== decision.reason ||
      presented.current.yesLabel !== decision.yesLabel ||
      presented.current.noLabel !== decision.noLabel ||
      busy.current ||
      (side === "yes" && presented.current.canYes === false)
    )
      return restore();
    busy.current = true;
    setPending(true);
    const id = actionToast("Saving decision…").loading();
    let result: DecisionResult;
    try {
      result = await decide(decision, side);
    } catch {
      result = { outcome: "unconfirmed" };
    }
    busy.current = false;
    if (mounted.current) setPending(false);
    if (result.outcome === "abandoned" || !reporting()) {
      dismissToast(id);
      return;
    }
    if (result.outcome === "applied") {
      hide(decision.key, true);
      drag.setValue(0);
      const revert = result.undo;
      if (!revert) actionToast(result.title).success({ id });
      else
        confirmWithUndo(
          result.title,
          { id },
          {
            current: reporting,
            revert: async () => {
              const outcome = await revert();
              if (outcome === "undone" && mounted.current) {
                hide(decision.key, false);
                setActiveKey(decision.key);
              }
              return outcome;
            },
          },
        );
      return;
    }
    restore();
    if (result.outcome === "denied")
      actionToast("Decision access required").error({
        id,
        description: "Check your signed-in account and workspace permissions.",
      });
    else if (result.outcome === "partial")
      actionToast(result.title).error({
        id,
        description: "Couldn’t confirm the rest. Check what still waits.",
      });
    else if (result.outcome === "stale")
      actionToast("The decision changed. Check the latest proposal.").info({ id });
    else actionToast("Couldn’t confirm this decision. You can retry.").error({ id });
  }

  /** Moves the card off to the side it was answered on. */
  function leave(side: DecisionSide, then?: () => void) {
    const toValue = (side === "yes" ? 1 : -1) * (width.current + 32);
    playMotion(
      Animated.timing(drag, { toValue, duration: motion.leave, useNativeDriver: false }),
      () => {
        drag.setValue(toValue);
        then?.();
      },
    );
  }
  /** A button answers at once, while the card leaves; if the answer fails the card comes back. */
  function press(decision: T, side: DecisionSide) {
    if (busy.current) return;
    if (!reduceMotion) leave(side);
    void answer(decision, side);
  }

  if (!top) return null;
  const color = top.from ? t.ink : workspaceColor(t, top.workspace);
  const fill = top.from ? t.ink : t[top.workspace];
  const yes = top.yesLabel ?? "Yes";
  const no = top.noLabel ?? "No";
  const canYes = top.canYes !== false;
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      !busy.current && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderMove: (_, g) => drag.setValue(g.dx),
    onPanResponderTerminate: restore,
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) < Math.min(100, width.current * 0.28) || (g.dx > 0 && !canYes))
        return restore();
      const side: DecisionSide = g.dx > 0 ? "yes" : "no";
      if (reduceMotion) return void answer(top, side);
      leave(side, () => void answer(top, side));
    },
  });
  // The tint is a layer over an opaque card so the waiting cards never show through it.
  const tint = drag.interpolate({
    inputRange: [-90, 0, 90],
    outputRange: [withAlpha(t.destructive, 0.14), withAlpha(t.surface, 0), withAlpha(fill, 0.14)],
    extrapolate: "clamp",
  });
  return (
    <View
      style={{ paddingBottom: Math.min(behind, PEEK) * 8 }}
      onLayout={(event) => {
        width.current = event.nativeEvent.layout.width;
      }}
    >
      {waiting
        .slice(1, 1 + PEEK)
        .map((waitingCard, depth) => ({ waitingCard, depth }))
        // The farthest card renders first so the nearer one sits on top of it.
        .reverse()
        .map(({ waitingCard, depth }) => (
          <View
            // Waiting cards are only a sense of depth; their count is read out below.
            key={waitingCard.key}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              left: 13 * (depth + 1),
              right: 13 * (depth + 1),
              height: 40,
              // Each waiting card shows an 8pt edge below the one in front of it.
              bottom: (Math.min(behind, PEEK) - depth - 1) * 8,
              borderRadius: 22,
              backgroundColor: t.canvas,
              boxShadow: `0 0 0 1.5px ${t.canvas}`,
            }}
          >
            <View
              // Darker the farther back it is. A tint over the page keeps the card opaque.
              style={{
                flex: 1,
                borderRadius: 22,
                backgroundColor: withAlpha(t.ink, 0.12 + depth * 0.08),
              }}
            />
          </View>
        ))}
      <Animated.View
        key={top.key}
        {...pan.panHandlers}
        style={{
          paddingHorizontal: 18,
          paddingVertical: spacing.lg,
          borderRadius: CARD_RADIUS,
          backgroundColor: t.surface,
          ...(behind > 0 ? { boxShadow: `0 0 0 1.5px ${t.canvas}` } : {}),
          transform: [
            { translateX: drag },
            { translateY: forward.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
            { scale: forward.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) },
          ],
        }}
      >
        {!reduceMotion && (
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderRadius: CARD_RADIUS,
              backgroundColor: tint,
            }}
          />
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
          <Icon name={top.from?.icon ?? top.workspace} color={color} size={16} />
          <Text style={{ color: t.secondary, fontSize: 14, flex: 1 }}>
            {[top.about ?? top.from?.label ?? workspaceName[top.workspace], top.helper]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          {!!place && <Text style={{ ...tabular, color: t.secondary, fontSize: 14 }}>{place}</Text>}
          {top.menu}
        </View>
        <Text
          accessibilityRole="header"
          accessibilityHint={`Swipe right for ${yes}, left for ${no}. Actions are available.`}
          accessibilityActions={[
            ...(canYes ? [{ name: "yes", label: yes }] : []),
            { name: "no", label: no },
          ]}
          onAccessibilityAction={(event) => {
            const name = event.nativeEvent.actionName;
            if (name === "yes" || name === "no") press(top, name);
          }}
          maxFontSizeMultiplier={1.8}
          style={{
            color: t.ink,
            fontSize: 23,
            fontWeight: "700",
            lineHeight: 28,
            letterSpacing: -0.4,
            marginTop: spacing.sm,
            marginBottom: 4,
          }}
        >
          {top.question}
        </Text>
        {[top.detail, top.reason].map(
          (words, line) =>
            !!words && (
              <Text
                key={line === 0 ? "detail" : "reason"}
                style={{ color: t.secondary, fontSize: 15, lineHeight: 20 }}
              >
                {words}
              </Text>
            ),
        )}
        {!!top.body && <View style={{ marginTop: spacing.sm }}>{top.body}</View>}
        <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
          {(["no", "yes"] as const).map((side) => {
            const label = side === "yes" ? yes : no;
            const disabled = pending || (side === "yes" && !canYes);
            return (
              <Pressable
                key={side}
                accessibilityRole="button"
                accessibilityLabel={`${label}: ${top.question}`}
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => press(top, side)}
                style={{
                  flex: 1,
                  minHeight: 48,
                  paddingHorizontal: spacing.sm,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 24,
                  backgroundColor: side === "yes" ? fill : t.canvas,
                  opacity: side === "yes" && !canYes ? 0.5 : 1,
                }}
              >
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={{
                    color: side === "no" ? t.ink : top.from ? t.canvas : t.white,
                    fontSize: 16,
                    fontWeight: "600",
                    textAlign: "center",
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {top.onAsk && (
          <Pressable
            accessibilityRole="button"
            onPress={top.onAsk}
            style={{ minHeight: 44, marginBottom: -12, justifyContent: "center" }}
          >
            <Text
              style={{ color: t.secondary, fontSize: 15, fontWeight: "500", textAlign: "center" }}
            >
              Ask about this
            </Text>
          </Pressable>
        )}
      </Animated.View>
    </View>
  );
}
