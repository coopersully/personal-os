// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Modal } from "../../components/modal";
import { modalLeaveMs } from "../../components/open-modals";
import { onAlertPermissionChange } from "../notifications/events";
import type * as browser from "./device";
import * as iphone from "./device.ios";
import { PermissionPrompt } from "./prompt";
import { PermissionsScreen } from "./screen";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  ready: true,
  segments: ["(workspaces)", "today"],
  tour: vi.fn(),
  keyboard: {} as Record<string, () => void>,
  saved: null as string | null,
  workspaces: undefined as string[] | undefined,
  setup: null as string | null,
  session: {},
  shouldOpen: vi.fn(),
  shouldOpenFinance: vi.fn(),
  hasLeft: vi.fn(),
  setItem: vi.fn(async () => {}),
  alerts: vi.fn(),
  askAlerts: vi.fn(),
  place: vi.fn(),
  askPlace: vi.fn(),
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: vi.fn(() => true) },
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Modal: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Keyboard: {
    addListener: (name: string, listener: () => void) => {
      h.keyboard[name] = listener;
      return { remove: () => {} };
    },
  },
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    session: h.session,
    state: {
      user: {
        id: "owner",
        workspaces: h.workspaces,
        ...(h.setup && { setup: { status: h.setup } }),
      },
    },
  }),
}));
vi.mock("expo-router", () => ({
  router: h.router,
  Redirect: ({ href }: { href: string }) => <span>Redirect {href}</span>,
  useRootNavigationState: () => (h.ready ? { key: "root" } : undefined),
  useSegments: () => h.segments,
}));
vi.mock("../auth/first-tour", () => ({
  FirstTour: ({ ready }: { ready: boolean }) => {
    h.tour(ready);
    return null;
  },
}));
vi.mock("../auth/first-setup-memory", () => ({
  shouldOpenSetup: h.shouldOpen,
  shouldOpenFinanceSetup: h.shouldOpenFinance,
  hasLeftSetup: h.hasLeft,
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => h.saved,
  setItemAsync: h.setItem,
}));
vi.mock("expo-notifications", () => ({
  IosAuthorizationStatus: { NOT_DETERMINED: 0 },
  getPermissionsAsync: h.alerts,
  requestPermissionsAsync: h.askAlerts,
}));
vi.mock("expo-location", () => ({
  PermissionStatus: { UNDETERMINED: "undetermined" },
  getForegroundPermissionsAsync: h.place,
  requestForegroundPermissionsAsync: h.askPlace,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
// Vitest resolves the browser file; these screens are the iPhone's.
vi.mock("./device", async (original) => ({
  ...(await original<typeof import("./device")>()),
  pendingPermissions: () => iphone.pendingPermissions(),
  requestNotifications: () => iphone.requestNotifications(),
  requestLocation: () => iphone.requestLocation(),
}));

const alerts = (status: number) => h.alerts.mockResolvedValue({ ios: { status } });
const place = (status: string) => h.place.mockResolvedValue({ status });
beforeEach(() => {
  vi.clearAllMocks();
  h.ready = true;
  h.segments = ["(workspaces)", "today"];
  h.saved = null;
  h.workspaces = undefined;
  h.setup = null;
  h.shouldOpen.mockResolvedValue(true);
  h.shouldOpenFinance.mockResolvedValue(true);
  h.hasLeft.mockReturnValue(false);
  h.router.canGoBack.mockReturnValue(true);
  alerts(0);
  place("undetermined");
  h.askAlerts.mockResolvedValue({ granted: true });
  h.askPlace.mockResolvedValue({ granted: true });
});
afterEach(cleanup);
const prompt = async () => {
  render(<PermissionPrompt />);
  await act(async () => {});
};
const proceed = async () => {
  const button = await screen.findByRole("button", { name: "Continue" });
  // It shows before the permissions are read, and a click on it does nothing until then.
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};

it("opens once after sign-in when iOS has not asked yet, and waits for navigation", async () => {
  h.ready = false;
  const { rerender } = render(<PermissionPrompt />);
  await act(async () => {});
  expect(h.router.push).not.toHaveBeenCalled();
  h.ready = true;
  rerender(<PermissionPrompt />);
  await waitFor(() => expect(h.router.push).toHaveBeenCalledExactlyOnceWith("/permissions"));
});

it("stays away once iOS has both answers", async () => {
  alerts(2);
  place("denied");
  await prompt();
  expect(h.router.push).not.toHaveBeenCalled();
});

it("does not come back for a location allowed only once, but does after a reinstall", async () => {
  h.saved = "asked";
  alerts(2);
  await prompt();
  expect(h.router.push).not.toHaveBeenCalled();
  cleanup();
  alerts(0);
  await prompt();
  expect(h.router.push).toHaveBeenCalledWith("/permissions");
});

const go = async (view: ReturnType<typeof render>, ...segments: string[]) => {
  h.segments = segments;
  view.rerender(<PermissionPrompt />);
  await act(async () => {});
};
it("never opens over an editor, and asks again on the next main page", async () => {
  let answer = (_: unknown) => {};
  h.alerts.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const view = render(<PermissionPrompt />);
  await act(async () => {});
  await go(view, "task-editor");
  // The answer for the page that was left comes in over the open editor.
  await act(async () => answer({ ios: { status: 0 } }));
  expect(h.router.push).not.toHaveBeenCalled();
  await go(view, "(workspaces)", "tasks");
  expect(h.router.push).toHaveBeenCalledExactlyOnceWith("/permissions");
});

it("waits for a sheet to close and for typing to end, though neither changes the page", async () => {
  vi.useFakeTimers();
  try {
    const page = (sheet: boolean) => (
      <>
        <Modal visible={sheet}>A draft</Modal>
        <PermissionPrompt />
      </>
    );
    const view = render(page(true));
    await act(() => vi.advanceTimersByTimeAsync(modalLeaveMs));
    expect(h.router.push).not.toHaveBeenCalled();
    act(() => h.keyboard.keyboardWillShow?.());
    view.rerender(page(false));
    await act(() => vi.advanceTimersByTimeAsync(modalLeaveMs));
    expect(h.router.push).not.toHaveBeenCalled();
    await act(async () => h.keyboard.keyboardDidHide?.());
    expect(h.router.push).toHaveBeenCalledExactlyOnceWith("/permissions");
    // The same goes for the tour.
    h.segments = ["permissions"];
    view.rerender(page(false));
    h.segments = ["(workspaces)", "today"];
    view.rerender(page(true));
    expect(h.tour).toHaveBeenLastCalledWith(false);
    view.rerender(page(false));
    await act(() => vi.advanceTimersByTimeAsync(modalLeaveMs));
    expect(h.tour).toHaveBeenLastCalledWith(true);
  } finally {
    vi.useRealTimers();
  }
});

it("holds the tour until the permissions page has closed", async () => {
  const view = render(<PermissionPrompt />);
  await act(async () => {});
  expect(h.router.push).toHaveBeenCalledOnce();
  expect(h.tour).not.toHaveBeenCalledWith(true);
  await go(view, "permissions");
  expect(h.tour).not.toHaveBeenCalledWith(true);
  await go(view, "(workspaces)", "today");
  expect(h.tour).toHaveBeenLastCalledWith(true);
  expect(h.router.push).toHaveBeenCalledOnce();
});

it("gives up on a read iOS never answers, lets the app go on and tries again later", async () => {
  vi.useFakeTimers();
  try {
    h.alerts.mockReturnValueOnce(new Promise(() => {}));
    h.place.mockReturnValueOnce(new Promise(() => {}));
    const view = render(<PermissionPrompt />);
    await act(() => vi.advanceTimersByTimeAsync(iphone.answerDeadlineMs));
    expect(h.router.push).not.toHaveBeenCalled();
    expect(h.tour).toHaveBeenLastCalledWith(true);
    await go(view, "settings");
    await go(view, "(workspaces)", "today");
    expect(h.router.push).toHaveBeenCalledExactlyOnceWith("/permissions");
  } finally {
    vi.useRealTimers();
  }
});

it("keeps its frame while iOS answers, then asks for what it knows about", async () => {
  vi.useFakeTimers();
  try {
    h.place.mockReturnValue(new Promise(() => {}));
    render(<PermissionsScreen />);
    expect(screen.getByRole("heading", { name: "Stay up to date" })).toBeVisible();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(iphone.answerDeadlineMs));
  } finally {
    vi.useRealTimers();
  }
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(screen.queryByText("Location")).not.toBeInTheDocument();
  await proceed();
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Notifications are on"));
  // Location was never asked about, so the next launch may still ask.
  expect(h.setItem).not.toHaveBeenCalled();
});

it("says nothing when the permission state cannot be read", async () => {
  h.alerts.mockRejectedValue(new Error("unavailable"));
  await prompt();
  expect(h.router.push).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("asks for both from one button and turns every alert channel on", async () => {
  const changed = vi.fn();
  const stop = onAlertPermissionChange(changed);
  render(<PermissionsScreen />);
  expect(await screen.findByText("Notifications")).toBeVisible();
  expect(screen.getByText("Location")).toBeVisible();
  expect(h.askAlerts).not.toHaveBeenCalled();
  // The iOS prompt is the place to say no, so the page itself offers only the way there.
  expect(screen.getAllByRole("button")).toHaveLength(1);
  await proceed();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(h.router.back).toHaveBeenCalledOnce());
  expect(h.askAlerts).toHaveBeenCalledExactlyOnceWith({
    ios: { allowAlert: true, allowSound: true, allowBadge: false },
  });
  expect(h.askPlace).toHaveBeenCalledOnce();
  expect(changed).toHaveBeenCalledOnce();
  expect(h.setItem).toHaveBeenCalledWith("personal-os.device-permissions.v1", "asked");
  expect(h.toast.success).toHaveBeenCalledWith("Notifications and location are on");
  expect(screen.queryByText("Notifications and location are on")).not.toBeInTheDocument();
  stop();
});

it("respects a no, and says where to change it", async () => {
  const changed = vi.fn();
  const stop = onAlertPermissionChange(changed);
  h.askAlerts.mockResolvedValue({ granted: false });
  h.router.canGoBack.mockReturnValue(false);
  h.setItem.mockRejectedValueOnce(new Error("Keychain unavailable"));
  render(<PermissionsScreen />);
  await proceed();
  await waitFor(() => expect(h.router.replace).toHaveBeenCalledWith("/"));
  expect(changed).not.toHaveBeenCalled();
  expect(h.toast).toHaveBeenCalledWith("Notifications are off", {
    description: "You can change this in iOS Settings.",
  });
  expect(h.toast.success).not.toHaveBeenCalled();
  stop();
});

it("asks only for what is missing", async () => {
  alerts(2);
  render(<PermissionsScreen />);
  expect(await screen.findByText("Location")).toBeVisible();
  expect(screen.queryByText("Notifications")).not.toBeInTheDocument();
  await proceed();
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Location is on"));
  expect(h.askAlerts).not.toHaveBeenCalled();
});

it("asks a Finances-only account for its own alerts and never for location", async () => {
  h.workspaces = ["finances"];
  render(<PermissionsScreen />);
  expect(await screen.findByText(/^Changes in your money/)).toBeVisible();
  expect(screen.queryByText("Location")).not.toBeInTheDocument();
  cleanup();
  alerts(2);
  await prompt();
  expect(h.router.push).not.toHaveBeenCalled();
});

it("reports a prompt iOS cannot show and lets the person into the app", async () => {
  const changed = vi.fn();
  const stop = onAlertPermissionChange(changed);
  h.askPlace.mockRejectedValueOnce(new Error("unavailable"));
  render(<PermissionsScreen />);
  await proceed();
  await waitFor(() => expect(h.router.back).toHaveBeenCalledOnce());
  expect(h.toast.error).toHaveBeenCalledExactlyOnceWith("Couldn’t ask for permission", {
    description: "nohmi will ask again next time it opens.",
  });
  expect(changed).toHaveBeenCalledOnce();
  expect(h.setItem).not.toHaveBeenCalled();
  expect(screen.queryByText("Couldn’t ask for permission")).not.toBeInTheDocument();
  stop();
});

it("goes to Today when there is nothing to ask or the state cannot be read", async () => {
  alerts(1);
  place("granted");
  render(<PermissionsScreen />);
  expect(await screen.findByText("Redirect /")).toBeVisible();
  cleanup();
  h.alerts.mockRejectedValue(new Error("unavailable"));
  render(<PermissionsScreen />);
  expect(await screen.findByText("Redirect /")).toBeVisible();
});

it("collects nothing up front in a browser", async () => {
  const real = await vi.importActual<typeof browser>("./device");
  expect(await real.pendingPermissions()).toEqual({ notifications: false, location: false });
  expect(await real.requestNotifications()).toBe(false);
  expect(await real.requestLocation()).toBe(false);
});

it("opens first setup after permissions, and the tour only once setup is over", async () => {
  h.setup = "in_progress";
  const view = render(<PermissionPrompt />);
  await act(async () => {});
  expect(h.router.push).toHaveBeenCalledExactlyOnceWith("/permissions");
  await go(view, "permissions");
  await go(view, "(workspaces)", "today");
  expect(h.router.push).toHaveBeenLastCalledWith("/first-setup");
  await go(view, "first-setup");
  await go(view, "(workspaces)", "today");
  // Left unfinished, it waits for the next launch rather than reopening at once.
  expect(h.router.push).toHaveBeenCalledTimes(2);
  expect(h.tour).not.toHaveBeenCalledWith(true);
  h.setup = "complete";
  await go(view, "(workspaces)", "today");
  expect(h.tour).toHaveBeenLastCalledWith(true);
});

it("starts the tour for someone who left setup, though the account doesn't know yet", async () => {
  h.setup = "not_started";
  alerts(2);
  place("denied");
  const view = render(<PermissionPrompt />);
  await act(async () => {});
  expect(h.router.push).toHaveBeenCalledExactlyOnceWith("/first-setup");
  await go(view, "first-setup");
  h.hasLeft.mockReturnValue(true);
  await go(view, "(workspaces)", "today");
  expect(h.tour).toHaveBeenLastCalledWith(true);
  expect(h.router.push).toHaveBeenCalledOnce();
});

it("keeps an account already in use out of setup, also when that can't be read", async () => {
  h.setup = "not_started";
  alerts(2);
  place("denied");
  h.shouldOpen.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("offline"));
  for (let launch = 0; launch < 2; launch++) {
    await prompt();
    expect(h.tour).toHaveBeenLastCalledWith(true);
    cleanup();
  }
  expect(h.shouldOpen).toHaveBeenCalledTimes(2);
  expect(h.router.push).not.toHaveBeenCalled();
});

it("gives a Finances-only account Finances' own setup, then the tour", async () => {
  h.setup = "not_started";
  h.workspaces = ["finances"];
  alerts(2);
  const view = render(<PermissionPrompt />);
  await act(async () => {});
  expect(h.router.push).toHaveBeenCalledExactlyOnceWith("/finance-setup");
  expect(h.shouldOpen).not.toHaveBeenCalled();
  await go(view, "finance-setup");
  await go(view, "(workspaces)", "finances");
  expect(h.tour).toHaveBeenLastCalledWith(true);
  expect(h.router.push).toHaveBeenCalledOnce();
});

it("has no setup for an account with neither every workspace nor Finances", async () => {
  h.setup = "not_started";
  h.workspaces = ["mail"];
  alerts(2);
  await prompt();
  expect(h.router.push).not.toHaveBeenCalled();
  expect(h.tour).toHaveBeenLastCalledWith(true);
});
