import {
  formatDateOnly,
  type ProgressHabit,
  type ProgressWorkspace,
  progressValue,
  type WorkspaceProgress,
} from "@personal-os/domain";
import { G, Line, Rect, Text } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { pictureWidth } from "../../components/picture";
import { drawnPeriods, mainMeasure, progressBars, standing } from "./shapes";

export const progressArtHeight = 200;
export const standingArtHeight = 176;
const white = "#ffffff";
/** Warm beside white on every workspace's own sky. Never red: falling behind isn't an alarm. */
const gold = "#ffd98a";

/** "Dec 21", or "Dec" for a month. */
export const periodLabel = (period: string, kind: WorkspaceProgress["period"]) =>
  formatDateOnly(
    period,
    kind === "month" ? { month: "short" } : { month: "short", day: "numeric" },
  );

/** The last eight weeks, or six months, with the line a usual one stands at. */
export function ProgressBars({
  view,
  height,
  width = pictureWidth,
}: {
  view: WorkspaceProgress;
  height: number;
  width?: number;
}) {
  const base = height - 52;
  const progress = useDrawing(`progress ${view.workspace}`);
  const { bars, line, floor } = progressBars(view, { width, inset: 20, gap: 8, room: base - 12 });
  return (
    <>
      {bars.map((bar, index) => {
        const from = index * 0.05;
        const up = step(progress, from, from + 0.45);
        const behind = (bar.behind ?? 0) * up;
        const tall = (bar.height ?? 0) * up;
        return (
          <G key={bar.period}>
            {behind > tall && (
              <Rect
                x={bar.x}
                y={base - behind}
                width={bar.width}
                height={behind}
                rx={Math.min(9, behind / 2)}
                fill={white}
                fillOpacity={0.16}
                stroke={white}
                strokeOpacity={0.5}
                strokeDasharray="3 3"
              />
            )}
            {tall > 0 && (
              <Rect
                x={bar.x}
                y={base - floor - (bar.below ? 0 : tall)}
                width={bar.width}
                height={tall}
                rx={Math.min(9, tall / 2)}
                fill={bar.slipping && bar.behind === null ? gold : white}
              />
            )}
            {(index === 0 || index === bars.length - 1) && (
              <Text
                x={index === 0 ? bar.x : bar.x + bar.width}
                y={base + 18}
                textAnchor={index === 0 ? "start" : "end"}
                fontSize={12.5}
                fontWeight="500"
                fill={white}
              >
                {periodLabel(bar.period, view.period)}
              </Text>
            )}
          </G>
        );
      })}
      {line !== null && (
        <Line
          x1={14}
          x2={width - 14}
          y1={base - line}
          y2={base - line}
          stroke={gold}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray="0.5 6"
          opacity={step(progress, 0.5, 1)}
        />
      )}
    </>
  );
}

/** What the bars show, in words. */
export function progressBarsWords(view: WorkspaceProgress): string {
  const main = mainMeasure(view);
  if (!main) return "";
  const added = view.measures.find(({ key }) => key === "added")?.values ?? [];
  const first = Math.max(0, main.values.length - drawnPeriods);
  return [
    main.label,
    ...main.values.slice(first).map((value, index) => {
      const at = first + index;
      const came = added[at];
      const said = value === null ? "not known" : progressValue(value, main.unit);
      return `${periodLabel(view.periods[at] as string, view.period)}, ${said}${came == null ? "" : `, ${came} added`}`;
    }),
  ].join(". ");
}

export const standingColors: Record<ProgressWorkspace, string> = {
  tasks: "#a67cff",
  mail: "#ff7bab",
  calendar: "#6fa8ff",
  finances: "#5fcf95",
  notes: "#e4b65c",
};
/** Every workspace beside the others. The dotted line is each one's own usual. */
export function StandingPicture({
  workspaces,
  height,
  width = pictureWidth,
}: {
  workspaces: readonly WorkspaceProgress[];
  height: number;
  width?: number;
}) {
  const base = height;
  const usual = (height - 26) / 1.5;
  const progress = useDrawing("progress every workspace");
  const inset = 20;
  const gap = 10;
  const bar = (width - inset * 2 - gap * (workspaces.length - 1)) / Math.max(1, workspaces.length);
  return (
    <>
      {workspaces.map((view, index) => {
        const level = standing(view);
        const up = step(progress, index * 0.07, index * 0.07 + 0.5);
        const tall = 26 + usual * (level ?? 0.5) * up;
        return (
          <Rect
            key={view.workspace}
            x={inset + index * (bar + gap)}
            y={base - tall}
            width={bar}
            height={tall + 12}
            rx={12}
            fill={level === null ? white : standingColors[view.workspace]}
            fillOpacity={level === null ? 0.12 : 1}
            {...(level === null
              ? { stroke: white, strokeOpacity: 0.5, strokeDasharray: "3 3" }
              : {})}
          />
        );
      })}
      <Line
        x1={14}
        x2={width - 14}
        y1={base - 26 - usual}
        y2={base - 26 - usual}
        stroke={white}
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray="0.5 6"
        opacity={step(progress, 0.4, 0.9)}
      />
    </>
  );
}

/** One habit's weeks, in words. */
export const habitWeeksWords = ({ name, weeks }: ProgressHabit, periods: readonly string[]) =>
  [
    name,
    ...weeks.flatMap((week, index) =>
      week
        ? [`${periodLabel(periods[index] as string, "week")}, ${week.done} of ${week.target}`]
        : [],
    ),
  ].join(". ");
