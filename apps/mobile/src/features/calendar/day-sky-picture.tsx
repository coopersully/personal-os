import { useId } from "react";
import { Circle, Defs, Ellipse, G, Path, RadialGradient, Rect, Stop, Text } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { pictureWidth } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { blockColor, type DaySky, freeLight } from "./day-sky";

/** The day itself, and the room above it for the sun's light. */
const day = 196;
export const roomAbove = 40;
export const daySkyHeight = day + roomAbove;
const row = { top: 112, height: 34 };
const horizon = 92;
const climb = 54;
/** Sunrise and sunset in the drawing, in minutes. It is a picture of the day, not a forecast. */
const sun = { rise: 6.5 * 60, set: 19 * 60 };
const night = 24 * 60 - (sun.set - sun.rise);
const maximumLanes = 4;
const white = picturePalette.calendar.ink;
/** The light around the sun, thinning so evenly that it has no edge. */
const glow = [
  [0, 0.42],
  [0.25, 0.3],
  [0.5, 0.14],
  [0.75, 0.04],
  [1, 0],
] as const;

const arc = (share: number) => horizon - climb * Math.sin(share * Math.PI);
const sunHeight = (minute: number) => arc((minute - sun.rise) / (sun.set - sun.rise));

/** Soft light on the sky around the sun or moon. */
export function SunLight({ x, y, strength = 1 }: { x: number; y: number; strength?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <>
      <Defs>
        <RadialGradient id={id} cx="0.5" cy="0.5" r="0.5">
          {glow.map(([offset, opacity]) => (
            <Stop key={offset} offset={offset} stopColor="#9cc9ff" stopOpacity={opacity} />
          ))}
        </RadialGradient>
      </Defs>
      <Ellipse cx={x} cy={y} rx={170} ry={78} fill={`url(#${id})`} opacity={strength} />
    </>
  );
}

/**
 * The whole day on the page's own sky: the sun or moon is now, blocks are events, the pale gap is
 * free. It has no background of its own, so nothing has to fade into the page.
 */
export function DaySkyPicture({ sky }: { sky: DaySky }) {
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
    <G transform={`translate(0 ${roomAbove})`}>
      <SunLight x={nowX} y={nowY} strength={light ? 1 : 0.5} />
      <Path
        d={path}
        fill="none"
        stroke={white}
        strokeOpacity={0.45}
        strokeWidth={2}
        strokeDasharray="1 7"
        strokeLinecap="round"
      />
      <Circle cx={nowX} cy={nowY} r={26} fill={white} opacity={light ? 0.2 : 0.1} />
      {widest && (
        <Rect
          x={x(widest.start) + 1}
          y={row.top}
          width={Math.max(x(widest.end) - x(widest.start) - 2, 2)}
          height={row.height}
          rx={9}
          fill={white}
          opacity={freeLight * opened(widest.start)}
        />
      )}
      {sky.blocks.map((block) => {
        const lanes = Math.min(block.lanes, maximumLanes);
        const lane = Math.min(block.lane, maximumLanes - 1);
        const height = (row.height - 2 * (lanes - 1)) / lanes;
        const width = Math.max(x(block.end) - x(block.start) - 2, 8);
        const open = opened(block.start);
        const color = blockColor(block.color);
        return (
          <Rect
            key={`${block.start}-${block.end}-${block.lane}`}
            x={Math.min(x(block.start) + 1, pictureWidth - width - 1)}
            y={row.top + lane * (height + 2) + ((1 - open) * height) / 2}
            width={width}
            height={height * open}
            rx={Math.min(8, height / 2, width / 2)}
            fill={color}
            // Someone else's event is an outline: on the day, but not taking the person's time.
            {...(block.theirs && { fillOpacity: 0.2, stroke: color, strokeWidth: 1.5 })}
            opacity={(block.finished ? 0.45 : 1) * open}
          />
        );
      })}
      <Path
        d={`M${nowX} ${nowY + 20} V152`}
        stroke={white}
        strokeOpacity={0.7}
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
          fill={white}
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
          fill={white}
        >
          {hour === 12 ? "Noon" : `${hour % 12}`}
        </Text>
      ))}
    </G>
  );
}
