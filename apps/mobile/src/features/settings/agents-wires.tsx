import type { AgentAccessLevel, AgentOverview, ConnectedApp } from "@personal-os/domain";
import { Circle, G, Line, Path, Image as SvgImage, Text as SvgText } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { popStep, step } from "../../components/drawing-steps";
import { icons } from "../../components/icons";
import { accessAreas } from "./access-row";
import { type DaySpan, dayDots, dayLabels } from "./agent-activity";
import { glow, nightPalette } from "./agents-night";
import { brandOf, isUnused, levelOf, type WiredArea } from "./connected-apps";
import { markOnLight } from "./provider-mark";

/** A run that failed is an open ring, so it reads without its color. */
const failed = "#ffd98a";
const mostApps = 4;

/** The apps with room in the drawing, the most recently used first. */
export const wiredApps = (apps: readonly ConnectedApp[]) => apps.slice(0, mostApps);

export type WireLayout = {
  /** The center and radius of an app's circle. */
  node: { x: number; r: number };
  /** Where the workspaces' lines begin and end. */
  lines: DaySpan;
  top: number;
  gap: number;
  fontSize: number;
};
export const phoneWires: WireLayout = {
  node: { x: 38, r: 19 },
  lines: { left: 112, right: 372 },
  top: 30,
  gap: 48,
  fontSize: 13,
};
/** One app, larger, with only the workspaces it can be given. */
export const oneAppWires: WireLayout = {
  node: { x: 52, r: 27 },
  lines: { left: 178, right: 372 },
  top: 28,
  gap: 38,
  fontSize: 14,
};
export const wiresHeight = (rows: number, { top, gap }: WireLayout, axis: boolean) =>
  top + (rows - 1) * gap + (axis ? 66 : 44);

/** Where each app's circle sits: spread beside the workspaces, and centered on them. */
export function nodeHeights(apps: number, rows: number, { top, gap, node }: WireLayout) {
  const tall = (rows - 1) * gap;
  const apart =
    apps > 1 ? Math.min(gap * 1.55, Math.max(tall, node.r * 2.2 * (apps - 1)) / (apps - 1)) : 0;
  const middle = top + tall / 2;
  return Array.from({ length: apps }, (_, index) => middle + (index - (apps - 1) / 2) * apart);
}

/**
 * The person's apps on the left, their workspaces on the right. A solid line can make changes and a
 * dotted one can only read. Every dot is a real run, at the time it ran.
 */
export function AgentWires({
  apps,
  areas,
  layout,
  overview,
  now,
  lit = null,
  name = "agents",
}: {
  apps: readonly ConnectedApp[];
  areas: readonly WiredArea[];
  layout: WireLayout;
  /** Leave it out for a drawing of access alone. */
  overview?: AgentOverview | undefined;
  now: Date;
  /** The one app whose lines stay bright, when a pointer is on it. */
  lit?: string | null;
  /** What this drawing is called, so each app's own draws itself once. */
  name?: string;
}) {
  const { node, lines, top, gap, fontSize } = layout;
  const progress = useDrawing(name);
  const drawnApps = wiredApps(apps);
  const heights = nodeHeights(drawnApps.length, areas.length, layout);
  const rowAt = (index: number) => top + index * gap;
  const span: DaySpan = { left: lines.left + 10, right: lines.right - 6 };
  const dots = overview ? dayDots(overview, span) : [];
  const labels = overview && dayLabels(overview, { left: lines.left + 2, right: lines.right });
  const axis = rowAt(areas.length - 1) + 32;
  // The wires reach across first, then the day passes from left to right.
  const reach = step(progress, 0, 0.5);
  const shown = (x: number) => {
    const from = 0.3 + 0.45 * ((x - span.left) / (span.right - span.left));
    return popStep(progress, from, from + 0.25);
  };
  const start = node.x + node.r;
  const bend = start + (lines.left - start) * 0.55;
  return (
    <>
      {drawnApps.map((app, index) => {
        const y = heights[index] ?? top;
        const bright = app.live && !isUnused(app, now) && (!lit || lit === app.id);
        return areas.map((area, row) => {
          const level = levelOf(app, area);
          if (level === "off") return null;
          return (
            <Wire
              key={`${app.id}-${area}`}
              path={`M${start} ${y}C${bend} ${y} ${bend} ${rowAt(row)} ${lines.left} ${rowAt(row)}`}
              color={glow[area]}
              level={level}
              opacity={(bright ? 0.95 : 0.3) * reach}
            />
          );
        });
      })}
      {areas.map((area, row) => (
        <G key={area}>
          <Line
            x1={lines.left}
            y1={rowAt(row)}
            x2={lines.right}
            y2={rowAt(row)}
            stroke={glow[area]}
            strokeOpacity={0.28}
            strokeWidth={2}
          />
          <SvgText
            x={lines.left + 2}
            y={rowAt(row) - 11}
            fill="#ffffff"
            fontSize={fontSize}
            fontWeight="600"
          >
            {accessAreas[area].label}
          </SvgText>
          {dots
            .filter((dot) => dot.agent === area)
            .map((dot) => (
              <Circle
                key={dot.id}
                cx={dot.x}
                cy={rowAt(row)}
                r={dot.r * shown(dot.x)}
                fill={dot.failed ? nightPalette.bottom : glow[area]}
                {...(dot.failed && { stroke: failed, strokeWidth: 2.5 * shown(dot.x) })}
              />
            ))}
        </G>
      ))}
      {drawnApps.map((app, index) => (
        <AppNode
          key={app.id}
          app={app}
          x={node.x}
          y={heights[index] ?? top}
          r={node.r}
          bright={app.live && !isUnused(app, now)}
        />
      ))}
      {labels && (
        <>
          <SvgText x={lines.left + 2} y={axis} fill="#ffffff" fillOpacity={0.8} fontSize={12}>
            {labels.start}
          </SvgText>
          {labels.middle && (
            <SvgText
              x={labels.middle.x}
              y={axis}
              fill="#ffffff"
              fillOpacity={0.8}
              fontSize={12}
              textAnchor="middle"
            >
              {labels.middle.text}
            </SvgText>
          )}
          <SvgText
            x={lines.right}
            y={axis}
            fill="#ffffff"
            fillOpacity={0.8}
            fontSize={12}
            textAnchor="end"
          >
            {labels.end}
          </SvgText>
        </>
      )}
    </>
  );
}

