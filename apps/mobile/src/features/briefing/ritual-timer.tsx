import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { tabular } from "../../theme";
import { ritualSheet } from "./ritual-palette";

const RADIUS = 98;
const LENGTH = 2 * Math.PI * RADIUS;

export type RitualTimerState = {
  /** Milliseconds left while paused, or when the run began. */
  left: number;
  /** When it reaches zero, or null while paused. */
  endsAt: number | null;
};

export const timerLeft = ({ left, endsAt }: RitualTimerState, now: number) =>
  Math.max(0, endsAt === null ? left : endsAt - now);

/** "4:05": minutes and seconds left, rounded up so it reads 0:00 only when it is over. */
export function timerClock(left: number) {
  const seconds = Math.ceil(left / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Runs from the clock, not from ticks, so it stays right while the phone is locked. */
export function useRitualTimer(minutes: number) {
  const total = minutes * 60_000;
  const [timer, setTimer] = useState<RitualTimerState>({ left: total, endsAt: null });
  const [now, setNow] = useState(Date.now);
  const left = timerLeft(timer, now);
  const running = timer.endsAt !== null;
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, [running]);
  const over = left === 0;
  useEffect(() => {
    if (!over) return;
    setTimer({ left: 0, endsAt: null });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, [over]);
  const toggle = () => {
    const at = Date.now();
    setNow(at);
    setTimer((current) => {
      const remaining = timerLeft(current, at);
      if (current.endsAt !== null) return { left: remaining, endsAt: null };
      return { left: remaining, endsAt: at + (remaining || total) };
    });
  };
  const label = running ? "Pause" : over ? "Again" : left === total ? "Start" : "Resume";
  return { left, total, label, toggle };
}

/** The whole ring starts and pauses it, so the thumb never has to aim. */
export function RitualTimerRing({
  left,
  total,
  label,
  onPress,
}: {
  left: number;
  total: number;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${timerClock(left)} left. ${label}`}
      onPress={onPress}
      style={{
        width: 220,
        height: 220,
        alignSelf: "center",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Svg
        width={220}
        height={220}
        style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}
      >
        <Circle
          cx={110}
          cy={110}
          r={RADIUS}
          fill="none"
          stroke={ritualSheet.back}
          strokeWidth={16}
        />
        <Circle
          cx={110}
          cy={110}
          r={RADIUS}
          fill="none"
          stroke={ritualSheet.accent}
          strokeWidth={16}
          strokeLinecap="round"
          strokeDasharray={`${LENGTH}`}
          strokeDashoffset={LENGTH * (1 - left / total)}
        />
      </Svg>
      <Text
        maxFontSizeMultiplier={1.2}
        style={[
          tabular,
          { color: ritualSheet.ink, fontSize: 50, fontWeight: "700", letterSpacing: -2 },
        ]}
      >
        {timerClock(left)}
      </Text>
      <Text maxFontSizeMultiplier={1.2} style={{ color: ritualSheet.secondary, fontSize: 15 }}>
        {label === "Pause" ? "Tap to pause" : "Tap to start"}
      </Text>
    </Pressable>
  );
}
