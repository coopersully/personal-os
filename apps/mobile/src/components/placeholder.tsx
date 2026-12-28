import type { PropsWithChildren } from "react";
import { Text, View } from "react-native";
import { radius, spacing, useTheme } from "../theme";
import { useLongWait } from "./long-wait";
import { useWaiting } from "./motion";
import { Pulse } from "./pulse";

/**
 * Stands in for a page's content on its first load, in the content's own shape, so nothing jumps
 * when it arrives; what replaces it arrives with `Arrive`. Later reads keep what is on screen and
 * never show this. Give it `children` when neither shape is the page's own. The rules are in
 * docs/design/loading-and-motion.md.
 */
export function Placeholder({
  label = "Loading",
  shape = "rows",
  children,
}: PropsWithChildren<{
  label?: string;
  shape?: "rows" | "card";
}>) {
  const t = useTheme();
  useWaiting();
  const long = useLongWait();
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
      accessibilityLabel={long ? `${label}. Still loading…` : label}
      accessibilityState={{ busy: true }}
      style={{ alignSelf: "stretch" }}
    >
      <Pulse>
        {children ? (
          children
        ) : shape === "card" ? (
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
          // A group of rows, the way a page's own list looks.
          <View
            style={{
              backgroundColor: t.surface,
              borderRadius: radius.panel,
              paddingHorizontal: spacing.lg,
            }}
          >
            {[72, 58, 64].map((width) => (
              <View
                key={width}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62 }}
              >
                <View
                  style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: t.line }}
                />
                <View style={{ flex: 1, gap: spacing.sm }}>
                  {[bar(`${width}%`, 13), bar(`${width - 26}%`, 10)]}
                </View>
              </View>
            ))}
          </View>
        )}
      </Pulse>
      {long && (
        // Over the shape, not under it, so what is below it doesn't move.
        <View
          style={{
            position: "absolute",
            bottom: spacing.sm,
            alignSelf: "center",
            borderRadius: radius.panel,
            paddingHorizontal: spacing.md,
            paddingVertical: 4,
            backgroundColor: t.canvas,
          }}
        >
          <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 14 }}>
            Still loading…
          </Text>
        </View>
      )}
    </View>
  );
}
