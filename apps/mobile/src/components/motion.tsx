import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AccessibilityInfo, Animated, Easing, Platform, View, type ViewProps } from "react-native";
import { useShown } from "../navigation/shown";
import { motion } from "../theme";

/**
 * Motion that a person can always cut short: a tap anywhere finishes everything that is playing and
 * still does what it was for. Reduce Motion shows each final state at once. The rules are in
 * docs/design/loading-and-motion.md.
 */

/** Nothing moves until the system setting is known. */
let still = true;
export const motionIsStill = () => still;
export function setMotionStill(value: boolean) {
  still = value;
  if (value) finishMotion();
}

const playing = new Set<() => void>();
/** Jumps everything that is playing to its end. */
export function finishMotion() {
  for (const finish of [...playing]) finish();
}

/**
 * Starts an animation that a tap can finish. `finish` puts the final state in place, and runs once
 * whether the animation ended or was cut short. A native-driven value needs more than that; see
 * `FadeIn`. Returns a way to stop it without finishing.
 */
export function playMotion(animation: Animated.CompositeAnimation, finish: () => void) {
  let over = false;
  const end = () => {
    if (over) return false;
    over = true;
    playing.delete(skip);
    return true;
  };
  const skip = () => {
    if (!end()) return;
    animation.stop();
    finish();
  };
  playing.add(skip);
  animation.start(({ finished }) => {
    if (end() && finished) finish();
  });
  return () => {
    if (end()) animation.stop();
  };
}

/** Wraps the app: reads the Reduce Motion setting and lets any touch finish what is playing. */
export function MotionRoot({ children }: PropsWithChildren) {
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (live) setMotionStill(value);
      })
      .catch(() => undefined);
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {
      // A setting change supersedes an outstanding first read.
      live = false;
      setMotionStill(value);
    });
    return () => {
      live = false;
      listener.remove();
    };
  }, []);
  return (
    <View
      style={{ flex: 1 }}
      onStartShouldSetResponderCapture={() => {
        finishMotion();
        // The touch goes on to whatever is under it.
        return false;
      }}
    >
      {children}
    </View>
  );
}

const nativeDriver = Platform.OS !== "web";
/** Quick at first, then slowing into place. */
export const settle = (value: number) => 1 - (1 - value) ** 3;

/** Fades its content in, in place. `delay` is read once, and null means don't play. */
function FadeIn({
  delay,
  style,
  ...props
}: Omit<ViewProps, "style"> & { style?: ViewProps["style"]; delay: () => number | null }) {
  const [value] = useState(() => new Animated.Value(0));
  // A skipped block needs both halves of its end. Once a native animation has moved a view, iOS
  // ignores the opacity and position React gives it, so the value itself has to go to 1. And iOS
  // reports where the animation was stopped a moment later, so the block then lets go of the value.
  const [placed, setPlaced] = useState(false);
  const start = useRef(delay);
  useLayoutEffect(() => {
    const wait = start.current();
    if (wait === null) return setPlaced(true);
    return playMotion(
      Animated.timing(value, {
        toValue: 1,
        delay: wait,
        duration: motion.arrive,
        easing: settle,
        useNativeDriver: nativeDriver,
      }),
      () => {
        value.setValue(1);
        setPlaced(true);
      },
    );
  }, [value]);
  // Solid well before it has settled, so nothing looks blank where the placeholder was.
  const opacity = value.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] });
  return <Animated.View {...props} style={[style, { opacity: placed ? 1 : opacity }]} />;
}

/** Placeholders on screen now, and whether one is being replaced by content in this very commit. */
let waiting = 0;
let arriving = false;
let order = 0;

/** Marks a region as waiting for its first content, for as long as the caller is mounted. */
export function useWaiting() {
  useLayoutEffect(() => {
    waiting += 1;
    return () => {
      waiting -= 1;
      // React removes the old content before it runs the effects of the new, in the same commit.
      arriving = true;
      order = 0;
      queueMicrotask(() => {
        arriving = false;
      });
    };
  }, []);
}

/** Blocks after this one arrive together, so a long page is never waited for. */
const lastStep = 5;
const Arriving = createContext(false);

/**
 * A `View` that arrives when it takes the place of a `Placeholder`, one block after another from the
 * top. Cached content, a refresh and a block inside another arriving block don't move.
 */
export function Arrive({ children, ...props }: ViewProps) {
  const inside = useContext(Arriving);
  // While the content is being rendered, the placeholder it replaces is still on screen.
  const [plays] = useState(() => !still && !inside && waiting > 0);
  if (!plays) return <View {...props}>{children}</View>;
  return (
    <Arriving.Provider value>
      <FadeIn
        {...props}
        delay={() => (arriving ? Math.min(order++, lastStep) * motion.step : null)}
      >
        {children}
      </FadeIn>
    </Arriving.Provider>
  );
}

