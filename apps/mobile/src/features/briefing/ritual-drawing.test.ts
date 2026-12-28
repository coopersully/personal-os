import { expect, it, vi } from "vitest";
import { arcs } from "../auth/setup-sky";
import { arcPoints, moonPath, starLine, stars, sunHeight } from "./ritual-geometry";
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

it("raises the sun with how much is done, and never past the top", () => {
  expect(sunHeight(0)).toBeGreaterThan(sunHeight(0.5));
  expect(sunHeight(0.5)).toBeGreaterThan(sunHeight(1));
  expect([sunHeight(-1), sunHeight(2)]).toEqual([sunHeight(0), sunHeight(1)]);
});

it("has a star of its own for every step a ritual can hold, joined in order", () => {
  expect(new Set(stars.map(({ x, y }) => `${x},${y}`)).size).toBe(20);
  expect(starLine(2)).toBe(`M${stars[0]?.x} ${stars[0]?.y}L${stars[1]?.x} ${stars[1]?.y}`);
});

it("draws a different moon for each rating", () => {
  expect(new Set([1, 2, 3, 4, 5, 9].map(moonPath)).size).toBe(5);
});

it("counts down from the clock, not from ticks", () => {
  expect(timerLeft({ left: 5000, endsAt: null }, 99)).toBe(5000);
  expect(timerLeft({ left: 5000, endsAt: 8000 }, 6000)).toBe(2000);
  expect(timerLeft({ left: 5000, endsAt: 8000 }, 9000)).toBe(0);
  expect(timerClock(245_000)).toBe("4:05");
  expect(timerClock(1)).toBe("0:01");
  expect(timerClock(0)).toBe("0:00");
});

it("gives setup's skies room for their whole sun", () => {
  for (const { top, width, height, sun } of Object.values(arcs)) {
    expect(sun.x - sun.halo).toBeGreaterThanOrEqual(0);
    expect(sun.x + sun.halo).toBeLessThanOrEqual(width);
    expect(sun.y - sun.halo).toBeGreaterThanOrEqual(top);
    expect(sun.y + sun.halo).toBeLessThanOrEqual(top + height);
  }
});
