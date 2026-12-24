// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import { colorRoles } from "@personal-os/design-tokens/native";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, type Ref, useContext, useState } from "react";
import type {
  GestureResponderEvent,
  PanResponderCallbacks,
  PanResponderGestureState,
} from "react-native";
import { Animated } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WorkspaceLayout from "../app/(workspaces)/_layout";
import { MobileDataProvider } from "../features/tasks/data";
import { regionMotion, useWorkspaceMotion, WorkspaceMotion } from "../navigation/workspace-motion";
import { selectedPage } from "../navigation/workspace-pages";
import { WorkspaceAddButton } from "./workspace-add-button";
import { useWorkspaceListPadding } from "./workspace-clearance";
import { Dock, WorkspaceDock } from "./workspace-dock";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceHeroTone } from "./workspace-header-inset";

vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("../features/briefing/sky-context", () => ({
  TodaySkyProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  useTodaySky: () => ({ sky: { topColor: "#141f41", chromeDark: true } }),
}));

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  path: "/",
  focused: true,
  statusBar: "",
  tone: { current: (_owner: string, _tone: "dark" | "light" | null) => {} },
  params: {} as { accountSearch?: string; mailSearch?: string; q?: string },
  accessibilityTap: undefined as undefined | (() => void),
  platform: { OS: "web" },
  scheme: "light" as "light" | "dark",
  bottom: 34,
  reduced: false,
  navigate: vi.fn(),
  replace: vi.fn(),
  setParams: vi.fn(),
  push: vi.fn(),
  selection: vi.fn(),
  logout: vi.fn(),
  loading: vi.fn(() => "session-toast"),
  dismiss: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  searchWorkspace: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  keyboard: vi.fn(),
  remove: vi.fn(),
  responders: [] as PanResponderCallbacks[],
  animations: [] as { duration: number; direction: number; useNativeDriver: boolean }[],
  changeReduced: undefined as undefined | ((value: boolean) => void),
  financeBadge: undefined as undefined | { value: string; label: string },
}));
vi.mock("expo-router", () => ({
  router: { replace: h.replace, navigate: h.navigate, push: h.push, setParams: h.setParams },
  usePathname: () => h.path,
  useLocalSearchParams: () => h.params,
  useGlobalSearchParams: () => ({}),
  useIsFocused: () => h.focused,
  Stack: Object.assign(
    () => {
      h.tone = useContext(WorkspaceHeroTone);
      return <div data-testid="page-stack" data-list-padding={useWorkspaceListPadding()} />;
    },
    {
      Screen: ({ options }: { options: { statusBarStyle: string } }) => {
        h.statusBar = options.statusBarStyle;
        return null;
      },
    },
  ),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: h.bottom }),
  SafeAreaInsetsContext: {
    Provider: ({ children, value }: PropsWithChildren<{ value: { bottom: number } }>) => (
      <div data-testid="page-insets" data-bottom={value.bottom}>
        {children}
      </div>
    ),
  },
}));
vi.mock("expo-haptics", () => ({ selectionAsync: h.selection }));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("../features/auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner", displayName: "Test Person", email: "person@example.test" } },
    session: {
      logout: h.logout,
      api: () => ({
        searchWorkspace: h.searchWorkspace,
        getWorkspaceSettings: h.getWorkspaceSettings,
      }),
    },
  }),
}));
vi.mock("./icons", () => ({
  Icon: ({ name, color, filled }: { name: string; color: string; filled?: boolean }) => (
    <span data-icon={name} data-color={color} data-filled={String(!!filled)} />
  ),
}));
vi.mock("./workspace-status", () => ({
  useWorkspaceStatuses: (open: boolean) => (open ? { tasks: "2 need you" } : {}),
}));
vi.mock("./workspace-picker", () => ({
  WorkspacePicker: ({ selected }: { selected: string }) => (
    <span data-testid="native-picker" data-selected={selected} />
  ),
}));
vi.mock("./page-bar-backdrop", () => ({
  PageBarBackdrop: ({ color, overlap }: { color: string; overlap: number }) => (
    <div data-testid="page-bar-backdrop" data-color={color} data-overlap={overlap} />
  ),
}));
vi.mock("../features/finances/conversation-unread", () => ({
  useAssistantBadge: () => h.financeBadge,
}));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => true,
  GlassView: ({ children, colorScheme }: PropsWithChildren<{ colorScheme?: string }>) => (
    <div data-testid="glass" data-scheme={colorScheme}>
      {children}
    </div>
  ),
}));
vi.mock("react-native-svg", async () => import("../../test/svg"));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  const { useEffect, useImperativeHandle } = await import("react");
  type Measure = {
    measureInWindow: (
      callback: (x: number, y: number, width: number, height: number) => void,
    ) => void;
  };
  function Box({
    children,
    ref,
    onLayout,
    ...props
  }: PropsWithChildren<{ ref?: Ref<Measure>; onLayout?: () => void }>) {
    useImperativeHandle(ref, () => ({ measureInWindow: (callback) => callback(0, 60, 256, 64) }));
    useEffect(() => {
      onLayout?.();
    }, [onLayout]);
    if ("pointerEvents" in props && props.pointerEvents === "box-none" && "style" in props) {
      return <div style={Object.assign({}, ...[props.style].flat())}>{children}</div>;
    }
    if ("accessibilityElementsHidden" in props && "style" in props) {
      const style = Object.assign({}, ...[props.style].flat());
      return <div data-fill={style.backgroundColor}>{children}</div>;
    }
    return <native.View {...props}>{children}</native.View>;
  }
  function Button(
    props: Parameters<typeof native.Pressable>[0] & {
      onLayout?: (event: { nativeEvent: { layout: { y: number; height: number } } }) => void;
      onHoverIn?: () => void;
      onHoverOut?: () => void;
      onAccessibilityTap?: () => void;
    },
  ) {
    if (props.onAccessibilityTap) h.accessibilityTap = props.onAccessibilityTap;
    useEffect(() => {
      const index = ["Today", "Tasks", "Mail", "Finances", "Calendar"].findIndex(
        (name) => props.accessibilityLabel === `Open ${name}`,
      );
      if (index >= 0) props.onLayout?.({ nativeEvent: { layout: { y: index * 52, height: 52 } } });
    }, [props.onLayout, props.accessibilityLabel]);
    return <native.Pressable {...props} />;
  }
  class Value {
    constructor(public value: number) {}
    setValue(next: number) {
      this.value = next;
    }
    stopAnimation() {}
    interpolate(input: unknown) {
      return input;
    }
  }
  return {
    ...native,
    useColorScheme: () => h.scheme,
    Text: ({ style, ...props }: Parameters<typeof native.Text>[0] & { style?: unknown }) => (
      <span data-ink={Object.assign({}, ...[style].flat()).color}>
        <native.Text {...props} />
      </span>
    ),
    View: Box,
    Pressable: Button,
    Platform: h.platform,
    Keyboard: { dismiss: h.keyboard },
    PanResponder: {
      create: (callbacks: PanResponderCallbacks) => {
        h.responders.push(callbacks);
        return { panHandlers: {} };
      },
    },
    Animated: {
      View: Box,
      Value,
      timing: (
        value: Value,
        options: { duration: number; toValue: number; useNativeDriver: boolean },
      ) => ({
        start: (finish: (result: { finished: boolean }) => void) => {
          h.animations.push({
            duration: options.duration,
            direction: value.value,
            useNativeDriver: options.useNativeDriver,
          });
          value.setValue(options.toValue);
          finish({ finished: true });
        },
      }),
    },
    Easing: { bezier: () => (value: number) => value },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => h.reduced,
      addEventListener: (_event: string, listener: (value: boolean) => void) => {
        h.changeReduced = listener;
        return { remove: h.remove };
      },
    },
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  h.path = "/";
  h.focused = true;
  h.params = {};
  h.platform.OS = "web";
  h.scheme = "light";
  h.bottom = 34;
  h.reduced = false;
  h.responders = [];
  h.animations = [];
  h.selection.mockReset().mockResolvedValue(undefined);
  h.logout.mockReset().mockResolvedValue(undefined);
  h.getWorkspaceSettings
    .mockReset()
    .mockResolvedValue({ revision: 1, preferences: { includeArchivedInSearch: true } });
  h.searchWorkspace.mockReset().mockImplementation(async (workspace: string) => page(workspace));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const result = (id: string, kind: string, title: string, preview: string, state?: string) => ({
  id,
  kind,
  title,
  preview,
  href: "/web-only",
  state: state ?? null,
});
function page(workspace: string) {
  const items = {
    tasks: [
      result("t1", "Task", "Book dentist", "Task · Home ·  · Due Nov 20, 2026"),
      result("l1", "List", "Old chores", "Task list", "Archived"),
    ],
    mail: [
      result("m1", "Conversation", "Dentist invoice", "Dr. Lee billing@example.test · Attached"),
      result("m2", "Conversation", " ", "Someone · Dentist follow-up"),
    ],
    finances: [result("f1", "Transaction", "Dental Group", "USD -120.00 · 2026-11-02 · Checking")],
    calendar: [result("e1", "Event", "Dentist appointment", "Nov 20, 2026 09:00 · Personal · ")],
  }[workspace];
  return { items, nextOffset: workspace === "mail" ? 5 : null, coverage: "synced" };
}
function Shell() {
  return (
    <MobileDataProvider>
      <WorkspaceMotion>
        <WorkspaceHeader />
        <WorkspaceDock />
        <WorkspaceAddButton />
      </WorkspaceMotion>
    </MobileDataProvider>
  );
}
const event = (x = 20, y = 144) =>
  ({ nativeEvent: { pageX: x, pageY: y } }) as GestureResponderEvent;
