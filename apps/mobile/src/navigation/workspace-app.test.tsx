// @vitest-environment jsdom
/** An app that is one workspace: what it is told, where it starts, and what it leaves to nohmi. */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Home from "../app/(workspaces)/index";
import { PermissionPrompt } from "../features/permissions/prompt";
import { canManageNotifications } from "../features/settings/notification-support";
import { shareSessionWithWidgets } from "../features/widgets/mail-widget-session.ios";
import { inOwnApp } from "./app-words";
import * as elsewhere from "./workspace-app";
import { openMainApp, workspaceApp } from "./workspace-app.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  openURL: vi.fn(async (_url: string) => true),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(async (_name: string, _options: object) => {}),
  storage: vi.fn(),
  push: vi.fn(),
  pending: vi.fn(async () => ({ notifications: true, location: true })),
}));
vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      ios: { bundleIdentifier: "app.personal-os.mobile", appleTeamId: "TEAM" },
      extra: { workspaceApp: "mail" },
    },
  },
}));
vi.mock("./workspace-app", () => ({ workspaceApp: "mail", openMainApp: async () => false }));
vi.mock("react-native", () => ({ Platform: { OS: "ios" }, Linking: { openURL: h.openURL } }));
vi.mock("expo-router", () => ({
  router: { push: h.push },
  useRootNavigationState: () => ({ key: "root" }),
  useSegments: () => ["(workspaces)"],
  Redirect: ({ href }: { href: string }) => <span>Redirect {href}</span>,
}));
vi.mock("../features/briefing/today", () => ({ default: () => <span>Today</span> }));
vi.mock("../components/open-modals", () => ({ useOccupied: () => false }));
vi.mock("./access", () => ({
  useWorkspaceAccess: () => ({ full: true, includes: () => true }),
}));
vi.mock("../features/auth/context", () => ({ useAuth: () => ({ state: {} }) }));
vi.mock("../features/auth/first-tour", () => ({ FirstTour: () => <span>Tour</span> }));
vi.mock("../features/auth/first-setup-memory", () => ({}));
vi.mock("../features/permissions/device", () => ({ pendingPermissions: h.pending }));
vi.mock("../features/widgets/ritual-live-activity", () => ({ clearRitualLiveActivity: vi.fn() }));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device-only",
  getItemAsync: async () => null,
  setItemAsync: h.setItemAsync,
  deleteItemAsync: h.deleteItemAsync,
}));
vi.mock("expo-crypto", () => ({}));
vi.mock("@bacons/apple-targets", () => ({ ExtensionStorage: h.storage }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("starts on its workspace instead of Today", () => {
  expect(workspaceApp).toBe("mail");
  expect(elsewhere.workspaceApp).toBe("mail");
  render(<Home />);
  expect(screen.getByText("Redirect /mail/overview")).toBeVisible();
  expect(screen.queryByText("Today")).toBeNull();
});

it("leaves out its own name, and still names the others", () => {
  expect(inOwnApp("mail", "Settings", "Mail settings")).toBe("Settings");
  expect(inOwnApp("tasks", "Settings", "Tasks settings")).toBe("Tasks settings");
});

it("asks for its own alerts, never for a location", async () => {
  render(<PermissionPrompt />);
  await waitFor(() => expect(h.push).toHaveBeenCalledWith("/permissions"));
  h.push.mockClear();
  cleanup();
  h.pending.mockClear();
  h.pending.mockResolvedValueOnce({ notifications: false, location: true });
  render(<PermissionPrompt />);
  await waitFor(() => expect(h.pending).toHaveBeenCalled());
  await act(async () => {});
  expect(h.push).not.toHaveBeenCalled();
});

it("leaves setup, the list of alerts and the widgets to nohmi", async () => {
  expect(canManageNotifications()).toBe(false);
  await shareSessionWithWidgets("https://api.example.test", "session");
  expect(h.setItemAsync).not.toHaveBeenCalled();
  expect(h.deleteItemAsync).not.toHaveBeenCalled();
  // A sign-out here still ends the session the widgets hold.
  await shareSessionWithWidgets("https://api.example.test", null);
  expect(h.deleteItemAsync).toHaveBeenCalledExactlyOnceWith(
    "current",
    expect.objectContaining({ accessGroup: "TEAM.app.personal-os.mobile" }),
  );
  expect(h.storage).not.toHaveBeenCalled();
});

it("opens nohmi, and says when it isn't installed", async () => {
  expect(await openMainApp("finances/accounts")).toBe(true);
  expect(h.openURL).toHaveBeenLastCalledWith("personal-os://finances/accounts");
  h.openURL.mockRejectedValueOnce(new Error("no app"));
  expect(await openMainApp()).toBe(false);
});
