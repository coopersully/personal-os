import type { PropsWithChildren } from "react";
import { Text, View } from "react-native";
import { sectionHeading } from "../../components/fold";
import { Screen } from "../../components/screen";
import { spacing, tabular, useTheme } from "../../theme";

/** A Decisions route. No shell pads or scrolls a page, so each one brings its own frame. */
export function DecisionsPage({
  workspace,
  children,
}: PropsWithChildren<{ workspace: "tasks" | "calendar" | "mail" | "finances" }>) {
  return (
    <Screen refreshScope={["decisions", workspace]}>
      <View style={{ gap: 12 }}>{children}</View>
    </Screen>
  );
}

/** The title of a page about decisions: how many wait, and the good news when none do. */
export function DecisionsTitle({
  count,
  later = 0,
}: {
  count: number;
  /** Questions the person left for another time, so nothing is waiting but not all is decided. */
  later?: number;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={1.6}
        style={{ color: t.ink, fontSize: 28, fontWeight: "700", letterSpacing: -0.6 }}
      >
        {count === 0
          ? later
            ? `${later} left for later`
            : "All decided"
          : `${count} ${count === 1 ? "decision" : "decisions"}`}
      </Text>
      {count === 0 && (
        <Text style={{ color: t.secondary, fontSize: 16, lineHeight: 22 }}>
          {later ? "Nothing else needs you right now." : "I’ll ask when something new needs you."}
        </Text>
      )}
    </View>
  );
}
/** The title of the decisions on a page that is about more than them. */
export function DecisionsHeading({ count, later }: { count: number; later: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: spacing.sm }}>
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={1.6}
        style={[sectionHeading, { color: t.ink, flex: 1 }]}
      >
        Decisions
      </Text>
      <Text maxFontSizeMultiplier={1.6} style={[tabular, { color: t.secondary, fontSize: 15 }]}>
        {count || (later ? `${later} left for later` : null)}
      </Text>
    </View>
  );
}
export const AllDecided = () => <DecisionsTitle count={0} />;
