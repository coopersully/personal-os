import { Circle, G, Path, Text } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { popStep, step } from "../../components/drawing-steps";
import { archStones } from "./picture-logic";

/** Tall enough that the lowest stones stand clear of the page below. */
export const archHeight = 234;

/**
 * One stone for each of today's items, set down from left to right. A finished one is solid with a
 * check, and the next is gold.
 */
export function TodayArch({ done, total }: { done: number | null; total: number }) {
  const { stones } = archStones(done ?? 0, total);
  const progress = useDrawing("to-do");
  const set = (index: number) => {
    const from = (0.6 * index) / stones.length;
    return popStep(progress, from, from + 0.4);
  };
  const words = step(progress, 0.3, 0.8);
  return (
    <>
      {stones.map(({ x, y, r: size, state }, index) => {
        const r = size * set(index);
        return (
          <G key={x}>
            <Circle
              cx={x}
              cy={y}
              r={r}
              {...(state === "open"
                ? {
                    fill: "none",
                    stroke: "#ffffff",
                    strokeOpacity: 0.6,
                    strokeWidth: 2,
                    strokeDasharray: "3 6",
                    strokeLinecap: "round",
                  }
                : state === "next"
                  ? { fill: "#ffd98a" }
                  : { fill: "#ffffff" })}
            />
            {state === "done" && (
              <Path
                d="M-8 0l6 6 10-12"
                transform={`translate(${x} ${y}) scale(${r / 21})`}
                fill="none"
                stroke="#4318a0"
                strokeWidth={3.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </G>
        );
      })}
      {done !== null && (
        <>
          <Text
            x={195}
            y={150}
            opacity={words}
            textAnchor="middle"
            fontSize={50}
            fontWeight="700"
            letterSpacing={-2}
            fill="#ffffff"
          >
            {done.toLocaleString("en-US")}
          </Text>
          <Text
            x={195}
            y={172}
            opacity={words}
            textAnchor="middle"
            fontSize={14}
            fontWeight="500"
            fill="#ffffff"
          >
            {`of ${total.toLocaleString("en-US")} done`}
          </Text>
        </>
      )}
    </>
  );
}
