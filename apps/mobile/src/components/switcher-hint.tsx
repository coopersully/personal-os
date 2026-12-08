import * as SecureStore from "expo-secure-store";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useTheme } from "../theme";
import { Icon } from "./icons";

/**
 * A one-time pointer at the workspace switcher. It appears on a first sign-in, or when someone
 * comes back after a month without switching workspaces, and goes away for good (another month)
 * the moment they use the switcher, close it, or let it sit for a few seconds.
 */
const KEY = "workspace-switcher-hint-seen";
const QUIET = 30 * 24 * 60 * 60 * 1000;
const VISIBLE_FOR = 9_000;

type State = "unknown" | "show" | "hidden";
let state: State = "unknown";
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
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
    .then((seen) => {
      if (state !== "unknown") return;
      const last = seen ? Date.parse(seen) : Number.NaN;
      set(Number.isNaN(last) || Date.now() - last > QUIET ? "show" : "hidden");
    })
    // Storage that cannot be read never nags: the hint is a nicety.
    .catch(() => set("hidden"));
  return loading;
}

/** Marks the switcher as known; called when it is used, closed, or has been shown long enough. */
export function markSwitcherSeen() {
  if (state === "hidden") return;
  set("hidden");
  void write(new Date().toISOString()).catch(() => {});
}

export function useSwitcherHint() {
  useEffect(() => void load(), []);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state === "show",
  );
}

/** Resets the module for tests. */
export function resetSwitcherHint() {
  state = "unknown";
  loading = null;
}

/** A soft ring around the switcher button while the hint is up. */
export function SwitcherHintRing({ color }: { color: string }) {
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
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ring,
        {
          borderColor: color,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
          transform: [
            { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.35] }) },
          ],
        },
      ]}
    />
  );
}

/** The bubble under the switcher: what it does and how, with a close button. */
export function SwitcherHintBubble({ accent }: { accent: string }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    const show = Animated.timing(enter, {
      toValue: 1,
      duration: reduced ? 0 : 260,
      delay: reduced ? 0 : 500,
      easing: Easing.out(Easing.back(1.4)),
      useNativeDriver: true,
    });
    show.start();
    const timer = setTimeout(markSwitcherSeen, VISIBLE_FOR);
    return () => {
      show.stop();
      clearTimeout(timer);
    };
  }, [enter, reduced]);
  const paper = t.dark ? "#2b2b31" : "#ffffff";
  return (
    <Animated.View
      accessibilityRole="alert"
      style={[
        styles.bubble,
        {
          opacity: enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
          ],
        },
      ]}
    >
      {/* A solid card, not glass: the tip sits over the page title and must stay legible. */}
      <View style={[styles.arrow, { backgroundColor: paper }]} />
      <View style={[styles.material, { backgroundColor: paper }]}>
        <View style={styles.row}>
          <Icon name="grid" size={18} color={accent} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.title, { color: t.ink }]}>Tap here to switch workspaces</Text>
            <Text style={[styles.detail, { color: t.secondary }]}>
              Or hold and slide to jump straight to one.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss workspace tip"
            hitSlop={10}
            onPress={markSwitcherSeen}
            style={styles.close}
          >
            <Icon name="cancel" size={15} color={t.secondary} />
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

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
  bubble: { position: "absolute", top: 60, left: 0, width: 300, zIndex: 20 },
  arrow: {
    position: "absolute",
    top: -5,
    left: 20,
    width: 12,
    height: 12,
    transform: [{ rotate: "45deg" }],
    borderRadius: 2,
  },
  material: {
    borderRadius: 18,
    shadowColor: "#000",
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, paddingRight: 8 },
  title: { fontSize: 14, fontWeight: "600" },
  detail: { fontSize: 12, marginTop: 2 },
  close: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
});
