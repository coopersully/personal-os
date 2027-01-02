import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Animated, type GestureResponderHandlers, PanResponder } from "react-native";
import { tick } from "../../components/haptics";
import { playMotion, settle } from "../../components/motion";
import { motion, useReduceMotion } from "../../theme";
import type { DecisionSide } from "./decision-card";

/** One sideways movement, wherever it comes from: a finger, a held mouse or two fingers on a trackpad. */
export type SwipeGesture = {
  /** False when the card can't be moved now, such as while an answer is being saved. */
  begin: () => boolean;
  /** How far it has gone since it began, to the right when positive. */
  move: (dx: number) => void;
  /** Lets go, and says whether that answered. `speed` is in points per millisecond, signed like `dx`. */
  release: (dx: number, speed: number) => boolean;
};
export type CardSwipe = {
  drag: Animated.Value;
  /** Where the card is out of sight, however wide the page is. */
  exit: number;
  /** Reduce Motion keeps the card level. */
  tilts: boolean;
  gesture: SwipeGesture;
  panHandlers: GestureResponderHandlers;
  onWidth: (width: number) => void;
};

/** On a wide page a card doesn't have to cross all of it to be gone. */
const farthest = 440;
/** How far a card goes before letting go of it answers. */
export const swipeReach = (width: number) => Math.min(100, width * 0.28);

/**
 * Lets a decision card be swiped: it follows the finger, tilts a little, and leaves to the side it was
 * answered on at the speed it was thrown. A side with no answer holds the card back.
 */
export function useCardSwipe({
  can,
  busy,
  still = () => false,
  grab,
}: {
  can: Record<DecisionSide, boolean>;
  busy: () => boolean;
  /** Whether that answer opens something first, so the card settles back as it opens. */
  still?: (side: DecisionSide) => boolean;
  /** Taken as the swipe begins, so it can only ever answer the card it began on. */
  grab: () => { answer: (side: DecisionSide) => void; leaving?: () => void };
}) {
  const reduceMotion = useReduceMotion();
  const [drag] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(320);
  const exit = Math.min(width, farthest) + 32;
  /** On its way out with an answer that has yet to be given, so nothing may take hold of it. */
  const leaving = useRef(false);

  /** Puts a card in place at once, such as the next one. */
  const place = useCallback(() => {
    leaving.current = false;
    drag.setValue(0);
  }, [drag]);
  function restore(speed = 0) {
    leaving.current = false;
    if (reduceMotion) return drag.setValue(0);
    // It slows into place and never swings past it.
    Animated.spring(drag, {
      toValue: 0,
      velocity: speed * 1000,
      stiffness: 260,
      damping: 30,
      mass: 1,
      overshootClamping: true,
      useNativeDriver: false,
    }).start();
  }
  /** Brings a card back from the side it was answered on, because that answer didn't hold. */
  const comeBack = useCallback(
    (side: DecisionSide) => {
      leaving.current = false;
      if (reduceMotion) return drag.setValue(0);
      drag.setValue((side === "yes" ? 1 : -1) * exit);
      playMotion(
        Animated.timing(drag, {
          toValue: 0,
          duration: motion.arrive,
          easing: settle,
          useNativeDriver: false,
        }),
        () => drag.setValue(0),
      );
    },
    [drag, exit, reduceMotion],
  );
  /** Moves the card off to the side it was answered on, no slower than it was thrown. */
  function leave(side: DecisionSide, then?: () => void, from = 0, speed = 0) {
    const toValue = (side === "yes" ? 1 : -1) * exit;
    const left = Math.max(0, exit - Math.abs(from));
    leaving.current = true;
    const thrown = speed ? (left / Math.abs(speed)) * 2 : motion.leave;
    playMotion(
      Animated.timing(drag, {
        toValue,
        duration: Math.max(motion.feedback, Math.min(motion.leave, thrown)),
        easing: settle,
        useNativeDriver: false,
      }),
      () => {
        drag.setValue(toValue);
        leaving.current = false;
        then?.();
      },
    );
  }

  // The gesture outlives a render: a refresh in the middle of a swipe must not drop the card.
  const now = { can, busy, still, grab, width, reduceMotion, restore, leave };
  const latest = useRef(now);
  useLayoutEffect(() => {
    latest.current = now;
  });
  const [{ gesture, panHandlers }] = useState(() => {
    let held: ReturnType<typeof grab> | undefined;
    let ready = false;
    const gesture: SwipeGesture = {
      begin() {
        if (leaving.current || latest.current.busy()) return false;
        held = latest.current.grab();
        ready = false;
        return true;
      },
      move(dx) {
        if (!held) return;
        const { can, width } = latest.current;
        const free = can[dx > 0 ? "yes" : "no"];
        drag.setValue(free ? dx : Math.sign(dx) * Math.min(24, Math.abs(dx) * 0.2));
        const reached = free && Math.abs(dx) >= swipeReach(width);
        if (reached && !ready) tick();
        ready = reached;
      },
      release(dx, speed) {
        const { can, width, still, reduceMotion, restore, leave } = latest.current;
        const card = held;
        held = undefined;
        if (!card) return false;
        const side: DecisionSide = dx > 0 ? "yes" : "no";
        const onward = speed * Math.sign(dx);
        const far = Math.abs(dx) >= swipeReach(width) && onward > -0.3;
        const flicked = Math.abs(dx) >= 32 && onward > 0.5;
        if (!can[side] || !(far || flicked)) {
          restore(can[side] ? speed : 0);
          return false;
        }
        if (still(side) || reduceMotion) {
          restore();
          card.answer(side);
        } else {
          card.leaving?.();
          leave(side, () => card.answer(side), dx, speed);
        }
        return true;
      },
    };
    const { panHandlers } = PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.3 && gesture.begin(),
      onPanResponderMove: (_, g) => gesture.move(g.dx),
      // Once the card moves, the page under it doesn't take the finger back.
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => {
        held = undefined;
        latest.current.restore();
      },
      onPanResponderRelease: (_, g) => gesture.release(g.dx, g.vx ?? 0),
    });
    return { gesture, panHandlers };
  });
  const swipe: CardSwipe = {
    drag,
    exit,
    tilts: !reduceMotion,
    gesture,
    panHandlers,
    // A hidden page measures nothing, and a card is never that narrow.
    onWidth: (measured) => measured > 100 && setWidth(measured),
  };
  return { swipe, place, restore, leave, comeBack, reduceMotion };
}
