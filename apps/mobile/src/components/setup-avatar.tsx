import { createContext, type PropsWithChildren, useContext, useEffect } from "react";
import { Image, StyleSheet, View } from "react-native";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import mark from "../../assets/icon.png";

const Position = createContext<SharedValue<number> | null>(null);

/** Keep the mark’s position when navigation replaces a setup page. */
export function SetupAvatarMotion({ children }: PropsWithChildren) {
  const position = useSharedValue(0);
  return <Position.Provider value={position}>{children}</Position.Provider>;
}

export function SetupAvatar({ step }: { step: number }) {
  const position = useContext(Position);
  useEffect(() => {
    if (position) position.value = withTiming(step * 4, { duration: 280 });
  }, [position, step]);
  const movement = useAnimatedStyle(() => ({
    transform: [{ translateX: position ? position.value - 10 : 0 }],
  }));
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.slot}
    >
      <Animated.View style={[styles.art, movement]}>
        <Image accessible={false} source={mark} style={styles.mark} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { width: 84, height: 64, alignItems: "center", justifyContent: "center" },
  art: { width: 64, height: 64, alignItems: "center", justifyContent: "center" },
  mark: { width: 52, height: 52, borderRadius: 12 },
});
