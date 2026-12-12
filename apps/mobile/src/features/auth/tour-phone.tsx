import { useEffect, useRef } from "react";
import { Animated, Image, StyleSheet, View } from "react-native";
import { useTheme } from "../../theme";
import { tourScreens } from "./tour-screens";

// Captures are 393 × 852 points. The bezel and display scale together inside a shorter viewport.
const screenWidth = 393;
const screenHeight = 852;
const bezel = 7;
const bodyWidth = screenWidth + 2 * bezel;
const bodyHeight = screenHeight + 2 * bezel;

export function TourPhone({ page, reduced }: { page: number; reduced: boolean }) {
  const theme = useTheme();
  const screen = tourScreens[page] ?? tourScreens[0];
  const [before, after] = theme.dark ? screen.dark : screen.light;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={screen.description}
      style={[styles.crop, { aspectRatio: bodyWidth / screen.visibleHeight }]}
    >
      <View style={styles.shell}>
        <View style={[styles.display, { backgroundColor: theme.canvas }]}>
          <Image
            accessible={false}
            source={reduced ? after : before}
            resizeMode="contain"
            style={styles.picture}
          />
          {!reduced && <NextFrame source={after} />}
          <View style={styles.island} />
        </View>
      </View>
    </View>
  );
}
function NextFrame({ source }: { source: number }) {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    opacity.setValue(0);
    const transition = Animated.timing(opacity, {
      toValue: 1,
      delay: 1050,
      duration: 550,
      useNativeDriver: true,
    });
    transition.start();
    return () => transition.stop();
  }, [opacity]);
  return (
    <Animated.Image
      accessible={false}
      source={source}
      resizeMode="contain"
      style={[styles.picture, { opacity }]}
    />
  );
}
const styles = StyleSheet.create({
  crop: { alignSelf: "center", width: "100%", maxWidth: 365, overflow: "hidden" },
  shell: {
    width: "100%",
    aspectRatio: bodyWidth / bodyHeight,
    backgroundColor: "#18181b",
    borderRadius: 42,
    borderWidth: 1,
    borderColor: "#66666d",
    alignItems: "center",
    justifyContent: "center",
  },
  display: {
    width: `${(100 * screenWidth) / bodyWidth}%`,
    aspectRatio: screenWidth / screenHeight,
    borderRadius: 36,
    overflow: "hidden",
  },
  picture: { position: "absolute", width: "100%", height: "100%" },
  island: {
    position: "absolute",
    top: "1.1%",
    alignSelf: "center",
    width: "21%",
    aspectRatio: 3.6,
    borderRadius: 20,
    backgroundColor: "#101012",
  },
});