/** Content that joins a page after it was already there, such as a row a refresh brought. */
export function Arrived({ children, ...props }: ViewProps) {
  const [plays] = useState(() => !still);
  if (!plays) return <View {...props}>{children}</View>;
  return (
    <FadeIn {...props} delay={() => 0}>
      {children}
    </FadeIn>
  );
}

/**
 * A page's key element: the sentence, number or drawing that says what the page is about. It pops
 * into place each time its page is opened, and when its content arrives. It is the one thing that
 * moves on a switch, so a page has one, in at most two parts. `ready` is false while it loads, and
 * `after` holds the second part back a moment. `wide` is for a drawing as wide as the page: it grows
 * up from the ground, so its edges never leave the page's.
 */
export function KeyElement({
  ready = true,
  after = 0,
  wide = false,
  style,
  ...props
}: ViewProps & { ready?: boolean; after?: number; wide?: boolean }) {
  const shown = useShown() && ready;
  const [was, setWas] = useState(false);
  // A new value each time, let go of at the end, for the reason `FadeIn` gives.
  const [value, setValue] = useState<Animated.Value | null>(null);
  if (shown !== was) {
    // Set while rendering, so the page's first frame already has it where it starts from.
    setWas(shown);
    if (shown && !still) setValue(new Animated.Value(0));
  }
  const hold = useRef(after);
  hold.current = after;
  useLayoutEffect(() => {
    if (!value) return;
    const over = () => {
      value.setValue(1);
      setValue((now) => (now === value ? null : now));
    };
    // The hold is part of the animation, not a delay before it. A view whose animation has yet to
    // start shows its final place for a frame or two.
    const total = hold.current + motion.key;
    const pop = Easing.out(Easing.back(2.2));
    return playMotion(
      Animated.timing(value, {
        toValue: 1,
        duration: total,
        easing: (at) => pop(Math.max(0, at * total - hold.current) / motion.key),
        useNativeDriver: nativeDriver,
      }),
      over,
    );
  }, [value]);
  const rise = value ? value.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) : 0;
  const grow = value ? value.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) : 1;
  return (
    <Animated.View
      {...props}
      style={[
        style,
        {
          transformOrigin: wide ? "center bottom" : "left bottom",
          transform: [{ translateY: rise }, wide ? { scaleY: grow } : { scale: grow }],
        },
      ]}
    />
  );
}

/** A mark that pops when `on` turns true, such as the circle of a finished task. */
export function Pop({ on, children, style, ...props }: ViewProps & { on: boolean }) {
  const [scale] = useState(() => (still ? null : new Animated.Value(1)));
  const was = useRef(on);
  useLayoutEffect(() => {
    const turned = on && !was.current;
    was.current = on;
    if (!turned || !scale || still) return;
    scale.setValue(0.6);
    return playMotion(
      Animated.timing(scale, {
        toValue: 1,
        duration: motion.pop,
        easing: Easing.out(Easing.back(3)),
        // It can pop again, so it keeps its value; see `FadeIn` for why that rules out the native driver.
        useNativeDriver: false,
      }),
      () => scale.setValue(1),
    );
  }, [on, scale]);
  return scale ? (
    <Animated.View {...props} style={[style, { transform: [{ scale }] }]}>
      {children}
    </Animated.View>
  ) : (
    <View {...props} style={style}>
      {children}
    </View>
  );
}

/**
 * The filled part of a progress bar. It fills when it takes the place of a `Placeholder`, then moves
 * only when its amount changes.
 */
export function MeterFill({
  percent,
  style,
  testID,
}: {
  percent: number;
  style?: ViewProps["style"];
  testID?: string;
}) {
  // A share of nothing is no share, not a width that isn't a number.
  const share = Math.min(100, Math.max(0, percent || 0));
  const [first] = useState(() => (waiting > 0 ? 0 : share));
  const [level] = useState(() => (still ? null : new Animated.Value(first)));
  const at = useRef(first);
  useEffect(() => {
    if (!level || at.current === share) return;
    at.current = share;
    if (still) return level.setValue(share);
    return playMotion(
      Animated.timing(level, {
        toValue: share,
        duration: motion.fill,
        easing: settle,
        // Width is layout, which the native driver can't move.
        useNativeDriver: false,
      }),
      () => level.setValue(share),
    );
  }, [level, share]);
  return level ? (
    <Animated.View
      testID={testID}
      style={[
        style,
        { width: level.interpolate({ inputRange: [0, 100], outputRange: ["0%", "100%"] }) },
      ]}
    />
  ) : (
    <View testID={testID} style={[style, { width: `${share}%` }]} />
  );
}
