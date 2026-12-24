// @vitest-environment jsdom
import { defaultNotificationPreferences } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import GoTo from "../../app/go-to";
import BrowserGoTo from "../../app/go-to.web";
import BrowserSearch from "../../app/search.web";
import { takeHeaderRequest } from "../../components/header-page";
import { quietHours } from "./screen";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  user: {} as object,
  statuses: {} as Record<string, string>,
  policy: undefined as unknown,
  enabled: undefined as boolean | undefined,
  pending: false,
  save: vi.fn(),
  run: vi.fn(),
  invalidate: vi.fn(),
  router: { replace: vi.fn(), back: vi.fn(), dismissAll: vi.fn() },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
}));
vi.mock("expo-router", () => ({
  router: { ...h.router, canGoBack: () => true, canDismiss: () => true },
  Redirect: ({ href }: { href: string }) => <span>to {href}</span>,
}));
vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34 }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: h.invalidate }),
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children, refreshScope }: PropsWithChildren<{ refreshScope?: string[] }>) => (
    <main data-refresh={refreshScope?.join()}>{children}</main>
  ),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/workspace-bar", () => ({
  headerPlaces: {
    memory: { label: "Memory", icon: "memory", path: "/memory" },
    agents: { label: "Agents", icon: "bolt", path: "/settings/agents" },
  },
}));
vi.mock("../../components/workspace-status", () => ({ useWorkspaceStatuses: () => h.statuses }));
vi.mock("../auth/context", () => ({ useAuth: () => ({ state: { user: h.user } }) }));
vi.mock("../settings/data", () => ({
  useSettingsAction: () => ({ run: h.run, pending: h.pending }),
  useSettingsResource: (
    _key: string,
    read: (api: object) => unknown,
    enabled: boolean,
  ): { data: unknown } => {
    h.enabled = enabled;
    read({ getNotificationStatus: () => h.policy });
    return { data: enabled ? h.policy : undefined };
  },
}));

beforeEach(() => {
  h.user = { displayName: "Sam Rivera" };
  h.statuses = { mail: "Dana needs a reply" };
  h.policy = undefined;
  h.run.mockImplementation((action: (api: object) => unknown) =>
    action({ saveNotificationPreferences: h.save }),
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  takeHeaderRequest();
});
const names = () =>
  screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));

it("lists every place with how it is doing, and opens each", () => {
  render(<GoTo />);
  expect(names()).toEqual([
    "Close",
    "Today",
    "Mail, Dana needs a reply",
    "Tasks",
    "Calendar",
    "Finances",
    "Memory",
    "Agents",
    "Sam Rivera, Settings and account",
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Tasks" }));
  expect(h.router.dismissAll).toHaveBeenCalled();
  expect(takeHeaderRequest()).toEqual({ workspace: "tasks" });
  fireEvent.click(screen.getByRole("button", { name: "Memory" }));
  expect(h.router.replace).toHaveBeenLastCalledWith("/memory");
  fireEvent.click(screen.getByRole("button", { name: "Agents" }));
  expect(h.router.replace).toHaveBeenLastCalledWith("/settings/agents");
  fireEvent.click(screen.getByRole("button", { name: /Settings and account/ }));
  expect(h.router.replace).toHaveBeenLastCalledWith("/settings");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(h.router.back).toHaveBeenCalled();
  expect(screen.queryByRole("switch")).toBeNull();
});

it("rereads the statuses and quiet hours on a pull", () => {
  render(<GoTo />);
  expect(screen.getByRole("main").dataset.refresh).toBe("today,settings");
});

it("shows a Finances account only what it can open", () => {
  h.user = { displayName: " ", workspaces: ["finances"] };
  h.statuses = {};
  h.policy = { preferences: [] };
  render(<GoTo />);
  expect(names()).toEqual(["Close", "Finances", "Agents", "Account, Settings and account"]);
  expect(h.enabled).toBe(false);
  expect(screen.queryByRole("switch")).toBeNull();
});

it("turns the saved quiet hours on and off, keeping the hours", async () => {
  const preferences = {
    ...defaultNotificationPreferences,
    quietMode: "window",
    quietStartMinute: 22 * 60,
    quietEndMinute: 7 * 60 + 30,
  } as const;
  expect(quietHours(preferences)).toBe("10:00 PM to 7:30 AM");
  h.policy = { preferences: [{ scope: "global", revision: 4, preferences }] };
  const view = render(<GoTo />);
  const toggle = () => screen.getByRole("switch", { name: "Quiet hours" });
  expect(toggle()).toBeChecked();
  expect(screen.getByText("Notifications wait, 10:00 PM to 7:30 AM")).toBeVisible();
  fireEvent.click(toggle());
  expect(h.save).toHaveBeenLastCalledWith("global", {
    expectedRevision: 4,
    preferences: { ...preferences, quietMode: "any_time" },
  });
  expect(h.run).toHaveBeenLastCalledWith(expect.any(Function), "Quiet hours are off", "Saving…");
  await vi.waitFor(() => expect(h.invalidate).toHaveBeenCalledWith({ queryKey: ["settings"] }));
  h.policy = {
    preferences: [
      { scope: "global", revision: 5, preferences: { ...preferences, quietMode: "any_time" } },
    ],
  };
  view.rerender(<GoTo key="again" />);
  expect(toggle()).not.toBeChecked();
  fireEvent.click(toggle());
  expect(h.run).toHaveBeenLastCalledWith(expect.any(Function), "Quiet hours are on", "Saving…");
});

it("starts from the usual hours before any are saved", () => {
  h.policy = { preferences: [] };
  render(<GoTo />);
  fireEvent.click(screen.getByRole("switch"));
  expect(h.save).toHaveBeenLastCalledWith(
    "global",
    expect.objectContaining({ expectedRevision: null }),
  );
});

it("sends the browser, which has its own switcher and search, to Today", () => {
  render(
    <>
      <BrowserGoTo />
      <BrowserSearch />
    </>,
  );
  expect(screen.getAllByText("to /")).toHaveLength(2);
});
