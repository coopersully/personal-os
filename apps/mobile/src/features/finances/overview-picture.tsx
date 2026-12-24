import { useId } from "react";
import { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text } from "react-native-svg";
import type { RunwayShape } from "./runway";

/** Money from today to payday: the dots are bills and the sun is the paycheck. */
export function RunwayPicture({ shape, tight = false }: { shape: RunwayShape; tight?: boolean }) {
  const id = useId().replace(/:/g, "");
  const color = tight ? "#ffe0b0" : "#c9f5d9";
  const { sun, start, keep } = shape;
  return (
    <>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <Stop offset={0} stopColor={color} stopOpacity={0.24} />
          <Stop offset={0.8} stopColor={color} stopOpacity={0.2} />
          <Stop offset={1} stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Circle cx={sun.x} cy={sun.y} r={64} fill="#ffd98a" opacity={0.16} />
      <Circle cx={sun.x} cy={sun.y} r={40} fill="#ffd98a" opacity={0.3} />
      <Circle cx={sun.x} cy={sun.y} r={22} fill="#ffd98a" />
      <Path d={shape.area} fill={`url(#${id})`} />
      {keep && (
        <Line
          x1={0}
          x2={390}
          y1={keep.line}
          y2={keep.line}
          stroke="#ffffff"
          strokeOpacity={0.7}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray="1 8"
        />
      )}
      <Path
        d={shape.line}
        fill="none"
        stroke={color}
        strokeWidth={3.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {keep && (
        <Text
          x={keep.x}
          y={keep.y}
          textAnchor="end"
          fill="#ffffff"
          fontSize={12.5}
          fontWeight="500"
        >
          {keep.text}
        </Text>
      )}
      {shape.labels.map((label) => (
        <G key={`${label.text}-${label.dot.x}`}>
          {label.dot.y - label.y > 20 && (
            <Line
              x1={label.dot.x}
              x2={label.dot.x}
              y1={label.y + 5}
              y2={label.dot.y - 8}
              stroke="#ffffff"
              strokeOpacity={0.45}
              strokeWidth={1}
            />
          )}
          <Text x={label.x} y={label.y} fill="#ffffff" fontSize={12.5} fontWeight="500">
            {label.text}
          </Text>
        </G>
      ))}
      {shape.dots.map((dot) => (
        <Circle key={dot.x} cx={dot.x} cy={dot.y} r={5.5} fill="#ffffff" />
      ))}
      <Circle cx={start.x} cy={start.y} r={8} fill="#ffffff" />
      <Text
        x={shape.payday.x}
        y={shape.payday.y}
        textAnchor="end"
        fill="#ffffff"
        fontSize={13}
        fontWeight="600"
      >
        {shape.payday.text}
      </Text>
    </>
  );
}

export const fogHeight = 190;
/** The same path in fog. It starts at today only when nohmi knows what is there now. */
export function FogPicture({ known }: { known: boolean }) {
  return (
    <>
      <Path
        d="M0 96 C60 88 110 120 170 112 S300 86 390 104 V190 H0Z"
        fill="#ffffff"
        opacity={0.09}
      />
      <Path
        d="M0 130 C80 112 140 146 220 132 S330 116 390 134 V190 H0Z"
        fill="#ffffff"
        opacity={0.12}
      />
      {known && (
        <>
          <Path d="M18 84 L110 92" stroke="#ffffff" strokeWidth={3.5} strokeLinecap="round" />
          <Path
            d="M110 92 C190 100 250 104 326 104"
            stroke="#ffffff"
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeDasharray="1 12"
            fill="none"
          />
          <Circle cx={18} cy={84} r={8} fill="#ffffff" />
          <Circle
            cx={352}
            cy={104}
            r={21}
            fill="none"
            stroke="#ffffff"
            strokeWidth={2.5}
            strokeDasharray="4 6"
          />
          <Text x={352} y={110} textAnchor="middle" fontSize={18} fontWeight="700" fill="#ffffff">
            ?
          </Text>
        </>
      )}
    </>
  );
}
