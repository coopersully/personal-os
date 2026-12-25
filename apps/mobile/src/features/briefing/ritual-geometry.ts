export type RitualPoint = { x: number; y: number };

const EDGE = 8;
const BASE = 10;

/** The halo around a sun or moon of this size. */
export const haloOf = (orb: number) => orb * 1.45;
/** Where the arc begins, so that a big sun at the first or last step keeps clear of the screen's edge. */
export const arcEdge = (orb: number) => Math.max(EDGE, haloOf(orb) / 2 - 14);

/** The arc's drawn line: a low sun path from the left horizon to the right one. */
export function arcPath(width: number, height: number, edge = EDGE) {
  const base = height - BASE;
  return `M${edge} ${base} Q${width / 2} ${-height * 0.55 + BASE} ${width - edge} ${base}`;
}

/** Where each of `count` steps sits on the arc, left to right. */
export function arcPoints(
  width: number,
  height: number,
  count: number,
  edge = EDGE,
): RitualPoint[] {
  const base = height - BASE;
  const peak = -height * 0.55 + BASE;
  return Array.from({ length: count }, (_, index) => {
    const t = count === 1 ? 0.5 : 0.04 + (0.92 * index) / (count - 1);
    const q = 1 - t;
    return {
      x: q * q * edge + 2 * q * t * (width / 2) + t * t * (width - edge),
      y: q * q * base + 2 * q * t * peak + t * t * base,
    };
  });
}

/** Room under the first step and above the last one on the climbing path. */
const PATH_FOOT = 48;
const PATH_HEAD = 40;
const PATH_STEP = { min: 60, max: 84 };

const pathX = (index: number) => 66 + 44 * Math.sin(index * 0.95 + 0.4);

/**
 * The long ritual's path: it starts at the bottom and winds up, one step per bend. It fills the
 * space it is given, and grows past it (the screen then scrolls) rather than crowd the steps.
 */
export function climbingPath(viewport: number, count: number) {
  const gap = Math.min(
    PATH_STEP.max,
    Math.max(PATH_STEP.min, (viewport - PATH_FOOT - PATH_HEAD) / Math.max(1, count - 1)),
  );
  const height = Math.max(viewport, PATH_FOOT + PATH_HEAD + gap * (count - 1));
  const at = (index: number): RitualPoint => ({
    x: pathX(index),
    y: height - PATH_FOOT - index * gap,
  });
  let line = "";
  for (let index = -0.35; index <= count - 0.6; index += 0.08) {
    const { x, y } = at(index);
    line += `${line ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return { height, line, points: Array.from({ length: count }, (_, index) => at(index)) };
}
