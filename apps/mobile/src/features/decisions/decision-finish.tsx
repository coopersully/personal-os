import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { playMotion, settle } from "../../components/motion";
import { createListeners } from "../../lib/listeners";
import { motion, useReduceMotion, useTheme } from "../../theme";
import { cardRadius, lastCardHeight } from "./decision-card";

/** When a decision was last answered here, in any stack. */
let lastAnswer = 0;
const answers = createListeners();
/** For what counts waiting decisions elsewhere, such as the number on the app's icon. */
export const onAnswer = answers.subscribe;
export const noteAnswer = () => {
  lastAnswer = Date.now();
  answers.notify();
};
export const answeredJustNow = (within: number) => Date.now() - lastAnswer < within;
const words = "That was the last one";

/**
 * Whether to say that the last question was just answered. Only an answer does: a question that a
 * refresh takes away leaves without a word. A question that arrives meanwhile takes its place.
 */
export function useFinish(waiting: number, on = true) {
  // Read here rather than from `motionIsStill`, which the Mac app and the browser never set.
  const still = useReduceMotion();
  const [was, setWas] = useState(waiting);
  const [showing, setShowing] = useState(false);
  if (waiting !== was) {
    // Set while rendering, so there is never a frame with nothing between the card and this.
    setWas(waiting);
    setShowing(on && waiting === 0 && !still && answeredJustNow(1_000));
  }
  const over = useCallback(() => setShowing(false), []);
  return { showing, over };
}

/** What takes the last card's place: a ring closes round a check, then the room it took closes. */
export function DecisionsDone({ over }: { over: () => void }) {
  const t = useTheme();
  const [mark] = useState(() => new Animated.Value(0));
  const [room] = useState(() => new Animated.Value(1));
  const [height] = useState(lastCardHeight);
  const end = useRef(over);
  end.current = over;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility?.(words);
  }, []);
  useLayoutEffect(
    () =>
      // One motion, so a tap anywhere ends all of it.
      playMotion(
        Animated.sequence([
          Animated.timing(mark, {
            toValue: 1,
            duration: motion.fill,
            easing: settle,
            useNativeDriver: false,
          }),
          Animated.delay(motion.done),
          Animated.timing(room, {
            toValue: 0,
            duration: motion.arrive,
            easing: settle,
            useNativeDriver: false,
          }),
        ]),
        () => end.current(),
      ),
    [mark, room],
  );
  return (
    <Animated.View
      testID="decisions-done"
      style={{
        height: room.interpolate({ inputRange: [0, 1], outputRange: [0, height] }),
        opacity: room,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          height,
          borderRadius: cardRadius,
          backgroundColor: t.surface,
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
        }}
      >
        <View style={{ width: 76, height: 76, alignItems: "center", justifyContent: "center" }}>
          <Animated.View
            style={{
              position: "absolute",
              width: 76,
              height: 76,
              borderRadius: 38,
              backgroundColor: t.success,
              opacity: mark.interpolate({ inputRange: [0, 1], outputRange: [0, 0.16] }),
              transform: [
                { scale: mark.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
              ],
            }}
          />
          <Animated.View
            style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: t.success,
              opacity: mark.interpolate({
                inputRange: [0, 0.4, 1],
                outputRange: [0, 1, 1],
              }),
              transform: [
                { scale: mark.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) },
              ],
            }}
          >
            <Icon name="save" color={t.white} size={26} />
          </Animated.View>
        </View>
        <Text
          maxFontSizeMultiplier={1.6}
          style={{ color: t.ink, fontSize: 20, fontWeight: "700", letterSpacing: -0.4 }}
        >
          {words}
        </Text>
      </View>
    </Animated.View>
  );
}
