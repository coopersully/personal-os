// @vitest-environment jsdom
/** The iPhone header: where you are, search, "…", and what a page adds to it. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  type ContextType,
  type PropsWithChildren,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import type { PanResponderCallbacks } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { askHeader, takeHeaderRequest, useWorkspaceHeader } from "./header-page";
import { finishMotion, setMotionStill } from "./motion";
import type { PageBarBackdropProps } from "./page-bar-backdrop";
import { MoreCircle, WorkspaceBar } from "./workspace-bar";
import { WorkspaceChrome } from "./workspace-chrome";
import { WorkspaceHeroTone, WorkspaceHeroVisibility } from "./workspace-header-inset";
import type { WorkspacePicker } from "./workspace-picker";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  path: "/tasks",
  segment: "(workspaces)",
  focused: true,
  pageFocused: true,
  user: {} as object,
  workspaceApp: null as string | null,
  openMainApp: vi.fn(async () => true),
  search: undefined as string | undefined,
  canGoBack: true,
  canDismiss: true,
  stackOptions: {} as Record<string, unknown>,
  router: {
    push: vi.fn(),
    navigate: vi.fn(),
    back: vi.fn(),
    replace: vi.fn(),
    dismissTo: vi.fn(),
    dismissAll: vi.fn(),
  },
  switchWorkspace: null as null | ReturnType<typeof vi.fn>,
  pan: {} as PanResponderCallbacks,
  logout: vi.fn(),
  toast: { loading: vi.fn(() => "toast"), dismiss: vi.fn(), error: vi.fn() },
}));
vi.mock("expo-router", () => ({
  router: { ...h.router, canGoBack: () => h.canGoBack, canDismiss: () => h.canDismiss },
  usePathname: () => h.path,
  useSegments: () => [h.segment],
  useIsFocused: () => h.focused,
  useFocusEffect: (effect: () => () => void) =>
    useEffect(() => (h.pageFocused ? effect() : undefined), [effect]),
  Stack: {
    Screen: ({ options }: { options: Record<string, unknown> }) => {
      h.stackOptions = options;
      return null;
    },
  },
}));
vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("./page-bar-backdrop", () => ({
  PageBarBackdrop: ({ edge, color, dark }: PageBarBackdropProps) => (
    <i data-testid="backdrop" data-edge={edge} data-color={color} data-dark={String(dark)} />
  ),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34 }),
}));
vi.mock("../features/briefing/sky-context", () => ({
  useTodaySky: () => ({ sky: { chromeDark: true, topColor: "rgb(20,33,65)" } }),
}));
vi.mock("expo-haptics", () => ({ selectionAsync: async () => {} }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../features/auth/context", () => ({
  useAuth: () => ({ state: { user: h.user }, session: { logout: h.logout } }),
}));
vi.mock("../navigation/workspace-app", () => ({
  get workspaceApp() {
    return h.workspaceApp;
  },
  openMainApp: h.openMainApp,
}));
vi.mock("../navigation/workspace-motion", () => ({
  workspaceOrder: ["index", "mail", "tasks", "calendar", "finances"],
  useWorkspaceMotion: () => h.switchWorkspace && { switchWorkspace: h.switchWorkspace },
}));
vi.mock("../navigation/use-stable-pan", () => ({
  useStablePan: (callbacks: PanResponderCallbacks) => {
    h.pan = callbacks;
    return { panHandlers: {} };
  },
}));
vi.mock("./page-search", () => ({
  usePageSearch: () => {
    const [text, change] = useState(h.search);
    return { noun: "Tasks", text, editable: true, change, settle() {}, clearTasks() {} };
  },
}));
vi.mock("./workspace-status", () => ({
  useWorkspaceStatuses: (open: boolean) => (open ? { mail: "Dana needs a reply" } : {}),
}));
// Rows stand 46 apart from 106 down; Memory, Agents and Settings share the line under them.
vi.mock("./workspace-picker", () => ({
  WorkspacePicker: ({ groups, hovered, onPlace }: Parameters<typeof WorkspacePicker>[0]) => {
    const [rows, buttons] = groups;
    useEffect(() => {
      rows?.items.forEach(({ id }, at) => {
        onPlace(id, { x: 24, y: 106 + at * 46, width: 292, height: 46 });
      });
      buttons?.items.forEach(({ id }, at) => {
        onPlace(id, { x: 24 + at * 98, y: 392, width: 92, height: 58 });
      });
    });
    return <span data-testid="picker" data-hovered={String(hovered)} />;
  },
}));
vi.mock("./row-actions", () => ({
  RowActions: ({ actions }: { actions: { id: string; label: string; onPress(): void }[] }) => (
    <menu>
      {actions.map(({ id, label, onPress }) => (
        <button key={id} type="button" onClick={onPress}>
          {label}
        </button>
      ))}
    </menu>
  ),
}));
vi.mock("./icons", () => ({
  Icon: ({ name, color }: { name: string; color: string }) => (
    <i data-testid={`icon-${name}`} data-color={color} />
  ),
}));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  return {
    ...native,
    Platform: { OS: "web" },
    AccessibilityInfo: { sendAccessibilityEvent: vi.fn() },
    processColor: () => 0,
  };
});

const event = {} as Parameters<NonNullable<PanResponderCallbacks["onPanResponderMove"]>>[0];
const at = (moveX: number, moveY: number, dx = 0) =>
  ({ moveX, moveY, dx, dy: 0 }) as Parameters<
    NonNullable<PanResponderCallbacks["onPanResponderMove"]>
  >[1];
const menu = () => [...document.querySelectorAll("menu button")].map((row) => row.textContent);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  Object.assign(h, {
    path: "/tasks",
    segment: "(workspaces)",
    focused: true,
    pageFocused: true,
    user: {},
    workspaceApp: null,
    search: undefined,
    canGoBack: true,
    canDismiss: true,
    switchWorkspace: vi.fn(),
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  takeHeaderRequest();
});

it("names the workspace, opens its menu and Search, and has no search field", () => {
  render(<WorkspaceBar sky={null} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  press("Tasks, go to another workspace");
  expect(screen.getByRole("dialog")).toBeVisible();
  press("Close menu");
  expect(screen.queryByRole("dialog")).toBeNull();
  press("Search");
  expect(h.router.push).toHaveBeenLastCalledWith("/search");
});

it("goes to a workspace, Memory, Agents or Settings from the menu under the name", () => {
  render(<WorkspaceBar sky={null} />);
  const pick = (name: string) => {
    press("Tasks, go to another workspace");
    press(name);
  };
  pick("Mail, Dana needs a reply");
  expect(h.switchWorkspace).toHaveBeenCalledExactlyOnceWith("mail");
  expect(screen.queryByRole("dialog")).toBeNull();
  // The place the person is in only closes the menu.
  pick("Tasks");
  expect(h.switchWorkspace).toHaveBeenCalledOnce();
  pick("Memory");
  expect(h.router.navigate).toHaveBeenLastCalledWith("/memory");
  pick("Agents");
  expect(h.router.navigate).toHaveBeenLastCalledWith("/settings/agents");
  pick("Settings");
  expect(h.router.navigate).toHaveBeenLastCalledWith("/settings");
});

it("keeps everything the account menu had", async () => {
  render(<WorkspaceBar sky="dark" />);
  expect(menu()).toEqual(["Agent chat", "Tasks settings", "Sign out"]);
  press("Agent chat");
  expect(h.router.push).toHaveBeenLastCalledWith("/tasks/chat");
  press("Tasks settings");
  expect(h.router.push).toHaveBeenLastCalledWith("/settings/tasks");
  h.logout.mockRejectedValueOnce(new Error("offline"));
  await act(async () => press("Sign out"));
  expect(h.toast.error).toHaveBeenCalledWith(
    "Couldn’t sign out. Check your connection and try again.",
    expect.objectContaining({ id: "toast" }),
  );
  await act(async () => press("Sign out"));
  expect(h.toast.dismiss).toHaveBeenCalledWith("toast");
});

it("gives a Finances account its own chat, and Today the whole Settings", () => {
  h.path = "/finances";
  h.user = { workspaces: ["finances"] };
  const view = render(<WorkspaceBar sky={null} />);
  press("Agent chat");
  expect(h.router.push).toHaveBeenLastCalledWith("/finances/assistant?view=Conversation");
  h.user = {};
  h.path = "/";
  view.rerender(<WorkspaceBar sky="light" />);
  press("Settings");
  expect(h.router.push).toHaveBeenLastCalledWith("/settings");
});

it("jumps to the workspace a hold slides to", () => {
  vi.useFakeTimers();
  render(<WorkspaceBar sky={null} />);
  const { pan } = h;
  expect(pan.onStartShouldSetPanResponderCapture?.(event, at(0, 0))).toBe(true);
  expect(pan.onPanResponderTerminationRequest?.(event, at(0, 0))).toBe(false);
  act(() => pan.onPanResponderGrant?.(event, at(0, 0)));
  act(() => h.pan.onPanResponderMove?.(event, at(20, 80, 2)));
  expect(screen.queryByTestId("picker")).toBeNull();
  act(() => vi.advanceTimersByTime(220));
  expect(screen.getByTestId("picker").dataset.hovered).toBe("null");
  act(() => h.pan.onPanResponderMove?.(event, at(40, 110)));
  expect(screen.getByTestId("picker").dataset.hovered).toBe("index");
  act(() => h.pan.onPanResponderRelease?.(event, at(40, 110)));
  expect(h.switchWorkspace).toHaveBeenCalledWith("index");
  expect(screen.queryByTestId("picker")).toBeNull();
  // The places under the workspaces are beside each other.
  act(() => h.pan.onPanResponderGrant?.(event, at(0, 0)));
  act(() => h.pan.onPanResponderMove?.(event, at(20, 80, 20)));
  act(() => h.pan.onPanResponderRelease?.(event, at(140, 406)));
  expect(h.router.navigate).toHaveBeenCalledExactlyOnceWith("/settings/agents");
});

it("opens at once on a slide, and picks nothing outside the menu", () => {
  render(<WorkspaceBar sky={null} />);
  act(() => h.pan.onPanResponderGrant?.(event, at(0, 0)));
  act(() => h.pan.onPanResponderMove?.(event, at(20, 90, 20)));
  expect(screen.getByTestId("picker")).toBeVisible();
  act(() => h.pan.onPanResponderRelease?.(event, at(380, 110)));
  expect(h.switchWorkspace).not.toHaveBeenCalled();
  expect(h.router.push).not.toHaveBeenCalled();
  act(() => h.pan.onPanResponderGrant?.(event, at(0, 0)));
  act(() => h.pan.onPanResponderRelease?.(event, at(0, 0)));
  expect(screen.getByRole("dialog")).toBeVisible();
  act(() => h.pan.onPanResponderTerminate?.(event, at(0, 0)));
});

it("shows a page's own search while it has words, and clears it", () => {
  h.search = "";
  render(<WorkspaceBar sky={null} />);
  press("Search");
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/search",
    params: { page: "Tasks" },
  });
  cleanup();
  h.search = "milk";
  render(<WorkspaceBar sky={null} />);
  const field = screen.getByRole("textbox", { name: "Search Tasks" });
  expect(field).toHaveValue("milk");
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: "" } });
  expect(screen.getByRole("textbox")).toHaveValue("");
  fireEvent.blur(field);
  expect(screen.queryByRole("textbox")).toBeNull();
  cleanup();
  render(<WorkspaceBar sky={null} />);
  press("Clear search");
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("filters by what Search asked once it is in front again", () => {
  h.search = "";
  h.segment = "search";
  const view = render(<WorkspaceBar sky={null} />);
  askHeader({ filter: "milk" });
  view.rerender(<WorkspaceBar sky={null} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  h.segment = "(workspaces)";
  view.rerender(<WorkspaceBar sky={null} />);
  expect(screen.getByRole("textbox")).toHaveValue("milk");
});

it("goes back from a page opened from another one", () => {
  h.path = "/tasks/habits";
  render(<WorkspaceBar sky={null} />);
  expect(screen.getByRole("heading", { name: "Habits" })).toBeVisible();
  press("Back");
  expect(h.router.back).toHaveBeenCalled();
  h.canGoBack = false;
  press("Back");
  expect(h.router.replace).toHaveBeenLastCalledWith("/tasks/views");
});

function Page({
  title,
  onEdit,
  trailing,
}: {
  title?: string;
  onEdit(): void;
  trailing?: ReactNode;
}) {
  useWorkspaceHeader({
    menu: [{ id: "edit", label: "Edit", icon: "settings", onPress: onEdit }],
    ...(title && { detail: { title, onBack: onEdit, trailing } }),
  });
  return null;
}

it("adds a page's rows and title, with its latest handlers, only while it is in front", () => {
  const first = vi.fn();
  const latest = vi.fn();
  const show = (page: ReactNode) => (
    <>
      <WorkspaceBar sky={null} />
      {page}
    </>
  );
  const view = render(show(<Page onEdit={first} />));
  expect(menu()).toEqual(["Edit", "Agent chat", "Tasks settings", "Sign out"]);
  view.rerender(show(<Page onEdit={latest} />));
  press("Edit");
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledOnce();
  view.rerender(show(<Page onEdit={latest} title="Spring trip" />));
  expect(menu()).toEqual(["Edit"]);
  expect(screen.getByRole("heading", { name: "Spring trip" })).toBeVisible();
  press("Back");
  expect(latest).toHaveBeenCalledTimes(2);
  view.rerender(show(<Page onEdit={latest} title="Spring trip" trailing={<i>People</i>} />));
  expect(screen.getByText("People")).toBeVisible();
  expect(menu()).toEqual([]);
  view.rerender(show(null));
  expect(menu()).toEqual(["Agent chat", "Tasks settings", "Sign out"]);
  h.pageFocused = false;
  view.rerender(show(<Page onEdit={first} title="Behind" />));
  expect(screen.queryByText("Behind")).toBeNull();
});

it("names Memory and Agents, hides the stack's header there, and slides to a workspace from it", () => {
  h.path = "/memory";
  h.segment = "memory";
  h.switchWorkspace = null;
  render(<WorkspaceChrome place="memory">page</WorkspaceChrome>);
  expect(h.stackOptions).toMatchObject({ headerShown: false, statusBarStyle: "dark" });
  expect(screen.getByTestId("backdrop").dataset).toMatchObject({
    edge: "top",
    color: expect.stringMatching(/^#/),
    dark: "false",
  });
  expect(menu()).toEqual(["Agent chat", "Settings", "Sign out"]);
  press("Memory, go to another workspace");
  press("Memory");
  expect(h.router.navigate).not.toHaveBeenCalled();
  act(() => h.pan.onPanResponderGrant?.(event, at(0, 0)));
  act(() => h.pan.onPanResponderMove?.(event, at(20, 90, 20)));
  expect(screen.getByTestId("picker").dataset.hovered).toBe("null");
  act(() => h.pan.onPanResponderRelease?.(event, at(40, 110)));
  expect(h.router.dismissTo).toHaveBeenCalledWith("/");
  press("Search");
  expect(h.router.push).toHaveBeenLastCalledWith("/search");
});

it("turns light over Today's dark sky", () => {
  h.path = "/";
  let report = { current: (_visible: boolean, _scrolled?: boolean) => {} };
  function Page() {
    report = useContext(WorkspaceHeroVisibility);
    return null;
  }
  const chrome = () => (
    <WorkspaceChrome>
      <Page />
    </WorkspaceChrome>
  );
  const view = render(chrome());
  expect(h.stackOptions).toEqual({ statusBarStyle: "light" });
  // At rest only the sky is behind the header. Once the page scrolls, it is blurred in its color.
  expect(screen.queryByTestId("backdrop")).toBeNull();
  act(() => report.current(true, true));
  expect(screen.getByTestId("backdrop").dataset).toMatchObject({
    edge: "top",
    color: "rgb(20,33,65)",
    dark: "true",
  });
  // A sheet over the page changes the path, but the header above it stays as it was.
  h.path = "/tasks/new";
  h.focused = false;
  view.rerender(chrome());
  expect(screen.getByTestId("backdrop").dataset).toMatchObject({ color: "rgb(20,33,65)" });
  h.path = "/";
  h.focused = true;
  view.rerender(chrome());
  act(() => report.current(false, true));
  expect(screen.getByTestId("backdrop").dataset).toMatchObject({ dark: "false" });
});

/** The header over pages that say what is behind it, and the pages the person taps. */
function slidingHeader() {
  vi.useFakeTimers();
  setMotionStill(false);
  let tone: ContextType<typeof WorkspaceHeroTone> = { current: () => {} };
  function Page() {
    tone = useContext(WorkspaceHeroTone);
    return null;
  }
  const chrome = () => (
    <WorkspaceChrome>
      <Page />
    </WorkspaceChrome>
  );
  const view = render(chrome());
  const say = (sky: "dark" | null, blur?: string) => tone.current("page", sky, blur);
  return {
    say: (sky: "dark" | null, blur?: string) => act(() => say(sky, blur)),
    go: (path: string, sky: "dark" | null, blur?: string) =>
      act(() => {
        h.path = path;
        view.rerender(chrome());
        say(sky, blur);
      }),
    wait: (time: number) => act(() => vi.advanceTimersByTime(time)),
    sees: () => ({
      whiteButtons: /^#fff/i.test(screen.getByTestId("icon-search").dataset.color ?? ""),
      status: h.stackOptions.statusBarStyle,
      blur: screen.queryByTestId("backdrop")?.dataset.color,
    }),
  };
}

