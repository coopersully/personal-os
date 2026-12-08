import { Stack as RouterStack } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassButton } from "../../components/glass-button";
import { spacing, useTheme, workspaceColor } from "../../theme";

/** Finances' setup colours: a mint field behind the Finances green. */
export const financeSetupAccent = "#a8e3c2";
export const financeSetupPrimary = "#007f3d";
type Theme = ReturnType<typeof useTheme>;
/** Setup's green for links, marks and selected controls, legible on the canvas in either scheme. */
export const setupTint = (t: Theme) =>
  t.dark ? workspaceColor(t, "finances") : financeSetupPrimary;
/** A faint field of the same green behind a mark or a selected choice. */
export const setupWash = (t: Theme) =>
  t.dark ? `${workspaceColor(t, "finances")}2e` : `${financeSetupAccent}66`;
/** Text on a solid setup tint. */
export const onSetupTint = (t: Theme) => (t.dark ? "#06170e" : "#ffffff");

/** The five chapters of setup, in order. The header names the one the person is in. */
export const setupChapters = ["Accounts", "You", "Money", "Budget", "Finish"] as const;
const chapterOf = (step: string) =>
  step === "connect" || step === "found" || step === "mail" || step.startsWith("account:")
    ? 0
    : step === "about" || step === "goals" || step === "keep"
      ? 1
      : step === "draft" || step === "pay" || step === "bills" || step === "moves"
        ? 2
        : step === "rules" || step === "plan" || step === "track"
          ? 3
          : 4;

/** Where a step sits: its chapter, how far through that chapter, and roughly how long is left. */
export type SetupPlace = { chapter: number; at: number; of: number; minutesLeft: number };
export function setupPlace(steps: readonly string[], active: string): SetupPlace {
  const chapter = chapterOf(active);
  const inChapter = steps.filter((step) => chapterOf(step) === chapter);
  const at = Math.max(inChapter.indexOf(active), 0) + 1;
  const of = Math.max(inChapter.length, 1);
  // About a minute a chapter: enough to say how long is left without counting pages.
  const minutesLeft = Math.max(1, Math.round(setupChapters.length - (chapter + (at - 1) / of)));
  return { chapter, at, of, minutesLeft };
}
export const setupPlaceLabel = (place: SetupPlace) =>
  `${setupChapters[place.chapter]} · ${
    place.minutesLeft > 1 ? `about ${place.minutesLeft} min left` : "about a minute left"
  }`;

/** The setup flow's shared page and controls. */

export type PageProps = {
  step: number;
  title: string;
  back: () => void;
  backLabel: string;
  secondary: () => void;
  secondaryLabel: string;
  next: () => void;
  nextLabel: string;
  disabled?: boolean;
  /** Leaves setup for now. Shown as Later in the header on every step. */
  later?: (() => void) | undefined;
  place?: SetupPlace | undefined;
  children: ReactNode;
};
/**
 * One setup step: where you are and how long is left, the question, then the answer at the
 * bottom. Leaving is always Later in the header, so the footer only holds answers.
 */