const gesture = (x = 20, y = 144, dx = 0) =>
  ({ moveX: x, moveY: y, dx, dy: 0 }) as PanResponderGestureState;
it("keeps search mounted while selecting a workspace and shows account/settings destinations", async () => {
  render(<Shell />);
  await act(async () => {});
  const search = screen.getByLabelText("Search Today");
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Today" }));
  expect(screen.getByLabelText("Search Today")).toBe(search);
  fireEvent.click(screen.getByRole("button", { name: "Open Tasks" }));
  expect(h.replace).toHaveBeenCalledWith("/tasks");
  expect(screen.queryByRole("button", { name: "Open Mail" })).not.toBeInTheDocument();
  for (const [label, path] of [
    ["Agent chat", "/agent-chat"],
    ["Settings", "/settings"],
    ["Workspace settings", "/settings"],
    ["Agent settings", "/settings/agents"],
  ]) {
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    expect(screen.getByText("Test Person")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(h.navigate).toHaveBeenLastCalledWith(path);
    expect(screen.queryByText("Test Person")).not.toBeInTheDocument();
  }
  // Menu controls use sentence case; only the product name stays lowercase.
  fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  expect(screen.queryByText("agent chat")).not.toBeInTheDocument();
  expect(screen.getByText("Agent chat")).toBeVisible();
});
/** The browser shell's title row, whose frame owns whether search is open. */
function CompactShell() {
  const [searching, setSearching] = useState(false);
  return (
    <MobileDataProvider>
      <button type="button">outside</button>
      <WorkspaceHeader
        compact={{
          searching,
          onSearching: setSearching,
          searchButton: true,
          switcher: false,
          account: false,
        }}
      />
    </MobileDataProvider>
  );
}
it("closes browser search from outside, returning focus to its button", async () => {
  render(<CompactShell />);
  await act(async () => {});
  const field = () => screen.queryByRole("textbox", { name: "Search Today" });
  const button = () => screen.getByRole("button", { name: "Search Today" });
  expect(field()).toBeNull();
  fireEvent.click(button());
  fireEvent.change(field() as HTMLElement, { target: { value: "dentist" } });
  fireEvent.click(screen.getByLabelText("Dismiss navigation menu or search"));
  expect(field()).toBeNull();
  expect(button()).toHaveFocus();
  // Escape works after focus has moved from the field into the results.
  fireEvent.click(button());
  fireEvent.change(field() as HTMLElement, { target: { value: "dentist" } });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(field()).toBeNull();
  expect(button()).toHaveFocus();
  // Leaving it empty closes it.
  fireEvent.click(button());
  fireEvent.blur(field() as HTMLElement, { relatedTarget: screen.getByText("outside") });
  expect(field()).toBeNull();
  // Tabbing on past the close button ends it too.
  fireEvent.click(button());
  fireEvent.blur(screen.getByRole("button", { name: "Close search" }), {
    relatedTarget: screen.getByText("outside"),
  });
  expect(field()).toBeNull();
});
it("closes browser search with Escape in its field, but not with other keys", async () => {
  render(<CompactShell />);
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Search Today" }));
  const field = screen.getByRole("textbox", { name: "Search Today" });
  fireEvent.change(field, { target: { value: "dentist" } });
  fireEvent.keyDown(field, { key: "a" });
  expect(screen.getByRole("textbox", { name: "Search Today" })).toHaveValue("dentist");
  fireEvent.keyDown(field, { key: "Escape" });
  expect(screen.queryByRole("textbox", { name: "Search Today" })).toBeNull();
});
it("keeps an active search when a menu over it is dismissed", async () => {
  h.path = "/tasks";
  h.params = { q: "groceries" };
  render(
    <MobileDataProvider>
      <WorkspaceHeader
        compact={{
          searching: false,
          onSearching: vi.fn(),
          searchButton: true,
          switcher: true,
          account: true,
        }}
      />
    </MobileDataProvider>,
  );
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  fireEvent.click(screen.getByLabelText("Dismiss navigation menu or search"));
  expect(screen.queryByText("Test Person")).not.toBeInTheDocument();
  expect(h.setParams).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Search Tasks" })).toHaveValue("groceries");
});
it("keeps the browser Tasks search in the address and open while it is emptied", async () => {
  h.path = "/tasks";
  h.params = { q: "groceries" };
  const view = render(<CompactShell />);
  await act(async () => {});
  const field = screen.getByRole("textbox", { name: "Search Tasks" });
  expect(field).toHaveValue("groceries");
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: "" } });
  expect(h.setParams).toHaveBeenLastCalledWith({ q: undefined });
  h.params = {};
  view.rerender(<CompactShell />);
  expect(screen.getByRole("textbox", { name: "Search Tasks" })).toHaveValue("");
});
it("keeps Tasks search in its live list without a results overlay", async () => {
  h.path = "/tasks";
  h.platform.OS = "ios";
  render(<Shell />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Search Tasks"), { target: { value: "groceries" } });
  expect(screen.getByLabelText("Search Tasks")).toHaveValue("groceries");
  expect(screen.queryByRole("button", { name: "Include archive" })).not.toBeInTheDocument();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(h.searchWorkspace).not.toHaveBeenCalled();
});
it("searches every workspace from Today one at a time and groups real results by workspace", async () => {
  let running = 0;
  let most = 0;
  h.searchWorkspace.mockImplementation(async (workspace: string) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running -= 1;
    return page(workspace);
  });
  render(<Shell />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Search Today"), { target: { value: " dentist " } });
  expect(screen.getByRole("progressbar")).toBeVisible();
  await screen.findByRole("heading", { name: "Calendar" });
  expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
    "Tasks",
    "Mail",
    "Finances",
    "Calendar",
  ]);
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  // The API replaces an account's queued search with a newer one, so requests never overlap.
  expect(most).toBe(1);
  expect(h.searchWorkspace.mock.calls.map(([workspace, query]) => [workspace, query])).toEqual(
    ["tasks", "mail", "finances", "calendar"].map((workspace) => [
      workspace,
      { q: "dentist", kind: "content", limit: 5, includeArchived: true },
    ]),
  );
  expect(
    screen.getByRole("button", { name: /Book dentist.*Task · Home · Due Nov 20, 2026/ }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: /Old chores.*Archived/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /Untitled conversation/ })).toBeVisible();
  expect(screen.getByText("Showing the first 2 in mail. Keep typing to narrow.")).toBeVisible();
  expect(screen.queryByText(/sample/i)).not.toBeInTheDocument();
  expect(h.error).not.toHaveBeenCalled();
});
it("opens the existing screen for a result and closes the search", async () => {
  render(<Shell />);
  await act(async () => {});
  const open = async (name: RegExp) => {
    fireEvent.change(screen.getByLabelText("Search Today"), { target: { value: "dentist" } });
    fireEvent.click(await screen.findByRole("button", { name }));
    expect(screen.getByLabelText("Search Today")).toHaveValue("");
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  };
  await open(/Dentist appointment/);
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/calendar-event", params: { id: "e1" } });
  await open(/Book dentist/);
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-editor",
    params: { id: "t1", kind: "task" },
  });
  await open(/Dentist invoice/);
  // This legacy result has no valid thread ID. Keep the subject out of history.
  expect(h.navigate).toHaveBeenLastCalledWith("/mail");
  await open(/Dental Group/);
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/finance-transaction",
    params: { id: "f1" },
  });
  expect(h.keyboard).toHaveBeenCalled();
});
it("searches only the current workspace elsewhere and honors the archive preference and toggle", async () => {
  h.path = "/calendar";
  h.getWorkspaceSettings.mockResolvedValue({
    revision: 1,
    preferences: { includeArchivedInSearch: false },
  });
  render(<Shell />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Search Calendar"), { target: { value: "dentist" } });
  await screen.findByRole("heading", { name: "Calendar" });
  expect(h.getWorkspaceSettings).toHaveBeenCalledWith("calendar");
  expect(h.searchWorkspace.mock.calls.map(([workspace, query]) => [workspace, query])).toEqual([
    ["calendar", { q: "dentist", kind: "content", limit: 20, includeArchived: false }],
  ]);
  const archive = screen.getByRole("button", { name: "Include archive" });
  expect(archive).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(archive);
  await waitFor(() =>
    expect(h.searchWorkspace).toHaveBeenLastCalledWith(
      "calendar",
      { q: "dentist", kind: "content", limit: 20, includeArchived: true },
      expect.anything(),
    ),
  );
  expect(screen.getByRole("button", { name: "Include archive" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(screen.getByRole("button", { name: "Dismiss navigation menu or search" }));
  expect(screen.queryByRole("heading", { name: "Calendar" })).not.toBeInTheDocument();
});
it("says which workspaces have no matches", async () => {
  h.searchWorkspace.mockResolvedValue({ items: [], nextOffset: null, coverage: "synced" });
  render(<Shell />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Search Today"), { target: { value: "zzz" } });
  expect(
    await screen.findByText("No matches in tasks, mail, finances and calendar."),
  ).toBeVisible();
  expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /again/ })).not.toBeInTheDocument();
  expect(h.error).not.toHaveBeenCalled();
});
it("reports a failed workspace through Sonner alone, keeps the other results and retries", async () => {
  h.searchWorkspace.mockImplementation(async (workspace: string) => {
    if (workspace === "mail") throw new Error("offline");
    return page(workspace);
  });
  render(<Shell />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Search Today"), { target: { value: "dentist" } });
  await screen.findByRole("heading", { name: "Calendar" });
  expect(h.error).toHaveBeenCalledTimes(1);
  expect(h.error).toHaveBeenCalledWith(
    "Couldn’t search mail. Check your connection and try again.",
    { id: "workspace-search" },
  );
  expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
    "Tasks",
    "Finances",
    "Calendar",
  ]);
  // The surface offers the retry but carries no failure or empty copy of its own.
  expect(screen.queryByText(/couldn|unavailable|failed|error|no matches/i)).not.toBeInTheDocument();
  const retry = screen.getByRole("button", { name: "Search mail again" });
  fireEvent.click(retry);
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(2));
  expect(h.loading).toHaveBeenLastCalledWith("Searching again…", { id: "workspace-search" });
  // The repeated failure replaces the loading toast; nothing claims success.
  expect(h.error).toHaveBeenLastCalledWith(
    "Couldn’t search mail. Check your connection and try again.",
    { id: "workspace-search" },
  );
  expect(h.success).not.toHaveBeenCalled();
  h.searchWorkspace.mockImplementation(async (workspace: string) => page(workspace));
  fireEvent.click(screen.getByRole("button", { name: "Search mail again" }));
  await screen.findByRole("heading", { name: "Mail" });
  expect(h.success).toHaveBeenCalledWith("Search updated", { id: "workspace-search" });
  expect(screen.queryByRole("button", { name: "Search mail again" })).not.toBeInTheDocument();
});
it("names every failed workspace in one toast and does not blame the connection for a server answer", async () => {
  h.searchWorkspace.mockRejectedValue(new Error("offline"));
  render(<Shell />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Search Today"), { target: { value: "dentist" } });
  await screen.findByRole("button", { name: "Search tasks, mail, finances and calendar again" });
  expect(h.error).toHaveBeenCalledTimes(1);
  expect(h.error).toHaveBeenCalledWith(
    "Couldn’t search tasks, mail, finances and calendar. Check your connection and try again.",
    { id: "workspace-search" },
  );
  h.error.mockClear();
  h.searchWorkspace.mockImplementation(async (workspace: string) => {
    if (workspace === "finances")
      throw new ApiClientError({
        code: "rate_limited",
        message: "Too many requests.",
        status: 429,
      });
    return page(workspace);
  });
  fireEvent.change(screen.getByLabelText("Search Today"), { target: { value: "dentists" } });
  await screen.findByRole("button", { name: "Search finances again" });
  expect(h.error).toHaveBeenCalledTimes(1);
  expect(h.error).toHaveBeenCalledWith("Couldn’t search finances. Try again shortly.", {
    id: "workspace-search",
  });
});
it("offers only the retry when every workspace fails", async () => {
  h.path = "/finances";
  h.getWorkspaceSettings.mockRejectedValue(new Error("offline"));
  h.searchWorkspace.mockRejectedValue(new Error("offline"));
  render(<Shell />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Search Finances"), { target: { value: "rent" } });
  expect(await screen.findByRole("button", { name: "Search finances again" })).toBeVisible();
  // An unreadable archive preference falls back to the server default rather than blocking search.
  expect(h.searchWorkspace).toHaveBeenCalledWith(
    "finances",
    { q: "rent", kind: "content", limit: 20, includeArchived: true },
    expect.anything(),
  );
  expect(h.error).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/no matches|couldn/i)).not.toBeInTheDocument();
});
it("holds logout pending, reports a failure without claiming success, and allows retry", async () => {
  let reject!: (error: Error) => void;
  h.logout.mockImplementationOnce(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  render(<Shell />);
  fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  expect(screen.getByRole("button", { name: "Log out" })).toBeDisabled();
  await act(async () => reject(new Error("offline")));
  expect(h.error).toHaveBeenCalledWith("Couldn’t sign out. Check your connection and try again.", {
    id: "session-toast",
  });
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("session-toast"));
  expect(h.logout).toHaveBeenCalledTimes(2);
});
it("selects a workspace after hold-and-drag and tolerates unavailable haptic hardware", async () => {
  h.platform.OS = "ios";
  h.selection.mockRejectedValue(new Error("no hardware"));
  render(<Shell />);
  await act(async () => {});
  vi.useFakeTimers();
  const pan = h.responders[0];
  expect(pan.onStartShouldSetPanResponderCapture?.(event(), gesture())).toBe(true);
  act(() => pan.onPanResponderGrant?.(event(), gesture()));
  await act(async () => vi.advanceTimersByTimeAsync(230));
  expect(screen.getByTestId("native-picker")).toBeVisible();
  expect(screen.getByLabelText("Search Today")).toBeVisible();
  act(() => pan.onPanResponderMove?.(event(), gesture()));
  expect(screen.getByTestId("native-picker")).toHaveAttribute("data-selected", "tasks");
  await act(async () => pan.onPanResponderRelease?.(event(), gesture()));
  expect(h.replace).toHaveBeenCalledWith("/tasks");
  expect(h.selection).toHaveBeenCalled();
  expect(screen.queryByTestId("native-picker")).not.toBeInTheDocument();
  expect(pan.onPanResponderTerminationRequest?.(event(), gesture())).toBe(false);
});
it("does not reopen the picker from a hold timer orphaned by a second grant", async () => {
  h.platform.OS = "ios";
  render(<Shell />);
  await act(async () => {});
  vi.useFakeTimers();
  const pan = h.responders[0];
  act(() => pan.onPanResponderGrant?.(event(), gesture()));
  await act(async () => vi.advanceTimersByTimeAsync(100));
  // A second grant before the first hold elapsed must replace its timer, not add another.
  act(() => pan.onPanResponderGrant?.(event(), gesture()));
  act(() => pan.onPanResponderMove?.(event(), gesture(20, 144, 20)));
  await act(async () => pan.onPanResponderRelease?.(event(), gesture()));
  expect(h.replace).toHaveBeenCalledWith("/tasks");
  expect(screen.queryByTestId("native-picker")).not.toBeInTheDocument();
  await act(async () => vi.advanceTimersByTimeAsync(300));
  expect(screen.queryByTestId("native-picker")).not.toBeInTheDocument();
});
it("drops a pending hold timer when the route changes", async () => {
  h.platform.OS = "ios";
  const view = render(<Shell />);
  await act(async () => {});
  vi.useFakeTimers();
  act(() => h.responders[0].onPanResponderGrant?.(event(), gesture()));
  h.path = "/tasks";
  view.rerender(<Shell />);
  await act(async () => vi.advanceTimersByTimeAsync(300));
  expect(screen.queryByTestId("native-picker")).not.toBeInTheDocument();
});
it("supports quick slide, tap-open selection and cancellation without unintended navigation", async () => {
  render(<Shell />);
  await act(async () => {});
  const pan = h.responders[0],
    menu = h.responders[1];
  act(() => {
    pan.onPanResponderGrant?.(event(), gesture());
    pan.onPanResponderMove?.(event(), gesture(20, 144, 20));
  });
  act(() => pan.onPanResponderTerminate?.(event(), gesture()));
  expect(h.replace).not.toHaveBeenCalled();
  act(() => {
    pan.onPanResponderGrant?.(event(), gesture());
    pan.onPanResponderRelease?.(event(), gesture());
  });
  expect(screen.getByRole("button", { name: "Open Tasks" })).toBeVisible();
  expect(menu.onMoveShouldSetPanResponderCapture?.(event(), gesture())).toBe(true);
  act(() => menu.onPanResponderGrant?.(event(), gesture()));
  act(() => menu.onPanResponderMove?.(event(), gesture()));
  act(() => menu.onPanResponderRelease?.(event(), gesture()));
  expect(h.replace).toHaveBeenCalledWith("/tasks");
  h.replace.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Today" }));
  act(() => menu.onPanResponderRelease?.(event(500, 500), gesture(500, 500)));
  expect(h.replace).not.toHaveBeenCalled();
});
it("uses vertical workspace motion and horizontal page motion, honoring Reduce Motion", async () => {
  const progress = new Animated.Value(1);
  expect(regionMotion(progress, 20)).toEqual({
    transform: [{ translateY: { inputRange: [-1, 0, 1], outputRange: [-20, 0, 20] } }],
  });
  expect(regionMotion(progress, 24, "x")).toEqual({
    transform: [{ translateX: { inputRange: [-1, 0, 1], outputRange: [-24, 0, 24] } }],
  });
  const { rerender, unmount } = render(<Shell />);
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Today" }));
  fireEvent.click(screen.getByRole("button", { name: "Open Tasks" }));
  h.path = "/tasks";
  rerender(<Shell />);
  expect(h.animations.at(-1)).toMatchObject({ direction: 1, useNativeDriver: false });
  expect(h.animations.at(-1)?.duration).toBeLessThanOrEqual(180);
  h.path = "/tasks/projects";
  rerender(<Shell />);
  expect(h.animations.at(-1)?.direction).toBe(1);
  h.path = "/tasks";
  rerender(<Shell />);
  expect(h.animations.at(-1)?.direction).toBe(-1);
  act(() => h.changeReduced?.(true));
  const count = h.animations.length;
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Open Today" }));
  expect(h.replace).toHaveBeenLastCalledWith("/");
  h.path = "/";
  rerender(<Shell />);
  expect(h.animations).toHaveLength(count);
  unmount();
  expect(h.remove).toHaveBeenCalledOnce();
});
it("offers workspace-specific tabs and contextual capture while leaving previews disabled", async () => {
  h.path = "/tasks";
  const { rerender } = render(<Shell />);
  await act(async () => {});
  expect(screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"))).toEqual([
    "To-do",
    "Projects",
    "Lists",
    "Browse",
  ]);
  // Each icon carries its name.
  expect(screen.getByText("Projects")).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "Browse" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks/views");
  fireEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-editor", params: { kind: "task" } });
  for (const [path, kind] of [
    ["/tasks/lists", "list"],
    ["/tasks/projects", "project"],
  ]) {
    h.path = path;
    rerender(<Shell />);
    fireEvent.click(screen.getByRole("button", { name: `Add ${kind}` }));
    expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-container", params: { kind } });
  }
  // Habits and Goals open from Browse, so that page stays selected.
  expect(["/tasks/habits", "/tasks/goals", "/tasks"].map(selectedPage)).toEqual([
    "views",
    "views",
    "index",
  ]);
  h.path = "/tasks/habits";
  rerender(<Shell />);
  fireEvent.click(screen.getByRole("button", { name: "Add habit" }));
  expect(h.push).toHaveBeenLastCalledWith("/task-habit");
  h.path = "/tasks/goals";
  rerender(<Shell />);
  fireEvent.click(screen.getByRole("button", { name: "Add goal" }));
  expect(h.push).toHaveBeenLastCalledWith("/task-goal");
  h.path = "/tasks/views";
  rerender(<Shell />);
  expect(screen.queryByRole("button", { name: /Add/ })).not.toBeInTheDocument();
  // Compose is not built yet, so neither Mail tab offers an add button.
  for (const path of ["/mail", "/mail/mailboxes"]) {
    h.path = path;
    rerender(<Shell />);
    expect(screen.queryByRole("button", { name: /Compose|Add/ })).not.toBeInTheDocument();
  }
  h.path = "/calendar";
  rerender(<Shell />);
  // Calendar is browse-only until event creation ships; an idle add button would overlay the day.
  expect(screen.queryByRole("button", { name: /Add|Compose/ })).not.toBeInTheDocument();
});
it("routes dock dragging to a page and ignores a release outside its bounds", async () => {
  h.path = "/tasks";
  h.platform.OS = "ios";
  render(<Shell />);
  await act(async () => {});
  const dock = h.responders[2];
  expect(dock.onMoveShouldSetPanResponderCapture?.(event(), gesture(100, 80, 10))).toBe(true);
  await act(async () => {
    dock.onPanResponderGrant?.(event(), gesture(100, 80));
    dock.onPanResponderMove?.(event(), gesture(100, 80));
    dock.onPanResponderRelease?.(event(), gesture(100, 80));
  });
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks/projects");
  h.navigate.mockClear();
  act(() => dock.onPanResponderRelease?.(event(), gesture(500, 500)));
  expect(h.navigate).not.toHaveBeenCalled();
  act(() => dock.onPanResponderTerminate?.(event(), gesture()));
});

