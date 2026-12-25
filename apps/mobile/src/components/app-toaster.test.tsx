// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepNotices } from "./action-toast";
import { AppToaster, BriefToast, briefToastMs, ToastOverlay } from "./app-toaster";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  path: "/tasks",
  dismiss: vi.fn(),
  toaster: {} as Record<string, unknown>,
  overlay: {} as Record<string, unknown>,
  keyboard: 0,
  window: { width: 390, height: 844, fontScale: 1, scale: 3 },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: h.platform,
  useWindowDimensions: () => h.window,
}));
vi.mock("expo-router", () => ({ usePathname: () => h.path }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 50, bottom: 34 }),
}));
vi.mock("./forms/form-save", () => ({ useFormKeyboardOffset: () => h.keyboard }));
vi.mock("react-native-screens", () => ({
  FullWindowOverlay: ({ children, ...props }: PropsWithChildren) => {
    h.overlay = props;
    return <div>{children}</div>;
  },
}));
vi.mock("sonner-native", () => ({
  toast: { dismiss: h.dismiss },
  Toaster: (props: Record<string, unknown>) => {
    h.toaster = props;
    return null;
  },
}));
vi.mock("./icons", () => ({ Icon: () => null }));
beforeEach(() => {
  vi.useFakeTimers();
  h.platform.OS = "ios";
  h.path = "/tasks";
  h.keyboard = 0;
  h.dismiss.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const Toast = (_: Record<string, unknown>) => <p>Saved</p>;
const show = (props: Record<string, unknown>) => (
  <BriefToast toastId="saved">
    <Toast {...props} />
  </BriefToast>
);
const after = (ms: number) => act(() => vi.advanceTimersByTime(ms));

it("rests above the dock and round button and leaves the page to VoiceOver on iPhone", () => {
  render(<AppToaster />);
  expect(h.toaster).toMatchObject({
    position: "bottom-center",
    // The home indicator, the dock, then the 56-point button with its space.
    offset: 34 + 56 + 80,
    ToasterOverlayWrapper: ToastOverlay,
    ToastWrapper: BriefToast,
  });
  render(<ToastOverlay>Notice</ToastOverlay>);
  expect(screen.getByText("Notice")).toBeVisible();
  expect(h.overlay).toEqual({ unstable_accessibilityContainerViewIsModal: false });
});

it("rests lower without a dock, and above an open keyboard", () => {
  h.path = "/settings";
  render(<AppToaster />);
  expect(h.toaster.offset).toBe(34 + 80);
  h.path = "/tasks";
  h.keyboard = 336;
  render(<AppToaster />);
  expect(h.toaster.offset).toBe(336 + 80);
});

it.each([
  [1, 844],
  [3.1, 844],
  [3.1, 667],
])(
  "keeps a notice's words to a third of the screen at text size %s on %s points",
  (scale, height) => {
    h.window = { ...h.window, height, fontScale: scale };
    render(<AppToaster />);
    h.window = { ...h.window, height: 844, fontScale: 1 };
    expect(h.toaster.maxFontSizeMultiplier).toBe(1.6);
    const { titleStyle } = h.toaster.toastOptions as {
      titleStyle: { maxHeight: number; lineHeight: number };
    };
    expect(titleStyle.maxHeight).toBeLessThanOrEqual(height / 3);
    // Whole lines only, so no line is cut through.
    const line = titleStyle.lineHeight * Math.min(1.6, scale);
    expect(titleStyle.maxHeight / line).toBeCloseTo(Math.round(titleStyle.maxHeight / line));
  },
);

it("shows newer notices beside one that must keep its Undo", () => {
  render(<AppToaster />);
  expect(h.toaster.visibleToasts).toBe(1);
  let release = () => {};
  act(() => {
    release = keepNotices();
  });
  expect(h.toaster.visibleToasts).toBeGreaterThan(10);
  act(() => {
    release();
    release();
  });
  expect(h.toaster.visibleToasts).toBe(1);
});

it("keeps the browser's place and time", () => {
  h.platform.OS = "web";
  render(<AppToaster />);
  expect(h.toaster).toMatchObject({ position: "top-center", offset: 62, duration: 5000 });
  expect(h.toaster).not.toHaveProperty("ToasterOverlayWrapper");
  expect(h.toaster).not.toHaveProperty("ToastWrapper");
});

it("marks a problem with an icon, and never plain news", () => {
  render(<AppToaster />);
  const icons = h.toaster.icons as Record<string, unknown>;
  expect(icons.info).toBeNull();
  expect(icons.error).toBeTruthy();
});

it.each(["success", "info"])("ends a plain %s after three seconds", (variant) => {
  render(show({ variant }));
  after(briefToastMs - 1);
  expect(h.dismiss).not.toHaveBeenCalled();
  after(1);
  expect(h.dismiss).toHaveBeenCalledExactlyOnceWith("saved");
});

it.each([
  { variant: "error" },
  { variant: "warning" },
  { variant: "loading" },
  { variant: "success", action: { label: "Undo" } },
  { variant: "info", cancel: { label: "Not now" } },
  { variant: "success", duration: 10_000 },
])("leaves %o its own time", (props) => {
  render(show(props));
  after(60_000);
  expect(h.dismiss).not.toHaveBeenCalled();
});

it("counts from the result, not from the start of the work", () => {
  const { rerender } = render(show({ variant: "loading" }));
  after(20_000);
  rerender(show({ variant: "success" }));
  after(briefToastMs - 1);
  expect(h.dismiss).not.toHaveBeenCalled();
  after(1);
  expect(h.dismiss).toHaveBeenCalledOnce();
});

it("does nothing for a child it can't read", () => {
  render(<BriefToast toastId="saved">Saved</BriefToast>);
  after(60_000);
  expect(h.dismiss).not.toHaveBeenCalled();
});
