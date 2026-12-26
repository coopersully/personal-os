import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { spacing, touchTarget, useTheme } from "../theme";
import { Icon } from "./icons";
import { pictureOverlap } from "./picture";
import { roundButtonTone } from "./round-button";
import { SummaryBackdrop } from "./summary-backdrop";
import { useWorkspaceListPadding } from "./workspace-clearance";

/**
 * A page's summary: one sentence, one line and one button over the blurred page. It covers only
 * the sheet under the page's drawing, so the drawing, the header and the bar stay as they are.
 * The header's X (`summaryHeader`) or a tap on the blur dismisses it.
 *
 * Put it after `BehindSummary`, in the same view.
 */
export function SummaryOverlay({
  workspace,
  top,
  title,
  line,
  written,
  action,
  dismiss,
}: {
  workspace: string;
  /** Where the page's sheet starts: the drawing's height less `pictureOverlap`. */
  top: number;
  title: string;
  /** Shown on two lines at most. */
  line?: string | undefined;
  /** When it was written. `open` is for a page that keeps the whole message or older ones. */
  written?: { time: string; open?: { label: string; onPress: () => void } } | undefined;
  action?: { label: string; onPress: () => void } | undefined;
  dismiss: () => void;
}) {
  const t = useTheme();
  const bottom = useWorkspaceListPadding();
  const { fill, ink } = roundButtonTone(t, workspace);
  return (
    <View
      testID="page-summary"
      style={{
        position: "absolute",
        top,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 2,
        overflow: "hidden",
        borderTopLeftRadius: pictureOverlap,
        borderTopRightRadius: pictureOverlap,
      }}
    >
      <SummaryBackdrop />
      {/* It scrolls only when large text makes it taller than the page. */}
      <ScrollView
        bounces={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: bottom }}
      >
        <View style={{ paddingTop: 24, paddingHorizontal: 22 }}>
          <Text
            accessibilityRole="header"
            style={{
              color: t.ink,
              fontSize: 20,
              lineHeight: 25,
              fontWeight: "600",
              letterSpacing: -0.3,
            }}
          >
            {title}
          </Text>
          {!!line && (
            <Text
              numberOfLines={2}
              style={{ color: t.secondary, fontSize: 16, lineHeight: 22, marginTop: 3 }}
            >
              {line}
            </Text>
          )}
          {(written || action) && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                // At the largest text sizes the button goes below the time, not cut off beside it.
                flexWrap: "wrap",
                gap: spacing.md,
                marginTop: spacing.md,
              }}
            >
              {written && (
                <Pressable
                  accessibilityRole={written.open ? "button" : undefined}
                  accessibilityLabel={written.open?.label}
                  disabled={!written.open}
                  onPress={written.open?.onPress}
                  style={({ pressed }) => ({
                    minHeight: touchTarget,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <Icon name="history" size={16} color={t.secondary} />
                  <Text style={{ color: t.secondary, fontSize: 14 }}>{written.time}</Text>
                </Pressable>
              )}
              {action && (
                <Pressable
                  accessibilityRole="button"
                  onPress={action.onPress}
                  style={({ pressed }) => ({
                    marginLeft: "auto",
                    flexShrink: 1,
                    minHeight: touchTarget,
                    borderRadius: touchTarget / 2,
                    paddingHorizontal: 20,
                    paddingVertical: 6,
                    justifyContent: "center",
                    backgroundColor: fill,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  {/* The whole of a name, however large the text. */}
                  <Text
                    style={{ color: ink, fontSize: 16, fontWeight: "600", textAlign: "center" }}
                  >
                    {action.label}
                  </Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
        {/* The X says this to VoiceOver. */}
        <Pressable accessible={false} onPress={dismiss} style={{ flex: 1 }} />
      </ScrollView>
    </View>
  );
}

/**
 * The page while its summary covers it: still drawn, so the blur has something to show, but silent
 * to VoiceOver. Its scroll view should also stop scrolling (`scrollEnabled`) and be at the top.
 */
export function BehindSummary({
  covered,
  whole = false,
  children,
}: {
  covered: boolean;
  /** The summary leaves nothing of the page in view, so nothing in it can be tapped either. */
  whole?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View
      // The browser takes the rows out of reach of the keyboard too.
      ref={(node) => {
        if (Platform.OS === "web")
          (node as unknown as HTMLElement | null)?.toggleAttribute("inert", covered);
      }}
      pointerEvents={covered && whole ? "none" : "auto"}
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
      style={{ flex: 1 }}
    >
      {children}
    </View>
  );
}
