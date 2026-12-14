import { type PropsWithChildren, type ReactNode, useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import aura from "../../../assets/welcome-aura.png";
import orb from "../../../assets/welcome-orb.png";
import { useTheme } from "../../theme";

export function WelcomeReveal({
  children,
  actions,
  fullScreen,
  onDismiss,
}: PropsWithChildren<{ actions: ReactNode; fullScreen: boolean; onDismiss: () => void }>) {
  const theme = useTheme();
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [available, setAvailable] = useState(height);
  const [open, setOpen] = useState(false);
  const systemReducedMotion = useReducedMotion();
  const [reduceMotion, setReduceMotion] = useState(systemReducedMotion);
  useEffect(() => {
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => listener.remove();
  }, []);
  const progress = useSharedValue(0);
  const panelHeight = Math.min(
    Math.max(110, available - insets.top - 148),
    Math.max(available * 0.52, 415),
  );
  const orbSize = Math.min(width * 0.91, 430);
  // The card intersects the artwork at 62%. Pin that line as the available header shrinks.
  const heroSpace = available - panelHeight - insets.top - 49;
  const raisedScale = Math.max(0.32, Math.min(0.93, heroSpace / (orbSize * 0.62)));
  const travel = panelHeight + orbSize * 0.1;
  const stageStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * travel }],
  }));
  const depthStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1.035 + (raisedScale - 1.035) * progress.value }],
  }));
  const restingOffset = Math.max(0, available * 0.36 - insets.top - 32);
  const titleStyle = useAnimatedStyle(() => ({
    opacity: 1 - 0.22 * progress.value,
    transform: [
      { translateY: (1 - progress.value) * restingOffset - 4 * progress.value },
      { scale: 1 - 0.5 * progress.value },
    ],
  }));
  const captionStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - progress.value * 2),
    transform: [{ translateY: (1 - progress.value) * restingOffset }],
  }));
  const angle = useSharedValue(0);
  const lastProgress = useSharedValue(0);
  const spin = useFrameCallback(({ timeSincePreviousFrame }) => {
    // Integrate distance in either direction so reversing the card never reverses the light.
    const distance = Math.abs(progress.value - lastProgress.value);
    lastProgress.value = progress.value;
    angle.value =
      (angle.value + Math.min(timeSincePreviousFrame ?? 0, 50) * 0.0048 + distance * 3.2) % 360;
  }, false);
  useEffect(() => {
    lastProgress.value = progress.value;
    spin.setActive(!reduceMotion && !fullScreen);
    return () => spin.setActive(false);
  }, [lastProgress, progress, reduceMotion, spin, fullScreen]);
  const auraStyle = useAnimatedStyle(() => ({ transform: [{ rotate: angle.value + "deg" }] }));
  function reveal(next: boolean) {
    if (!next) {
      Keyboard.dismiss();
      onDismiss();
    }
    setOpen(next);
    const target = next ? 1 : 0;
    progress.value = reduceMotion ? target : withTiming(target, { duration: 420 });
  }
  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetY: open ? 32 : -32,
    failOffsetX: [-48, 48],
    onActivate: () => reveal(!open),
  });
  const handlePan = usePanGesture({
    runOnJS: true,
    activeOffsetY: 32,
    failOffsetX: [-48, 48],
    onActivate: () => reveal(false),
  });
  if (fullScreen)
    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: theme.canvas, paddingTop: insets.top + 16 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 16 }}
        >
          {children}
          <View style={{ marginTop: "auto" }}>{actions}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  return (
    <KeyboardAvoidingView
      style={styles.canvas}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.viewport} onLayout={(e) => setAvailable(e.nativeEvent.layout.height)}>
        <GestureDetector gesture={pan}>
          <Pressable
            accessible={!open}
            accessibilityElementsHidden={open}
            accessibilityRole="button"
            accessibilityLabel="Open sign in and create account"
            accessibilityHint="Tap or swipe up"
            onPress={() => {
              if (!open) reveal(true);
            }}
            style={StyleSheet.absoluteFill}
          />
        </GestureDetector>
        <Animated.Text
          pointerEvents="none"
          accessible
          style={[styles.wordmark, { top: insets.top - 1 }, titleStyle]}
        >
          nohmi
        </Animated.Text>
        <Animated.Text
          accessibilityElementsHidden={open}
          importantForAccessibility={open ? "no-hide-descendants" : "auto"}
          pointerEvents="none"
          style={[styles.caption, { top: insets.top + 53 }, captionStyle]}
        >
          Your mail, tasks, calendar, and finances.
        </Animated.Text>
        <Animated.View
          pointerEvents={open ? "auto" : "none"}
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? "auto" : "no-hide-descendants"}
          style={[styles.stage, { height: panelHeight }, stageStyle]}
        >
          <Animated.View
            pointerEvents="none"
            accessible={false}
            style={[
              styles.character,
              { top: -orbSize * 0.62, width: orbSize, height: orbSize },
              depthStyle,
            ]}
          >
            <Image accessible={false} source={orb} style={styles.layer} />
            <Animated.Image accessible={false} source={aura} style={[styles.layer, auraStyle]} />
          </Animated.View>
          <View style={[styles.card, { backgroundColor: theme.canvas }]}>
            <View pointerEvents="none" style={styles.rim} />
            <GestureDetector gesture={handlePan}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back to welcome"
                onPress={() => reveal(false)}
                style={styles.handleTarget}
              >
                <View style={[styles.handle, { backgroundColor: theme.secondary }]} />
              </Pressable>
            </GestureDetector>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 8 }}
            >
              {children}
              {available < 600 && actions}
            </ScrollView>
            {available >= 600 && (
              <View style={{ paddingBottom: Math.max(insets.bottom, 16) }}>{actions}</View>
            )}
          </View>
        </Animated.View>
      </View>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  canvas: { flex: 1, backgroundColor: "#56baff" },
  viewport: { flex: 1, overflow: "hidden" },
  wordmark: {
    position: "absolute",
    alignSelf: "center",
    color: "#102638",
    fontWeight: "700",
    fontSize: 42,
    zIndex: 1,
    letterSpacing: -2,
  },
  caption: {
    position: "absolute",
    alignSelf: "center",
    textAlign: "center",
    paddingHorizontal: 24,
    fontSize: 14,
    color: "#21445c",
  },
  rim: {
    height: 2,
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundImage:
      "linear-gradient(90deg, transparent, rgba(136,202,247,0.55), rgba(196,232,255,0.8), rgba(136,202,247,0.55), transparent)",
  },
  stage: { position: "absolute", bottom: 0, width: "100%" },
  character: { transformOrigin: "50% 62%", position: "absolute", alignSelf: "center" },
  layer: { position: "absolute", width: "100%", height: "100%" },
  card: { flex: 1, borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: "hidden" },
  handleTarget: { height: 44, alignItems: "center", justifyContent: "center" },
  handle: { width: 34, height: 4, borderRadius: 2, opacity: 0.45 },
});
