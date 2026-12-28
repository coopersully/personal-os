// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TodayHeroBackdrop } from "./today-hero";
import { TodayRow } from "./today-list";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ platform: { OS: "ios" }, sky: { topColor: "#123456" } }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: h.platform,
  View: ({ testID = "box", children }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  ),
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("./sky-context", () => ({ useTodaySky: () => ({ sky: h.sky }) }));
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

it("leaves the arrow out on iPhone, where the whole row is the button", () => {
  row();
  expect(screen.getByRole("button", { name: "Water the plants" })).toBeEnabled();
  expect(screen.queryByTestId("chevron")).not.toBeInTheDocument();
  cleanup();
  h.platform.OS = "web";
  row();
  expect(screen.getByTestId("chevron")).toBeInTheDocument();
});

it("puts stars over a clear night on iPhone, and never by day, in cloud or on the web", () => {
  const starry = (sky: Record<string, string>, OS = "ios") => {
    h.platform.OS = OS;
    h.sky = { topColor: "#123456", ...sky };
    const { unmount } = render(<TodayHeroBackdrop />);
    const found = !!screen.queryByTestId("stars");
    unmount();
    return found;
  };
  expect(starry({ phase: "night", condition: "clear" })).toBe(true);
  expect(starry({ phase: "day", condition: "clear" })).toBe(false);
  expect(starry({ phase: "night", condition: "overcast" })).toBe(false);
  expect(starry({ phase: "night", condition: "clear" }, "web")).toBe(false);
});