function Wire({
  path,
  color,
  level,
  opacity,
}: {
  path: string;
  color: string;
  level: AgentAccessLevel;
  opacity: number;
}) {
  const reads = level === "read";
  return (
    <Path
      d={path}
      fill="none"
      stroke={color}
      strokeOpacity={opacity}
      strokeWidth={reads ? 2 : 3.5}
      strokeLinecap="round"
      {...(reads && { strokeDasharray: "1 6" })}
    />
  );
}

function AppNode({
  app,
  x,
  y,
  r,
  bright,
}: {
  app: ConnectedApp;
  x: number;
  y: number;
  r: number;
  bright: boolean;
}) {
  const brand = brandOf(app.name, app.returnsTo);
  const mark = app.kind === "key" ? icons.key : brand && markOnLight(brand);
  const size = r * 1.15;
  return (
    <G opacity={bright ? 1 : 0.55}>
      <Circle cx={x} cy={y} r={r} fill="#fbfaf8" />
      {mark ? (
        <SvgImage href={mark} x={x - size / 2} y={y - size / 2} width={size} height={size} />
      ) : (
        <SvgText
          x={x}
          y={y + r * 0.34}
          fill="#202024"
          fontSize={r * 0.95}
          fontWeight="600"
          textAnchor="middle"
        >
          {app.name.trim().slice(0, 1).toUpperCase() || "?"}
        </SvgText>
      )}
    </G>
  );
}

const reachWords = { change: "can change", read: "can read" } as const;
/** The drawing in words: who reaches what, then what ran. */
export function wiresLabel(
  apps: readonly ConnectedApp[],
  areas: readonly WiredArea[],
  overview?: AgentOverview,
) {
  const list = new Intl.ListFormat("en-US");
  const reach = wiredApps(apps).flatMap((app) => {
    const parts = (["change", "read"] as const).flatMap((level) => {
      const names = areas.filter((area) => levelOf(app, area) === level);
      return names.length
        ? [`${reachWords[level]} ${list.format(names.map((area) => accessAreas[area].label))}`]
        : [];
    });
    return parts.length ? [`${app.name} ${parts.join(" and ")}`] : [];
  });
  const runs = areas.flatMap((area) => {
    const own = overview?.runs.filter((run) => run.agent === area) ?? [];
    if (!own.length) return [];
    const missed = own.filter((run) => run.failed).length;
    return [
      `${accessAreas[area].label}: ${own.length} ${own.length === 1 ? "run" : "runs"}${missed ? `, ${missed} failed` : ""}`,
    ];
  });
  return [...reach, ...runs].join(". ");
}
