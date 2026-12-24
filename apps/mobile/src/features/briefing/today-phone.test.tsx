// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { CSSProperties, PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TodayHeroBackdrop } from "./today-hero";
import { TodayRow } from "./today-list";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ platform: { OS: "ios" } }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: h.platform,
  View: ({
    style,
    testID = "box",
    children,
  }: PropsWithChildren<{ style?: CSSProperties; testID?: string }>) => (
    <div data-testid={testID} data-right={style?.paddingRight}>
      {children}
    </div>
  ),
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("./sky-context", () => ({ useTodaySky: () => ({ sky: { topColor: "#123456" } }) }));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <i data-testid={name} />,
}));
beforeEach(() => {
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

it("ends a row's words before the round chat button on iPhone only", () => {
  const room = () => Number(screen.getAllByTestId("box")[0]?.getAttribute("data-right"));
  row();
  // The page is 18 points in; the button covers the last 76 points of the screen.
  expect(18 + room()).toBeGreaterThan(76);
  cleanup();
  h.platform.OS = "web";
  row();
  expect(room()).toBe(16);
});

it("leaves the arrow out where the round chat button would cover it", () => {
  row();
  expect(screen.getByRole("button", { name: "Water the plants" })).toBeEnabled();
  expect(screen.queryByTestId("chevron")).not.toBeInTheDocument();
  cleanup();
  h.platform.OS = "web";
  row();
  expect(screen.getByTestId("chevron")).toBeInTheDocument();
});
