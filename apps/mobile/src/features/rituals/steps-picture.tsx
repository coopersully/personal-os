import { Circle, Path } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { popStep } from "../../components/drawing-steps";

export const stepsPictureHeight = 96;
const start = { x: 24, y: 62 };
const peak = { x: 195, y: -26 };
const end = { x: 366, y: 62 };

/** Where each step sits on the arc, evenly from one horizon to the other. */
export function stepPoints(count: number) {
  return Array.from({ length: count }, (_, index) => {
    const at = count === 1 ? 0.5 : 0.05 + (0.9 * index) / (count - 1);
    const rest = 1 - at;
    const along = (axis: "x" | "y") =>
      rest * rest * start[axis] + 2 * rest * at * peak[axis] + at * at * end[axis];
    return { x: along("x"), y: along("y") };
  });
}

/** The ritual's path across the sky, with one dot for each step. */
export function StepsArc({ count, ink }: { count: number; ink: string }) {
  const progress = useDrawing("ritual steps");
  return (
    <>
      <Path
        d={`M${start.x} ${start.y} Q${peak.x} ${peak.y} ${end.x} ${end.y}`}
        stroke={ink}
        strokeOpacity={0.3}
        strokeWidth={2.5}
        fill="none"
      />
      {stepPoints(count).map(({ x, y }, index) => (
        <Circle
          key={x}
          cx={x}
          cy={y}
          r={
            (count > 12 ? 5 : 7) *
            popStep(progress, (0.6 * index) / count, (0.6 * index) / count + 0.4)
          }
          fill={ink}
        />
      ))}
    </>
  );
}
