import { type Href, router, Stack } from "expo-router";
import type { PropsWithChildren, ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackLink } from "../../components/back-link";
import { editorActionsOptions } from "../../components/editor-header";
import { FormFeedback, PageProblems, usePressFeedback } from "../../components/feedback-places";
import { KeyboardAvoidingPage } from "../../components/keyboard-avoiding-page";
import { Placeholder } from "../../components/placeholder";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { Screen } from "../../components/screen";
import { spacing, useTheme } from "../../theme";
import { pageSide } from "../tasks/page-parts";

/** The browser and the Mac keep a page's rows together instead of stretching them. */
const webColumn = Platform.OS === "web" && {
  width: "100%" as const,
  maxWidth: 680,
  alignSelf: "center" as const,
};

/**
 * What a page is called, and its "…" menu. On iPhone they go in the native header. In the browser
 * and on the Mac, which have none, they are the page's first row, beside the way back.
 */
export function PageBar({
  title,
  menu = [],
  back = { label: "Agents", href: "/settings/agents" },
}: {
  title: string;
  menu?: readonly RowAction[];
  back?: { label: string; href: string };
}) {
  const t = useTheme();
  if (Platform.OS !== "web")
    return <Stack.Screen options={{ title, ...editorActionsOptions("More", menu, t) }} />;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <BackLink
        label={back.label}
        accessibilityLabel={`Back to ${back.label}`}
        onPress={() => router.push(back.href as Href)}
      />
      <RowActions placement="header" label="More" actions={menu} />
    </View>
  );
}

/** An iPhone page of grouped rows under the native header, with its buttons at the bottom. */
export function PhonePage({
  children,
  footer,
  refreshScope,
  onRefresh,
}: PropsWithChildren<{
  footer?: ReactNode;
  refreshScope?: readonly string[];
  /** The page's own refresh, when a reread isn't enough. */
  onRefresh?: () => Promise<unknown>;
}>) {
  const t = useTheme();
  return (
    <KeyboardAvoidingPage style={{ flex: 1, backgroundColor: t.canvas }}>
      <Screen edgeToEdge refreshScope={refreshScope} onRefresh={onRefresh}>
        <View
          style={[
            { paddingHorizontal: pageSide, paddingVertical: spacing.sm, gap: spacing.md },
            webColumn,
          ]}
        >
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
      style={[
        {
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "flex-end",
          gap: 10,
          paddingHorizontal: pageSide,
          paddingTop: spacing.sm,
          paddingBottom: Math.max(insets.bottom, spacing.lg),
        },
        webColumn,
      ]}
    >
      <FormFeedback>{children}</FormFeedback>
    </View>
  );
}

/** A page's bottom buttons: the quiet one first, the one that moves things on last. */
export function PageButton({
  label,
  primary = false,
  raised = false,
  disabled = false,
  onPress,
}: {
  label: string;
  primary?: boolean;
  /** On a card instead of the page, where the usual fill would not show. */
  raised?: boolean;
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
        backgroundColor: primary ? t.primary : raised ? t.canvas : t.surface,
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