export function Page({
  children,
  title,
  back,
  backLabel,
  secondary,
  secondaryLabel,
  next,
  nextLabel,
  disabled = false,
  later,
  place,
}: PageProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const accent = setupTint(t);
  const leaves = secondaryLabel === "Finish later";
  const leave = later ?? (leaves ? secondary : backLabel === "Later" ? back : undefined);
  const side = { paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right };
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: insets.top }}>
      <RouterStack.Screen options={{ headerShown: false }} />
      <View
        testID="tour-header"
        style={[side, { flexDirection: "row", alignItems: "center", paddingTop: spacing.sm }]}
      >
        <View style={{ width: 64, alignItems: "flex-start" }}>
          {backLabel !== "Later" && (
            <GlassButton
              label={backLabel}
              icon="chevron"
              style={{ transform: [{ rotate: "180deg" }] }}
              onPress={back}
            />
          )}
        </View>
        <Text
          numberOfLines={1}
          style={{ flex: 1, textAlign: "center", color: t.secondary, fontSize: 13 }}
        >
          {place ? setupPlaceLabel(place) : ""}
        </Text>
        <View style={{ width: 64, alignItems: "flex-end" }}>
          {leave && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Later"
              accessibilityHint="Leaves setup. Your answers so far are kept."
              onPress={leave}
              hitSlop={8}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: t.secondary, fontSize: 15 }}>Later</Text>
            </Pressable>
          )}
        </View>
      </View>
      {place && (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={`Setup progress: ${setupChapters[place.chapter]}, chapter ${place.chapter + 1} of ${setupChapters.length}`}
          style={[side, { flexDirection: "row", gap: 4, paddingTop: spacing.md }]}
        >
          {setupChapters.map((chapter, index) => (
            <View
              key={chapter}
              style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: t.surface }}
            >
              <View
                style={{
                  height: 3,
                  borderRadius: 2,
                  backgroundColor: accent,
                  width:
                    index < place.chapter
                      ? "100%"
                      : index === place.chapter
                        ? `${Math.round((100 * place.at) / place.of)}%`
                        : "0%",
                }}
              />
            </View>
          ))}
        </View>
      )}
      <ScrollView
        key={title}
        testID="tour-content"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[side, { paddingTop: 28, paddingBottom: 20 }]}
      >
        <View style={{ gap: spacing.lg }}>{children}</View>
      </ScrollView>
      <View
        testID="tour-footer"
        style={[
          side,
          {
            flexDirection: "row",
            gap: 12,
            paddingTop: 12,
            paddingBottom: Math.max(insets.bottom, 14),
          },
        ]}
      >
        {!leaves && (
          <Pressable
            accessibilityRole="button"
            onPress={secondary}
            style={[footerControl, { backgroundColor: t.surface }]}
          >
            <Text style={[footerLabel, { color: t.ink }]}>{secondaryLabel}</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          onPress={next}
          disabled={disabled}
          accessibilityState={{ disabled }}
          style={[footerControl, { backgroundColor: accent, opacity: disabled ? 0.5 : 1 }]}
        >
          <Text style={[footerLabel, { color: onSetupTint(t) }]}>{nextLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
const footerControl = {
  flex: 1,
  minHeight: 50,
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 26,
  padding: 8,
} as const;
const footerLabel = { fontSize: 16, fontWeight: "600", textAlign: "center" } as const;
export function Lead({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={{ color: t.ink, fontSize: 30, lineHeight: 35, fontWeight: "700", letterSpacing: -0.5 }}
    >
      {children}
    </Text>
  );
}
export function Hint({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>{children}</Text>;
}
export function Stack({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={[card(t), { gap: spacing.md }]}>{children}</View>;
}
export function Line({
  title,
  detail,
  value,
  onPress,
}: {
  title: string;
  detail: string;
  value: string;
  onPress?: () => void;
}) {
  const t = useTheme();
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 44 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{title}</Text>
        <Text style={{ color: t.secondary, fontSize: 14, lineHeight: 19 }}>{detail}</Text>
      </View>
      <Text style={{ color: onPress ? setupTint(t) : t.ink, fontSize: 16, fontWeight: "600" }}>
        {value}
      </Text>
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityHint="Fix this amount" onPress={onPress}>
      {body}
    </Pressable>
  ) : (
    body
  );
}
export function YesNo({
  yes,
  no,
  value,
  change,
}: {
  yes: string;
  no: string;
  value: boolean;
  change: (value: boolean) => void;
}) {
  return (
    <View style={{ flexDirection: "row", gap: spacing.sm }}>
      <Choice label={yes} selected={value} onPress={() => change(true)} />
      <Choice label={no} selected={!value} onPress={() => change(false)} />
    </View>
  );
}
export function Choice({
  label,
  selected,
  onPress,
  disabled = false,
  role = "radio",
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  role?: "radio" | "button";
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 44,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1.5,
        borderColor: selected ? setupTint(t) : t.line,
        backgroundColor: selected ? setupWash(t) : "transparent",
      }}
    >
      <Text style={{ color: selected ? setupTint(t) : t.ink, fontSize: 15, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}
export function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
    >
      <Text style={{ color: setupTint(t), fontSize: 15, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}
export const card = (t: ReturnType<typeof useTheme>) => ({
  backgroundColor: t.surface,
  borderRadius: 20,
  padding: spacing.lg,
});

export function Question({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      <View>
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 16, fontWeight: "700" }}>
          {title}
        </Text>
        {detail && <Text style={{ color: t.secondary, fontSize: 14 }}>{detail}</Text>}
      </View>
      {children}
    </View>
  );
}

export function Chips({
  options,
  selected,
  onSelect,
}: {
  options: readonly { key: string; label: string }[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}
    >
      {options.map((option) => (
        <Chip
          key={option.key}
          label={option.label}
          selected={selected === option.key}
          role="radio"
          onPress={() => onSelect(option.key)}
        />
      ))}
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  role = "checkbox",
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  role?: "radio" | "checkbox";
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{
        minHeight: 44,
        paddingHorizontal: 14,
        borderRadius: 22,
        justifyContent: "center",
        borderWidth: 1.5,
        borderColor: selected ? setupTint(t) : t.line,
        backgroundColor: selected ? setupTint(t) : "transparent",
      }}
    >
      <Text style={{ color: selected ? onSetupTint(t) : t.ink, fontSize: 15, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}
