// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
  saved: null as string | null,
  workspaces: undefined as string[] | undefined,
  setItem: vi.fn(async () => {}),
  alerts: vi.fn(),
  askAlerts: vi.fn(),
  place: vi.fn(),
  askPlace: vi.fn(),
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: vi.fn(() => true) },
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("../auth/context", () => ({
  useAuth: () => ({ state: { user: { workspaces: h.workspaces } } }),
}));
vi.mock("expo-router", () => ({
  router: h.router,
  Redirect: ({ href }: { href: string }) => <span>Redirect {href}</span>,
  useRootNavigationState: () => (h.ready ? { key: "root" } : undefined),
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
vi.mock("../../components/setup-avatar", () => ({
  SetupAvatarMotion: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../components/guided-setup-page", () => ({
  GuidedSetupPage: (props: {
    children: ReactNode;
    title: string;
    next: () => void;
    nextLabel: string;
    disabled: boolean;
    secondary?: () => void;
  }) => (
    <main>
      <h1>{props.title}</h1>
      {props.children}
      {props.secondary && <button type="button">Other</button>}
      <button type="button" disabled={props.disabled} onClick={props.next}>
        {props.nextLabel}
      </button>
    </main>
  ),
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
  h.saved = null;
  h.workspaces = undefined;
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
const proceed = async () =>
  fireEvent.click(await screen.findByRole("button", { name: "Continue" }));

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
