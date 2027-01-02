import type {
  ProgressMeasure,
  ProgressMeasureKey,
  ProgressWorkspace,
  WorkspaceProgress,
} from "@personal-os/domain";

/** The weeks or months a page draws. The numbers behind "usual" go back further. */
export const drawnPeriods = 8;
/** How many of the last periods count as now. */
const recentPeriods = 3;

const drawnMeasure: Record<ProgressWorkspace, ProgressMeasureKey> = {
  tasks: "finished",
  mail: "reply_hours",
  calendar: "evenings_free",
  finances: "kept",
  notes: "written",
};
/** The number a workspace's drawing is about. One that is behind takes the usual one's place. */
export function mainMeasure({ measures, workspace }: WorkspaceProgress): ProgressMeasure | null {
  const usual = measures.find(({ key }) => key === drawnMeasure[workspace]);
  if (workspace === "tasks" || usual?.state === "behind") return usual ?? null;
  return measures.find(({ state }) => state === "behind") ?? usual ?? null;
}

export type ProgressBar = {
  period: string;
  x: number;
  width: number;
  /** Null where nothing is known. */
  height: number | null;
  /** Less than nothing, such as a month that spent more than came in. It hangs below the floor. */
  below: boolean;
  /** What came in, drawn behind what went out. Tasks only. */
  behind: number | null;
  /** This period is one of the last ones of a number that is behind. */
  slipping: boolean;
};

/** A workspace's last weeks as bars, and the line its usual week stands at. */
export function progressBars(
  view: WorkspaceProgress,
  canvas: { width: number; inset: number; gap: number; room: number },
): {
  bars: ProgressBar[];
  line: number | null;
  /** How far up zero is. Nothing is below it unless a value is negative. */
  floor: number;
} {
  const main = mainMeasure(view);
  const values = main?.values.slice(-drawnPeriods) ?? [];
  const added =
    view.workspace === "tasks"
      ? (view.measures.find(({ key }) => key === "added")?.values.slice(-drawnPeriods) ?? [])
      : [];
  const usual = view.workspace === "tasks" ? null : (main?.usual ?? null);
  const most = Math.max(1, usual ?? 0, ...[...values, ...added].map((value) => value ?? 0));
  const least = Math.min(0, usual ?? 0, ...values.map((value) => value ?? 0));
  const scale = canvas.room / (most - least);
  const floor = -least * scale;
  const tall = (value: number) => Math.max(5, Math.abs(value) * scale);
  const count = Math.max(1, values.length);
  const width = (canvas.width - canvas.inset * 2 - canvas.gap * (count - 1)) / count;
  const periods = view.periods.slice(-drawnPeriods);
  return {
    bars: values.map((value, index) => {
      const came = added[index] ?? null;
      return {
        period: periods[index] as string,
        x: canvas.inset + index * (width + canvas.gap),
        width,
        height: value === null ? null : tall(value),
        below: value !== null && value < 0,
        behind: came === null ? null : tall(came),
        slipping: main?.state === "behind" && index >= values.length - recentPeriods,
      };
    }),
    line: usual === null || (usual <= 0 && !least) ? null : floor + usual * scale,
    floor,
  };
}

const between = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, value));
/**
 * How high a workspace stands beside the others, where 1 is its own usual. The side of the line is
 * always what its page says; how far from it is how far its main number is from usual. Null when
 * nohmi can't tell.
 */
export function standing(view: WorkspaceProgress): number | null {
  if (view.state === "unknown") return null;
  const main = mainMeasure(view);
  const { recent = null, usual = null, better = null } = main ?? {};
  const known = recent !== null && usual !== null && usual > 0 && better !== null;
  const ratio = !known
    ? 1
    : better === "less"
      ? usual / Math.max(recent, usual / 4)
      : Math.max(0, recent) / usual;
  if (view.state === "behind") return between(ratio, 0.35, 0.8);
  if (view.state === "better") return between(ratio, 1.15, 1.45);
  return between(ratio, 0.94, 1.06);
}

/** The value a row shows: the middle of the last three periods, or the newest for a running count. */
export const shownValue = ({ key, recent, values }: ProgressMeasure) =>
  key === "old_open" ? (values.at(-1) ?? null) : recent;

/** The periods whose records a number is made of, newest first. */
export const recordPeriods = (view: WorkspaceProgress, measure: ProgressMeasure) =>
  view.periods
    .map((period, index) => ({ period, value: measure.values[index] ?? null }))
    .slice(measure.key === "old_open" ? -1 : -recentPeriods)
    .filter(({ value }) => value !== null)
    .reverse();

/** " a week" after an amount that adds up over one. How long replies take and a running count don't. */
export const perPeriod = ({ key }: ProgressMeasure, period: WorkspaceProgress["period"]) =>
  key === "old_open" || key === "reply_hours" ? "" : ` a ${period}`;
