// @vitest-environment jsdom
/** The iPhone pages with drawings. The other tests here run as the browser, which has none. */
import type { Goal, TrackedHabit } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  type PropsWithChildren,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
} from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceHeroTone } from "../../components/workspace-header-inset";
import { MobileDataProvider, TaskSearchProvider } from "./data";
import { GoalsScreen } from "./goals";
import { HabitsScreen } from "./habits";
import { TasksHub } from "./hub";
import { TaskListScreen } from "./task-list";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
type Layout = (event: { nativeEvent: { layout: { height: number } } }) => void;
type Scroll = (event: { nativeEvent: { contentOffset: { y: number } } }) => void;
const h = vi.hoisted(() => ({
  layouts: new Set<unknown>(),
  scroll: undefined as unknown,
  scrollTo: vi.fn(),
  tone: vi.fn(),
  listTaskWorkspace: vi.fn(),
  listTaskLists: vi.fn(),
  listTaskProjects: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  listHabits: vi.fn(),
  listGoals: vi.fn(),
  listFinanceGoals: vi.fn(),
  listTrackerSessions: vi.fn(),
  listSharedProjects: vi.fn(),
  checkInHabit: vi.fn(),
  push: vi.fn(),
  navigate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  loading: vi.fn(() => "toast"),
  dismiss: vi.fn(),
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Platform: { OS: "ios" },
    View: ({ onLayout, ...props }: Parameters<typeof native.View>[0] & { onLayout?: Layout }) => {
      if (onLayout) h.layouts.add(onLayout);
      return <native.View {...props} />;
    },
    FlatList: ({
      ref,
      onScroll,
      ...props
    }: Parameters<typeof native.FlatList>[0] & {
      ref?: Ref<{ scrollToOffset: (to: object) => void }>;
      onScroll?: Scroll;
    }) => {
      useImperativeHandle(ref, () => ({ scrollToOffset: h.scrollTo }));
      if (onScroll) h.scroll = onScroll;
      return <native.FlatList {...props} />;
    },
  };
});
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ bottom: 20, top: 0 }),
}));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "fixture", planningTimezone: "UTC" } },
    session: { api: () => h, epoch: () => 1 },
  }),
}));
vi.mock("expo-router", () => ({
  router: { push: h.push, navigate: h.navigate },
  useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));

const now = new Date("2026-12-24T12:00:00Z");
const task = (id: string, overrides: object = {}) => ({
  kind: "task",
  deletedAt: null,
  readOnly: false,
  groupKey: "none",
  relevantAt: null,
  record: {
    id,
    title: `Task ${id}`,
    notes: null,
    dueAt: "2026-12-24T20:00:00Z",
    scheduledAt: null,
    completedAt: null,
    tags: [],
    priority: "medium",
    estimateMinutes: null,
    listId: "inbox",
    projectId: null,
    lifecycle: "open",
    revision: 1,
    ...overrides,
  },
});
const finished = (id: string, completedAt = "2026-12-24T08:00:00Z") => ({
  ...task(id, { lifecycle: "completed", completedAt }),
  relevantAt: completedAt,
});
const page = (items: object[], total = items.length, nextCursor: string | null = null) => ({
  items,
  total,
  nextCursor,
});
const project = (overrides: object = {}) => ({
  id: "move",
  name: "Move apartments",
  listId: "inbox",
  lifecycle: "open",
  availability: "active",
  deletedAt: null,
  targetDate: null,
  revision: 1,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-02",
  ...overrides,
});
const goal = (overrides: Partial<Goal> = {}): Goal => ({
  id: "goal",
  title: "Run a 10K",
  description: null,
  horizon: null,
  links: [],
  linksComplete: true,
  measure: null,
  priority: "medium",
  progress: 0,
  reviewCadence: null,
  status: "active",
  targetDate: null,
  createdAt: "2026-12-01T12:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
  ...overrides,
});
const habit = (id: string, completed: number, overrides: object = {}) =>
  ({
    id,
    trackerId: id,
    name: `Habit ${id}`,
    cue: null,
    kind: "yes_no",
    unit: null,
    sensitive: false,
    paused: false,
    archived: false,
    sessionMinutes: 30,
    daysPerWeek: 3,
    nextDaysPerWeek: null,
    revision: 1,
    createdAt: "2026-11-01T12:00:00Z",
    week: {
      start: "2026-12-21",
      timeZone: "UTC",
      completed,
      days: [21, 22, 23, 24, 25, 26, 27].map((day) => ({
        date: `2026-12-${day}`,
        state: day > 24 ? "upcoming" : "open",
        entries: [],
      })),
    },
    ...overrides,
  }) as unknown as TrackedHabit;

let open: object[];
let history: (query: { cursor?: string }) => Promise<object>;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now });
  h.layouts.clear();
  h.scroll = undefined;
  open = [task("one", { title: "Renew passport", estimateMinutes: 20 }), task("two")];
  history = async () =>
    page([finished("a"), finished("b"), finished("old", "2026-12-23T08:00:00Z")]);
  h.listTaskWorkspace.mockImplementation(async (query) =>
    query.view === "history" && query.limit === 100 ? history(query) : page(open),
  );
  h.listTaskLists.mockResolvedValue({
    items: [{ id: "inbox", name: "Inbox", kind: "inbox", availability: "active", deletedAt: null }],
    nextCursor: null,
  });
  h.listTaskProjects.mockResolvedValue({ items: [], nextCursor: null });
  h.getWorkspaceSettings.mockResolvedValue({
    revision: 1,
    preferences: { pinnedListIds: [], pinnedProjectIds: [], taskRowDetails: [] },
  });
  h.listHabits.mockResolvedValue({ habits: [], suggestions: [] });
  h.listGoals.mockResolvedValue([]);
  h.listFinanceGoals.mockResolvedValue({ data: [] });
  h.listTrackerSessions.mockResolvedValue({ sessions: [] });
  h.listSharedProjects.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const report = { current: h.tone };
