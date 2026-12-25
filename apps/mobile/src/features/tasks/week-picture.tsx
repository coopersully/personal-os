import { useId } from "react";
import { View, Text as Words } from "react-native";
import Svg, { Defs, G, LinearGradient, Rect, Stop, Text } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { picturePalette } from "../../components/picture-palette";
import { type WeekDay, weekDayLabel, weekTowers, weekWords } from "./week-load";

export const weekPictureHeight = 246;
const gold = "#ffd98a";

/** A tower's part while the tower has come up by `up` and the part has grown by `share`. */
function risen({ y, height }: { y: number; height: number }, base: number, up: number, share = up) {
  const grown = height * share;
  return { y: base - (base - y - height) * up - grown, height: grown };
}

/** Seven towers, one for each day. White is booked, and gold on top is what the plan would add. */
export function WeekTowers({ days, height }: { days: readonly WeekDay[]; height: number }) {
  const base = height - 50;
  const progress = useDrawing(days.some((day) => day.booked || day.added) ? "week" : "empty week");
  return (
    <>
      {weekTowers(days, { left: 20, step: 51, base, room: base - 14, gap: 4, perHour: 17 }).map(
        ({ date, x, ...tower }, day) => {
          // The week builds from its first day to its last. What the plan adds grows on top.
          const from = day * 0.05;
          const up = step(progress, from, from + 0.45);
          const booked = risen(tower.booked, base, up);
          const added = risen(tower.added, base, up, step(progress, from + 0.25, from + 0.7));
          return (
            <G key={date}>
              {booked.height > 0 && (
                <Rect
                  x={x}
                  y={booked.y}
                  width={42}
                  height={booked.height}
                  rx={Math.min(9, booked.height / 2)}
                  fill="#ffffff"
                  fillOpacity={0.3}
                />
              )}
              {added.height > 0 && (
                <Rect
                  x={x}
                  y={added.y}
                  width={42}
                  height={added.height}
                  rx={Math.min(9, added.height / 2)}
                  fill={gold}
                />
              )}
              <Text
                x={x + 21}
                y={base + 18}
                textAnchor="middle"
                fontSize={12.5}
                fontWeight="500"
                fill="#ffffff"
              >
                {weekDayLabel(date, "short")}
              </Text>
            </G>
          );
        },
      )}
    </>
  );
}

/** The same week as one small card inside a conversation. */
export function WeekCard({ days, title }: { days: readonly WeekDay[]; title: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <View
      accessible
      accessibilityLabel={`${title}. ${weekWords(days)}`}
      style={{ borderRadius: 24, borderCurve: "continuous", overflow: "hidden" }}
    >
      <View style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}>
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 10 10">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset={0} stopColor={picturePalette.tasks.top} />
              <Stop offset={0.7} stopColor="#4318a0" />
              <Stop offset={1} stopColor="#7a44e0" />
            </LinearGradient>
          </Defs>
          <Rect width="10" height="10" fill={`url(#${id})`} />
        </Svg>
      </View>
      <Words
        style={{
          color: "#ffffff",
          fontSize: 16,
          lineHeight: 22,
          fontWeight: "600",
          paddingTop: 16,
          paddingHorizontal: 18,
        }}
      >
        {title}
      </Words>
      <Svg width="100%" height={174} viewBox="0 0 354 174" preserveAspectRatio="xMidYMax meet">
        {weekTowers(days, { left: 18, step: 46, base: 142, room: 128, gap: 3, perHour: 13 }).map(
          ({ date, x, booked, added }) => (
            <G key={date}>
              {booked.height > 0 && (
                <Rect
                  x={x}
                  y={booked.y}
                  width={38}
                  height={booked.height}
                  rx={Math.min(8, booked.height / 2)}
                  fill="#ffffff"
                  fillOpacity={0.32}
                />
              )}
              {added.height > 0 && (
                <Rect
                  x={x}
                  y={added.y}
                  width={38}
                  height={added.height}
                  rx={Math.min(8, added.height / 2)}
                  fill={gold}
                />
              )}
              <Text
                x={x + 19}
                y={160}
                textAnchor="middle"
                fontSize={12}
                fontWeight="500"
                fill="#ffffff"
              >
                {weekDayLabel(date, "narrow")}
              </Text>
            </G>
          ),
        )}
      </Svg>
    </View>
  );
}
