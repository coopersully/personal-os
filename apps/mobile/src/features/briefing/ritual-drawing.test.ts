import { expect, it, vi } from "vitest";
import { arcPoints, climbingPath } from "./ritual-geometry";
import { cardPalette, ritualPalette, skyAt } from "./ritual-palette";
import { timerClock, timerLeft } from "./ritual-timer";

vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-haptics", () => ({}));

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