it("keeps shared search chrome around the page stack and the page-backed dock on every platform", () => {
  h.path = "/tasks";
  const { rerender } = render(
    <MobileDataProvider>
      <WorkspaceLayout />
    </MobileDataProvider>,
  );
  expect(screen.getByTestId("page-stack")).toBeVisible();
  expect(screen.getByRole("tab", { name: "Browse" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Add task" })).toBeNull();
  h.platform.OS = "ios";
  rerender(
    <MobileDataProvider>
      <WorkspaceLayout />
    </MobileDataProvider>,
  );
  expect(screen.getByTestId("page-stack")).toBeVisible();
  // iPhone uses the same dock as the browser now: no Liquid Glass tab bar and no capsule.
  expect(screen.getByRole("tab", { name: "Browse" })).toBeVisible();
  expect(screen.getByTestId("page-bar-backdrop")).toBeInTheDocument();
  // Pages scroll under the dock, and its icon row joins the home indicator inset.
  expect(screen.getByTestId("page-insets")).toHaveAttribute("data-bottom", String(56 + 34));
  for (const glass of screen.queryAllByTestId("glass"))
    expect(glass.contains(screen.getByRole("tablist"))).toBe(false);
  expect(screen.getByRole("button", { name: "Add task" })).toBeVisible();
});

it("shows no dock on Today and badges only the named Finance page", () => {
  h.path = "/";
  const view = render(<WorkspaceDock />);
  expect(screen.queryByRole("tablist")).toBeNull();
  view.unmount();
  h.path = "/finances";
  h.financeBadge = { value: "3", label: "3 unread messages" };
  render(<WorkspaceDock />);
  expect(screen.getByRole("tab", { name: "Ask, 3 unread messages" })).toHaveTextContent("3");
  expect(screen.getByRole("tab", { name: "Spending" })).not.toHaveTextContent(/\d/);
  expect(
    screen.getByRole("tab", { name: "Overview" }).querySelector("[data-icon]"),
  ).toHaveAttribute("data-filled", "true");
  h.financeBadge = undefined;
});

it.each([
  ["mail", "review", "Decisions", "Mail"],
  ["finances", "plan", "Plan", "Finances"],
] as const)(
  "uses the solid %s fill for white badge text and the navigation tint for the selected glyph",
  (workspace, page, label, token) => {
    h.platform.OS = "ios";
    h.path = `/${workspace}/${page}`;
    const dock = () => <Dock badges={{ [page]: { value: "3", label: "3 pending" } }} />;
    const { rerender } = render(dock());
    for (const scheme of ["light", "dark"] as const) {
      h.scheme = scheme;
      rerender(dock());
      const tab = screen.getByRole("tab", { name: `${label}, 3 pending` });
      expect(tab).toHaveAttribute("aria-pressed", "true");
      // The shared token suite checks each workspaceFill against white at 4.5:1.
      expect(tab.querySelector("[data-ink]")).toHaveAttribute("data-ink", "#ffffff");
      expect(tab.querySelector("[data-fill]")).toHaveAttribute(
        "data-fill",
        colorRoles[scheme][`workspaceFill${token}`],
      );
      expect(tab.querySelector("[data-icon]")).toHaveAttribute(
        "data-color",
        colorRoles[scheme][`workspace${token}`],
      );
    }
  },
);

it("routes Finance account search to the real account list without a results list", async () => {
  h.path = "/finances/accounts";
  render(
    <WorkspaceMotion>
      <WorkspaceHeader />
    </WorkspaceMotion>,
  );
  fireEvent.change(screen.getByLabelText("Search accounts"), { target: { value: "Checking" } });
  expect(h.setParams).toHaveBeenCalledWith({ accountSearch: "Checking" });
  // Accounts filters its own list: no results list opens and the search route is not called.
  expect(screen.queryByRole("button", { name: "Include archive" })).toBeNull();
  expect(screen.queryByRole("heading")).toBeNull();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(h.searchWorkspace).not.toHaveBeenCalled();
});

it("routes Mail search to the server-backed list without a results list", async () => {
  for (const path of ["/mail", "/mail/mailboxes"]) {
    h.path = path;
    h.params = {};
    const view = render(
      <WorkspaceMotion>
        <WorkspaceHeader />
      </WorkspaceMotion>,
    );
    fireEvent.change(screen.getByLabelText("Search Mail"), { target: { value: "Maya" } });
    const saved = h.setParams.mock.calls.at(-1)?.[0]?.mailSearch;
    expect(saved).toMatch(/^~mail-search-/u);
    expect(saved).not.toContain("Maya");
    expect(screen.queryByRole("button", { name: "Include archive" })).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(h.searchWorkspace).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Dismiss navigation menu or search" })).toBeNull();
    // The header resolves the reference without placing any typed prefix in the route.
    h.params = { mailSearch: saved };
    view.rerender(
      <WorkspaceMotion>
        <WorkspaceHeader />
      </WorkspaceMotion>,
    );
    expect(screen.getByLabelText("Search Mail")).toHaveValue("Maya");
    view.unmount();
  }
});

it("supports accessibility activation, pointer preview and focus dismissal without replacing search", async () => {
  render(<Shell />);
  await act(async () => {});
  const search = screen.getByLabelText("Search Today");
  act(() => h.accessibilityTap?.());
  const mail = screen.getByRole("button", { name: "Open Mail" });
  fireEvent.mouseEnter(mail);
  expect(mail.querySelector('[data-icon="mail"]')).toHaveAttribute("data-filled", "true");
  fireEvent.mouseLeave(mail);
  expect(mail.querySelector('[data-icon="mail"]')).toHaveAttribute("data-filled", "false");
  fireEvent.focus(search);
  expect(screen.queryByRole("button", { name: "Open Mail" })).toBeNull();
  expect(screen.getByLabelText("Search Today")).toBe(search);
  expect(h.responders[0].onPanResponderTerminationRequest?.(event(), gesture())).toBe(false);
});
it("keeps workspace glyph contrast aligned with dark and light Today hero chrome", () => {
  const view = render(<WorkspaceHeader chromeDark />);
  expect(
    screen.getByRole("button", { name: "Switch workspace, Today" }).querySelector("[data-icon]"),
  ).toHaveAttribute("data-color", "#f8f8fc");
  view.rerender(<WorkspaceHeader chromeDark={false} />);
  expect(
    screen.getByRole("button", { name: "Switch workspace, Today" }).querySelector("[data-icon]"),
  ).toHaveAttribute("data-color", "#202024");
});
it("tints the search bar for the sky behind it, not the app's appearance", () => {
  h.scheme = "dark";
  const scheme = () => screen.getAllByTestId("glass")[0]?.dataset.scheme;
  const view = render(<WorkspaceHeader chromeDark={false} />);
  expect(scheme()).toBe("light");
  view.rerender(<WorkspaceHeader chromeDark />);
  expect(scheme()).toBe("dark");
  view.rerender(<WorkspaceHeader />);
  expect(scheme()).toBe("auto");
});
it("cancels a pending workspace hold when the header unmounts", async () => {
  h.platform.OS = "ios";
  const view = render(<Shell />);
  await act(async () => {});
  vi.useFakeTimers();
  act(() => h.responders[0].onPanResponderGrant?.(event(), gesture()));
  view.unmount();
  await act(async () => vi.advanceTimersByTimeAsync(250));
  expect(h.selection).not.toHaveBeenCalled();
  expect(h.replace).not.toHaveBeenCalled();
});
it("does not select a workspace in Settings until a gesture resolves to a concrete menu row", async () => {
  h.path = "/settings";
  h.platform.OS = "ios";
  render(<Shell />);
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Settings" }));
  expect(screen.getByTestId("native-picker")).not.toHaveAttribute("data-selected");
  const menu = h.responders[1];
  act(() => menu.onPanResponderRelease?.(event(500, 500), gesture(0, 0)));
  expect(h.replace).not.toHaveBeenCalled();
  expect(screen.queryByTestId("native-picker")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Settings" }));
  await act(async () => menu.onPanResponderRelease?.(event(20, 144), gesture(0, 0)));
  expect(h.replace).toHaveBeenLastCalledWith("/tasks");
});

it("leaves Settings transitions to the native stack and resets workspace motion on return", async () => {
  h.path = "/tasks";
  const { rerender } = render(
    <WorkspaceMotion>
      <div>Workspace</div>
    </WorkspaceMotion>,
  );
  await act(async () => {});
  const count = h.animations.length;
  h.path = "/settings";
  rerender(
    <WorkspaceMotion>
      <div>Workspace</div>
    </WorkspaceMotion>,
  );
  h.path = "/settings/calendar/new";
  rerender(
    <WorkspaceMotion>
      <div>Workspace</div>
    </WorkspaceMotion>,
  );
  h.path = "/tasks";
  rerender(
    <WorkspaceMotion>
      <div>Workspace</div>
    </WorkspaceMotion>,
  );
  expect(h.animations).toHaveLength(count);
  h.path = "/tasks/projects";
  rerender(
    <WorkspaceMotion>
      <div>Workspace</div>
    </WorkspaceMotion>,
  );
  expect(h.animations).toHaveLength(count + 1);
});

it("leaves the iPhone Mail dock and its inset to Mail alone", async () => {
  h.platform.OS = "ios";
  h.path = "/mail/chat";
  render(
    <MobileDataProvider>
      <WorkspaceLayout />
    </MobileDataProvider>,
  );
  await act(async () => {});
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(screen.getByTestId("page-insets")).toHaveAttribute("data-bottom", "34");
});

it.each([0, 4, 34])(
  "reserves the web row in flow at a %i-point inset and keeps blur off the composer",
  (bottom) => {
    h.bottom = bottom;
    h.path = "/finances/assistant";
    const view = render(<WorkspaceDock />);
    const slot = () => screen.getByTestId("page-bar-backdrop").parentElement;
    const reserved = 56 + Math.max(8, bottom);
    expect(screen.getByTestId("page-bar-backdrop")).toHaveAttribute("data-overlap", "0");
    expect(slot()).toHaveStyle({ height: `${reserved}px`, marginTop: "0px" });
    expect(slot()).not.toHaveStyle({ position: "absolute" });
    h.path = "/finances/spending";
    view.rerender(<WorkspaceDock />);
    expect(screen.getByTestId("page-bar-backdrop")).toHaveAttribute("data-overlap", "56");
    expect(slot()).toHaveStyle({ height: `${reserved + 56}px`, marginTop: "-56px" });
  },
);

it.each([
  ["/tasks", 0, 124],
  ["/tasks/projects", 34, 158],
  ["/tasks/lists", 50, 174],
  ["/tasks/views", 34, 146],
  ["/", 34, 100],
] as const)(
  "allows the final row on %s to scroll past the dock and capture with inset %i",
  async (path, bottom, padding) => {
    h.path = path;
    h.bottom = bottom;
    h.platform.OS = "ios";
    render(
      <MobileDataProvider>
        <WorkspaceLayout />
      </MobileDataProvider>,
    );
    await act(async () => {});
    expect(screen.getByTestId("page-stack")).toHaveAttribute("data-list-padding", String(padding));
    expect(screen.getByTestId("page-insets")).toHaveAttribute(
      "data-bottom",
      String(bottom + (path === "/" ? 0 : 56)),
    );
  },
);

function SwitchProbe() {
  const motion = useWorkspaceMotion();
  return (
    <>
      {["index", "tasks", "mail", "finances"].map((id) => (
        <button key={id} type="button" onClick={() => motion?.switchWorkspace(id)}>
          Switch to {id}
        </button>
      ))}
    </>
  );
}

it("slides workspaces backward when moving left and ignores a switch to the current one", async () => {
  h.path = "/calendar";
  const view = render(
    <WorkspaceMotion>
      <SwitchProbe />
    </WorkspaceMotion>,
  );
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Switch to index" }));
  expect(h.replace).toHaveBeenLastCalledWith("/");
  h.replace.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Switch to tasks" }));
  expect(h.replace).toHaveBeenLastCalledWith("/tasks");
  // A Finance page outside the workspace folder still belongs to Finances.
  h.path = "/finance-review";
  view.rerender(
    <WorkspaceMotion>
      <SwitchProbe />
    </WorkspaceMotion>,
  );
  expect(h.animations.at(-1)).toMatchObject({ duration: 120, direction: -1 });
  h.replace.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Switch to finances" }));
  expect(h.replace).not.toHaveBeenCalled();
});

it("finishes a pending workspace switch at once when reduced motion turns on", async () => {
  h.path = "/mail";
  render(
    <WorkspaceMotion>
      <SwitchProbe />
    </WorkspaceMotion>,
  );
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Switch to index" }));
  expect(h.replace).toHaveBeenCalledExactlyOnceWith("/");
  act(() => h.changeReduced?.(true));
  expect(h.replace).toHaveBeenCalledTimes(2);
  expect(h.replace).toHaveBeenLastCalledWith("/");
  // With reduced motion the switch navigates directly.
  fireEvent.click(screen.getByRole("button", { name: "Switch to tasks" }));
  expect(h.replace).toHaveBeenLastCalledWith("/tasks");
  h.replace.mockClear();
  act(() => h.changeReduced?.(false));
  fireEvent.click(screen.getByRole("button", { name: "Switch to finances" }));
  act(() => h.changeReduced?.(true));
  expect(h.replace.mock.calls).toEqual([["/finances"], ["/finances"]]);
});

it("ignores a reduced-motion answer that arrives after the shell closed", async () => {
  h.path = "/mail";
  const view = render(
    <WorkspaceMotion>
      <SwitchProbe />
    </WorkspaceMotion>,
  );
  view.unmount();
  await act(async () => {});
  expect(h.remove).toHaveBeenCalled();
});

it("puts Ask in one round button on iPhone, and never over the conversation it opens", async () => {
  h.platform.OS = "ios";
  h.financeBadge = { value: "3", label: "3 unread messages" };
  const layout = () => (
    <MobileDataProvider>
      <WorkspaceLayout />
    </MobileDataProvider>
  );
  h.path = "/";
  const view = render(layout());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Ask nohmi" }));
  expect(h.push).toHaveBeenLastCalledWith("/agent-chat");
  h.path = "/finances";
  view.rerender(layout());
  expect(screen.queryByRole("tab", { name: /Ask/ })).toBeNull();
  const ask = screen.getByRole("button", { name: "Ask about your finances, 3 unread messages" });
  expect(ask).toHaveTextContent("3");
  fireEvent.click(ask);
  expect(h.navigate).toHaveBeenLastCalledWith("/finances/assistant");
  h.financeBadge = undefined;
  view.rerender(layout());
  expect(screen.getByRole("button", { name: "Ask about your finances" })).toBeVisible();
  for (const path of ["/finances/assistant", "/tasks", "/calendar"]) {
    h.path = path;
    view.rerender(layout());
    expect(screen.queryByRole("button", { name: /^Ask/ })).toBeNull();
  }
});

it("keeps the clock light while a sheet is over a dark sky", async () => {
  h.platform.OS = "ios";
  h.path = "/tasks";
  const layout = () => (
    <MobileDataProvider>
      <WorkspaceLayout />
    </MobileDataProvider>
  );
  const view = render(layout());
  await act(async () => {});
  expect(h.statusBar).toBe("dark");
  act(() => h.tone.current("todo", "dark"));
  expect(h.statusBar).toBe("light");
  // The page lets go of the header as the sheet takes the focus.
  h.focused = false;
  h.path = "/task-editor";
  view.rerender(layout());
  act(() => h.tone.current("todo", null));
  expect(h.statusBar).toBe("light");
  h.focused = true;
  h.path = "/tasks/views";
  view.rerender(layout());
  expect(h.statusBar).toBe("dark");
});

it("says how each workspace is doing while the switcher is open", async () => {
  render(<Shell />);
  await act(async () => {});
  expect(screen.queryByText("2 need you")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Today" }));
  expect(screen.getByText("2 need you")).toBeVisible();
});
