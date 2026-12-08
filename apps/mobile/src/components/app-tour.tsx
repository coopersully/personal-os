import * as SecureStore from "expo-secure-store";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useTheme } from "../theme";
import { Icon, type IconName } from "./icons";

/**
 * A short first-run tour of the workspace header. It appears once on a device, the first time
 * someone signs in, and walks through the switcher, search, the account menu and decisions with
 * Back and Next. Closing it at any step ends the whole tour for good.
 */
const KEY = "personal-os.mobile.app-tour.v1";

export type TourTarget = "switcher" | "search" | "account" | "none";
export const tourSteps: readonly {
  target: TourTarget;
  icon: IconName;
  title: string;
  detail: string;
}[] = [
  {
    target: "switcher",
    icon: "grid",
    title: "Tap here to switch workspaces",
    detail:
      "Move between today, tasks, mail, finances and calendar. Hold and slide to jump straight to one.",
  },
  {
    target: "search",
    icon: "search",
    title: "Search where you are",
    detail: "The bar searches the workspace you’re in, so results stay on topic.",
  },
  {
    target: "account",
    icon: "settings",
    title: "Settings and your agent",
    detail: "Open agent chat, this workspace’s settings, or how your agent works.",
  },
  {
    target: "none",
    icon: "attention",
    title: "Your agent asks, you decide",
    detail:
      "When your agent needs a call from you, it waits on Today and in the workspace it belongs to.",
  },
];

/** null until storage is read, -1 once the tour is over, else the step on screen. */
let step: number | null = null;
const listeners = new Set<() => void>();
const set = (next: number) => {
  step = next;
  for (const listener of listeners) listener();
};
const read = async () => {
  if (Platform.OS === "web") return window.localStorage?.getItem(KEY) ?? null;
  return SecureStore.getItemAsync(KEY);
};
const write = async (value: string) => {
  if (Platform.OS === "web") return window.localStorage?.setItem(KEY, value);
  return SecureStore.setItemAsync(KEY, value);
};
let loading: Promise<void> | null = null;
function load() {
  loading ??= read()
    .then((done) => {
      if (step === null) set(done ? -1 : 0);
    })
    // Storage that cannot be read never nags: the tour is a nicety.
    .catch(() => set(-1));
  return loading;
}

/** Ends the tour at any step; it does not come back on this device. */
export function endTour() {
  if (step === -1) return;
  set(-1);
  void write("done").catch(() => {});
}
export function tourNext() {
  if (step === null || step < 0) return;
  if (step + 1 >= tourSteps.length) endTour();
  else set(step + 1);
}
export function tourBack() {
  if (step !== null && step > 0) set(step - 1);
}
/** Using the thing a step points at counts as having learned it. */
export function tourUsed(target: TourTarget) {
  if (step !== null && step >= 0 && tourSteps[step]?.target === target) tourNext();
}

/** The step on screen, or null when no tour is showing. */
export function useAppTour() {
  useEffect(() => void load(), []);
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => step,
  );
  return current === null || current < 0 ? null : current;
}

/** Resets the module for tests. */
export function resetAppTour() {
  step = null;
  loading = null;
}

/** A soft pulse around the control a step points at. */
export function TourRing({ color, shape = "circle" }: { color: string; shape?: "circle" | "bar" }) {
  const reduced = useReducedMotion();
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return void pulse.setValue(0.5);
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1400,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      { iterations: 3 },
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, pulse]);
  const bar = shape === "bar";
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        bar ? styles.barRing : styles.ring,
        {
          borderColor: color,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, bar ? 0.15 : 0] }),
          transform: bar
            ? []
            : [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.35] }) }],
        },
      ]}
    />
  );
}

/** Where each step's card sits under the header bar, and where its arrow points. */
const placement: Record<TourTarget, { card: object; arrow: object | null }> = {
  switcher: { card: { left: 0 }, arrow: { left: 20 } },
  search: { card: { left: 24 }, arrow: { left: 72 } },
  account: { card: { right: 0 }, arrow: { right: 20 } },
  // Pointing at nothing, the closing step spans the header's width.
  none: { card: { left: 0, right: 0, width: "auto" }, arrow: null },
};

