import { useWindowDimensions, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { popStep, step } from "../../components/drawing-steps";
import { pictureWidth } from "../../components/picture";
import { localMinuteAt } from "../calendar/logic";

export type ArcEvent = { key: string; startsAt: string; endsAt: string; color: string };

const height = 100;
const side = 22;
/** The hours the page draws, and the sun's part of them, in minutes. A picture, not a forecast. */
const day = { from: 6 * 60, to: 22 * 60, set: 20 * 60 };
const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));
const x = (minute: number) =>
  side +
  ((clamp(minute, day.from, day.to) - day.from) / (day.to - day.from)) * (pictureWidth - side * 2);
const y = (minute: number) =>
  84 - 46 * Math.sin(Math.PI * clamp((minute - day.from) / (day.set - day.from), 0, 1));

const path = Array.from({ length: 29 }, (_, index) => {
  const minute = day.from + index * 30;
  return `${index ? "L" : "M"}${x(minute).toFixed(1)} ${y(minute).toFixed(1)}`;
}).join(" ");

function Events({ events, timeZone }: { events: readonly ArcEvent[]; timeZone: string }) {
  const progress = useDrawing("today events");
  return events.map((event, index) => {
    const start = localMinuteAt(new Date(event.startsAt), timeZone);
    const length = (Date.parse(event.endsAt) - Date.parse(event.startsAt)) / 60_000;
    const left = x(start);
    const width = Math.max(9, x(start + length) - left);
    const from = 0.1 + 0.4 * (index / Math.max(1, events.length));
    const tall = 30 * popStep(progress, from, from + 0.4);
    return (
      <Rect
        key={event.key}
        x={Math.min(left, pictureWidth - side - width)}
        y={height - tall}
        width={width}
        // The page covers the foot of each one, so only its top is round.
        height={tall + 8}
        rx={6}
        fill={event.color}
      />
    );
  });
}

/**
 * The day across the foot of the sky: the sun where the day is now, and what is still on the
 * calendar standing on the horizon. The sentence and the rows say the same, so VoiceOver skips it.
 */
export function TodayArc({
  events,
  timeZone,
  night,
  ink,
  now,
}: {
  events: readonly ArcEvent[];
  timeZone: string;
  night: boolean;
  ink: string;
  now: Date;
}) {
  const { width } = useWindowDimensions();
  const scale = Math.min(width / pictureWidth, 1.4);
  const progress = useDrawing("today sun");
  const travel = step(progress, 0, 0.9);
  const minute = localMinuteAt(now, timeZone);
  // The sun climbs from the morning to now; the moon comes up where it stands.
  const at = day.from + (clamp(minute, day.from, day.set) - day.from) * travel;
  return (
    <View
      testID="today-arc"
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      // Down to the page's rounded top edge, which the header runs 26 points behind.
      style={{ marginHorizontal: -18, marginBottom: -18, marginTop: -8, alignItems: "center" }}
    >
      <Svg width={width} height={height * scale} viewBox={`0 0 ${pictureWidth} ${height}`}>
        <Path
          d={path}
          fill="none"
          stroke={ink}
          strokeOpacity={0.34}
          strokeWidth={2}
          strokeDasharray="0.1 8"
          strokeLinecap="round"
        />
        {night ? (
          <Circle cx={344} cy={48 + (1 - travel) * 40} r={13} fill="#ffe9b0" />
        ) : (
          <>
            <Circle cx={x(at)} cy={y(at)} r={25} fill="#ffffff" opacity={0.42} />
            <Circle cx={x(at)} cy={y(at)} r={14} fill="#ffb02e" />
          </>
        )}
        {events.length > 0 && <Events events={events} timeZone={timeZone} />}
      </Svg>
    </View>
  );
}
