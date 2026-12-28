import type { Computer, ComputerKind } from "@personal-os/domain";
import { useId } from "react";
import { Circle, ClipPath, Defs, G, Line, Path, Rect, Text as SvgText } from "react-native-svg";
import {
  computerPlaces,
  computerRoomLine,
  computerTone,
  type StorageHill,
  shorten,
  storageFill,
  storageShare,
} from "./computers-look";

const todayLabel = "Today";
const outlineOn = "#e9e9ee";
const outlineOff = "#b9bcc8";
const sizes: Record<ComputerKind, { width: number; height: number }> = {
  mini: { width: 88, height: 44 },
  laptop: { width: 104, height: 68 },
  desktop: { width: 54, height: 96 },
};

const box = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
const lid = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - r}h${-w}v${-(h - r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

/** One computer standing on `base`, filled from the bottom by what it stores. Off, it is dots. */
export function ComputerShape({
  computer,
  x,
  base,
  scale: s,
}: {
  computer: Pick<Computer, "kind" | "on" | "room">;
  x: number;
  base: number;
  scale: number;
}) {
  const id = useId().replace(/:/g, "");
  const { kind, on, room } = computer;
  const w = sizes[kind].width * s;
  const h = sizes[kind].height * s;
  const foot = kind === "laptop" ? base - 8 * s : base;
  const left = x - w / 2;
  const top = foot - h;
  const shape =
    kind === "laptop"
      ? lid(left, top, w, h, 8 * s)
      : box(left, top, w, h, (kind === "mini" ? 10 : 8) * s);
  const line = on ? outlineOn : outlineOff;
  const filled = h * storageShare(room);
  return (
    <G>
      {on ? (
        <>
          <Defs>
            <ClipPath id={id}>
              <Path d={shape} />
            </ClipPath>
          </Defs>
          <Path d={shape} fill="#ffffff" fillOpacity={0.13} />
          <Rect
            clipPath={`url(#${id})`}
            x={left - 2}
            y={foot - filled}
            width={w + 4}
            height={filled + 2}
            fill={computerTone(computer) === "tight" ? storageFill.tight : storageFill.okay}
          />
          <Path d={shape} fill="none" stroke={line} strokeWidth={2.5} />
        </>
      ) : (
        <Path
          d={shape}
          fill="none"
          stroke={line}
          strokeWidth={2.5}
          strokeDasharray="1 7"
          strokeLinecap="round"
        />
      )}
      {kind === "laptop" && (
        <Path
          d={`M${left - 9 * s} ${foot + 2}h${w + 18 * s}l${-5 * s} ${6 * s}h${-(w + 8 * s)}z`}
          fill={on ? line : "none"}
          stroke={on ? undefined : line}
        />
      )}
      {kind === "mini" && (
        <Circle cx={x + w / 2 - 14 * s} cy={base - 9 * s} r={2.4 * s} fill={line} />
      )}
      {kind === "desktop" && (
        <>
          <Path
            d={`M${x - w * 0.22} ${base - h * 0.8}h${w * 0.44}M${x - w * 0.22} ${base - h * 0.7}h${w * 0.44}`}
            stroke={line}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          <Circle
            cx={x}
            cy={base - h * 0.2}
            r={3.2 * s}
            fill="none"
            stroke={line}
            strokeWidth={2.5}
          />
        </>
      )}
    </G>
  );
}

/** Every computer on one line, with its name and how much room it has under it. */
export function ComputerLineUp({
  computers,
  width,
  base,
  largest = 1,
}: {
  computers: readonly Computer[];
  width: number;
  base: number;
  largest?: number;
}) {
  const places = computerPlaces(computers.length, width, largest);
  return (
    <G>
      <Line
        x1={18}
        y1={base + 2}
        x2={width - 18}
        y2={base + 2}
        stroke="#ffffff"
        strokeOpacity={0.25}
        strokeWidth={2}
      />
      {computers.slice(0, places.shown).map((computer, index) => {
        const x = places.x[index] ?? 0;
        return (
          <G key={computer.id}>
            <ComputerShape computer={computer} x={x} base={base} scale={places.scale} />
            <SvgText
              x={x}
              y={base + 25}
              fill="#ffffff"
              fontSize={14}
              fontWeight="600"
              textAnchor="middle"
            >
              {shorten(computer.name, places.letters)}
            </SvgText>
            <SvgText x={x} y={base + 43} fill="#ffffff" fontSize={13} textAnchor="middle">
              {computerRoomLine(computer)}
            </SvgText>
          </G>
        );
      })}
    </G>
  );
}

/** The last thirty days of storage in use, against the line of a full disk. */
export function StorageHillArt({
  hill,
  full,
  tight,
  width,
  height,
}: {
  hill: StorageHill;
  /** "Full, 256 GB" */
  full: string;
  tight: boolean;
  width: number;
  height: number;
}) {
  const label = { fontSize: 13, fontWeight: "600", y: height - 44, fill: "#10231a" } as const;
  return (
    <G>
      <Path
        d={`${hill.outline}V${height}H0z`}
        fill={tight ? storageFill.tight : storageFill.okay}
      />
      <Line
        x1={0}
        y1={hill.capY}
        x2={width}
        y2={hill.capY}
        stroke="#ffffff"
        strokeOpacity={0.85}
        strokeWidth={2}
      />
      <SvgText x={18} y={hill.capY - 9} fill="#ffffff" fontSize={13} fontWeight="600">
        {full}
      </SvgText>
      <Line
        x1={hill.now}
        y1={hill.dotY}
        x2={hill.now}
        y2={height}
        stroke="#ffffff"
        strokeWidth={2}
      />
      {hill.ahead && (
        <Line
          x1={hill.now}
          y1={hill.dotY}
          x2={hill.ahead.x}
          y2={hill.ahead.y}
          stroke="#ffffff"
          strokeWidth={3}
          strokeDasharray="1 7"
          strokeLinecap="round"
        />
      )}
      <Circle cx={hill.now} cy={hill.dotY} r={7} fill="#ffffff" />
      {hill.sinceDays > 6 && (
        <SvgText x={18} {...label}>
          {hill.sinceLabel}
        </SvgText>
      )}
      <SvgText x={hill.now - 10} textAnchor="end" {...label}>
        {todayLabel}
      </SvgText>
    </G>
  );
}