it("has buttons for both pages during a slide, and no blur until one has arrived", () => {
  h.path = "/tasks";
  const { say, go, wait, sees } = slidingHeader();
  const canvas = sees().blur;
  expect(canvas).toBeTruthy();
  say("dark", "navy");
  const dark = { whiteButtons: true, status: "light", blur: "navy" };
  const plain = { whiteButtons: false, status: "dark", blur: canvas };
  expect(sees()).toEqual(dark);
  go("/tasks/projects", null);
  expect(sees()).toEqual({ whiteButtons: false, status: "light", blur: undefined });
  wait(120);
  expect(sees()).toEqual({ ...plain, blur: undefined });
  wait(210);
  expect(sees()).toEqual(plain);
  wait(100);
  // Between two plain pages nothing changes.
  go("/tasks/lists", null);
  expect(sees()).toEqual(plain);
  wait(400);
  // And back.
  go("/tasks", "dark", "navy");
  expect(sees()).toEqual({ whiteButtons: false, status: "dark", blur: undefined });
  wait(120);
  expect(sees()).toEqual({ whiteButtons: false, status: "light", blur: undefined });
  wait(210);
  expect(sees()).toEqual({ ...dark, whiteButtons: false });
  wait(100);
  expect(sees()).toEqual(dark);
  // Another workspace fades and Reduce Motion doesn't move, so both change at once.
  go("/mail", null);
  expect(sees()).toEqual(plain);
  act(() => setMotionStill(true));
  go("/mail/overview", "dark", "navy");
  expect(sees()).toEqual(dark);
});

