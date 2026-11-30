import { useEffect, useRef } from "react";
import { Animated, Platform, Text, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useTheme } from "../../theme";

export function AgentWaitStatus({
  thinking,
  nextCheck,
}: {
  thinking: boolean;
  nextCheck: string | null;
}) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (Platform.OS === "web" || reduced) return;
    const timing = (toValue: number) =>
      Animated.timing(opacity, {
        toValue,
        duration: 900,
        useNativeDriver: true,
        isInteraction: false,
      });
    const pulse = Animated.loop(Animated.sequence([timing(0.35), timing(1)]));
    pulse.start();
    return () => {
      pulse.stop();
      opacity.setValue(1);
    };
  }, [opacity, reduced]);
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ alignItems: "center", gap: 4, paddingVertical: 8 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Animated.View
          {...(Platform.OS === "web" ? { dataSet: { agentPulse: "" } } : {})}
          style={{
            width: 7,
            height: 7,
            borderRadius: 4,
            backgroundColor: theme.information,
            opacity,
          }}
        />
        <Text style={{ color: theme.secondary, fontSize: 13 }}>
          {thinking ? "Agent is thinking…" : "Waiting for your agent…"}
        </Text>
      </View>
      {nextCheck && <Text style={{ color: theme.secondary, fontSize: 12 }}>{nextCheck}</Text>}
    </View>
  );
}
