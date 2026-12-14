import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import aura from "../../../assets/welcome-aura.png";
import orb from "../../../assets/welcome-orb.png";
import { GlassButton } from "../../components/glass-button";
import { Icon, type IconName } from "../../components/icons";
import { useTheme } from "../../theme";
import { emailLocked, type MobileSetupStep } from "./setup-progress";

export type Region = Exclude<MobileSetupStep, "welcome">;
export const regions: Record<Region, { label: string; icon: IconName; color: string }> = {
  workspaces: { label: "Your workspaces", icon: "grid", color: "#376ca5" },
  verify_email: { label: "Email verification", icon: "inbox", color: "#376ca5" },
  verify_phone: { label: "Text messages", icon: "comment", color: "#376ca5" },
  accounts: { label: "Mail & calendar accounts", icon: "mail", color: "#376ca5" },
  finances: { label: "Financial accounts", icon: "finances", color: "#377754" },
  ready: { label: "Agent setup", icon: "agentChat", color: "#376ca5" },
};
type Command = {
  hint?: string;
  leading?: ReactNode;
  label: string;
  run?: () => void;
  waiting?: boolean;
  disabled?: boolean;
};
const sky = "#56baff";

export function SetupFrame({
  step,
  contents,
  title,
  backLabel,
  auraTurns,
  pageKey,
  busy,
  primary,
  secondary,
  children,
}: {
  step: MobileSetupStep;
  contents: () => void;
  title?: string;
  backLabel?: string;
  auraTurns: number;
  pageKey?: number;
  busy: boolean;
  primary: Command;
  secondary?: Command;
  children: ReactNode;
}) {
  const t = useTheme(),
    insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const auraStyle = useAnimatedStyle(() => ({
    transform: [
      {
        rotate: withTiming(`${reducedMotion ? 0 : auraTurns * 12}deg`, {
          duration: 350,
          easing: Easing.out(Easing.cubic),
        }),
      },
    ],
  }));
  return (
    <View style={{ flex: 1, backgroundColor: sky, paddingTop: insets.top }}>
      <View style={styles.header}>
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.character}
        >
          <Animated.Image accessible={false} source={aura} style={[styles.art, auraStyle]} />
          <Image accessible={false} source={orb} style={styles.art} />
          <View style={styles.fade} />
        </View>
        {(step !== "welcome" || backLabel) && (
          <GlassButton
            label={backLabel ?? "Back to setup map"}
            icon="chevron"
            style={{ transform: [{ rotate: "180deg" }] }}
            onPress={contents}
            disabled={busy}
          />
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.wordmark}>nohmi</Text>
          <Text accessibilityRole="header" style={styles.heading}>
            {title ?? (step === "welcome" ? "Setup map" : regions[step].label)}
          </Text>
        </View>
      </View>
      <View
        style={{
          flex: 1,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          backgroundColor: t.canvas,
          overflow: "hidden",
        }}
      >
        <ScrollView
          key={step + String(pageKey ?? 0)}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
        <View
          style={[
            styles.footer,
            { borderTopColor: t.line, paddingBottom: Math.max(insets.bottom, 14) },
          ]}
        >
          {secondary && (
            <Pressable
              accessibilityRole="button"
              disabled={busy || secondary.disabled}
              accessibilityState={{ disabled: busy || !!secondary.disabled }}
              accessibilityLabel={secondary.label}
              accessibilityHint={secondary.hint}
              onPress={secondary.run}
              style={[
                styles.control,
                { backgroundColor: t.surface, opacity: busy || secondary.disabled ? 0.45 : 1 },
              ]}
            >
              {secondary.leading}
              <Text style={[styles.label, { color: secondary.hint ? t.secondary : t.ink }]}>
                {secondary.label}
              </Text>
            </Pressable>
          )}
          {primary.waiting ? (
            <View
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={primary.label}
              style={styles.control}
            >
              <ActivityIndicator color={t.secondary} />
              <Text style={[styles.label, { color: t.secondary }]}>{primary.label}</Text>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={busy || primary.disabled}
              accessibilityState={{ disabled: busy || !!primary.disabled }}
              onPress={primary.run}
              style={[
                styles.control,
                {
                  marginLeft: "auto",
                  flexDirection: "row",
                  gap: 8,
                  backgroundColor: "#005be6",
                  opacity: busy || primary.disabled ? 0.45 : 1,
                },
              ]}
            >
              {primary.leading}
              <Text style={styles.label}>{primary.label}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}
export function SetupMap({
  order,
  done,
  onSelect,
}: {
  order: Region[];
  done: Record<Region, boolean>;
  onSelect: (region: Region) => void;
}) {
  const t = useTheme();
  return (
    <View>
      <Text style={{ fontSize: 15, lineHeight: 21, color: t.secondary, marginBottom: 14 }}>
        choose a workspace first, or open any available step.
      </Text>
      {order.map((id, i) => {
        const r = regions[id];
        const locked = emailLocked(id, done.verify_email);
        const status = locked
          ? "Verify email to unlock"
          : done[id]
            ? "Complete"
            : id === "workspaces"
              ? "Required"
              : id === "verify_phone"
                ? "Optional"
                : "To do";
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            disabled={locked}
            accessibilityState={{ disabled: locked }}
            accessibilityLabel={`${r.label}, ${status}`}
            onPress={() => onSelect(id)}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
              minHeight: 68,
              opacity: locked ? 0.65 : pressed ? 0.65 : 1,
            })}
          >
            <View
              style={{
                width: 44,
                alignSelf: "stretch",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {i > 0 && <View style={[styles.track, { top: 0, backgroundColor: t.line }]} />}
              {i < order.length - 1 && (
                <View style={[styles.track, { bottom: 0, backgroundColor: t.line }]} />
              )}
              <View style={[styles.node, { backgroundColor: t.surface, borderColor: r.color }]}>
                <Icon name={r.icon} size={22} color={t.dark ? t.ink : r.color} />
              </View>
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>{r.label}</Text>
              <Text style={{ color: t.secondary, fontSize: 13 }}>{status}</Text>
            </View>
            <Icon
              name={locked ? "disconnected" : done[id] ? "check" : "chevron"}
              color={done[id] ? t.success : t.secondary}
              size={20}
            />
          </Pressable>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 18,
  },
  character: {
    position: "absolute",
    right: 12,
    bottom: 0,
    width: 110,
    height: 67,
    overflow: "hidden",
  },
  art: { position: "absolute", width: 110, height: 110 },
  fade: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    experimental_backgroundImage: `linear-gradient(90deg, ${sky} 0%, ${sky}aa 23%, ${sky}00 72%)`,
  },
  wordmark: { fontWeight: "700", color: "#244760", fontSize: 14 },
  heading: { fontWeight: "700", fontSize: 26, color: "#102d46", letterSpacing: -0.8 },
  body: { padding: 20, gap: 14 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  control: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    borderRadius: 26,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  label: { flexShrink: 1, fontSize: 16, fontWeight: "600", color: "white", textAlign: "center" },
  track: { position: "absolute", width: 2, height: "50%" },
  node: {
    borderWidth: 1,
    borderRadius: 22,
    height: 44,
    width: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