it("changes with each slide when pages are tapped quickly, not with each tap", () => {
  h.path = "/tasks/views";
  const { go, wait, sees } = slidingHeader();
  const plain = sees();
  // Lists arrives first, then To-do slides in over it. Projects is skipped.
  go("/tasks/lists", null);
  wait(100);
  go("/tasks/projects", null);
  wait(100);
  go("/tasks", "dark", "navy");
  expect(sees()).toEqual(plain);
  wait(150);
  expect(sees()).toEqual(plain);
  // To-do's own slide starts 370 ms after the first tap.
  wait(30);
  expect(sees()).toEqual({ ...plain, blur: undefined });
  wait(110);
  expect(sees()).toEqual({ ...plain, status: "light", blur: undefined });
  wait(220);
  expect(sees()).toEqual({ ...plain, status: "light", blur: "navy" });
  wait(100);
  expect(sees()).toEqual({ whiteButtons: true, status: "light", blur: "navy" });
  // The other way, more taps don't bring the blur of the plain page early.
  go("/tasks/projects", null);
  wait(150);
  act(finishMotion);
  go("/tasks/lists", null);
  expect(sees()).toEqual({ ...plain, blur: undefined });
  wait(100);
  expect(sees()).toEqual({ ...plain, blur: undefined });
  wait(80);
  expect(sees()).toEqual(plain);
  wait(800);
  expect(sees()).toEqual(plain);
});

