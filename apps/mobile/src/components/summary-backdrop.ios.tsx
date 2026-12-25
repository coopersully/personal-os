import { BlurView } from "expo-blur";
import { StyleSheet, View } from "react-native";
import { useTheme, withAlpha } from "../theme";
import { useReduceTransparency } from "./reduce-transparency";

/** Blurs a page behind its summary, washed with the page color so the words stay easy to read. */
export function SummaryBackdrop() {
  const t = useTheme();
  const solid = useReduceTransparency();
  return (
    <>
      {!solid && (
        <BlurView
          pointerEvents="none"
          intensity={50}
          tint={t.dark ? "dark" : "light"}
          style={StyleSheet.absoluteFill}
        />
      )}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: solid ? t.canvas : withAlpha(t.canvas, 0.6) },
        ]}
      />
    </>
  );
}
