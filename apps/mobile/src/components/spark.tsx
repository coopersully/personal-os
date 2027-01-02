import { View } from "react-native";
import Svg, { Rect } from "react-native-svg";

const width = 62;
const height = 26;
const gap = 2;

/** One number over time, as small bars beside its amount. A gap is a period nothing is known about. */
export function Spark({
  values,
  color,
  strong,
}: {
  values: readonly (number | null)[];
  color: string;
  /** The bars the row is about. The others are paler. */
  strong: (index: number) => boolean;
}) {
  const most = Math.max(1, ...values.map((value) => value ?? 0));
  // Money can go below zero, and then the bars hang from the line.
  const least = Math.min(0, ...values.map((value) => value ?? 0));
  const scale = height / (most - least);
  const zero = height + least * scale;
  const bar = (width - gap * (values.length - 1)) / values.length;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height}>
        {values.map((value, index) => {
          if (value === null) return null;
          const tall = Math.max(3, Math.abs(value) * scale);
          return (
            <Rect
              // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its place in the row.
              key={index}
              x={index * (bar + gap)}
              y={value < 0 ? Math.min(zero, height - tall) : Math.max(0, zero - tall)}
              width={bar}
              height={tall}
              rx={2}
              fill={color}
              opacity={strong(index) ? 1 : 0.35}
            />
          );
        })}
      </Svg>
    </View>
  );
}
