import type { PropsWithChildren, ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FormFeedback, PageProblems, usePressFeedback } from "../../components/feedback-places";
import { KeyboardAvoidingPage } from "../../components/keyboard-avoiding-page";
import { Placeholder } from "../../components/placeholder";
import { Screen } from "../../components/screen";
import { spacing, useTheme } from "../../theme";
import { pageSide } from "../tasks/page-parts";

/** An iPhone page of grouped rows under the native header, with its buttons at the bottom. */
export function PhonePage({
  children,
  footer,
  refreshScope,
}: PropsWithChildren<{ footer?: ReactNode; refreshScope?: readonly string[] }>) {
  const t = useTheme();
  return (
    <KeyboardAvoidingPage style={{ flex: 1, backgroundColor: t.canvas }}>
      <Screen edgeToEdge refreshScope={refreshScope}>
        <View style={{ paddingHorizontal: pageSide, paddingVertical: spacing.sm, gap: spacing.md }}>
          <PageProblems />
          {children}
        </View>
      </Screen>
      {footer && <PageFooter>{footer}</PageFooter>}
    </KeyboardAvoidingPage>
  );
}

/** The buttons under a page, clear of the home indicator. */
export function PageFooter({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "flex-end",
        gap: 10,
        paddingHorizontal: pageSide,
        paddingTop: spacing.sm,
        paddingBottom: Math.max(insets.bottom, spacing.lg),
      }}
    >
      <FormFeedback>{children}</FormFeedback>
    </View>
  );
}

/** A page's bottom buttons: the quiet one first, the one that moves things on last. */
export function PageButton({
  label,
  primary = false,
  disabled = false,
  onPress,
}: {
  label: string;
  primary?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const feedback = usePressFeedback(label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || feedback.busy, busy: feedback.busy }}
      aria-busy={feedback.busy}
      disabled={disabled || feedback.busy}
      onPress={feedback.press(onPress)}
      style={({ pressed }) => ({
        minHeight: 52,
        borderRadius: 26,
        paddingHorizontal: 24,
        paddingVertical: spacing.sm,
        justifyContent: "center",
        backgroundColor: primary ? t.primary : t.surface,
        opacity: disabled || feedback.busy ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <Text
        maxFontSizeMultiplier={1.6}
        style={{ color: primary ? t.onPrimary : t.ink, fontSize: 17, fontWeight: "600" }}
      >
        {feedback.label}
      </Text>
    </Pressable>
  );
}

/** Small print under a group. */
export function PageNote({ text }: { text: string }) {
  const t = useTheme();
  return <Text style={{ color: t.secondary, fontSize: 13, lineHeight: 18 }}>{text}</Text>;
}

/** What stands in for a page's rows until they arrive, or a way to ask again. */
export function LoadState({
  query,
  label,
}: {
  query: { isError: boolean; refetch: () => unknown };
  label: string;
}) {
  if (!query.isError) return <Placeholder label={label} />;
  return (
    <View style={{ alignItems: "flex-end" }}>
      <PageButton label="Try again" onPress={() => void query.refetch()} />
    </View>
  );
}
