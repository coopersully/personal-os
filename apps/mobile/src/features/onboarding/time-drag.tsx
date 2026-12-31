import { formatMorningMinute } from "@personal-os/domain";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { NohmiMark } from "../../components/nohmi-mark";
import { withAlpha } from "../../theme";

const white = "#ffffff";
const first = 300;
const last = 600;
const step = 15;
const thumb = 44;
const hours = [5, 6, 7, 8, 9, 10];
const within = (minute: number) => Math.max(first, Math.min(last, minute));

/** The time under a finger `x` along a track `width` wide, in quarter hours. */
export function minuteAt(x: number, width: number) {
  const share = (x - thumb / 2 - 4) / Math.max(1, width - thumb - 8);
  return within(first + Math.round((share * (last - first)) / step) * step);
}

/** The n, dragged along the morning to when the day starts. */
export function TimeDrag({
  minute,
  onChange,
}: {
  minute: number;
  onChange: (minute: number) => void;
}) {
  const [width, setWidth] = useState(0);
  const touch = useRef({ x: 0, y: 0 });
  const words = formatMorningMinute(minute);
  const left = 4 + ((within(minute) - first) / (last - first)) * Math.max(0, width - thumb - 8);
  const nudge = (change: number) => onChange(within(minute + change));
  return (
    <View style={{ gap: 8 }}>
      <Text
        accessible={false}
        maxFontSizeMultiplier={1.1}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{
          color: white,
          fontSize: 72,
          lineHeight: 80,
          fontWeight: "700",
          letterSpacing: -2.5,
          fontVariant: ["tabular-nums"],
        }}
      >
        {words}
      </Text>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Briefing time"
        accessibilityValue={{ text: words }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) =>
          nudge(nativeEvent.actionName === "increment" ? step : -step)
        }
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        // A tap goes there at once. A drag up or down is still the page scrolling.
        onStartShouldSetResponder={() => true}
        onTouchStart={({ nativeEvent: { pageX, pageY } }) => {
          touch.current = { x: pageX, y: pageY };
        }}
        onMoveShouldSetResponder={({ nativeEvent: { pageX, pageY } }) =>
          Math.abs(pageX - touch.current.x) > Math.abs(pageY - touch.current.y)
        }
        onResponderTerminationRequest={() => false}
        onResponderGrant={({ nativeEvent }) => onChange(minuteAt(nativeEvent.locationX, width))}
        onResponderMove={({ nativeEvent }) => onChange(minuteAt(nativeEvent.locationX, width))}
        style={{
          height: thumb + 8,
          borderRadius: 18,
          borderCurve: "continuous",
          backgroundColor: withAlpha(white, 0.14),
        }}
      >
        {/* A child that took the touch itself would measure it from its own edge. */}
        <View pointerEvents="none" style={{ position: "absolute", top: 4, left }}>
          <NohmiMark size={thumb} tile={white} ink="#1e1e22" />
        </View>
      </View>
      <View
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 20 }}
      >
        {hours.map((hour) => (
          <Text key={hour} style={{ color: withAlpha(white, 0.85), fontSize: 14 }}>
            {hour}
          </Text>
        ))}
      </View>
    </View>
  );
}
