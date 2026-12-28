import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { usePressFeedback } from "../../components/feedback-places";
import { GuidedSetupPage } from "../../components/guided-setup-page";
import { SetupAvatarMotion } from "../../components/setup-avatar";
import { spacing, useTheme, workspaceColor } from "../../theme";

/** Finances' setup colours: a mint field behind the Finances green. */
export const financeSetupAccent = "#a8e3c2";
export const financeSetupPrimary = "#007f3d";
export const financeSetupInk = (theme: ReturnType<typeof useTheme>) =>
  workspaceColor(theme, "finances");
export const financeSetupTint = (theme: ReturnType<typeof useTheme>) =>
  theme.dark ? `${financeSetupInk(theme)}1f` : `${financeSetupAccent}55`;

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
  children: ReactNode;
};
export function Page({ children, ...props }: PageProps) {
  return (
    <SetupAvatarMotion>
      <GuidedSetupPage
        {...props}
        accent={financeSetupAccent}
        primaryColor={financeSetupPrimary}
        hideHeader
      >
        <View style={{ gap: spacing.lg }}>{children}</View>
      </GuidedSetupPage>
    </SetupAvatarMotion>
  );
}
export function Lead({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Text style={{ color: t.ink, fontSize: 22, fontWeight: "700", letterSpacing: -0.4 }}>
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
      <Text
        style={{ color: onPress ? financeSetupInk(t) : t.ink, fontSize: 16, fontWeight: "600" }}
      >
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
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        minHeight: 44,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1.5,
        borderColor: selected ? financeSetupInk(t) : t.line,
        backgroundColor: selected ? financeSetupTint(t) : "transparent",
      }}
    >
      <Text
        style={{
          color: selected ? financeSetupInk(t) : t.ink,
          textAlign: "center",
          fontSize: 15,
          lineHeight: 20,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  const feedback = usePressFeedback(label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: feedback.busy, busy: feedback.busy }}
      aria-busy={feedback.busy}
      disabled={feedback.busy}
      onPress={feedback.press(onPress)}
      style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
    >
      <Text style={{ color: financeSetupInk(t), fontSize: 15, fontWeight: "600" }}>
        {feedback.label}
      </Text>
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
        borderColor: selected ? financeSetupPrimary : t.line,
        backgroundColor: selected ? financeSetupPrimary : "transparent",
      }}
    >
      <Text style={{ color: selected ? "#ffffff" : t.ink, fontSize: 15, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}
