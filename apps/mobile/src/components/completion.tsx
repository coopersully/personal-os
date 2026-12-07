import { type AudioPlayer, createAudioPlayer } from "expo-audio";
import * as Haptics from "expo-haptics";
import { type PropsWithChildren, useEffect } from "react";
import Animated, {
  type EntryExitAnimationFunction,
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import tick from "../../assets/sounds/complete.wav";
import { motion } from "../theme";

/**
 * Completion feedback, the same every time (docs/design/plans/design-cohesion-audit.md):
 * a light haptic the moment the person checks something off, a check that springs in, and the
 * item leaving the list. No confetti, counts or streaks. Haptics follow the system setting and
 * stay on under Reduce Motion, which only removes movement.
 */
export function completionHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  playTick();
}

// One short, soft tick (scripts/generate-completion-sound.py). expo-audio's default audio mode
// respects the silent switch, so there is no in-app sound setting.
let player: AudioPlayer | null | undefined;
function playTick() {
  try {
    player ??= createAudioPlayer(tick);
    player.volume = 0.6;
    void player.seekTo(0);
    player.play();
  } catch {
    // Sound is a courtesy; a device or browser that can't play it still gets the haptic.
    player = null;
  }
}

/** The press-and-fill motion of a completion circle; it springs only when it becomes checked. */
export function CompletionPop({ checked, children }: PropsWithChildren<{ checked: boolean }>) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  useEffect(() => {
    if (!checked || reduced) return;
    scale.value = withSequence(
      withTiming(0.88, { duration: motion.feedback / 2 }),
      withSpring(1, motion.spring),
    );
  }, [checked, reduced, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** Fades and nudges a finished row toward the trailing edge as it leaves. */
const leave: EntryExitAnimationFunction = () => {
  "worklet";
  return {
    initialValues: { opacity: 1, transform: [{ translateX: 0 }] },
    animations: {
      opacity: withTiming(0, { duration: motion.spatial }),
      transform: [{ translateX: withTiming(8, { duration: motion.spatial }) }],
    },
  };
};
const fadeAway: EntryExitAnimationFunction = () => {
  "worklet";
  return {
    initialValues: { opacity: 1 },
    animations: { opacity: withTiming(0, { duration: 120 }) },
  };
};

/**
 * Wraps a list row so it leaves with a short fade and its siblings close the gap. Under Reduce
 * Motion the row only cross-fades and the list snaps into place.
 */
export function LeavingRow({ children }: PropsWithChildren) {
  const reduced = useReducedMotion();
  return (
    <Animated.View
      exiting={reduced ? fadeAway : leave}
      layout={reduced ? undefined : LinearTransition.duration(motion.spatial)}
    >
      {children}
    </Animated.View>
  );
}
