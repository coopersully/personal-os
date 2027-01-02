import { type ComponentProps, useLayoutEffect, useRef } from "react";
import { useCardSwipe } from "./card-swipe";
import { DecisionCard, type DecisionSide } from "./decision-card";

/**
 * A decision card whose page carries out the answer itself, outside a `DecisionStack`. It swipes the
 * same way. `onAnswer` settles once the answer is known, and a card that is still asked then comes back.
 */
export function SwipeCard({
  onAnswer,
  onLeave,
  ...card
}: Omit<ComponentProps<typeof DecisionCard>, "swipe" | "forward" | "heading" | "onAnswer"> & {
  onAnswer: (side: DecisionSide) => unknown;
  /** The card is out of sight, while its answer is still being saved. */
  onLeave?: (() => void) | undefined;
}) {
  const { face, disabled = false } = card;
  const mounted = useRef(true);
  const presented = useRef(face.question);
  const { swipe, place, restore, leave, reduceMotion } = useCardSwipe({
    can: { yes: face.canYes !== false, no: !!face.noLabel },
    busy: () => disabled,
    grab: () => {
      const { question } = face;
      return {
        answer: (side) => {
          // The page may have moved on to another question while this card was leaving.
          if (presented.current === question) {
            onLeave?.();
            void answer(side);
          } else restore();
        },
      };
    },
  });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (presented.current === face.question) return;
    presented.current = face.question;
    place();
  }, [face.question, place]);
  async function answer(side: DecisionSide) {
    try {
      await onAnswer(side);
    } finally {
      if (mounted.current) restore();
    }
  }
  return (
    <DecisionCard
      {...card}
      swipe={swipe}
      onAnswer={(side) => {
        if (reduceMotion) onLeave?.();
        else leave(side, onLeave);
        void answer(side);
      }}
    />
  );
}
