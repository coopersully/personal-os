import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { glassButtonSize } from "../../components/glass-button";
import { PageBarBackdrop } from "../../components/page-bar-backdrop";
import { spacing, useTheme } from "../../theme";

/** How far above Done the icons begin to fade. */
const fade = 56;

/** The icons fade into the page before they reach Done, so it never sits on one. */
export function DoneFade() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="done-fade"
      pointerEvents="none"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        height: Math.max(insets.bottom, spacing.lg) + glassButtonSize.floating + fade,
      }}
    >
      <PageBarBackdrop color={t.canvas} dark={t.dark} overlap={fade - spacing.md} />
    </View>
  );
}
