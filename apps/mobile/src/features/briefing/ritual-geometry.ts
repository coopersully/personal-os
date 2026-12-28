export type RitualPoint = { x: number; y: number };

const EDGE = 8;
const BASE = 10;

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

/** The scene is drawn on this page and stretched to the screen it is on. */
export const scenePage = { width: 390, height: 844 } as const;
export const sceneHills = [
  "M0 306C60 270 112 300 168 286S286 236 390 282V844H0Z",
  "M0 352C70 322 128 334 196 346S320 300 390 326V844H0Z",
  "M0 404C54 372 150 388 214 372S330 366 390 388V844H0Z",
] as const;

/** How high the sun stands: at the hills with nothing done, clear of them once all is. */
export const sunHeight = (share: number) => 326 - 166 * Math.min(1, Math.max(0, share));

/** One star for each step a ritual can have (at most 20), right of the title. */
export const stars: readonly RitualPoint[] = [
  [236, 150],
  [272, 112],
  [322, 132],
  [350, 184],
  [300, 206],
  [258, 196],
  [214, 214],
  [196, 164],
  [330, 226],
  [366, 146],
  [296, 160],
  [240, 236],
  [282, 238],
  [364, 214],
  [340, 104],
  [224, 122],
  [252, 170],
  [326, 172],
  [306, 248],
  [214, 188],
].map(([x, y]) => ({ x, y }) as RitualPoint);

/** The line that joins the finished stars. */
export const starLine = (count: number) =>
  stars
    .slice(0, count)
    .map(({ x, y }, index) => `${index ? "L" : "M"}${x} ${y}`)
    .join("");

/** The lit part of a moon, from a thin crescent (1) to full (5), 44 across. */
export function moonPath(rating: number) {
  if (rating >= 5) return "M22 2a20 20 0 1 1 0 40a20 20 0 1 1 0-40";
  const edge = [-14, -6, 0.1, 10][rating - 1] ?? 0.1;
  return `M22 2A20 20 0 0 1 22 42A${Math.abs(edge)} 20 0 0 ${edge < 0 ? 0 : 1} 22 2Z`;
}
