// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cloudCount, moonLook, type SkyLook } from "./sky-scene";
import { TodayHeroBackdrop } from "./today-hero";
import { TodayRow } from "./today-list";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ platform: { OS: "ios" }, sky: {} as object }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: h.platform,
  View: ({ testID = "box", children }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  ),
}));
vi.mock("react-native-svg", () => {
  const Shape = ({ testID, children }: PropsWithChildren<{ testID?: string }>) => (
    <i data-testid={testID}>{children}</i>
  );
  return {
    default: Shape,
    Circle: Shape,
    Defs: Shape,
    G: Shape,
    LinearGradient: Shape,
    Path: Shape,
    RadialGradient: Shape,
    Rect: Shape,
    Stop: Shape,
  };
});
vi.mock("./sky-context", () => ({ useTodaySky: () => ({ sky: h.sky }) }));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <i data-testid={name} />,
}));
beforeEach(() => {
  h.sky = sky();
  h.platform.OS = "ios";
});
afterEach(cleanup);
const row = () => render(<TodayRow title="Water the plants" onPress={() => {}} />);

it("carries the sky above the page on a phone, and only there", () => {
  render(<TodayHeroBackdrop />);
  expect(screen.getByTestId("today-sky-above")).toBeInTheDocument();
  cleanup();
  h.platform.OS = "web";
  render(<TodayHeroBackdrop />);
  expect(screen.queryByTestId("today-sky-above")).not.toBeInTheDocument();
});

it("leaves the arrow out on iPhone, where the whole row is the button", () => {
  row();
  expect(screen.getByRole("button", { name: "Water the plants" })).toBeEnabled();
  expect(screen.queryByTestId("chevron")).not.toBeInTheDocument();
  cleanup();
  h.platform.OS = "web";
  row();
  expect(screen.getByTestId("chevron")).toBeInTheDocument();
});

const sky = (over: Partial<SkyLook> = {}) => ({
  topColor: "#123456",
  phase: "day",
  condition: "clear",
  celestial: "sun",
  celestialX: 0.5,
  celestialY: 0.1,
  moonPhase: 0.5,
  cover: 0.12,
  wind: 0.6,
  inkOnDark: false,
  hazeColor: "#ffffff",
  hillColors: ["#aaccbb", "#88bbaa", "#66aa88"],
  cloudOpacity: 0.62,
  fogOpacity: 0.85,
  ...over,
});
const drawn = (over: Partial<SkyLook>, OS = "ios") => {
  h.platform.OS = OS;
  h.sky = sky(over);
  const { container, unmount } = render(<TodayHeroBackdrop />);
  const found = [...container.querySelectorAll("[data-testid^='sky-']")].map((shape) =>
    shape.getAttribute("data-testid")?.slice(4),
  );
  unmount();
  return found;
};

it("draws the weather that is outside across the header, on the phone and in the browser", () => {
  for (const OS of ["ios", "web"]) {
    expect(drawn({}, OS)).toEqual(["sun"]);
    expect(drawn({ condition: "cloudy", cover: 0.5 }, OS)).toEqual(["sun", "cloud", "cloud"]);
    expect(drawn({ condition: "rain" }, OS)).toEqual([...Array(5).fill("cloud"), "rain"]);
    expect(drawn({ condition: "snow" }, OS)).toContain("snow");
    expect(drawn({ condition: "storm" }, OS)).toEqual(
      expect.arrayContaining(["lightning", "rain"]),
    );
    expect(drawn({ condition: "fog" }, OS)).toEqual(["fog"]);
  }
});

it("shows stars and tonight's moon only when the night is open enough to see them", () => {
  const night = { phase: "night", celestial: "moon", inkOnDark: true } as const;
  expect(drawn(night)).toEqual(["stars", "moon"]);
  expect(drawn({ ...night, condition: "overcast" })).toEqual(Array(5).fill("cloud"));
  expect([0, 0.25, 0.5, 0.75].map(moonLook)).toEqual([
    { rating: 1, waning: false },
    { rating: 3, waning: false },
    { rating: 5, waning: false },
    { rating: 3, waning: true },
  ]);
});

it("brings in clouds as the sky covers over", () => {
  const count = (condition: SkyLook["condition"], cover: number) =>
    cloudCount({ condition, cover });
  expect([
    count("clear", 0.12),
    count("clear", 0.4),
    count("cloudy", 0.5),
    count("cloudy", 0.7),
    count("overcast", 0.9),
  ]).toEqual([0, 1, 2, 3, 5]);
});
