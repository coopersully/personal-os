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
}));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: h.platform,
}));
vi.mock("expo-router", () => ({ usePathname: () => h.path }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 50 }) }));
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

it("sits below the header buttons and leaves the page to VoiceOver on iPhone", () => {
  render(<AppToaster />);
  expect(h.toaster).toMatchObject({
    offset: 126,
    ToasterOverlayWrapper: ToastOverlay,
    ToastWrapper: BriefToast,
  });
  render(<ToastOverlay>Notice</ToastOverlay>);
  expect(screen.getByText("Notice")).toBeVisible();
  expect(h.overlay).toEqual({ unstable_accessibilityContainerViewIsModal: false });
});

it.each(["/tasks/habits", "/tasks/goals"])("clears the way back to Browse on %s", (path) => {
  h.path = path;
  render(<AppToaster />);
  // The header, up to 20 points of page, the 44-point link.
  expect(h.toaster.offset).toBeGreaterThanOrEqual(126 + 20 + 44);
  h.platform.OS = "web";
  render(<AppToaster />);
  expect(h.toaster.offset).toBe(62);
});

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
  expect(h.toaster).toMatchObject({ offset: 62, duration: 5000 });
  expect(h.toaster).not.toHaveProperty("ToasterOverlayWrapper");
  expect(h.toaster).not.toHaveProperty("ToastWrapper");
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