const wrap = (node: ReactNode) => (
  <MobileDataProvider>
    <WorkspaceHeroTone.Provider value={report}>{node}</WorkspaceHeroTone.Provider>
  </MobileDataProvider>
);
const show = (node: ReactNode) => render(wrap(node));
const todo = (
  <TaskListScreen
    title="To-do"
    scope={{ view: "all", sort: "auto", status: "open", group: "none" }}
    initialFilters={{ due: "today" }}
    lead={<p>Lead</p>}
    today
  />
);
const lastTone = () => h.tone.mock.calls.at(-1)?.[1];
const layout = (height: number) =>
  act(() => {
    const handlers = [...h.layouts] as Layout[];
    h.layouts.clear();
    for (const handler of handlers) handler({ nativeEvent: { layout: { height } } });
  });
const scroll = (y: number) =>
  act(() => (h.scroll as Scroll)({ nativeEvent: { contentOffset: { y } } }));

it("opens To-do on an arch of today's items, counted from what was really finished", async () => {
  show(todo);
  expect(await screen.findByRole("heading", { name: "2 left today" })).toBeVisible();
  expect(screen.getByText("Next, Renew passport. About 20 minutes.")).toBeVisible();
  expect(screen.getByRole("image", { name: "2 done, 2 left today" })).toHaveTextContent("2done");
  expect(screen.getByText("Lead")).toBeVisible();
  // The filter is the page itself, so it is not repeated as a chip.
  expect(screen.queryByRole("button", { name: /^Remove Due/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Task view options" })).toBeVisible();
  expect(lastTone()).toBe("dark");
});

it("turns the header back once the drawing scrolls away", async () => {
  show(todo);
  await screen.findByRole("heading", { name: "2 left today" });
  layout(420);
  scroll(500);
  expect(lastTone()).toBeNull();
  scroll(10);
  expect(lastTone()).toBe("dark");
});

it("shows the plain list while selecting, and keeps the rows where they were", async () => {
  show(todo);
  const row = await screen.findByRole("button", { name: "Open task: Renew passport" });
  layout(500);
  scroll(450);
  h.layouts.clear();
  fireEvent.contextMenu(row);
  expect(screen.getByText("1 selected")).toBeVisible();
  expect(screen.getByRole("heading", { name: "To-do" })).toBeVisible();
  expect(screen.queryByText(/left today/)).toBeNull();
  expect(lastTone()).toBeNull();
  layout(200);
  expect(h.scrollTo).toHaveBeenCalledExactlyOnceWith({ offset: 150, animated: false });
  layout(210);
  expect(h.scrollTo).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await screen.findByRole("heading", { name: "2 left today" })).toBeVisible();
});

it("stays plain for a search and for a changed filter, until the view is reset", async () => {
  const search = render(
    <MobileDataProvider>
      <TaskSearchProvider value={{ search: "passport", setSearch: () => {} }}>
        {todo}
      </TaskSearchProvider>
    </MobileDataProvider>,
  );
  await screen.findByRole("button", { name: "Open task: Renew passport" });
  expect(screen.getByRole("heading", { name: "To-do" })).toBeVisible();
  search.unmount();
  show(todo);
  await screen.findByRole("heading", { name: "2 left today" });
  const options = () => fireEvent.click(screen.getByRole("button", { name: "Task view options" }));
  options();
  fireEvent.click(screen.getByRole("button", { name: /^Sort by/ }));
  fireEvent.click(screen.getByRole("radio", { name: "Priority" }));
  expect(await screen.findByRole("heading", { name: "To-do" })).toBeVisible();
  options();
  fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
  expect(await screen.findByRole("heading", { name: "2 left today" })).toBeVisible();
});

it("reads as much of History as today needs", async () => {
  history = async ({ cursor }) =>
    cursor ? page([finished("c")]) : page([finished("a"), finished("b")], 3, "more");
  const view = show(todo);
  expect(await screen.findByRole("image", { name: /^3 done, 2 left today$/ })).toBeVisible();
  view.unmount();
  history = async () => page([finished("a"), finished("z", "2026-12-20T08:00:00Z")], 900, "more");
  show(todo);
  expect(await screen.findByRole("image", { name: /^1 done, 2 left today$/ })).toBeVisible();
});

it("says when finished items cannot be counted, without a toast or an invented number", async () => {
  history = async () => {
    throw new Error("offline");
  };
  const view = show(todo);
  expect(await screen.findByText(/What you finished couldn’t be counted/)).toBeVisible();
  expect(screen.queryByText("done")).toBeNull();
  expect(h.error).not.toHaveBeenCalled();
  view.unmount();
  // A History that never reaches yesterday is not counted either.
  history = async () => page([finished("a")], 900, "more");
  show(todo);
  expect(await screen.findByText(/What you finished couldn’t be counted/)).toBeVisible();
});

it("keeps Retry when today cannot be read", async () => {
  h.listTaskWorkspace.mockRejectedValue(new Error("offline"));
  show(todo);
  expect(await screen.findByRole("heading", { name: "Today didn’t load" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Retry loading" })).toBeVisible();
});

const measure = { name: null, unit: "km", baseline: 0, current: 4, target: 10 };
it("puts the first measured goal on the mountain, with what moves it", async () => {
  h.listGoals.mockResolvedValue([
    goal({
      measure,
      progress: 40,
      priority: "high",
      targetDate: "2026-12-30",
      links: [{ kind: "project", targetId: "p", title: "Train", openTasks: 5, completedTasks: 1 }],
    }),
    goal({ id: "friends", title: "See friends more" }),
  ]);
  show(<GoalsScreen />);
  expect(await screen.findByRole("heading", { name: "Run a 10K" })).toBeVisible();
  expect(screen.getByText("40% of the way, with 6 days left until December 30.")).toBeVisible();
  expect(screen.getByRole("image", { name: "At 4 km on the way to 10 km" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "What’s moving it" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Train" })).toHaveTextContent("5 tasks");
  fireEvent.click(screen.getByRole("button", { name: "Open goal" }));
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-goal", params: { id: "goal" } });
  // The other goal has no measure: it asks for one and shows no bar.
  expect(screen.getByRole("heading", { name: "Other goals" })).toBeVisible();
  expect(screen.queryByTestId("goal-progress-friends")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "How will you know?" }));
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-goal", params: { id: "friends" } });
  fireEvent.click(screen.getByRole("button", { name: "Back to Browse" }));
  expect(h.navigate).toHaveBeenCalledWith("/tasks/views");
});

it("names only the top when a goal is there, and leaves out empty sections", async () => {
  h.listGoals.mockResolvedValue([goal({ progress: 100 })]);
  show(<GoalsScreen />);
  expect(await screen.findByRole("image", { name: "At the top, 100%" })).toBeVisible();
  expect(screen.queryByText("What’s moving it")).toBeNull();
  expect(screen.queryByText("Other goals")).toBeNull();
});

it("draws no mountain without a goal to climb", async () => {
  const title = async (goals: Goal[], name: string) => {
    h.listGoals.mockResolvedValue(goals);
    const view = show(<GoalsScreen />);
    expect(await screen.findByRole("heading", { name })).toBeVisible();
    expect(screen.queryByRole("image")).toBeNull();
    view.unmount();
  };
  await title([], "What would you like to change?");
  await title([goal()], "How will you know?");
  await title([goal({ status: "paused", measure, progress: 40 })], "Your goals are paused");
  const over = [goal({ status: "completed" })];
  await title(over, "You finished every goal");
  // An open or unread money goal means not everything is finished.
  h.listFinanceGoals.mockResolvedValue({
    data: [{ id: "m", name: "Rainy day", status: "active" }],
  });
  await title(over, "What would you like to change?");
  h.listFinanceGoals.mockRejectedValue(new Error("offline"));
  await title(over, "What would you like to change?");
  h.listGoals.mockRejectedValue(new Error("offline"));
  show(<GoalsScreen />);
  expect(await screen.findByRole("heading", { name: "Your goals didn’t load" })).toBeVisible();
  h.listGoals.mockResolvedValue([goal({ measure, progress: 40 })]);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
  expect(await screen.findByRole("heading", { name: "Run a 10K" })).toBeVisible();
});

it("gives each planned day of a habit a bead, and still logs today in one tap", async () => {
  h.listHabits.mockResolvedValue({
    habits: [
      habit("walk", 0),
      habit("gym", 2, { cue: "After work" }),
      habit("read", 5),
      habit("rest", 1, { paused: true }),
    ],
    suggestions: [],
  });
  h.checkInHabit.mockResolvedValue(habit("walk", 1));
  show(<HabitsScreen />);
  expect(await screen.findByRole("heading", { name: "Two on track, one to rescue" })).toBeVisible();
  const beads = (id: string) => {
    const row = screen.getByTestId(`habit-progress-${id}`);
    return [
      row.querySelectorAll('[data-testid="bead-filled"]').length,
      row.querySelectorAll('[data-testid="bead-open"]').length,
    ];
  };
  expect([beads("walk"), beads("gym"), beads("read")]).toEqual([
    [0, 3],
    [2, 1],
    [3, 0],
  ]);
  expect(screen.queryByTestId("habit-progress-rest")).toBeNull();
  expect(screen.getByText("After work")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "Log Habit walk today" }));
  await waitFor(() => expect(h.checkInHabit).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "Habit gym" }));
  expect(h.push).toHaveBeenCalledWith({ pathname: "/task-habit", params: { id: "gym" } });
});

const progress = (done: number, total: number) =>
  h.listTaskWorkspace.mockImplementation(async (query) =>
    query.projectId
      ? query.status === "open"
        ? page(done < total ? [task("next", { title: "Book movers" })] : [], total - done)
        : page([], total)
      : page([]),
  );
it("draws a project as a path to its flag, and none before it has a task", async () => {
  h.listTaskProjects.mockResolvedValue({ items: [project()], nextCursor: null });
  progress(6, 14);
  const view = show(<TasksHub mode="projects" />);
  expect(await screen.findByText("6 of 14 done")).toBeVisible();
  expect(screen.getByText("Next: Book movers")).toBeVisible();
  expect(screen.getByTestId("project-progress-move")).toBeInTheDocument();
  view.unmount();
  progress(5, 5);
  const finishedView = show(<TasksHub mode="projects" />);
  expect(await screen.findByText("5 of 5 done")).toBeVisible();
  finishedView.unmount();
  progress(0, 0);
  show(<TasksHub mode="projects" />);
  expect(await screen.findByText("0 items")).toBeVisible();
  expect(screen.queryByTestId("project-progress-move")).toBeNull();
});

it("carries the path into an opened project once it has tasks", async () => {
  h.listTaskProjects.mockResolvedValue({ items: [project()], nextCursor: null });
  progress(6, 14);
  const opened = (
    <TaskListScreen
      title="Move apartments"
      scope={{ view: "all", kind: "task", projectId: "move", listId: "inbox" }}
    />
  );
  const view = show(opened);
  expect(await screen.findByText("6 of 14 done")).toBeVisible();
  view.unmount();
  progress(0, 0);
  show(opened);
  await screen.findByText("Nothing needs you here.");
  expect(screen.queryByText(/of 0 done/)).toBeNull();
});

it("fills Browse with tiles that each say one true thing", async () => {
  h.listHabits.mockResolvedValue({
    habits: [habit("walk", 0), habit("gym", 2)],
    suggestions: [],
  });
  h.listGoals.mockResolvedValue([goal(), goal({ id: "done", status: "completed" })]);
  h.listTaskWorkspace.mockImplementation(async (query) =>
    page([], query.view === "upcoming" ? 9 : 1),
  );
  const view = show(<TasksHub mode="views" />);
  expect(await screen.findByText("1 of 2 on track")).toBeVisible();
  expect(await screen.findByText("1 going")).toBeVisible();
  expect(await screen.findByText("9 items")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Habits" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks/habits");
  fireEvent.click(screen.getByRole("button", { name: "Goals" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks/goals");
  fireEvent.click(screen.getByRole("button", { name: "Upcoming" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-browser",
    params: { title: "Upcoming", view: "upcoming" },
  });
  // Every destination is there once, as a tile or as a row.
  for (const name of ["Scheduled", "Reminders", "History", "Tasks", "Trash", "Archive"])
    expect(screen.getAllByRole("button", { name })).toHaveLength(1);
  view.unmount();
  h.listHabits.mockResolvedValue({ habits: [], suggestions: [] });
  h.listGoals.mockResolvedValue([]);
  const empty = show(<TasksHub mode="views" />);
  await waitFor(() => expect(screen.getAllByText("None yet")).toHaveLength(2));
  empty.unmount();
  const fresh = { createdAt: "2026-12-22T12:00:00Z" };
  h.listHabits.mockResolvedValue({ habits: [habit("walk", 0, fresh)], suggestions: [] });
  const started = show(<TasksHub mode="views" />);
  expect(await screen.findByText("3 left this week")).toBeVisible();
  started.unmount();
  const idle = async (habits: object[], goals: Goal[], status: string) => {
    h.listHabits.mockResolvedValue({ habits, suggestions: [] });
    h.listGoals.mockResolvedValue(goals);
    const view = show(<TasksHub mode="views" />);
    await waitFor(() => expect(screen.getAllByText(status)).toHaveLength(2));
    expect(screen.queryByText("None yet")).toBeNull();
    view.unmount();
  };
  const archived = habit("old", 0, { archived: true });
  const completed = goal({ id: "old", status: "completed" });
  await idle(
    [archived, habit("walk", 0, { paused: true })],
    [completed, goal({ status: "paused" })],
    "All paused",
  );
  await idle([archived], [completed], "None active");
  h.listHabits.mockRejectedValue(new Error("offline"));
  h.listGoals.mockRejectedValue(new Error("offline"));
  show(<TasksHub mode="views" />);
  await screen.findByText("9 items");
  expect(screen.queryByText(/on track|going|None yet/)).toBeNull();
  expect(h.error).not.toHaveBeenCalled();
});
