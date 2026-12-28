import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";

/** How far a project is, as a path to its flag. The words beside it say the same. */
export function ProjectPath({
  done,
  total,
  color,
  testID,
}: {
  done: number;
  total: number;
  color: string;
  testID?: string;
}) {
  const share = Math.min(1, Math.max(0, done / total));
  const walked = share * step(useDrawing("project paths"), 0, 0.8);
  const at = { x: 8 + walked * 300, y: 34 - walked * 22 };
  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: "100%", aspectRatio: 318 / 44 }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 318 44">
        <Path
          d="M8 34 L308 12"
          fill="none"
          stroke={color}
          strokeOpacity={0.3}
          strokeWidth={5}
          strokeLinecap="round"
        />
        {walked > 0 && (
          <Path
            d={`M8 34 L${at.x.toFixed(1)} ${at.y.toFixed(1)}`}
            fill="none"
            stroke={color}
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        <Path
          d="M308 20V2h11l-3.500 4.500 3.500 4.500h-11"
          fill={share < 1 ? "none" : color}
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* At the end the flag is filled instead, so nothing covers it. */}
        {share < 1 && (
          <Circle cx={at.x} cy={at.y} r={9} fill={color} stroke="#ffffff" strokeWidth={3} />
        )}
      </Svg>
    </View>
  );
}

/** The same road, wider, across an opened project's sky. */
export function ProjectRoad({ share }: { share: number }) {
  const walked = Math.min(1, Math.max(0, share)) * step(useDrawing("project road"), 0, 0.9);
  const at = roadPoint(walked);
  const part = Array.from({ length: 33 }, (_, index) => roadPoint((walked * index) / 32))
    .map(({ x, y }, index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");
  const road = { fill: "none", stroke: "#ffffff", strokeWidth: 7, strokeLinecap: "round" } as const;
  return (
    <>
      <Path {...road} d="M24 64 C120 60 240 40 356 16" strokeOpacity={0.4} />
      {walked > 0 && <Path {...road} d={part} />}
      <Circle cx={at.x} cy={at.y} r={13} fill="#ffd98a" />
    </>
  );
}
export const roadHeight = 112;
/** The curve above, as one point for a share of the way. */
function roadPoint(share: number) {
  const s = share;
  const at = (a: number, b: number, c: number, d: number) =>
    (1 - s) ** 3 * a + 3 * (1 - s) ** 2 * s * b + 3 * (1 - s) * s ** 2 * c + s ** 3 * d;
  return { x: at(24, 120, 240, 356), y: at(64, 60, 40, 16) };
}
