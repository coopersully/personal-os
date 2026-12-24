import { Circle, G, Path, Text } from "react-native-svg";
import { archStones } from "./picture-logic";

export const archHeight = 214;

/** One stone for each of today's items. A finished one is solid with a check, and the next is gold. */
export function TodayArch({ done, total }: { done: number | null; total: number }) {
  const { stones } = archStones(done ?? 0, total);
  return (
    <>
      {stones.map(({ x, y, r, state }) => (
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
      ))}
      {done !== null && (
        <>
          <Text
            x={195}
            y={150}
            textAnchor="middle"
            fontSize={50}
            fontWeight="700"
            letterSpacing={-2}
            fill="#ffffff"
          >
            {done.toLocaleString("en-US")}
          </Text>
          <Text x={195} y={172} textAnchor="middle" fontSize={14} fontWeight="500" fill="#ffffff">
            {`of ${total.toLocaleString("en-US")} done`}
          </Text>
        </>
      )}
    </>
  );
}
