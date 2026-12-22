import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { tabular } from "../../theme";
import type { RitualPalette } from "./ritual-palette";

const RADIUS = 116;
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

export function RitualTimerRing({
  left,
  total,
  palette,
}: {
  left: number;
  total: number;
  palette: RitualPalette;
}) {
  return (
    <View
      accessible
      accessibilityRole="timer"
      accessibilityLabel={`${timerClock(left)} left`}
      style={{ width: 250, height: 250, alignItems: "center", justifyContent: "center" }}
    >
      <Svg
        width={250}
        height={250}
        viewBox="0 0 250 250"
        style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}
      >
        <Circle cx={125} cy={125} r={RADIUS} fill="none" stroke={palette.track} strokeWidth={10} />
        <Circle
          cx={125}
          cy={125}
          r={RADIUS}
          fill="none"
          stroke={palette.orb}
          strokeWidth={10}
          strokeLinecap="round"
          strokeDasharray={`${LENGTH}`}
          strokeDashoffset={LENGTH * (1 - left / total)}
        />
      </Svg>
      <Text
        maxFontSizeMultiplier={1.2}
        style={[
          tabular,
          { color: palette.ink, fontSize: 64, fontWeight: "700", letterSpacing: -2 },
        ]}
      >
        {timerClock(left)}
      </Text>
    </View>
  );
}
