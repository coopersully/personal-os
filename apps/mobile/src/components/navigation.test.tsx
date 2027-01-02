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
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WorkspaceLayout from "../app/(workspaces)/_layout";
import { useLeaveGuard } from "../features/shell/leave-guard";
import { MobileDataProvider } from "../features/tasks/data";
import { useWorkspaceMotion, WorkspaceMotion } from "../navigation/workspace-motion";
import { selectedPage } from "../navigation/workspace-pages";
import { WorkspaceAddButton } from "./workspace-add-button";
import { useWorkspaceListPadding } from "./workspace-clearance";
import { Dock, WorkspaceDock } from "./workspace-dock";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceHeroTone } from "./workspace-header-inset";

vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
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
  chat: true,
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
  route: "base",
  financeBadge: undefined as undefined | { value: string; label: string },
}));
vi.mock("expo-router", () => ({
  router: { replace: h.replace, navigate: h.navigate, push: h.push, setParams: h.setParams },
  usePathname: () => h.path,
  useSegments: () => [
    /^\/(?:$|(?:tasks|mail|finances|calendar)(?:\/|$))/.test(h.path) ? "(workspaces)" : "other",
  ],
  useFocusEffect: () => {},
  useLocalSearchParams: () => h.params,
  useGlobalSearchParams: () => ({}),
  useNavigation: () => ({ getState: () => ({ routes: [{ key: "base" }, { key: "above" }] }) }),
  useRoute: () => ({ key: h.route }),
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
vi.mock("./workspace-stage", async () => {
  const { Stack } = await import("expo-router");
  return { WorkspaceStage: () => <Stack /> };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: h.bottom }),
  initialWindowMetrics: null,
  SafeAreaProvider: ({ children }: PropsWithChildren) => (
    <div data-testid="own-insets">{children}</div>
  ),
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
vi.mock("./dropdown", () => import("../../test/dropdown"));
vi.mock("./workspace-picker", () => ({ WorkspacePicker: () => null }));
vi.mock("./row-actions", () => ({ RowActions: () => <span>menu</span> }));
vi.mock("./page-bar-backdrop", () => ({
  PageBarBackdrop: ({
    color,
    overlap,
    edge = "bottom",
  }: {
    color: string;
    overlap: number;
    edge?: "top" | "bottom";
  }) => (
    <div
      data-testid={edge === "top" ? "header-backdrop" : "page-bar-backdrop"}
      data-color={color}
      data-overlap={overlap}
    />
  ),
}));
vi.mock("../features/decisions/mail-asking", () => ({
  useMailDecisionCount: () => ({ agent: { active: false }, count: 0 }),
}));
vi.mock("../features/notes/search-results", () => ({
  NoteSearchResults: ({ query }: { query: string }) => <p>notes matching {query}</p>,
}));
vi.mock("../features/manager/chat-in-bar", () => ({ useChatInBar: () => h.chat }));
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
  h.route = "base";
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
  fireEvent.click(screen.getByRole("button", { name: "Tasks, 2 need you" }));
  expect(h.push).toHaveBeenCalledWith("/tasks");
  expect(screen.queryByRole("button", { name: "Mail" })).not.toBeInTheDocument();
  for (const [label, path] of [
    ["Memory", "/memory"],
    ["Agents", "/settings/agents"],
    ["Settings", "/settings"],
  ]) {
    fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Today" }));
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(h.navigate).toHaveBeenLastCalledWith(path);
  }
  for (const [label, path] of [
    ["Agent chat", "/agent-chat"],
    ["Settings", "/settings"],
    ["Agent settings", "/settings/agents"],
  ]) {
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(h.navigate).toHaveBeenLastCalledWith(path);
    expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
  }
  // Today has no settings of its own, so its menu doesn't list Settings twice.
  fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  expect(screen.queryByRole("button", { name: "Today settings" })).not.toBeInTheDocument();
});
it("marks where the person is, and does nothing when that is picked", async () => {
  h.path = "/calendar";
  const { rerender } = render(<Shell />);
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  fireEvent.click(screen.getByRole("button", { name: "Calendar settings" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/settings/calendar");
  h.navigate.mockClear();
  for (const [path, label, item] of [
    ["/calendar", "Calendar", "Calendar"],
    ["/memory", "Today", "Memory"],
    ["/settings/agents", "Settings", "Agents"],
    ["/settings", "Settings", "Settings"],
  ]) {
    h.path = path;
    rerender(<Shell />);
    fireEvent.click(screen.getByRole("button", { name: `Switch workspace, ${label}` }));
    fireEvent.click(screen.getByRole("button", { name: item }));
  }
  expect(h.navigate).not.toHaveBeenCalled();
  expect(h.replace).not.toHaveBeenCalled();
  // A page inside Settings is none of the menu's places, so Settings opens from it.
  h.path = "/settings/mail";
  rerender(<Shell />);
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(h.navigate).toHaveBeenCalledExactlyOnceWith("/settings");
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
  fireEvent.click(screen.getByLabelText("Dismiss search"));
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
it("keeps an active search when a menu over it closes", async () => {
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
  fireEvent.click(screen.getByRole("button", { name: "Agent chat" }));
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
  // Mail holds the most text and is asked last, but keeps its place in the list.
  await screen.findByRole("heading", { name: "Mail" });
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
    ["tasks", "finances", "calendar", "notes", "mail"].map((workspace) => [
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
  fireEvent.click(screen.getByRole("button", { name: "Dismiss search" }));
  expect(screen.queryByRole("heading", { name: "Calendar" })).not.toBeInTheDocument();
});
it("says which workspaces have no matches", async () => {
  h.searchWorkspace.mockResolvedValue({ items: [], nextOffset: null, coverage: "synced" });
  render(<Shell />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Search Today"), { target: { value: "zzz" } });
  expect(
    await screen.findByText("No matches in tasks, mail, finances, calendar and notes."),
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
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(1));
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
  await screen.findByRole("button", {
    name: "Search tasks, mail, finances, calendar and notes again",
  });
  expect(h.error).toHaveBeenCalledTimes(1);
  expect(h.error).toHaveBeenCalledWith(
    "Couldn’t search tasks, mail, finances, calendar and notes. Check your connection and try again.",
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
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  expect(screen.getByRole("button", { name: "Sign out" })).toBeDisabled();
  await act(async () => reject(new Error("offline")));
  expect(h.error).toHaveBeenCalledWith("Couldn’t sign out. Check your connection and try again.", {
    id: "session-toast",
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(h.dismiss).toHaveBeenCalledWith("session-toast"));
  expect(h.logout).toHaveBeenCalledTimes(2);
});
it("opens another workspace from the menu while the header and the bar hold still", async () => {
  render(<Shell />);
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Today" }));
  fireEvent.click(screen.getByRole("button", { name: "Tasks, 2 need you" }));
  expect(h.push).toHaveBeenLastCalledWith("/tasks");
  expect(h.animations).toEqual([]);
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
    "Chat",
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
  expect(selectedPage("/tasks/project")).toBe("projects");
  expect(["/tasks/habits", "/tasks/goals", "/tasks"].map(selectedPage)).toEqual([
    "views",
    "views",
    "index",
  ]);
  // An opened project draws its own add button.
  h.path = "/tasks/project";
  rerender(<Shell />);
  expect(screen.queryByRole("button", { name: /^Add / })).toBeNull();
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
it("goes back to the whole Inbox when its tab is tapped again", () => {
  h.path = "/mail";
  const { rerender } = render(<Dock agentPages />);
  fireEvent.click(screen.getByRole("tab", { name: "Inbox" }));
  expect(h.navigate).toHaveBeenLastCalledWith({ pathname: "/mail", params: { mailView: "all" } });
  // From another page the Inbox is still as it was left.
  h.path = "/mail/overview";
  rerender(<Dock agentPages />);
  fireEvent.click(screen.getByRole("tab", { name: "Inbox" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/mail");
});

it("routes dock dragging to a page and ignores a release outside its bounds", async () => {
  h.path = "/tasks";
  h.platform.OS = "ios";
  render(<Shell />);
  await act(async () => {});
  const dock = h.responders[0];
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
  // The header blurs the page in the same color as the bar.
  expect(screen.getByTestId("page-bar-backdrop").dataset.color).toBe(
    screen.getByTestId("header-backdrop").dataset.color,
  );
  // Pages scroll under the dock, whose row rests just clear of the home indicator.
  expect(screen.getByTestId("page-insets")).toHaveAttribute("data-bottom", String(56 + 34 - 12));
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
  expect(screen.getByRole("tab", { name: "Chat, 3 unread messages" })).toHaveTextContent("3");
  expect(screen.getByRole("tab", { name: "Spending" })).not.toHaveTextContent(/\d/);
  expect(
    screen.getByRole("tab", { name: "Overview" }).querySelector("[data-icon]"),
  ).toHaveAttribute("data-filled", "true");
  h.financeBadge = undefined;
});

it.each([
  ["mail", "overview", "Overview", "Mail"],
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
    expect(screen.queryByRole("button", { name: "Dismiss search" })).toBeNull();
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

it("keeps every letter typed into Mail search while the address catches up", () => {
  h.path = "/mail";
  h.params = {};
  const view = render(
    <WorkspaceMotion>
      <WorkspaceHeader />
    </WorkspaceMotion>,
  );
  const field = screen.getByLabelText("Search Mail");
  fireEvent.change(field, { target: { value: "s" } });
  const first = h.setParams.mock.calls.at(-1)?.[0]?.mailSearch;
  // The address still holds the old search, so the next letter must land after this one.
  expect(field).toHaveValue("s");
  fireEvent.change(field, { target: { value: "sh" } });
  const second = h.setParams.mock.calls.at(-1)?.[0]?.mailSearch;
  h.params = { mailSearch: first };
  view.rerender(
    <WorkspaceMotion>
      <WorkspaceHeader />
    </WorkspaceMotion>,
  );
  expect(field).toHaveValue("sh");
  h.params = { mailSearch: second };
  view.rerender(
    <WorkspaceMotion>
      <WorkspaceHeader />
    </WorkspaceMotion>,
  );
  expect(field).toHaveValue("sh");
  // Once it has caught up, the field follows the address again.
  h.params = {};
  view.rerender(
    <WorkspaceMotion>
      <WorkspaceHeader />
    </WorkspaceMotion>,
  );
  expect(field).toHaveValue("");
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
  ["/tasks", 0, 64, 136],
  ["/tasks/projects", 34, 78, 150],
  ["/tasks/lists", 50, 94, 166],
  ["/tasks/views", 34, 78, 134],
  ["/", 34, 34, 100],
] as const)(
  "allows the final row on %s to scroll past the dock and capture with inset %i",
  async (path, bottom, inset, padding) => {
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
    expect(screen.getByTestId("page-insets")).toHaveAttribute("data-bottom", String(inset));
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

const switchProbe = () => (
  <WorkspaceMotion>
    <SwitchProbe />
  </WorkspaceMotion>
);
const switchTo = (id: string) =>
  fireEvent.click(screen.getByRole("button", { name: `Switch to ${id}` }));

it("adds a browser history entry per switch, so Back returns to the workspace you left", () => {
  h.path = "/mail";
  h.replace.mockClear();
  render(switchProbe());
  switchTo("tasks");
  expect(h.push).toHaveBeenLastCalledWith("/tasks");
  expect(h.replace).not.toHaveBeenCalled();
});

it("switches workspaces, and ignores a switch to the current one", () => {
  h.platform.OS = "ios";
  h.path = "/calendar";
  const view = render(switchProbe());
  switchTo("index");
  expect(h.replace).toHaveBeenLastCalledWith("/");
  switchTo("tasks");
  expect(h.replace).toHaveBeenLastCalledWith("/tasks");
  h.replace.mockClear();
  h.path = "/finances/spending";
  view.rerender(switchProbe());
  switchTo("finances");
  expect(h.replace).not.toHaveBeenCalled();
});

it("returns to a workspace that is already there, and opens one that isn't", () => {
  h.platform.OS = "ios";
  h.path = "/mail";
  const opened: string[] = [];
  function Kept() {
    const opener = useWorkspaceMotion()?.opener;
    if (opener)
      opener.current = (id) => {
        if (id !== "tasks") return false;
        opened.push(id);
        return true;
      };
    return null;
  }
  render(
    <WorkspaceMotion>
      <Kept />
      <SwitchProbe />
    </WorkspaceMotion>,
  );
  switchTo("tasks");
  expect(opened).toEqual(["tasks"]);
  expect(h.replace).not.toHaveBeenCalled();
  switchTo("finances");
  expect(h.replace).toHaveBeenCalledExactlyOnceWith("/finances");
});

it("ends every workspace's iPhone bar with Chat, and keeps the round button for Today", async () => {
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
  const chat = screen.getByRole("tab", { name: "Chat, 3 unread messages" });
  expect(screen.getAllByRole("tab").at(-1)).toBe(chat);
  fireEvent.click(chat);
  expect(h.navigate).toHaveBeenLastCalledWith("/finances/chat");
  for (const workspace of ["finances", "tasks", "calendar"]) {
    h.path = `/${workspace}/chat`;
    view.rerender(layout());
    const tabs = screen.getAllByRole("tab");
    expect(tabs.at(-1)).toHaveAccessibleName(/^Chat/);
    expect(tabs.at(-1)).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /^(Ask|Add)/ })).toBeNull();
  }
  // Without an agent there is no one to talk to, and Calendar's one page needs no bar.
  h.chat = false;
  h.path = "/tasks";
  view.rerender(layout());
  expect(screen.queryByRole("tab", { name: "Chat" })).toBeNull();
  h.path = "/calendar";
  view.rerender(layout());
  expect(screen.queryByRole("tablist")).toBeNull();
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

it("measures its own edges when it is opened from a sheet", async () => {
  h.platform.OS = "ios";
  h.path = "/notes/page";
  const layout = () => (
    <MobileDataProvider>
      <WorkspaceLayout />
    </MobileDataProvider>
  );
  const view = render(layout());
  await act(async () => {});
  expect(screen.queryByTestId("own-insets")).toBeNull();
  view.unmount();
  h.route = "above";
  render(layout());
  await act(async () => {});
  expect(screen.getByTestId("own-insets")).toBeVisible();
});

it("says how each workspace is doing while the switcher is open", async () => {
  render(<Shell />);
  await act(async () => {});
  expect(screen.queryByRole("button", { name: /2 need you/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Today" }));
  expect(screen.getByRole("button", { name: "Tasks, 2 need you" })).toBeVisible();
});

it("opens Overview first in the bar, and marks it on a link to one decision", () => {
  h.path = "/mail";
  const { rerender } = render(<Dock agentPages={false} />);
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Overview", "Inbox"]);
  fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/mail/overview");
  h.path = "/mail/decisions";
  rerender(<Dock agentPages={false} />);
  const filled = (name: string) =>
    screen.getByRole("tab", { name }).querySelector("[data-icon]")?.getAttribute("data-filled");
  expect(filled("Overview")).toBe("true");
  expect(filled("Inbox")).toBe("false");
});

it("asks a form with unsaved edits before the bar, the switcher or the account menu leaves it", () => {
  const ask = vi.fn();
  function Form() {
    useLeaveGuard(true, ask);
    return null;
  }
  h.path = "/tasks";
  render(
    <>
      <Form />
      <Shell />
    </>,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Projects" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace, Tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Mail" }));
  expect(ask).toHaveBeenCalledTimes(2);
  expect(h.navigate).not.toHaveBeenCalled();
  expect(h.push).not.toHaveBeenCalled();
  ask.mock.lastCall?.[0]();
  expect(h.push).toHaveBeenCalledExactlyOnceWith("/mail/overview");
});

it("finds notes from a page of Notes that has no list of its own", async () => {
  h.path = "/notes/page";
  render(<Shell />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Search Notes"), { target: { value: "plan" } });
  expect(screen.getByText("notes matching plan")).toBeInTheDocument();
  expect(screen.queryByText("Include archive")).toBeNull();
});
it.each([
  ["/messages", "Messages"],
  ["/reviews", "Decisions"],
])("identifies %s separately from global search", async (path, label) => {
  h.path = path;
  h.searchWorkspace.mockImplementation(async (workspace) => page(workspace));
  render(<Shell />);
  await act(async () => {});
  expect(screen.getByRole("button", { name: "Switch workspace, " + label })).toBeVisible();
  fireEvent.change(screen.getByLabelText("Search all workspaces"), {
    target: { value: "dentist" },
  });
  await screen.findByRole("heading", { name: "Mail" });
  expect(h.searchWorkspace.mock.calls.map((call) => call[0])).toContain("tasks");
});
