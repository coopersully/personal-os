import {
  Children,
  isValidElement,
  type PropsWithChildren,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type StyleProp,
  View,
  type ViewStyle,
} from "react-native";
import { radius, spacing, useTheme } from "../theme";

/*
 * The iPhone page load-in contract (docs/design/loading-and-motion.md):
 * - A page's sections rise 8pt and fade in once, staggered 40ms apart, over 240ms.
 * - A section still waiting on data holds a skeleton shaped like the content it stands in for.
 * - When the data arrives, the real content takes the skeleton's place with the same reveal.
 * - Reduce Motion shows sections at once and holds the skeleton still.
 */
const RISE = 8;
const DURATION = 240;
const STAGGER = 40;
/** Sections past this index reveal together, so a long page never waits on its tail. */
const MAX_STAGGER = 6;

let reducedMotion = false;
void AccessibilityInfo.isReduceMotionEnabled?.()
  .then((value) => {
    reducedMotion = value;
  })
  .catch(() => {});
AccessibilityInfo.addEventListener?.("reduceMotionChanged", (value: boolean) => {
  reducedMotion = value;
});

/** Fades and lifts its children in once, on mount. Reduce Motion shows them at once. */
export function Reveal({
  index = 0,
  children,
  style,
}: PropsWithChildren<{ index?: number; style?: StyleProp<ViewStyle> }>) {
  const [reduced] = useState(reducedMotion);
  const progress = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) return;
    Animated.timing(progress, {
      toValue: 1,
      duration: DURATION,
      delay: Math.min(index, MAX_STAGGER) * STAGGER,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [progress, index, reduced]);
  if (reduced) return <View style={style}>{children}</View>;
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [RISE, 0] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Staggers each direct child of a page into view. Fragments and nulls are skipped. */
export function RevealSections({ children }: PropsWithChildren) {
  let index = 0;
  return (
    <>
      {Children.toArray(children).map((child) => {
        if (!isValidElement(child)) return child;
        const at = index++;
        return (
          <Reveal key={child.key ?? at} index={at}>
            {child}
          </Reveal>
        );
      })}
    </>
  );
}

/** Shows a skeleton while pending, then reveals the content in its place. */
export function Loaded({
  pending,
  skeleton = "list",
  rows,
  label,
  children,
}: PropsWithChildren<{
  pending: boolean;
  skeleton?: SkeletonShape;
  rows?: number;
  label?: string;
}>) {
  if (pending) return <Skeleton shape={skeleton} rows={rows} label={label} />;
  return <Reveal>{children}</Reveal>;
}

export type SkeletonShape = "list" | "cards" | "chips" | "text";

/** A placeholder shaped like the content it stands in for, with one slow shared shimmer. */
export function Skeleton({
  shape = "list",
  rows = shape === "chips" ? 4 : 3,
  label = "Loading",
}: {
  shape?: SkeletonShape;
  rows?: number;
  label?: string;
}) {
  const t = useTheme();
  const pulse = useShimmer();
  const fill = { backgroundColor: t.line, opacity: pulse } as const;
  const items = Array.from({ length: rows }, (_, i) => i);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={
        shape === "chips"
          ? { flexDirection: "row", gap: spacing.sm, overflow: "hidden" }
          : { gap: shape === "cards" ? spacing.md : spacing.lg, paddingVertical: spacing.sm }
      }
    >
      {items.map((i) =>
        shape === "chips" ? (
          <Animated.View
            key={i}
            style={[fill, { width: 92 + (i % 2) * 28, height: 34, borderRadius: 17 }]}
          />
        ) : shape === "cards" ? (
          <Animated.View key={i} style={[fill, { height: 96, borderRadius: radius.panel }]} />
        ) : shape === "text" ? (
          <Animated.View
            key={i}
            style={[fill, { height: 14, borderRadius: 7, width: i === rows - 1 ? "62%" : "100%" }]}
          />
        ) : (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
            <Animated.View style={[fill, { width: 36, height: 36, borderRadius: 18 }]} />
            <View style={{ flex: 1, gap: 8 }}>
              <Animated.View
                style={[fill, { height: 14, borderRadius: 7, width: `${72 - (i % 3) * 12}%` }]}
              />
              <Animated.View
                style={[fill, { height: 11, borderRadius: 6, width: `${44 - (i % 2) * 10}%` }]}
              />
            </View>
          </View>
        ),
      )}
    </View>
  );
}

function useShimmer() {
  const value = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (reducedMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(value, {
          toValue: 0.55,
          duration: 700,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [value]);
  return value;
}