/** The tour card under the header: the step, Back and Next, and a close that ends it all. */
export function TourCard({ index, accent }: { index: number; accent: string }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  // The first card waits a beat for the page to settle; later steps follow at once.
  const first = useRef(true);
  useEffect(() => {
    void index;
    if (reduced) return;
    enter.setValue(0);
    const show = Animated.timing(enter, {
      toValue: 1,
      duration: 240,
      delay: first.current ? 500 : 0,
      easing: Easing.out(Easing.back(1.3)),
      useNativeDriver: true,
    });
    first.current = false;
    show.start();
    return () => show.stop();
  }, [enter, reduced, index]);
  const current = tourSteps[index];
  if (!current) return null;
  const at = placement[current.target];
  const paper = t.dark ? "#2b2b31" : "#ffffff";
  const last = index === tourSteps.length - 1;
  return (
    <Animated.View
      accessibilityRole="alert"
      style={[
        styles.card,
        at.card,
        {
          opacity: enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
          ],
        },
      ]}
    >
      {/* A solid card, not glass: the tour sits over the page title and must stay legible. */}
      {at.arrow && <View style={[styles.arrow, at.arrow, { backgroundColor: paper }]} />}
      <View style={[styles.material, { backgroundColor: paper }]}>
        <View style={styles.row}>
          {/* Icon and close share the title's first line box, so they align with it at any wrap. */}
          <View style={styles.line}>
            <Icon name={current.icon} size={18} color={accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.title, { color: t.ink }]}>{current.title}</Text>
            <Text style={[styles.detail, { color: t.secondary }]}>{current.detail}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="End the tour"
            hitSlop={10}
            onPress={endTour}
            style={[styles.line, styles.close]}
          >
            <Icon name="cancel" size={15} color={t.secondary} />
          </Pressable>
        </View>
        <View style={styles.footer}>
          <View
            accessible
            accessibilityLabel={`Step ${index + 1} of ${tourSteps.length}`}
            style={styles.dots}
          >
            {tourSteps.map((item, i) => (
              <View
                key={item.title}
                style={[
                  styles.dot,
                  { backgroundColor: i === index ? accent : t.line, width: i === index ? 14 : 6 },
                ]}
              />
            ))}
          </View>
          {index > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous tip"
              onPress={tourBack}
              style={styles.button}
            >
              <Text style={[styles.buttonText, { color: t.secondary }]}>Back</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={last ? "Finish the tour" : "Next tip"}
            onPress={tourNext}
            style={[styles.button, styles.primary, { backgroundColor: accent }]}
          >
            <Text style={[styles.buttonText, { color: "#ffffff" }]}>{last ? "Done" : "Next"}</Text>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

const LINE = 20;
const styles = StyleSheet.create({
  ring: {
    position: "absolute",
    width: 42,
    height: 42,
    left: 4,
    top: 4,
    borderRadius: 21,
    borderWidth: 2,
  },
  barRing: {
    position: "absolute",
    top: 1,
    left: 1,
    right: 1,
    bottom: 1,
    borderRadius: 25,
    borderWidth: 2,
  },
  card: { position: "absolute", top: 60, width: 300, zIndex: 20 },
  arrow: {
    position: "absolute",
    top: -5,
    width: 12,
    height: 12,
    transform: [{ rotate: "45deg" }],
    borderRadius: 2,
  },
  material: {
    borderRadius: 18,
    padding: 12,
    paddingRight: 8,
    gap: 10,
    shadowColor: "#000",
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  line: { height: LINE, justifyContent: "center", alignItems: "center" },
  title: { fontSize: 15, lineHeight: LINE, fontWeight: "600" },
  detail: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  close: { width: 28 },
  footer: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 28 },
  dots: { flex: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { height: 6, borderRadius: 3 },
  button: {
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    justifyContent: "center",
  },
  primary: { minWidth: 64, alignItems: "center" },
  buttonText: { fontSize: 14, fontWeight: "600" },
});
