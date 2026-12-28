// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ComponentProps, type PropsWithChildren, type Ref, useImperativeHandle } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as Native from "../../../test/native";
import { PictureTour } from "./picture-tour";
import { Tour } from "./tour.native";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  announce: vi.fn(),
  scrollTo: vi.fn(),
  settle: (_event: { nativeEvent: { contentOffset: { x: number } } }) => {},
  workspaces: ["today", "tasks", "calendar", "mail", "finances"],
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  AccessibilityInfo: { announceForAccessibility: h.announce },
  View: ({ style, ...props }: ComponentProps<typeof Native.View> & { style?: unknown }) => (
    <div data-style={JSON.stringify(style)}>
      <Native.View {...props} />
    </div>
  ),
  ScrollView: ({
    ref,
    horizontal,
    onMomentumScrollEnd,
    contentContainerStyle,
    children,
  }: PropsWithChildren<{
    ref?: Ref<{ scrollTo: (to: object) => void }>;
    horizontal?: boolean;
    onMomentumScrollEnd?: typeof h.settle;
    contentContainerStyle?: unknown;
  }>) => {
    useImperativeHandle(ref, () => ({ scrollTo: h.scrollTo }));
    if (horizontal && onMomentumScrollEnd) h.settle = onMomentumScrollEnd;
    return <section data-style={JSON.stringify(contentContainerStyle)}>{children}</section>;
  },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 48, bottom: 12, left: 0, right: 0 }),
}));
vi.mock("../../navigation/access", () => ({
  useWorkspaceAccess: () => ({ includes: (id: string) => h.workspaces.includes(id) }),
}));
vi.mock("../../components/glass-button", () => ({
  GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
beforeEach(() => {
  h.announce.mockClear();
  h.scrollTo.mockClear();
  h.workspaces = ["today", "tasks", "calendar", "mail", "finances"];
});
afterEach(cleanup);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("walks through every workspace, says each is an example, and ends with Done", () => {
  const finish = vi.fn();
  render(<Tour onFinish={finish} />);
  expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
  for (const [index, [title, drawing]] of (
    [
      ["Start with Today", /A morning sky/],
      ["Build your day, stone by stone", /An arch of eight stones/],
      ["See the whole day at once", /A day from morning to night/],
      ["Know who is waiting", /An open letter/],
      ["See your way to payday", /A green hill/],
    ] as const
  ).entries()) {
    if (index) press("Next");
    expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(screen.getByRole("image", { name: drawing })).toHaveAccessibleName(/^Example\. /);
    expect(screen.getByText(`Example ${index + 1} of 5, not your own data`)).toBeVisible();
    if (index) expect(h.announce).toHaveBeenLastCalledWith(`${title}, example ${index + 1} of 5`);
  }
  expect(h.announce).toHaveBeenCalledTimes(4);
  press("Back");
  expect(screen.getByRole("heading", { name: "Know who is waiting" })).toBeVisible();
  press("Next");
  expect(finish).not.toHaveBeenCalled();
  press("Done");
  expect(finish).toHaveBeenCalledOnce();
});

it("follows a swipe, and the buttons move the same pages", () => {
  render(<PictureTour onFinish={vi.fn()} />);
  act(() => h.settle({ nativeEvent: { contentOffset: { x: 781 } } }));
  expect(screen.getByRole("heading", { name: "See the whole day at once" })).toBeVisible();
  expect(screen.getAllByRole("heading")).toHaveLength(1);
  expect(h.announce).toHaveBeenLastCalledWith("See the whole day at once, example 3 of 5");
  press("Next");
  expect(h.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ x: 1170 }));
  press("Back");
  expect(h.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ x: 780 }));
  // A pull past either end stays on the page there.
  act(() => h.settle({ nativeEvent: { contentOffset: { x: -300 } } }));
  expect(screen.getByRole("heading", { name: "Start with Today" })).toBeVisible();
  act(() => h.settle({ nativeEvent: { contentOffset: { x: 9000 } } }));
  expect(screen.getByRole("button", { name: "Done" })).toBeVisible();
});

it("keeps the example in one place and Back opposite Next", () => {
  render(<PictureTour onFinish={vi.fn()} />);
  const pages = [...document.querySelectorAll("section section")];
  expect(pages).toHaveLength(5);
  for (const page of pages)
    expect(page.getAttribute("data-style")).toMatch(
      /"flexGrow":1,"justifyContent":"space-between"/,
    );
  const bar = (name: string) =>
    screen.getByRole("button", { name }).closest("[data-style]")?.getAttribute("data-style");
  expect(bar("Next")).toContain('"justifyContent":"flex-end"');
  press("Next");
  expect(bar("Back")).toContain('"justifyContent":"space-between"');
});

it("can be closed from any page", () => {
  const finish = vi.fn();
  render(<PictureTour onFinish={finish} />);
  press("Close tour");
  expect(finish).toHaveBeenCalledOnce();
});

it("shows only the workspaces the account can open", () => {
  h.workspaces = ["finances"];
  render(<PictureTour onFinish={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "See your way to payday" })).toBeVisible();
  expect(screen.getByText("An example, not your own data")).toBeVisible();
  expect(screen.getByRole("button", { name: "Done" })).toBeVisible();
  cleanup();
  h.workspaces = [];
  const finish = vi.fn();
  render(<PictureTour onFinish={finish} />);
  expect(finish).toHaveBeenCalledOnce();
});
