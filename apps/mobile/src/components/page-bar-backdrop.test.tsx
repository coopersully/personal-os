// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PageBarBackdrop } from "./page-bar-backdrop";
import { PageBarBackdrop as WebBackdrop } from "./page-bar-backdrop.web";
import { fadeColor, fadeColors } from "./page-bar-fade";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const preference = vi.hoisted(() => ({
  platform: { OS: "ios" },
  initial: vi.fn<() => Promise<boolean>>(),
  subscribe:
    vi.fn<(event: string, listener: (enabled: boolean) => void) => { remove: () => void }>(),
  remove: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: preference.platform,
  AccessibilityInfo: {
    isReduceTransparencyEnabled: preference.initial,
    addEventListener: preference.subscribe,
  },
  StyleSheet: { absoluteFill: { position: "absolute" } },
  View: ({
    children,
    testID,
    style,
    pointerEvents,
  }: PropsWithChildren<{
    testID?: string;
    style?: unknown;
    pointerEvents?: string;
  }>) => (
    <div
      data-testid={testID}
      data-style={JSON.stringify(style)}
      data-pointer-events={pointerEvents}
    >
      {children}
    </div>
  ),
}));
vi.mock("@react-native-masked-view/masked-view", () => ({
  default: ({ children, maskElement }: PropsWithChildren<{ maskElement: ReactNode }>) => (
    <div data-testid="mask">
      {maskElement}
      {children}
    </div>
  ),
}));
vi.mock("expo-blur", () => ({
  BlurView: ({ tint, intensity }: { tint: string; intensity: number }) => (
    <div data-testid="blur" data-tint={tint} data-intensity={intensity} />
  ),
}));
vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ colors, end }: { colors: string[]; end: { y: number } }) => (
    <div data-testid="gradient" data-colors={colors.join("|")} data-end={end.y} />
  ),
}));
afterEach(() => {
  cleanup();
  preference.platform.OS = "ios";
  vi.resetAllMocks();
});

it("fades the page's own color to clear without shifting hue", () => {
  expect(fadeColors("#18181b")).toEqual([
    "rgba(24,24,27,0)",
    "rgba(24,24,27,0.78)",
    "rgba(24,24,27,0.9)",
  ]);
  expect(fadeColor("rgb(20, 33,65)", 0.5)).toBe("rgba(20,33,65,0.5)");
  expect(fadeColor("white", 0)).toBe("transparent");
  expect(fadeColor("white", 0.5)).toBe("white");
});

it("blurs what scrolls behind under a mask and lays the page fade on top", async () => {
  preference.initial.mockResolvedValue(false);
  preference.subscribe.mockReturnValue({ remove: preference.remove });
  const { rerender } = render(<PageBarBackdrop color="#faf9f7" dark={false} />);
  expect(await screen.findByTestId("blur")).toHaveAttribute("data-tint", "light");
  const [mask, fade] = screen.getAllByTestId("gradient");
  expect(mask).toHaveAttribute("data-colors", "transparent|black");
  expect(fade).toHaveAttribute("data-colors", fadeColors("#faf9f7").join("|"));
  rerender(<PageBarBackdrop color="#18181b" dark />);
  expect(screen.getByTestId("blur")).toHaveAttribute("data-tint", "dark");
  const bar = screen.getByTestId("blur").dataset.intensity;
  expect(screen.getAllByTestId("gradient").map((node) => node.dataset.end)).toEqual(["1", "1"]);
  // A header is the same blur, solid at the top of the screen instead of the bottom.
  rerender(<PageBarBackdrop color="#18181b" dark edge="top" solidFrom={0.2} />);
  expect(screen.getByTestId("blur").dataset.intensity).toBe(bar);
  expect(screen.getAllByTestId("gradient").map((node) => node.dataset.end)).toEqual(["0", "0"]);
});

it("keeps the icon row opaque in both themes and responds to live iPhone changes", async () => {
  preference.initial.mockResolvedValue(true);
  preference.subscribe.mockReturnValue({ remove: preference.remove });
  const { rerender, unmount } = render(
    <PageBarBackdrop color="#faf9f7" dark={false} overlap={56} />,
  );
  await act(async () => {});
  expect(preference.subscribe).toHaveBeenCalledWith(
    "reduceTransparencyChanged",
    expect.any(Function),
  );
  const change = preference.subscribe.mock.calls[0][1];
  const backdrop = () => screen.getByTestId("page-bar-backdrop");
  expect(backdrop()).toHaveAttribute("data-pointer-events", "none");
  expect(JSON.parse(backdrop().dataset.style ?? "{}")).toMatchObject({
    top: 56,
    backgroundColor: "#faf9f7",
  });
  expect(screen.queryByTestId("mask")).toBeNull();
  expect(screen.queryByTestId("gradient")).toBeNull();
  act(() => change(false));
  expect(screen.getByTestId("blur")).toBeInTheDocument();
  act(() => change(true));
  rerender(<PageBarBackdrop color="#18181b" dark overlap={0} />);
  expect(JSON.parse(backdrop().dataset.style ?? "{}")).toMatchObject({
    top: 0,
    backgroundColor: "#18181b",
  });
  expect(screen.queryByTestId("blur")).toBeNull();
  expect(preference.subscribe).toHaveBeenCalledTimes(1);
  unmount();
  expect(preference.remove).toHaveBeenCalledOnce();
});

it("keeps the dock opaque while reading and ignores a stale result after a change", async () => {
  let resolve!: (enabled: boolean) => void;
  preference.initial.mockReturnValue(new Promise((done) => (resolve = done)));
  preference.subscribe.mockReturnValue({ remove: preference.remove });
  render(<PageBarBackdrop color="#18181b" dark />);
  expect(screen.queryByTestId("blur")).toBeNull();
  act(() => preference.subscribe.mock.calls[0][1](true));
  await act(async () => resolve(false));
  expect(screen.queryByTestId("blur")).toBeNull();
});

it("keeps the opaque fallback when the initial preference is unavailable", async () => {
  preference.initial.mockRejectedValue(new Error("unavailable"));
  preference.subscribe.mockReturnValue({ remove: preference.remove });
  render(<PageBarBackdrop color="#18181b" dark />);
  await act(async () => {});
  expect(screen.queryByTestId("blur")).toBeNull();
});

it("does not request the iPhone preference on Android", () => {
  preference.platform.OS = "android";
  render(<PageBarBackdrop color="#18181b" dark />);
  expect(screen.getAllByTestId("gradient")).toHaveLength(2);
  expect(preference.initial).not.toHaveBeenCalled();
  expect(preference.subscribe).not.toHaveBeenCalled();
});

it("draws the same fade and masked blur with CSS in the browser", () => {
  const { rerender } = render(<WebBackdrop color="#faf9f7" dark={false} />);
  const style = screen.getByTestId("page-bar-backdrop").getAttribute("data-style") ?? "";
  expect(style).toContain("rgba(250,249,247,0) 0%");
  expect(style).toContain("rgba(250,249,247,0.9) 100%");
  expect(style).toContain("blur(20px)");
  expect(style).toContain("black 36%");
  // No material edge: the bar is only the page.
  expect(style).not.toMatch(/border|boxShadow/);
  rerender(<WebBackdrop color="#faf9f7" dark={false} edge="top" solidFrom={0.2} />);
  const header = screen.getByTestId("page-bar-backdrop").getAttribute("data-style") ?? "";
  expect(header).toContain("linear-gradient(to top, rgba(250,249,247,0) 0%");
  expect(header).toContain("blur(20px)");
  expect(header).toContain("black 17%");
});