it("gives a page above the workspaces the same header, in the ink of its sky", () => {
  const onBack = vi.fn();
  const share = vi.fn();
  const view = render(
    <WorkspaceChrome
      detail={{
        title: "Your week",
        onBack,
        menu: [{ id: "share", label: "Share", icon: "target", onPress: share }],
      }}
    >
      <p>Seven days</p>
    </WorkspaceChrome>,
  );
  expect(h.stackOptions).toMatchObject({ headerShown: false });
  expect(screen.getByRole("heading", { name: "Your week" })).toBeVisible();
  expect(screen.getByText("Seven days")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
  // Only its own rows: the account's belong to the workspaces.
  expect(menu()).toEqual(["Share"]);
  press("Share");
  expect(share).toHaveBeenCalledOnce();
  press("Back");
  expect(onBack).toHaveBeenCalledOnce();
  view.rerender(
    <WorkspaceChrome detail={{ title: "Your week", onBack }}>
      <p>Seven days</p>
    </WorkspaceChrome>,
  );
  expect(menu()).toEqual([]);
});

it("hands a page's own trailing piece the tone it sits on", () => {
  render(
    <WorkspaceChrome
      detail={{
        title: "",
        onBack: vi.fn(),
        trailing: ({ ink }) => (
          <>
            <span data-testid="ink">{ink}</span>
            <MoreCircle tone={{ ink, fill: ink }} label="Actions" actions={[]} />
          </>
        ),
      }}
    >
      <p>Project</p>
    </WorkspaceChrome>,
  );
  expect(screen.getByTestId("ink").textContent).toMatch(/^#/);
});

it("shows an X in the place of the menu while something lies over the page", () => {
  const close = vi.fn();
  function Covered({ covered }: { covered: boolean }) {
    useWorkspaceHeader({ ...(covered && { close: { label: "Dismiss summary", onPress: close } }) });
    return null;
  }
  const show = (covered: boolean) => (
    <>
      <WorkspaceBar sky={null} />
      <Covered covered={covered} />
    </>
  );
  const view = render(show(true));
  expect(screen.queryByRole("menu")).toBeNull();
  press("Dismiss summary");
  expect(close).toHaveBeenCalledOnce();
  view.rerender(show(false));
  expect(screen.queryByRole("button", { name: "Dismiss summary" })).toBeNull();
  expect(menu()).toContain("Agent chat");
});

it("has no switcher or name in an app that is one workspace", async () => {
  h.workspaceApp = "tasks";
  const view = render(<WorkspaceBar sky={null} />);
  expect(screen.queryByText("Tasks")).toBeNull();
  expect(screen.queryByRole("button", { name: /go to another workspace/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Search" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  expect(menu()).toEqual(["Agent chat", "Settings", "Open nohmi"]);
  await act(async () => press("Open nohmi"));
  expect(h.openMainApp).toHaveBeenCalledOnce();
  expect(h.toast.error).not.toHaveBeenCalled();
  h.openMainApp.mockResolvedValueOnce(false);
  await act(async () => press("Open nohmi"));
  expect(h.toast.error).toHaveBeenCalledOnce();
  // Another workspace, opened from this one, goes back to it.
  h.path = "/calendar";
  view.rerender(<WorkspaceBar sky={null} />);
  expect(screen.getByText("Calendar")).toBeVisible();
  press("Back");
  expect(h.router.back).toHaveBeenCalledOnce();
});
