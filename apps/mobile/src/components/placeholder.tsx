import { View } from "react-native";
import { radius, spacing, useTheme } from "../theme";
import { useWaiting } from "./motion";
import { Pulse } from "./pulse";

/**
 * Stands in for a page's content on its first load, in the content's own shape, so nothing jumps
 * when it arrives; what replaces it arrives with `Arrive`. Later reads keep what is on screen and never show this.
 */
export function Placeholder({
  label = "Loading",
  shape = "rows",
}: {
  label?: string;
  shape?: "rows" | "card";
}) {
  const t = useTheme();
  useWaiting();
  const bar = (width: `${number}%`, height: number) => (
    <View
      key={`${width}-${height}`}
      style={{ width, height, borderRadius: height / 2, backgroundColor: t.line }}
    />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      style={{ alignSelf: "stretch" }}
    >
      <Pulse>
        {shape === "card" ? (
          <View
            style={{
              backgroundColor: t.surface,
              borderRadius: radius.panel,
              padding: spacing.page,
              gap: spacing.md,
            }}
          >
            {[bar("38%", 12), bar("70%", 22), bar("54%", 12)]}
          </View>
        ) : (
          [72, 58, 64].map((width) => (
            <View
              key={width}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.md,
                paddingVertical: spacing.md,
              }}
            >
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: t.line }} />
              <View style={{ flex: 1, gap: spacing.sm }}>
                {[bar(`${width}%`, 13), bar(`${width - 26}%`, 10)]}
              </View>
            </View>
          ))
        )}
      </Pulse>
    </View>
  );
}
