import { useId } from "react";
import { Circle, Defs, G, LinearGradient, Mask, Path, Rect, Stop, Text } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { pictureWidth } from "../../components/picture";
import { type DaySky, skyInk, skyStops } from "./day-sky";

/** The day itself, and the room above it where the light fades into the page's own sky. */
const day = 196;
const above = 40;
export const daySkyHeight = day + above;
const row = { top: 112, height: 34 };
const horizon = 92;
const climb = 54;
/** Sunrise and sunset in the drawing, in minutes. It is a picture of the day, not a forecast. */
const sun = { rise: 6.5 * 60, set: 19 * 60 };
const night = 24 * 60 - (sun.set - sun.rise);
const maximumLanes = 4;
/** How the whole day fades into the page's sky above it, evenly from morning to night. */
const fade = [
  [0, 0],
  [0.12, 0.12],
  [0.3, 0.7],
  [0.42, 1],
] as const;

const arc = (share: number) => horizon - climb * Math.sin(share * Math.PI);
const sunHeight = (minute: number) => arc((minute - sun.rise) / (sun.set - sun.rise));

/** The whole day as one sky: the sun or moon is now, blocks are events, the pale gap is free. */
export function DaySkyPicture({ sky }: { sky: DaySky }) {
  const id = useId().replace(/:/g, "");
  const x = (minute: number) => ((minute - sky.from) / (sky.to - sky.from)) * pictureWidth;
  const progress = useDrawing("day sky");
  const light = sky.now >= sun.rise && sky.now < sun.set;
  // The sun travels from the morning to now; the moon comes up where it stands.
  const travel = step(progress, 0, 0.9);
  const morning = Math.max(sun.rise, sky.from);
  const now = light ? morning + (sky.now - morning) * travel : sky.now;
  const nowX = Math.max(18, Math.min(pictureWidth - 18, x(now)));
  const nowY = light
    ? sunHeight(now)
    : arc(((sky.now - sun.set + 24 * 60) % (24 * 60)) / night) + (1 - travel) * 40;
  /** Blocks and gaps open in the order of the day. */
  const opened = (minute: number) => {
    const from = 0.5 * Math.max(0, Math.min(1, x(minute) / pictureWidth));
    return step(progress, from, from + 0.4);
  };
  const path = Array.from({ length: 41 }, (_, index) => {
    const minute = sun.rise + ((sun.set - sun.rise) * index) / 40;
    return `${index ? "L" : "M"}${x(minute).toFixed(1)} ${sunHeight(minute).toFixed(1)}`;
  }).join(" ");
  const widest = sky.free.reduce<DaySky["free"][number] | null>(
    (best, block) => (!best || block.end - block.start > best.end - best.start ? block : best),
    null,
  );
  // Beside the sun's line, never under it.
  const wordX = widest ? Math.max((x(widest.start) + x(widest.end)) / 2, nowX + 22) : 0;
  const hours = Array.from({ length: 7 }, (_, index) => (index + 1) * 3).filter((hour) => {
    const at = x(hour * 60);
    return at >= 20 && at <= pictureWidth - 20;
  });
  return (
    <G transform={`translate(0 ${above})`}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          {skyStops(sky.from, sky.to).map(({ offset, color }) => (
            <Stop key={offset} offset={offset} stopColor={color} />
          ))}
        </LinearGradient>
        <LinearGradient id={`${id}fade`} x1="0" y1="0" x2="0" y2="1">
          {fade.map(([offset, opacity]) => (
            <Stop key={offset} offset={offset} stopColor="#ffffff" stopOpacity={opacity} />
          ))}
        </LinearGradient>
        <Mask
          id={`${id}mask`}
          maskUnits="userSpaceOnUse"
          x={0}
          y={-above}
          width={pictureWidth}
          height={daySkyHeight}
        >
          <Rect y={-above} width={pictureWidth} height={daySkyHeight} fill={`url(#${id}fade)`} />
        </Mask>
      </Defs>
      <Rect
        y={-above}
        width={pictureWidth}
        height={daySkyHeight}
        fill={`url(#${id})`}
        mask={`url(#${id}mask)`}
      />
      <Path
        d={path}
        fill="none"
        stroke="#202024"
        strokeOpacity={0.3}
        strokeWidth={2}
        strokeDasharray="1 7"
        strokeLinecap="round"
      />
      <Circle cx={nowX} cy={nowY} r={26} fill="#ffffff" opacity={light ? 0.4 : 0.14} />
      {widest && (
        <Rect
          x={x(widest.start) + 1}
          y={row.top}
          width={Math.max(x(widest.end) - x(widest.start) - 2, 2)}
          height={row.height}
          rx={9}
          fill="#ffffff"
          opacity={0.6 * opened(widest.start)}
        />
      )}
      {sky.blocks.map((block) => {
        const lanes = Math.min(block.lanes, maximumLanes);
        const lane = Math.min(block.lane, maximumLanes - 1);
        const height = (row.height - 2 * (lanes - 1)) / lanes;
        const width = Math.max(x(block.end) - x(block.start) - 2, 8);
        const open = opened(block.start);
        return (
          <Rect
            key={`${block.start}-${block.end}-${block.lane}`}
            x={Math.min(x(block.start) + 1, pictureWidth - width - 1)}
            y={row.top + lane * (height + 2) + ((1 - open) * height) / 2}
            width={width}
            height={height * open}
            rx={Math.min(8, height / 2, width / 2)}
            fill={block.color}
            // Someone else's event is an outline: on the day, but not taking the person's time.
            {...(block.theirs && { fillOpacity: 0.2, stroke: block.color, strokeWidth: 1.5 })}
            opacity={(block.finished ? 0.45 : 1) * open}
          />
        );
      })}
      <Path
        d={`M${nowX} ${nowY + 20} V152`}
        stroke={skyInk(sky.now)}
        strokeWidth={2}
        strokeDasharray="2 4"
      />
      {light ? (
        <Circle cx={nowX} cy={nowY} r={14} fill="#ffb62e" />
      ) : (
        <G transform={`translate(${nowX} ${nowY})`}>
          <Path d="M4 -13 A13 13 0 1 0 13 5 A11 11 0 0 1 4 -13 Z" fill="#ffe9b0" />
        </G>
      )}
      {widest && x(widest.end) - wordX >= 20 && (
        <Text
          x={wordX}
          y={134}
          textAnchor="middle"
          fontSize={12.5}
          fontWeight="600"
          fill="#202024"
          opacity={step(progress, 0.7, 1)}
        >
          {sky.offer ?? "Free"}
        </Text>
      )}
      {hours.map((hour) => (
        <Text
          key={hour}
          x={x(hour * 60)}
          y={164}
          textAnchor="middle"
          fontSize={12}
          fontWeight="500"
          fill={skyInk(hour * 60)}
        >
          {hour === 12 ? "Noon" : `${hour % 12}`}
        </Text>
      ))}
    </G>
  );
}
