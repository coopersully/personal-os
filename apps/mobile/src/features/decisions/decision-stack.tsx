import {
  type ComponentRef,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AccessibilityInfo, Animated, type Text } from "react-native";
import {
  actionToast,
  confirmWithUndo,
  dismissToast,
  type UndoOutcome,
} from "../../components/action-toast";
import { tick } from "../../components/haptics";
import { playMotion, settle } from "../../components/motion";
import { workspaceApp } from "../../navigation/workspace-app";
import { motion } from "../../theme";
import { useCardSwipe } from "./card-swipe";
import { CardWaiting } from "./card-waiting";
import {
  DecisionCard,
  type DecisionFace,
  type DecisionSide,
  type WaitingCard,
} from "./decision-card";
import { answeredJustNow, DecisionsDone, noteAnswer, useFinish } from "./decision-finish";

export type { DecisionSide, DecisionWorkspace } from "./decision-card";

/** One yes/no question from a workspace, as the shared stack shows it. */
export type StackDecision = DecisionFace & {
  /** Stable for this revision of the question; an answered key stays hidden until it changes. */
  key: string;
  /** The owner reports what happened itself, or the page already shows it. */
  quiet?: boolean;
  /**
   * Both answers, or the one named, open something first, so the card settles back as it opens.
   */
  still?: boolean | DecisionSide;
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

const opens = (decision: StackDecision | undefined, side: DecisionSide) =>
  decision?.still === true || decision?.still === side;

/**
 * The one decision stack every workspace uses (docs/design/decisions.md). The top card asks one
 * yes/no question; the right answer is the main one and the left one is the plain one. An answered
 * card leaves at once and the next can be answered straight away, while the answers are saved one
 * after another behind them. One that isn't saved comes back.
 *
 * Keep the stack mounted while it is empty, and draw what belongs around it with `frame`.
 */
export function DecisionStack<T extends StackDecision>({
  decisions,
  decide,
  current,
  total: known,
  behind = [],
  enters = false,
  finishes = true,
  frame = (stack) => stack,
  onWaiting,
  onLeave,
  onReturn,
}: {
  decisions: readonly T[];
  /**
   * Whether the signed-in session that answered is still the one showing. A stack inside a sheet
   * passes it so closing the sheet keeps the result and its Undo; otherwise both end with the
   * stack.
   */
  current?: () => boolean;
  /** How many wait in all, when more do than were sent here. */
  total?: number | undefined;
  /** Questions that come after these but are drawn by another owner. With a `face` the next one
   * already shows under the last of these. */
  behind?: readonly WaitingCard[];
  /** This stack takes over from another owner's, so its first card comes forward too. */
  enters?: boolean;
  /** False when the page that owns several stacks says itself that the last one is done. */
  finishes?: boolean;
  /** Draws the title and room around the stack. Not called while there is nothing to show. */
  frame?: (stack: ReactNode) => ReactNode;
  /** How many of these still wait, without the ones that were just answered. */
  onWaiting?: ((count: number) => void) | undefined;
  /** An answered card is out of sight, before its answer is saved. */
  onLeave?: ((key: string, side: DecisionSide) => void) | undefined;
  /**
   * That card is asked again: its answer wasn't saved, or it was undone. An owner with more stacks
   * than this one says whether another question stays in front of it.
   */
  onReturn?: ((key: string, undone: boolean) => unknown) | undefined;
  decide: (decision: T, side: DecisionSide) => Promise<DecisionResult>;
}) {
  // Cards that were answered here. The owner's refresh then drops them for good.
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  // The card on its way out, which stays drawn even when its owner drops it meanwhile.
  const [leaving, setLeaving] = useState<T>();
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
    setGone((current) => {
      const kept = [...current].filter((key) => live.has(key));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [keys]);
  const waiting = decisions.filter((decision) => !gone.has(decision.key));
  const left = waiting.length;
  if (leaving && !waiting.some(({ key }) => key === leaving.key)) waiting.unshift(leaving);
  // A refresh may change the order while the person reads or edits a card.
  // Keep that exact revision at the front only while the owner still offers it.
  const [activeKey, setActiveKey] = useState<string>();
  const index = waiting.findIndex((decision) => decision.key === (leaving?.key ?? activeKey));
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
  const report = useRef(onWaiting);
  report.current = onWaiting;
  useLayoutEffect(() => report.current?.(left), [left]);
  const unsent = Math.max(0, (known ?? 0) - decisions.length);
  const total = waiting.length + unsent + behind.length;
  const finish = useFinish(total, finishes);
  const after: readonly WaitingCard[] = [
    ...waiting.slice(1).map((face) => ({ ...face, face })),
    ...behind,
  ];
  const {
    swipe,
    place: placeCard,
    restore: settleBack,
    leave,
    comeBack,
    reduceMotion,
  } = useCardSwipe({
    can: { yes: top?.canYes !== false, no: !!top?.noLabel },
    busy: () => busy.current || !top,
    still: (side) => opens(top, side),
    grab: () => ({
      leaving: uncover,
      answer: (side) => {
        if (top) answer(top, side);
      },
    }),
  });
  /** The front card coming forward out of the stack. */
  const [forward] = useState(() => new Animated.Value(1));
  const topKey = top?.key;
  const front = useRef<string | null | undefined>(enters ? null : topKey);
  /** A card that comes back to the front does so from the side it left on. */
  const returning = useRef<{ key: string; side: DecisionSide } | undefined>(undefined);
  const [room, setRoom] = useState(0);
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
    const back = returning.current;
    returning.current = undefined;
    if (back && back.key === topKey) {
      uncovered = undefined;
      return comeBack(back.side);
    }
    // The last card may have left the stack sideways; the next one starts in its place.
    placeCard();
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
  }, [topKey, reduceMotion, placeCard, comeBack, forward]);

  /** The next question is in sight as soon as this card goes. */
  function uncover() {
    uncovered = after[0]?.face?.question;
  }
  function restore() {
    answeredAt = 0;
    uncovered = undefined;
    settleBack();
  }
  /** Takes an answered card out of the stack, so the next one can be answered. */
  const depart = useCallback(
    (key: string, side: DecisionSide) => {
      answeredAt = Date.now();
      noteAnswer();
      if (mounted.current) {
        setLeaving(undefined);
        // One its owner already took away may be asked again, so it isn't remembered as answered.
        if (offered.current.has(key)) setGone((current) => new Set(current).add(key));
      }
      onLeave?.(key, side);
    },
    [onLeave],
  );
  /** Asks a card again. It comes to the front only when nothing else is being read there. */
  function bringBack(key: string, side: DecisionSide, undone = false) {
    const behindAnother = !undone && !!presented.current;
    if (mounted.current) {
      if (!behindAnother) {
        returning.current = { key, side };
        setActiveKey(key);
      }
      setGone((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
    return onReturn?.(key, undone) === true || behindAnother;
  }

  /** Whether this is still exactly the question in front. */
  const stillAsked = (decision: T, side: DecisionSide) => {
    const shown = presented.current;
    return (
      !busy.current &&
      shown?.key === decision.key &&
      shown.workspace === decision.workspace &&
      shown.question === decision.question &&
      shown.detail === decision.detail &&
      shown.reason === decision.reason &&
      shown.yesLabel === decision.yesLabel &&
      shown.noLabel === decision.noLabel &&
      (side === "yes" ? shown.canYes !== false : !!shown.noLabel)
    );
  };
  /** Answers saved after one another, in the order they were given. */
  const line = useRef<Promise<unknown> | null>(null);

  /** A card that was let go past the point of answering and is now out of sight. */
  function answer(decision: T, side: DecisionSide) {
    // Animation callbacks can arrive after a refresh or an account change.
    if (!stillAsked(decision, side)) return restore();
    if (opens(decision, side)) return void answerInPlace(decision, side);
    depart(decision.key, side);
    void save(decision, side, Promise.resolve());
  }
  /** This touch is the second of two, and the first one answered the card before this one. */
  const early = useRef(false);
  /** A button answers at once, while the card leaves. */
  function press(decision: T, side: DecisionSide) {
    const second = early.current;
    early.current = false;
    if (second || leaving || !stillAsked(decision, side)) return;
    if (opens(decision, side)) return void answerInPlace(decision, side);
    tick();
    if (reduceMotion) return answer(decision, side);
    uncover();
    setLeaving(decision);
    const away = new Promise<void>((resolve) =>
      leave(side, () => {
        depart(decision.key, side);
        resolve();
      }),
    );
    void save(decision, side, away);
  }
  /** The card stays while its answer opens something, and while that is being settled. */
  async function answerInPlace(decision: T, side: DecisionSide) {
    busy.current = true;
    answeredAt = Date.now();
    setPending(true);
    const { result, toast } = await carryOut(decision, side);
    busy.current = false;
    if (mounted.current) setPending(false);
    if (result.outcome === "applied" && reporting()) {
      depart(decision.key, side);
      placeCard();
    } else if (mounted.current) restore();
    tell(decision, side, result, toast);
  }
  async function save(decision: T, side: DecisionSide, away: Promise<void>) {
    const run = () => carryOut(decision, side);
    const work = line.current ? line.current.then(run) : run();
    line.current = work;
    const { result, toast } = await work;
    if (line.current === work) line.current = null;
    // An answer that failed sooner than its card left still brings back the whole card.
    await away;
    const kept = result.outcome === "applied" && reporting();
    const behindAnother = !kept && bringBack(decision.key, side);
    tell(decision, side, result, toast, behindAnother);
  }

  async function carryOut(decision: T, side: DecisionSide) {
    // Someone else may be signed in by the time it is this answer's turn.
    if (current && !current()) return { result: { outcome: "abandoned" } as const, toast: {} };
    const id = decision.quiet ? undefined : actionToast("Saving decision…").loading();
    let result: DecisionResult;
    try {
      result = await decide(decision, side);
    } catch {
      result = { outcome: "unconfirmed" };
    }
    return { result, toast: id === undefined ? {} : { id } };
  }
  /** Says what one answer did. */
  function tell(
    decision: T,
    side: DecisionSide,
    result: DecisionResult,
    toast: { id?: string | number },
    behindAnother = false,
  ) {
    if (result.outcome === "abandoned" || !reporting()) {
      if (toast.id !== undefined) dismissToast(toast.id);
      return;
    }
    if (result.outcome === "applied") {
      const revert = result.undo;
      if (decision.quiet) return;
      if (!revert) actionToast(result.title).success(toast);
      else
        confirmWithUndo(result.title, toast, {
          current: reporting,
          revert: async () => {
            const outcome = await revert();
            if (outcome === "undone") bringBack(decision.key, side, true);
            return outcome;
          },
        });
      return;
    }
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
    else
      actionToast("Couldn’t confirm this decision. You can retry.").error({
        ...toast,
        // With another question in front, the person can't see that this one is back.
        ...(behindAnother && { description: `It comes next: ${decision.question}` }),
      });
  }

  // More wait than were sent here. They are on their way.
  if (!top && unsent) return frame(<CardWaiting workspace={decisions[0]?.workspace ?? "tasks"} />);
  if (!top) return finish.showing ? frame(<DecisionsDone {...finish} />) : null;
  return frame(
    <DecisionCard
      key={top.key}
      face={top}
      place={placeWords(total)}
      waiting={after}
      forward={forward}
      heading={heading}
      swipe={swipe}
      disabled={pending}
      pressed={!!leaving}
      room={{ height: room, measured: (height) => setRoom((most) => Math.max(most, height)) }}
      onTouch={() => {
        early.current = answeredJustNow(motion.double);
      }}
      onAnswer={(side) => press(top, side)}
    />,
  );
}

/** How many questions wait, this one included. One alone needs no count. */
export const placeWords = (total: number, more = false) =>
  total > 1 || more ? `${total}${more ? "+" : ""} left` : null;
