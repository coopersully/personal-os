import { expect, it, vi } from "vitest";
import { arcs } from "../auth/setup-sky";
import { arcEdge, arcPoints, climbingPath, haloOf } from "./ritual-geometry";
import { cardPalette, ritualPalette, skyAt } from "./ritual-palette";
import { timerClock, timerLeft } from "./ritual-timer";

vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-haptics", () => ({}));
vi.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
vi.mock("react-native-safe-area-context", () => ({}));
vi.mock("../../components/glass-surface", () => ({ GlassSurface: () => null }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../auth/setup-buttons", () => ({ PressableFade: () => null }));

it("spreads the steps along the arc, highest in the middle, and centers a lone one", () => {
  const points = arcPoints(320, 40, 5);
  expect(points).toHaveLength(5);
  expect(points.map(({ x }) => x)).toEqual([...points].map(({ x }) => x).sort((a, b) => a - b));
  expect(Math.min(...points.map(({ y }) => y))).toBe(points[2]?.y);
  expect(arcPoints(320, 40, 1)[0]?.x).toBeCloseTo(160);
});

it("climbs from the bottom, filling the screen until the steps need more room", () => {
  const short = climbingPath(540, 7);
  expect(short.height).toBe(540);
  expect(short.points[0]?.y).toBeGreaterThan(short.points[6]?.y ?? Infinity);
  const long = climbingPath(540, 20);
  expect(long.height).toBeGreaterThan(540);
  expect(long.points.at(-1)?.y).toBeGreaterThan(0);
  expect(long.line).toMatch(/^M[\d.]+ [\d.]+L/);
  expect(climbingPath(540, 1).points).toHaveLength(1);
});

it("counts down from the clock, not from ticks", () => {
  expect(timerLeft({ left: 5000, endsAt: null }, 99)).toBe(5000);
  expect(timerLeft({ left: 5000, endsAt: 8000 }, 6000)).toBe(2000);
  expect(timerLeft({ left: 5000, endsAt: 8000 }, 9000)).toBe(0);
  expect(timerClock(245_000)).toBe("4:05");
  expect(timerClock(1)).toBe("0:01");
  expect(timerClock(0)).toBe("0:00");
});

it("draws the card in Today's own sky with the ritual's sun or moon", () => {
  const card = cardPalette("evening", { ink: "ink", secondary: "quiet", dark: false });
  expect(card).toMatchObject({ ink: "ink", secondary: "quiet", dark: false });
  // A pale moon would vanish in a light sky.
  expect(card.orb).not.toBe(ritualPalette("evening").orb);
  expect(cardPalette("evening", { ink: "i", secondary: "s", dark: true }).orb).toBe(
    ritualPalette("evening").orb,
  );
  expect(cardPalette("morning", { ink: "i", secondary: "s", dark: true }).dark).toBe(true);
});

it("knows the sky's color at any height, so a fading edge matches it", () => {
  const sky = { top: "#000000", bottom: "#ff8000" };
  expect([skyAt(sky, -1), skyAt(sky, 0.5), skyAt(sky, 2)]).toEqual([
    "#000000",
    "#804000",
    "#ff8000",
  ]);
});

it("keeps the whole sun on the page at every step", () => {
  const orb = 60;
  const reach = haloOf(orb) / 2;
  // The arc's own width on a 375 and a 390 point iPhone; the page adds 22 at each side, 16 on top.
  for (const width of [331, 346])
    for (const count of [1, 2, 4])
      for (const { x, y } of arcPoints(width, 150, count, arcEdge(orb))) {
        expect(x - reach).toBeGreaterThanOrEqual(-22);
        expect(x + reach).toBeLessThanOrEqual(width + 22);
        expect(y - reach).toBeGreaterThanOrEqual(-16);
      }
});

it("gives setup's skies room for their whole sun", () => {
  for (const { top, width, height, sun } of Object.values(arcs)) {
    expect(sun.x - sun.halo).toBeGreaterThanOrEqual(0);
    expect(sun.x + sun.halo).toBeLessThanOrEqual(width);
    expect(sun.y - sun.halo).toBeGreaterThanOrEqual(top);
    expect(sun.y + sun.halo).toBeLessThanOrEqual(top + height);
  }
});
