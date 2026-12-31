import { type ComponentRef, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, PanResponder, type Text } from "react-native";
import {
  actionToast,
  confirmWithUndo,
  dismissToast,
  type UndoOutcome,
} from "../../components/action-toast";
import { playMotion, settle } from "../../components/motion";
import { workspaceApp } from "../../navigation/workspace-app";
import { motion, useReduceMotion } from "../../theme";
import {
  DecisionCard,
  type DecisionFace,
  type DecisionSide,
  type WaitingCard,
} from "./decision-card";

export type { DecisionSide, DecisionWorkspace } from "./decision-card";

/** One yes/no question from a workspace, as the shared stack shows it. */
export type StackDecision = DecisionFace & {
  /** Stable for this revision of the question; an answered key stays hidden until it changes. */
  key: string;
  /** The owner reports what happened itself, or the page already shows it. */
  quiet?: boolean;
  /** Both answers open something first, so the card waits where it is and takes no swipe. */
  still?: boolean;
};
/** A question that carries its own answer, for a stack made of several owners' questions. */
export type OwnDecision = StackDecision & {
  decide: (side: DecisionSide) => Promise<DecisionResult>;
};
/**
 * When the last answer was given, until VoiceOver has moved on from it. The pressed button leaves with
 * its card, and the next question is often another owner's stack, so this is shared between them.
 */
let answeredAt = 0;
const justAnswered = () => Date.now() - answeredAt < 5_000;

/** The question already in sight under a card that left, which has no way left to come forward. */
let uncovered: string | undefined;

/** Answers a stack of `OwnDecision`s. */
export const decideOwn = (decision: OwnDecision, side: DecisionSide) => decision.decide(side);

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
  /** The server says why it can't be answered any more. */
  | { outcome: "refused"; title: string }
  | { outcome: "stale" | "denied" | "unconfirmed" | "abandoned" };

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
  behind = [],
  enters = false,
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
  /** Questions that come after these but are drawn by another owner. With a `face` the next one
   * already shows under the last of these. */
  behind?: readonly WaitingCard[];
  /** This stack takes over from another owner's, so its first card comes forward too. */
  enters?: boolean;
  decide: (decision: T, side: DecisionSide) => Promise<DecisionResult>;
}) {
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
  const offered = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    // Forget answers whose question is gone, so a later question with the same key shows.
    const live = new Set(keys.split("\n"));
    offered.current = live;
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
  const total = waiting.length + behind.length;
  const after: readonly WaitingCard[] = [
    ...waiting.slice(1).map((face) => ({ ...face, face })),
    ...behind,
  ];
  const place = count === undefined ? (total > 1 ? `1 of ${total}` : null) : count;
  const [drag] = useState(() => new Animated.Value(0));
  const width = useRef(320);
  /** The front card coming forward out of the stack. */
  const [forward] = useState(() => new Animated.Value(1));
  const topKey = top?.key;
  const front = useRef<string | null | undefined>(enters ? null : topKey);
  const heading = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (!topKey || !heading.current || !justAnswered()) return;
    answeredAt = 0;
    AccessibilityInfo.sendAccessibilityEvent?.(heading.current, "focus");
  }, [topKey]);
  useLayoutEffect(() => {
    const before = front.current;
    if (before === topKey) return;
    front.current = topKey;
    // The last card may have left the stack sideways; the next one starts in its place.
    drag.setValue(0);
    const seen = uncovered !== undefined && uncovered === presented.current?.question;
    uncovered = undefined;
    if (reduceMotion || before === undefined || topKey === undefined || seen) return;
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
      // One its owner already took away may be asked again, so it isn't remembered as answered.
      if (hidden && offered.current.has(key)) next.add(key);
      else next.delete(key);
      return next;
    });
  }
  function restore() {
    answeredAt = 0;
    uncovered = undefined;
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
      (side === "yes" ? presented.current.canYes === false : !presented.current.noLabel)
    )
      return restore();
    busy.current = true;
    answeredAt = Date.now();
    setPending(true);
    const id = decision.quiet ? undefined : actionToast("Saving decision…").loading();
    const toast = id === undefined ? {} : { id };
    let result: DecisionResult;
    try {
      result = await decide(decision, side);
    } catch {
      result = { outcome: "unconfirmed" };
    }
    busy.current = false;
    // A slow save still counts as just now, unless the next question already took over.
    if (answeredAt) answeredAt = Date.now();
    if (mounted.current) setPending(false);
    if (result.outcome === "abandoned" || !reporting()) {
      if (id !== undefined) dismissToast(id);
      // Nothing was answered here, so a card that is still being asked comes back.
      if (mounted.current) restore();
      return;
    }
    if (result.outcome === "applied") {
      hide(decision.key, true);
      drag.setValue(0);
      const revert = result.undo;
      if (decision.quiet) return;
      if (!revert) actionToast(result.title).success(toast);
      else
        confirmWithUndo(result.title, toast, {
          current: reporting,
          revert: async () => {
            const outcome = await revert();
            if (outcome === "undone" && mounted.current) {
              hide(decision.key, false);
              setActiveKey(decision.key);
            }
            return outcome;
          },
        });
      return;
    }
    restore();
    if (result.outcome === "denied")
      actionToast("Decision access required").error({
        ...toast,
        description: workspaceApp
          ? "Check your signed-in account and its permissions."
          : "Check your signed-in account and workspace permissions.",
      });
    else if (result.outcome === "partial")
      actionToast(result.title).error({
        ...toast,
        description: "Couldn’t confirm the rest. Check what still waits.",
      });
    else if (result.outcome === "refused") actionToast(result.title).info(toast);
    else if (result.outcome === "stale")
      actionToast("The decision changed. Check the latest proposal.").info(toast);
    else actionToast("Couldn’t confirm this decision. You can retry.").error(toast);
  }

  /** Moves the card off to the side it was answered on. */
  function leave(side: DecisionSide, then?: () => void) {
    uncovered = after[0]?.face?.question;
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
    if (!reduceMotion && !decision.still) leave(side);
    void answer(decision, side);
  }

  if (!top) return null;
  const can = { yes: top.canYes !== false, no: !!top.noLabel };
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      !busy.current && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderMove: (_, g) => drag.setValue(g.dx),
    onPanResponderTerminate: restore,
    onPanResponderRelease: (_, g) => {
      const side: DecisionSide = g.dx > 0 ? "yes" : "no";
      if (Math.abs(g.dx) < Math.min(100, width.current * 0.28) || !can[side]) return restore();
      if (reduceMotion) return void answer(top, side);
      leave(side, () => void answer(top, side));
    },
  });
  return (
    <DecisionCard
      key={top.key}
      face={top}
      place={place}
      waiting={after}
      forward={forward}
      heading={heading}
      {...(!top.still && { swipes: true, drag, panHandlers: pan.panHandlers })}
      onLayout={(event) => {
        width.current = event.nativeEvent.layout.width;
      }}
      disabled={pending}
      onAnswer={(side) => press(top, side)}
    />
  );
}
