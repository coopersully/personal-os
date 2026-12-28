// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepNotices } from "./action-toast";
import { AppToaster, noticeMs, TimedToast, ToastOverlay } from "./app-toaster";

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
  reader: false,
  window: { width: 390, height: 844, fontScale: 1, scale: 3 },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: h.platform,
  AccessibilityInfo: {
    announceForAccessibility() {},
    isScreenReaderEnabled: async () => h.reader,
    addEventListener: () => ({ remove() {} }),
  },
  useWindowDimensions: () => h.window,
}));
vi.mock("expo-router", () => ({ usePathname: () => h.path, useIsFocused: () => true }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 50, bottom: 34 }),
}));
vi.mock("./forms/form-save", () => ({ useFormKeyboardOffset: () => h.keyboard, formSaveGap: 12 }));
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
vi.mock("react-native-svg", () => ({
  default: ({ children }: PropsWithChildren) => <span data-testid="mark">{children}</span>,
  Circle: ({ strokeDashoffset }: { strokeDashoffset?: unknown }) => (
    <i data-testid={strokeDashoffset === undefined ? "disc" : "ring"} />
  ),
  Path: () => null,
}));
vi.mock("./icons", () => ({ Icon: () => null }));
beforeEach(() => {
  vi.useFakeTimers();
  h.platform.OS = "ios";
  h.path = "/tasks";
  h.keyboard = 0;
  h.reader = false;
  h.dismiss.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const Toast = ({ icon }: Record<string, unknown>) => <p>Saved{icon as ReactNode}</p>;
const show = (props: Record<string, unknown>) => (
  <TimedToast toastId="saved">
    <Toast {...props} />
  </TimedToast>
);
const after = (ms: number) => act(() => vi.advanceTimersByTime(ms));

it("rests beside the round button and leaves the page to VoiceOver on iPhone", () => {
  render(<AppToaster />);
  expect(h.toaster).toMatchObject({
    position: "bottom-center",
    swipeDirections: ["bottom"],
    closeButton: false,
    ToasterOverlayWrapper: ToastOverlay,
    ToastWrapper: TimedToast,
  });
  const { style } = h.toaster.toastOptions as { style: { alignSelf: string; maxWidth: number } };
  expect(style.alignSelf).toBe("flex-start");
  // The button is 56 points wide and keeps the page's space beside it.
  expect(style.maxWidth).toBeLessThanOrEqual(390 - 56 - 16 * 2);
  render(<ToastOverlay>Notice</ToastOverlay>);
  expect(screen.getByText("Notice")).toBeVisible();
  expect(h.overlay).toEqual({ unstable_accessibilityContainerViewIsModal: false });
});

it.each([
  ["ios", 0],
  ["web", undefined],
])("gives the words their own width on %s", (os, flex) => {
  h.platform.OS = os;
  render(<AppToaster />);
  const { textContainerStyle } = h.toaster.toastOptions as { textContainerStyle: object };
  // The library starts from `flex: 1`. An iPhone reads that with an "auto" basis as zero width, so it
  // has to be canceled there; a browser reads `flex: 0` as zero width, so it must be left out here.
  expect({ flex: undefined, ...textContainerStyle }).toMatchObject({
    flex,
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: "auto",
  });
});

it("keeps one height on every page and rises only above an open keyboard", () => {
  render(<AppToaster />);
  const resting = h.toaster.offset;
  // Level with the round button: 34 - 12 of inset, a row of 56, its gap of 16 and half of 56 - 48.
  expect(resting).toBe(34 - 12 + 56 + 16 + 4);
  h.path = "/settings";
  render(<AppToaster />);
  expect(h.toaster.offset).toBe(resting);
  h.keyboard = 336;
  render(<AppToaster />);
  // Clear of the form's button, which rides on the keyboard.
  expect(h.toaster.offset).toBeGreaterThanOrEqual(336 + 56);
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
      titleStyle: { maxHeight: number; lineHeight: number; paddingVertical: number };
    };
    expect(titleStyle.maxHeight).toBeLessThanOrEqual(height / 3);
    // Whole lines only, so no line is cut through.
    const line = titleStyle.lineHeight * Math.min(1.6, scale);
    const shown = (titleStyle.maxHeight - titleStyle.paddingVertical * 2) / line;
    expect(shown).toBeCloseTo(Math.round(shown));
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

it("rests at the bottom center in a browser, no wider than its words", () => {
  h.platform.OS = "web";
  h.window = { ...h.window, width: 1280 };
  render(<AppToaster />);
  expect(h.toaster).toMatchObject({ position: "bottom-center", ToastWrapper: TimedToast });
  expect(h.toaster).not.toHaveProperty("ToasterOverlayWrapper");
  const { style } = h.toaster.toastOptions as { style: { alignSelf: string } };
  expect(style.alignSelf).toBe("center");
  // It hangs from the window, and the page on either side still takes clicks.
  expect(h.toaster.positionerStyle).toEqual({
    position: "fixed",
    zIndex: 200,
    left: 384,
    width: 512,
  });
  // A narrow window has the phone's round button to stay beside.
  h.window = { ...h.window, width: 390 };
  render(<AppToaster />);
  expect(h.toaster).toMatchObject({ toastOptions: { style: { alignSelf: "flex-start" } } });
  expect(h.toaster.positionerStyle).toMatchObject({ left: 0 });
});

const undo = { label: "Undo" };
it.each([
  [{ variant: "success" }, noticeMs.plain],
  [{ variant: "info" }, noticeMs.plain],
  [{ variant: "error" }, noticeMs.action],
  [{ variant: "success", action: undo }, noticeMs.action],
])("ends %o after %s ms", (props, time) => {
  render(show(props));
  after(time - 1);
  expect(h.dismiss).not.toHaveBeenCalled();
  after(1);
  expect(h.dismiss).toHaveBeenCalledExactlyOnceWith("saved");
});

it("keeps work that is still going until its result replaces it", () => {
  render(show({ variant: "loading" }));
  after(60_000);
  expect(h.dismiss).not.toHaveBeenCalled();
});

it("leaves a notice with its own time to the library", () => {
  render(show({ variant: "info", action: undo, duration: 10_000 }));
  after(60_000);
  expect(h.dismiss).not.toHaveBeenCalled();
});

it("gives an updated notice its whole time", () => {
  const { rerender } = render(show({ variant: "error", title: "Not saved" }));
  after(noticeMs.action - 1);
  rerender(show({ variant: "error", title: "Still not saved" }));
  after(noticeMs.action - 1);
  expect(h.dismiss).not.toHaveBeenCalled();
  after(1);
  expect(h.dismiss).toHaveBeenCalledOnce();
});

it("waits for a screen reader when there is something to press", async () => {
  h.reader = true;
  render(show({ variant: "success", action: undo }));
  await act(async () => {});
  after(60_000);
  expect(h.dismiss).not.toHaveBeenCalled();
  expect(screen.queryByTestId("ring")).toBeNull();
});

it("marks how it went, with a ring while Undo is still possible", () => {
  const { rerender } = render(show({ variant: "success" }));
  expect(screen.getByTestId("mark")).toBeTruthy();
  expect(screen.queryByTestId("ring")).toBeNull();
  rerender(show({ variant: "success", action: undo }));
  expect(screen.getByTestId("ring")).toBeTruthy();
  rerender(show({ variant: "info" }));
  expect(screen.queryByTestId("mark")).toBeNull();
});

it("leaves once its button was used, unless the press could not act or gave it new words", () => {
  const Pressed = ({ action }: { action?: { onClick(): void } }) => (
    <button type="button" onClick={action?.onClick}>
      Undo
    </button>
  );
  const withAction = (action?: object) => (
    <TimedToast toastId="saved">
      <Pressed {...(action && { action: action as { onClick(): void } })} />
    </TimedToast>
  );
  const undone = vi.fn();
  const view = render(withAction({ label: "Undo", onClick: undone }));
  fireEvent.click(screen.getByRole("button"));
  expect(undone).toHaveBeenCalledOnce();
  expect(h.dismiss).toHaveBeenCalledExactlyOnceWith("saved");

  h.dismiss.mockClear();
  view.rerender(withAction({ label: "Undo", onClick: () => false }));
  fireEvent.click(screen.getByRole("button"));
  expect(h.dismiss).not.toHaveBeenCalled();

  // "Not sent" takes the place of "Sending…" under the same id.
  view.rerender(withAction({ label: "Undo", onClick: () => view.rerender(withAction()) }));
  fireEvent.click(screen.getByRole("button"));
  expect(h.dismiss).not.toHaveBeenCalled();
});

it("shows a child it can't read as it is", () => {
  render(<TimedToast toastId="saved">Saved</TimedToast>);
  expect(screen.getByText("Saved")).toBeVisible();
});
