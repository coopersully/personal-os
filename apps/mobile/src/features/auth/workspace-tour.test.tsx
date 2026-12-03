// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tourScreens } from "./tour-screens";
import { tourTitles, WorkspaceTour } from "./workspace-tour";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const animation = vi.hoisted(() => ({
  reduced: true,
  timing: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Animated: {
      View: native.View,
      Value: class {
        setValue = vi.fn();
      },
      timing: animation.timing,
      Image: ({ source, testID }: { source: number; testID?: string }) => (
        <div data-testid={testID ?? "tour-next-frame"} data-source={String(source)} />
      ),
    },
    Image: ({ source }: { source: number }) => (
      <div data-testid="tour-current-frame" data-source={String(source)} />
    ),
    View: ({ children, accessibilityLabel }: PropsWithChildren<{ accessibilityLabel?: string }>) =>
      accessibilityLabel ? (
        <div role="img" aria-label={accessibilityLabel}>
          {children}
        </div>
      ) : (
        <div>{children}</div>
      ),
  };
});
vi.mock("react-native-reanimated", async () => ({
  default: { View: (await import("../../../test/native")).View },
  useReducedMotion: () => animation.reduced,
}));
vi.mock("../../components/action-toast", () => ({ actionToast: () => ({}) }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./context", () => ({ useOptionalAuth: () => null }));
beforeEach(() => {
  animation.reduced = true;
  animation.timing.mockReset();
  animation.timing.mockReturnValue({ start: animation.start, stop: animation.stop });
  animation.start.mockReset();
  animation.stop.mockReset();
});
afterEach(cleanup);

it("previews every workspace before bringing the same day together in Today", () => {
  expect(tourTitles).toEqual([
    "Meet nohmi",
    "Tasks",
    "Calendar",
    "Mail",
    "Finances",
    "Today at a glance",
  ]);
  const view = render(<WorkspaceTour page={0} />);
  for (const [page, description] of [
    /My agent replies/,
    /Picnic prep gains/,
    /Saturday’s agenda/,
    /Maya’s inbox/,
    /Finance review backlog/,
    /Today brings/,
  ].entries()) {
    view.rerender(<WorkspaceTour page={page} />);
    expect(screen.getByRole("img", { name: description })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Replay example" })).toBeNull();
  }
});

it("keeps the complete light and dark before/after capture matrix at the app viewport size", () => {
  const scenes = ["chat", "tasks", "calendar", "mail", "finances", "today"];
  for (const scene of scenes) {
    for (const theme of ["light", "dark"]) {
      for (const state of ["before", "after"]) {
        const image = readFileSync(
          resolve(process.cwd(), `apps/mobile/assets/tour/${scene}-${theme}-${state}.png`),
        );
        expect(image.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
        expect(image.readUInt32BE(16)).toBe(786);
        expect(image.readUInt32BE(20)).toBe(1704);
      }
    }
  }
});

it("crossfades the current scene and restarts that transition when replayed", () => {
  animation.reduced = false;
  const after = tourScreens[1].light[1];
  render(<WorkspaceTour page={1} />);
  expect(screen.getByTestId("tour-current-frame").getAttribute("data-source")).toBe(
    String(tourScreens[1].light[0]),
  );
  expect(screen.getByTestId("tour-next-frame").getAttribute("data-source")).toBe(String(after));
  expect(animation.timing).toHaveBeenCalledWith(expect.anything(), {
    toValue: 1,
    delay: 1050,
    duration: 550,
    useNativeDriver: true,
  });
  expect(animation.start).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByRole("button", { name: "Replay example" }));
  expect(animation.stop).toHaveBeenCalledOnce();
  expect(animation.timing).toHaveBeenCalledTimes(2);
  expect(animation.start).toHaveBeenCalledTimes(2);
});
