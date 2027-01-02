import { View } from "react-native";
import { Pulse } from "../../components/pulse";
import { mixed, spacing, useTheme } from "../../theme";
import { cardHeight, cardRadius, type DecisionWorkspace } from "./decision-card";

/** A question that surely comes but isn't read yet, in the shape and color of its card. */
export function CardWaiting({ workspace }: { workspace: DecisionWorkspace }) {
  const t = useTheme();
  const line = mixed(t.canvas, t[workspace], t.dark ? 0.34 : 0.16);
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: height / 2, backgroundColor: line }} />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading the next decision"
      accessibilityState={{ busy: true }}
      style={{
        height: cardHeight,
        padding: spacing.lg,
        borderRadius: cardRadius,
        backgroundColor: mixed(t.canvas, t[workspace], t.dark ? 0.2 : 0.07),
      }}
    >
      <Pulse>
        <View style={{ gap: spacing.md }}>
          {bar("34%", 14)}
          <View style={{ height: 84, borderRadius: 18, backgroundColor: line }} />
          {bar("78%", 20)}
          {bar("56%", 14)}
        </View>
      </Pulse>
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        {["no", "yes"].map((side) => (
          <View
            key={side}
            style={{ flex: 1, height: 48, borderRadius: 24, backgroundColor: line }}
          />
        ))}
      </View>
    </View>
  );
}
