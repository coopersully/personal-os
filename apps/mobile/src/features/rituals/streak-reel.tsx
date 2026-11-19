import { useEffect, useState } from "react";
import { Easing, Text, View } from "react-native";

const height = 56;
const delay = 180;
const duration = 550;
const ease = Easing.bezier(0.22, 1, 0.36, 1);

function useReelProgress(reducedMotion: boolean) {
  const [progress, setProgress] = useState(reducedMotion ? 1 : 0);
  useEffect(() => {
    if (reducedMotion) return;
    const start = performance.now() + delay;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const fraction = Math.min(1, Math.max(0, (performance.now() - start) / duration));
      setProgress(ease(fraction));
      if (fraction < 1) timer = setTimeout(tick, 1000 / 30);
    };
    timer = setTimeout(tick, delay);
    return () => clearTimeout(timer);
  }, [reducedMotion]);
  return progress;
}

function Digit({
  from,
  to,
  color,
  progress,
}: {
  from?: string;
  to: string;
  color: string;
  progress: number;
}) {
  const digitStyle = {
    color,
    height,
    lineHeight: height,
    fontSize: 46,
    fontWeight: "700" as const,
    fontVariant: ["tabular-nums" as const],
    textAlign: "center" as const,
  };
  return (
    <View style={{ width: 31, height, overflow: "hidden" }}>
      <View style={{ transform: [{ translateY: from === to ? 0 : -height * progress }] }}>
        <Text allowFontScaling={false} style={digitStyle}>
          {from ?? " "}
        </Text>
        {from !== to && (
          <Text allowFontScaling={false} style={digitStyle}>
            {to}
          </Text>
        )}
      </View>
    </View>
  );
}

export function StreakReel({
  from,
  to,
  color,
  reducedMotion,
}: {
  from: number;
  to: number;
  color: string;
  reducedMotion: boolean;
}) {
  const progress = useReelProgress(reducedMotion);
  const before = String(reducedMotion ? to : from);
  const after = String(to);
  const label = to === 1 ? "day streak" : "days in a row";
  return (
    <View accessible accessibilityLabel={`${to} ${label}`} style={{ alignItems: "center" }}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ flexDirection: "row" }}
      >
        {Array.from(after, (digit, index) => {
          const place = after.length - index;
          return (
            <Digit
              key={place}
              from={before[before.length - place]}
              to={digit}
              color={color}
              progress={progress}
            />
          );
        })}
      </View>
      <Text style={{ color, fontSize: 16, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}
