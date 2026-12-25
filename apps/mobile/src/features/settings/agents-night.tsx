import type { AgentOverview } from "@personal-os/domain";
import { Circle, G, Line, Text as SvgText } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { popStep } from "../../components/drawing-steps";
import type { PicturePalette } from "../../components/picture-palette";
import { agentNames, nightDots, nightLabels, nightSpan, upkeepAgents } from "./agent-activity";

/** The sky while everyone else is asleep. The same in light and dark appearance. */
export const nightPalette: PicturePalette = {
  top: "#15161c",
  bottom: "#2d3040",
  ink: "#ffffff",
  dark: true,
};
export const glow = {
  mail: "#ff7fab",
  tasks: "#b48aff",
  calendar: "#7db4ff",
  finances: "#71d5a0",
  coordinator: "#ffffff",
};
/** A run that failed is an open ring, so it reads without its color. */
const failed = "#ffd98a";
const rowHeight = 40;

/** The workspaces with something to draw: an agent of their own, or runs from one just removed. */
export const nightRows = (overview: AgentOverview) =>
  upkeepAgents.filter(
    (key) =>
      overview.agents.some(({ agent, state }) => agent === key && state !== "off") ||
      overview.runs.some(({ agent }) => agent === key),
  );
export const nightHeight = (rows: number) => 70 + rows * rowHeight;

/** One line per workspace and one dot per real run, placed at the time it ran. */
export function AgentsNight({ overview }: { overview: AgentOverview }) {
  const rows = nightRows(overview);
  const dots = nightDots(overview);
  const labels = nightLabels(overview);
  const progress = useDrawing();
  // The night passes from left to right, and each run lights up at its time.
  const lit = (x: number) => {
    const along = (x - nightSpan.left) / (nightSpan.right - nightSpan.left);
    const from = 0.7 * Math.min(1, Math.max(0, along));
    return popStep(progress, from, from + 0.3);
  };
  const axis = 24 + rows.length * rowHeight;
  return (
    <>
      {rows.map((key, index) => {
        const y = 26 + index * rowHeight;
        return (
          <G key={key}>
            <SvgText x={18} y={y + 5} fill="#ffffff" fontSize={13} fontWeight="500">
              {agentNames[key]}
            </SvgText>
            <Line
              x1={96}
              y1={y}
              x2={372}
              y2={y}
              stroke="#ffffff"
              strokeOpacity={0.16}
              strokeWidth={2}
            />
            {dots
              .filter((dot) => dot.agent === key)
              .map((dot) =>
                dot.failed ? (
                  <Circle
                    key={dot.id}
                    cx={dot.x}
                    cy={y}
                    r={4.5 * lit(dot.x)}
                    fill={nightPalette.bottom}
                    stroke={failed}
                    strokeWidth={2.5 * lit(dot.x)}
                  />
                ) : (
                  <Circle key={dot.id} cx={dot.x} cy={y} r={dot.r * lit(dot.x)} fill={glow[key]} />
                ),
              )}
          </G>
        );
      })}
      <SvgText x={nightSpan.left} y={axis} fill="#ffffff" fontSize={12}>
        {labels.start}
      </SvgText>
      {labels.middle && (
        <SvgText x={labels.middle.x} y={axis} fill="#ffffff" fontSize={12} textAnchor="middle">
          {labels.middle.text}
        </SvgText>
      )}
      <SvgText x={nightSpan.right} y={axis} fill="#ffffff" fontSize={12} textAnchor="end">
        {labels.end}
      </SvgText>
    </>
  );
}

/** The drawing in words. */
export const nightLabel = (overview: AgentOverview) =>
  nightRows(overview)
    .map((key) => {
      const runs = overview.runs.filter(({ agent }) => agent === key);
      const missed = runs.filter((run) => run.failed).length;
      return `${agentNames[key]}: ${runs.length} ${runs.length === 1 ? "run" : "runs"}${missed ? `, ${missed} failed` : ""}`;
    })
    .join(". ");
