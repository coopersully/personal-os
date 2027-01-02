// @vitest-environment jsdom

/** The iPhone pages with drawings. The other tests here run as the browser, which has none. */
import type { Goal, TrackedHabit } from "@personal-os/domain";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RowAction } from "../../components/row-action-button";
import { ritualLine, weekEnd } from "./browse-data";
import { MobileDataProvider, TaskSearchProvider } from "./data";
import { BrowsePage, ListsPage, ProjectsPage } from "./directory-pages";
import { GoalsScreen } from "./goals";
import { HabitsScreen } from "./habits";
import { ProjectScreen } from "./project-screen";
import { TodoScreen } from "./todo-screen";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  fontScale: 1,
  deviceZone: null as string | null,
  page: { menu: [] } as {
    menu?: { label: string; onPress: () => void }[];
    detail?: { onBack?: () => void };
  },
  back: vi.fn(),
  listRituals: vi.fn(),
  updateTask: vi.fn(),
  updateWorkspaceSettings: vi.fn(),
  updateReminder: vi.fn(),
  updateHabit: vi.fn(),
  answerHabitSuggestion: vi.fn(),
  undoHabitSuggestion: vi.fn(),
  completeTask: vi.fn(),
  completeReminder: vi.fn(),
  getTask: vi.fn(),
  reopenTask: vi.fn(),
  listTaskWorkspace: vi.fn(),
  listTaskLists: vi.fn(),
  listTaskProjects: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  listHabits: vi.fn(),
  listGoals: vi.fn(),
  listFinanceGoals: vi.fn(),
  listTrackerSessions: vi.fn(),
  listSharedProjects: vi.fn(),
  listProjectInvites: vi.fn(async () => []),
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
    useColorScheme: () => "light",
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: h.fontScale, scale: 3 }),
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
  router: { canGoBack: () => true, back: h.back, push: h.push, navigate: h.navigate },
  useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  Stack: {
    Screen: ({ options }: { options: { headerRight?: () => ReactNode } }) =>
      options.headerRight?.(),
  },
}));
type Detail = { title: string; menu?: RowAction[]; trailing?: unknown; onBack: () => void };
// The page's own header, with its "…" menu laid open.
vi.mock("../../components/workspace-chrome", () => ({
  WorkspaceChrome: ({ detail, children }: { detail: Detail; children: ReactNode }) => (
    <>
      <header>
        {detail.title}
        <button type="button" onClick={detail.onBack}>
          Back
        </button>
        {typeof detail.trailing === "function"
          ? detail.trailing({ ink: "#ffffff", fill: "#ffffff2b" })
          : detail.menu?.map(({ id, label, onPress }) => (
              <button type="button" key={id} onClick={onPress}>
                {label}
              </button>
            ))}
      </header>
      {children}
    </>
  ),
}));
vi.mock("../../components/workspace-bar", () => ({
  MoreCircle: ({ actions }: { actions: RowAction[] }) =>
    actions.map(({ id, label, onPress }) => (
      <button type="button" key={id} onClick={onPress}>
        {label}
      </button>
    )),
}));
vi.mock("../../components/header-page", () => ({
  useWorkspaceHeader: (page: typeof h.page) => {
    h.page = page;
  },
}));
vi.mock("../../components/row-actions", () => ({
  RowActions: ({ actions }: { actions: { label: string; onPress: () => void }[] }) =>
    actions.map(({ label, onPress }) => (
      <button key={label} type="button" onClick={onPress}>
        {label}
      </button>
    )),
}));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("../calendar/away", async (original) => ({
  ...(await original<typeof import("../calendar/away")>()),
  deviceTimeZone: () => h.deviceZone,
}));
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
  h.fontScale = 1;
  h.deviceZone = null;
  vi.useFakeTimers({ toFake: ["Date"], now });
  h.listRituals.mockResolvedValue({ rituals: [] });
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
const show = (node: ReactNode) => render(<MobileDataProvider>{node}</MobileDataProvider>);
const menu = (label: string) =>
  act(() => h.page.menu?.find((row) => row.label === label)?.onPress());

it("opens To-do on an arch of today's items, counted from what was really finished", async () => {
  show(<TodoScreen />);
  expect(await screen.findByRole("heading", { name: "2 left today" })).toBeVisible();
  expect(screen.getByText("Next, Renew passport. About 20 minutes.")).toBeVisible();
  expect(screen.getByRole("image", { name: "2 of 4 done" })).toHaveTextContent("2of 4 done");
  expect(await screen.findAllByText("Inbox")).toHaveLength(2);
  expect(screen.queryByText("From before")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open task: Renew passport" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-editor",
    params: { id: "one", kind: "task", readOnly: "0" },
  });
  menu("Select, sort and filter");
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-browser",
    params: { title: "To-do", view: "today" },
  });
});

it("completes a task or a reminder from its row, each with Undo", async () => {
  const call = {
    ...task("call", { title: "Call home", updatedAt: "v1" }),
    kind: "reminder",
    readOnly: false,
  };
  open = [task("one", { title: "Renew passport", projectId: "theirs" }), call];
  h.listSharedProjects.mockResolvedValue([
    { ...project({ id: "theirs", name: "Garden" }), access: "member", notes: null, members: [] },
  ]);
  h.getTask.mockResolvedValue({ id: "one", revision: 1 });
  h.completeTask.mockResolvedValue({ id: "one", revision: 2 });
  h.completeReminder.mockResolvedValue({ id: "call", updatedAt: "v2" });
  show(<TodoScreen />);
  // The project is someone else's, so its name comes from the shared ones.
  expect(await screen.findByText(/Garden/)).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "Complete Call home" }));
  await waitFor(() => expect(h.completeReminder).toHaveBeenCalledOnce());
  await waitFor(() => expect(h.success.mock.calls.at(-1)?.[0]).toBe("Completed"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Complete Renew passport" }));
  await waitFor(() => expect(h.completeTask).toHaveBeenCalledOnce());
});

it("opens an item that can only be read as read-only", async () => {
  open = [{ ...task("one", { title: "Renew passport" }), readOnly: true }];
  show(<TodoScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Open task: Renew passport" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-editor",
    params: { id: "one", kind: "task", readOnly: "1" },
  });
});

it("says when the summary was read in the phone's time while away", async () => {
  const view = show(<TodoScreen />);
  expect(await screen.findByText("12:00 PM")).toBeVisible();
  view.unmount();
  h.deviceZone = "America/Chicago";
  show(<TodoScreen />);
  expect(await screen.findByText("6:00 AM")).toBeVisible();
});

it("logs a habit from To-do in one tap, and opens one that needs a number", async () => {
  h.listHabits.mockResolvedValue({
    habits: [habit("walk", 1), habit("read", 0, { kind: "count" })],
    suggestions: [],
  });
  h.checkInHabit.mockResolvedValue(habit("walk", 2));
  show(<TodoScreen />);
  expect(await screen.findByText("Habit · 1 of 3 this week")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Log Habit walk today" }));
  await waitFor(() => expect(h.checkInHabit).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "Log Habit read today" }));
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-habit", params: { id: "read" } });
});

it("sorts what was left from before one card at a time, with Undo", async () => {
  open = [
    task("late", { title: "Send the form", dueAt: null, workDay: "2026-12-20" }),
    task("due", { title: "Water plants", dueAt: "2026-12-21T12:00:00Z" }),
  ];
  h.updateTask.mockImplementation(async (id, input) => ({ id, ...input, revision: 2 }));
  show(<TodoScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "2 older plans" }));
  expect(screen.getByRole("heading", { name: "Send the form" })).toBeVisible();
  expect(screen.getByText("You planned it for Sunday, December 20.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Later" }));
  expect(await screen.findByRole("heading", { name: "Water plants" })).toBeVisible();
  expect(h.updateTask).toHaveBeenLastCalledWith("late", {
    workDay: "2026-12-31",
    expectedRevision: 1,
  });
  expect(screen.getByText("It was due Dec 21.")).toBeVisible();
  expect(h.success.mock.calls.at(-1)?.[0]).toBe("Moved to next week");
  await act(async () => h.success.mock.calls.at(-1)?.[1].action.onClick());
  await waitFor(() =>
    expect(h.updateTask).toHaveBeenLastCalledWith("late", {
      workDay: "2026-12-20",
      expectedRevision: 2,
    }),
  );
  expect(await screen.findByRole("heading", { name: "Send the form" })).toBeVisible();
  await waitFor(() => expect(screen.getByRole("button", { name: "Today" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  await waitFor(() =>
    expect(h.updateTask).toHaveBeenLastCalledWith("late", {
      workDay: "2026-12-24",
      expectedRevision: 1,
    }),
  );
});

it("moves an old reminder by its time, and closes after the last card", async () => {
  const old = {
    ...task("call", { title: "Call home", dueAt: "2026-12-21T12:00:00Z", updatedAt: "v1" }),
    kind: "reminder",
  };
  open = [old];
  h.updateReminder.mockResolvedValue({ updatedAt: "v2" });
  show(<TodoScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "1 older plan" }));
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Call home" })).toBeNull());
  expect(h.updateReminder).toHaveBeenCalledWith("call", {
    dueAt: "2026-12-24T13:00:00.000Z",
    expectedUpdatedAt: "v1",
  });
  await act(async () => h.success.mock.calls.at(-1)?.[1].action.onClick());
  expect(h.updateReminder).toHaveBeenLastCalledWith("call", {
    dueAt: "2026-12-21T12:00:00Z",
    expectedUpdatedAt: "v2",
  });
});

it("offers the first habit, and gives back an archived one", async () => {
  h.listHabits.mockResolvedValue({
    habits: [habit("old", 0, { archived: true })],
    suggestions: [],
  });
  h.updateHabit.mockResolvedValue(habit("old", 0));
  show(<HabitsScreen />);
  expect(await screen.findByRole("heading", { name: "Archived" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "New habit" }));
  expect(h.push).toHaveBeenLastCalledWith("/task-habit");
  fireEvent.click(screen.getByRole("button", { name: "Restore Habit old" }));
  await waitFor(() =>
    expect(h.updateHabit).toHaveBeenCalledWith("old", { expectedRevision: 1, archived: false }),
  );
});

it("lists matches instead of the drawing during a search", async () => {
  render(
    <MobileDataProvider>
      <TaskSearchProvider value={{ search: "passport", setSearch: () => {} }}>
        <TodoScreen />
      </TaskSearchProvider>
    </MobileDataProvider>,
  );
  expect(await screen.findByRole("button", { name: "Open task: Renew passport" })).toBeVisible();
  expect(screen.queryByText(/left today/)).toBeNull();
});

it("reads as much of History as today needs", async () => {
  history = async ({ cursor }) =>
    cursor ? page([finished("c")]) : page([finished("a"), finished("b")], 3, "more");
  const view = show(<TodoScreen />);
  expect(await screen.findByRole("image", { name: "3 of 5 done" })).toBeVisible();
  view.unmount();
  history = async () => page([finished("a"), finished("z", "2026-12-20T08:00:00Z")], 900, "more");
  show(<TodoScreen />);
  expect(await screen.findByRole("image", { name: "1 of 3 done" })).toBeVisible();
});

it("says when finished items cannot be counted, without a toast or an invented number", async () => {
  history = async () => {
    throw new Error("offline");
  };
  const view = show(<TodoScreen />);
  expect(await screen.findByText(/What you finished couldn’t be counted/)).toBeVisible();
  expect(screen.queryByText(/done$/)).toBeNull();
  expect(h.error).not.toHaveBeenCalled();
  view.unmount();
  // A History that never reaches yesterday is not counted either.
  history = async () => page([finished("a")], 900, "more");
  show(<TodoScreen />);
  expect(await screen.findByText(/What you finished couldn’t be counted/)).toBeVisible();
});

it("keeps Retry when today cannot be read", async () => {
  h.listTaskWorkspace.mockRejectedValue(new Error("offline"));
  show(<TodoScreen />);
  expect(await screen.findByText(/^Today didn’t load\./)).toBeVisible();
  h.listTaskWorkspace.mockImplementation(async (query) =>
    query.view === "history" ? history(query) : page(open),
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
  expect(await screen.findByText(/^2 left today\./)).toBeVisible();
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
  expect(screen.getByRole("button", { name: "Train" })).toHaveTextContent("1 of 6 done");
  menu("Open goal");
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-goal", params: { id: "goal" } });
  // The other goal has no measure: it asks for one and shows no bar.
  expect(screen.getByRole("heading", { name: "Other goals" })).toBeVisible();
  expect(screen.queryByTestId("goal-progress-friends")).toBeNull();
  expect(screen.getByText("How will you know?")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "See friends more" }));
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-goal", params: { id: "friends" } });
  menu("New goal");
  expect(h.push).toHaveBeenLastCalledWith("/task-goal");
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

it("gives each planned day of a habit a bead, and logs today from the next empty one", async () => {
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
      row.querySelectorAll('[data-testid="bead-open"], button[aria-label^="Log "]').length,
    ];
  };
  expect([beads("walk"), beads("gym"), beads("read")]).toEqual([
    [0, 3],
    [2, 1],
    [3, 0],
  ]);
  expect(screen.queryByTestId("habit-progress-rest")).toBeNull();
  // The round button adds a habit, so the header keeps its usual "…".
  expect(h.page.menu?.map(({ label }) => label)).toEqual(["Progress"]);
  expect(screen.getByText("After work")).toBeVisible();
  // One bead a habit is a button, and none once the week is full.
  expect(screen.getAllByRole("button", { name: /^Log / })).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Log Habit walk today" }));
  await waitFor(() => expect(h.checkInHabit).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByText("Habit gym"));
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
it("puts a habit's count under its name at the largest sizes, so the name keeps whole words", async () => {
  h.listHabits.mockResolvedValue({ habits: [habit("one", 1)], suggestions: [] });
  const under = async () => {
    const name = await screen.findByText("Habit one");
    return /1/.test(name.parentElement?.textContent ?? "");
  };
  const view = show(<HabitsScreen />);
  expect(await under()).toBe(false);
  view.unmount();
  h.fontScale = 3.1;
  show(<HabitsScreen />);
  expect(await under()).toBe(true);
});

it("draws a project as a path to its flag, and none before it has a task", async () => {
  h.listTaskProjects.mockResolvedValue({ items: [project()], nextCursor: null });
  progress(6, 14);
  const view = show(<ProjectsPage />);
  expect(await screen.findByText("6 of 14")).toBeVisible();
  expect(screen.getByText("Next: Book movers")).toBeVisible();
  expect(screen.getByTestId("project-progress-move")).toBeInTheDocument();
  view.unmount();
  progress(5, 5);
  const finishedView = show(<ProjectsPage />);
  expect(await screen.findByText("5 of 5")).toBeVisible();
  finishedView.unmount();
  progress(0, 0);
  show(<ProjectsPage />);
  expect(await screen.findByText("No tasks yet")).toBeVisible();
  expect(screen.queryByTestId("project-progress-move")).toBeNull();
});

it("says who a project is with or what it moves, and its date", async () => {
  h.listTaskProjects.mockResolvedValue({
    items: [project({ targetDate: "2027-01-30", why: "More light" })],
    nextCursor: null,
  });
  progress(6, 14);
  const view = show(<ProjectsPage />);
  expect(await screen.findByText("More light")).toBeVisible();
  expect(await screen.findByText("6 of 14 · Jan 30")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Open Move apartments" }));
  expect(h.push.mock.calls.at(-1)?.[0]).toMatchObject({
    pathname: "/tasks/project",
    params: { title: "Move apartments", projectId: "move" },
  });
  view.unmount();
  h.listGoals.mockResolvedValue([
    goal({
      measure,
      links: [
        { kind: "project", targetId: "move", title: "Move", openTasks: 1, completedTasks: 0 },
      ],
    }),
  ]);
  const moving = show(<ProjectsPage />);
  expect(await screen.findByText("Goal: 10 km")).toBeVisible();
  moving.unmount();
  h.listSharedProjects.mockResolvedValue([
    {
      ...project(),
      access: "owner",
      notes: null,
      members: [
        { userId: "fixture", displayName: "Me" },
        { userId: "sam", displayName: "Sam Lee" },
      ],
    },
    { ...project({ id: "theirs", name: "Garden" }), access: "member", notes: null, members: [] },
  ]);
  show(<ProjectsPage />);
  expect(await screen.findByText("With Sam")).toBeVisible();
  expect(screen.getByRole("button", { name: "Open Garden" })).toBeVisible();
  menu("Completed projects");
  expect(await screen.findByRole("heading", { name: "Completed projects" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Open Garden" })).toBeNull();
  menu("Templates");
  expect(h.push).toHaveBeenLastCalledWith("/task-templates");
});

it("opens a project on its own road, with finished tasks struck through below", async () => {
  h.listTaskProjects.mockResolvedValue({
    items: [project({ why: "More light", targetDate: "2027-01-30" })],
    nextCursor: null,
  });
  const sam = { userId: "sam", displayName: "Sam Lee" };
  h.listSharedProjects.mockResolvedValue([
    { ...project(), access: "owner", notes: null, members: [sam] },
  ]);
  h.listTaskWorkspace.mockResolvedValue(
    page([
      task("book", { title: "Book movers", assigneeUserId: "sam", dueAt: "2027-01-09T12:00:00Z" }),
      task("mine", { title: "Pack", assigneeUserId: "fixture", dueAt: null }),
      {
        ...finished("keys", "2026-12-22T12:00:00Z"),
        record: { ...finished("keys", "2026-12-22T12:00:00Z").record, title: "Get keys" },
      },
      finished("older", "2026-12-01T12:00:00Z"),
    ]),
  );
  h.getTask.mockResolvedValue({ id: "keys", revision: 1 });
  h.reopenTask.mockResolvedValue({ id: "keys", revision: 2 });
  const arrange = vi.fn();
  const view = show(
    <ProjectScreen projectId="move" title="Move apartments" listId="inbox" onArrange={arrange} />,
  );
  expect(await screen.findByText("2 of 4 done. Finish by January 30, 2027.")).toBeVisible();
  expect(screen.getByText("More light")).toBeVisible();
  expect(await screen.findByText("Sam · due Jan 9")).toBeVisible();
  // Room for the round button after the last task.
  expect(await screen.findByTestId("add-space")).toBeInTheDocument();
  expect(screen.getByText("You")).toBeVisible();
  expect(screen.getByText("Tuesday")).toBeVisible();
  expect(screen.getByText("Dec 1")).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "Reopen Get keys" })).toBeChecked();
  fireEvent.click(screen.getByRole("checkbox", { name: "Reopen Get keys" }));
  await waitFor(() => expect(h.reopenTask).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "Search, select and sort" }));
  expect(arrange).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "People in this project" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(h.back).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-new",
    params: { projectId: "move", listId: "inbox" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Share" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/project-share",
    params: { id: "move" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Edit project" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-container",
    params: { kind: "project", id: "move" },
  });
  h.updateWorkspaceSettings.mockResolvedValue({ revision: 2, preferences: {} });
  fireEvent.click(screen.getByRole("button", { name: "Keep at the top" }));
  await waitFor(() =>
    expect(h.updateWorkspaceSettings).toHaveBeenCalledWith("tasks", {
      expectedRevision: 1,
      preferences: { pinnedProjectIds: ["move"] },
    }),
  );
  view.unmount();
  h.listTaskWorkspace.mockResolvedValue(page([]));
  // Inside Tasks the workspace's header has the same actions, and Back returns to Projects.
  const inside = show(
    <ProjectScreen docked projectId="move" title="Move apartments" onArrange={arrange} />,
  );
  await waitFor(() => expect(h.page.menu?.map(({ label }) => label)).toContain("Edit project"));
  expect(screen.queryByTestId("add-space")).toBeNull();
  h.page.detail?.onBack?.();
  expect(h.back).toHaveBeenCalledTimes(2);
  inside.unmount();
  show(<ProjectScreen projectId="move" title="Move apartments" onArrange={arrange} />);
  expect(await screen.findByText(/^No tasks yet\./)).toBeVisible();
  expect(screen.getByText("Add the first step, and the road starts here.")).toBeVisible();
});

it("leads Lists with Inbox and ends with what has no date", async () => {
  h.listTaskLists.mockResolvedValue({
    items: [
      { id: "inbox", name: "Inbox", kind: "inbox", availability: "active", deletedAt: null },
      { id: "home", name: "Home", kind: "custom", availability: "active", deletedAt: null },
    ],
    nextCursor: null,
  });
  h.listTaskWorkspace.mockImplementation(async (query) =>
    page([], query.workDay === "none" ? 11 : query.listId === "home" ? 9 : 2),
  );
  show(<ListsPage />);
  expect(await screen.findByRole("button", { name: "Open Inbox" })).toBeVisible();
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Open Home" })).toHaveTextContent("Home9");
    expect(screen.getByRole("button", { name: "Open Someday" })).toHaveTextContent("11");
  });
  expect(screen.getByRole("button", { name: "Open Inbox" })).toHaveTextContent("2");
  fireEvent.click(screen.getByRole("button", { name: "Open Someday" }));
  expect(h.push.mock.calls.at(-1)?.[0].params).toMatchObject({ title: "Someday", workDay: "none" });
  menu("Archive");
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-containers",
    params: { mode: "archive" },
  });
});

it("fills Browse with tiles that each say one true thing", async () => {
  h.listHabits.mockResolvedValue({
    habits: [habit("walk", 0), habit("gym", 2)],
    suggestions: [],
  });
  h.listGoals.mockResolvedValue([goal(), goal({ id: "done", status: "completed" })]);
  const soon = (id: string, relevantAt: string) => ({ ...task(id), relevantAt });
  h.listTaskWorkspace.mockImplementation(async (query) =>
    query.view === "upcoming"
      ? page([soon("a", "2026-12-26T12:00:00Z"), soon("b", "2026-12-29T12:00:00Z")])
      : query.view === "history"
        ? page([finished("a"), finished("b", "2026-11-30T12:00:00Z")])
        : query.workDay === "none"
          ? page([], 11)
          : page([task("t", { tags: ["home", "errand"] }), task("u", { tags: ["errand"] })]),
  );
  h.listRituals.mockResolvedValue({
    rituals: [
      { title: "Morning ritual", enabled: true },
      { title: "Evening", enabled: true },
      { title: "Weekly", enabled: false },
    ],
  });
  let client: QueryClient | undefined;
  const Client = () => {
    client = useQueryClient();
    return null;
  };
  const view = show(
    <>
      <Client />
      <BrowsePage />
    </>,
  );
  for (const fact of [
    "1 of 2 on track",
    "1 going",
    "1 this week",
    "1 this month",
    "11 to sort",
    "Morning, Evening",
  ])
    expect(await screen.findByText(fact)).toBeVisible();
  // The Rituals page rereads this key after a save, so a ritual turned off there is off here.
  h.listRituals.mockResolvedValue({ rituals: [{ title: "Evening", enabled: true }] });
  await act(() => client?.invalidateQueries({ queryKey: ["personal-rituals", "fixture"] }));
  expect(await screen.findByText("Evening")).toBeVisible();
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  press("Habits");
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks/habits");
  press("Goals");
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks/goals");
  press("Rituals");
  expect(h.push).toHaveBeenLastCalledWith("/settings/rituals");
  press("Upcoming");
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-browser",
    params: { title: "Upcoming", view: "upcoming" },
  });
  press("No date");
  press("Done");
  expect(h.push.mock.calls.at(-1)?.[0].params).toMatchObject({ view: "history" });
  // The tag in use most comes first.
  expect(screen.getAllByRole("button", { name: /^Tasks tagged/ })[0]).toHaveTextContent("errand");
  press("Tasks tagged errand");
  expect(h.push.mock.calls.at(-1)?.[0].params).toMatchObject({ tag: "errand" });
  // Everything that lost its row is still one tap away in the menu.
  for (const label of [
    "Plan your week",
    "All tasks and reminders",
    "Scheduled",
    "Reminders",
    "Archive",
    "Trash",
  ]) {
    const before = h.push.mock.calls.length;
    menu(label);
    expect(h.push.mock.calls).toHaveLength(before + 1);
  }
  view.unmount();
  h.listHabits.mockResolvedValue({ habits: [], suggestions: [] });
  h.listGoals.mockResolvedValue([]);
  const empty = show(<BrowsePage />);
  await waitFor(() => expect(screen.getAllByText("None yet")).toHaveLength(2));
  empty.unmount();
  const fresh = { createdAt: "2026-12-22T12:00:00Z" };
  h.listHabits.mockResolvedValue({ habits: [habit("walk", 0, fresh)], suggestions: [] });
  const started = show(<BrowsePage />);
  expect(await screen.findByText("3 left this week")).toBeVisible();
  started.unmount();
  const idle = async (habits: object[], goals: Goal[], status: string) => {
    h.listHabits.mockResolvedValue({ habits, suggestions: [] });
    h.listGoals.mockResolvedValue(goals);
    const view = show(<BrowsePage />);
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
  show(<BrowsePage />);
  await screen.findByText("11 to sort");
  expect(screen.queryByText(/on track|going|None yet/)).toBeNull();
  expect(h.error).not.toHaveBeenCalled();
});

it("ends a week on Sunday and names the rituals that are on", () => {
  expect(weekEnd("2026-12-24")).toBe("2026-12-27");
  expect(weekEnd("2026-12-27")).toBe("2026-12-27");
  expect(ritualLine([{ title: "Morning ritual", enabled: false }])).toBe("None on");
});

const searching = (search: string, node: ReactNode) =>
  render(
    <MobileDataProvider>
      <TaskSearchProvider value={{ search, setSearch: () => {} }}>{node}</TaskSearchProvider>
    </MobileDataProvider>,
  );
it("finds a habit by name or time of day, and says when none matches", async () => {
  h.listHabits.mockResolvedValue({
    habits: [habit("walk", 0, { cue: "Evenings" }), habit("read", 1)],
    suggestions: [],
  });
  const found = searching("evening", <HabitsScreen />);
  expect(await screen.findByText("Habit walk")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Habits" })).toBeVisible();
  expect(screen.queryByText("Habit read")).toBeNull();
  found.unmount();
  searching("swim", <HabitsScreen />);
  expect(await screen.findByText("No matching habits.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "New habit" })).toBeNull();
});

it("reads habits again after they didn't load", async () => {
  h.listHabits.mockRejectedValueOnce(new Error("offline"));
  show(<HabitsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
  h.listHabits.mockResolvedValue({ habits: [habit("walk", 0)], suggestions: [] });
  expect(await screen.findByRole("button", { name: "New habit" })).toBeVisible();
});

it("answers a habit's suggested time, and keeps the question when the answer isn't saved", async () => {
  h.listHabits.mockResolvedValue({
    habits: [habit("walk", 1)],
    suggestions: [
      {
        habitId: "walk",
        name: "Walk",
        completed: 1,
        weekStart: "2026-12-21",
        evidence: "e",
        startsAt: "2026-12-24T18:00:00Z",
        timeZone: "UTC",
      },
    ],
  });
  h.answerHabitSuggestion.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({});
  show(<HabitsScreen />);
  expect(await screen.findByText("Walk Thursday at 6 PM?")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /^Skip this week/ }));
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
  expect(await screen.findByText("Walk Thursday at 6 PM?")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /^Skip this week/ }));
  await waitFor(() => expect(h.success.mock.calls.at(-1)?.[0]).toBe("Skipped for this week"));
  expect(h.answerHabitSuggestion).toHaveBeenLastCalledWith(
    "walk",
    expect.objectContaining({ answer: "dismissed", weekStart: "2026-12-21" }),
  );
});

it("shows finished and cancelled projects apart, without a next step", async () => {
  h.listTaskProjects.mockResolvedValue({
    items: [
      project({ id: "done", name: "Paint", lifecycle: "completed", notes: "Two coats" }),
      project({ id: "off", name: "Shed", lifecycle: "cancelled" }),
    ],
    nextCursor: null,
  });
  progress(1, 2);
  show(<ProjectsPage />);
  await waitFor(() => expect(h.listTaskProjects).toHaveBeenCalled());
  menu("Completed projects");
  expect(await screen.findByRole("button", { name: "Open Paint" })).toHaveTextContent("Completed");
  expect(screen.getByText("Two coats")).toBeVisible();
  expect(screen.queryByText(/^Next:/)).toBeNull();
  menu("Cancelled projects");
  expect(await screen.findByRole("button", { name: "Open Shed" })).toHaveTextContent("Cancelled");
  expect(screen.queryByRole("button", { name: "Open Paint" })).toBeNull();
});

it("names the goal a project moves when the goal has no measure, on two lines at large sizes", async () => {
  h.fontScale = 2;
  h.listTaskProjects.mockResolvedValue({ items: [project()], nextCursor: null });
  h.listGoals.mockResolvedValue([
    goal({
      title: "Live closer",
      links: [
        { kind: "project", targetId: "move", title: "Move", openTasks: 1, completedTasks: 0 },
      ],
    }),
  ]);
  progress(0, 1);
  show(<ProjectsPage />);
  expect(await screen.findByText("Goal: Live closer")).toBeVisible();
  expect(await screen.findByText("0 of 1")).toBeVisible();
});

it("reads projects and lists again after they didn't load", async () => {
  h.listTaskProjects.mockRejectedValueOnce(new Error("offline"));
  const projects = show(<ProjectsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
  await waitFor(() => expect(h.listTaskProjects).toHaveBeenCalledTimes(2));
  projects.unmount();
  h.listTaskLists.mockRejectedValueOnce(new Error("offline"));
  show(<ListsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
  expect(await screen.findByRole("button", { name: "Open Inbox" })).toBeVisible();
});

it("leaves Someday out of a list search", async () => {
  searching("inb", <ListsPage />);
  expect(await screen.findByRole("button", { name: "Open Inbox" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Open Someday" })).toBeNull();
});

it("opens a project someone shared, with its own notes, date and people", async () => {
  h.listSharedProjects.mockResolvedValue([
    {
      ...project({ id: "theirs", name: "Garden", listId: "beds", targetDate: "2027-03-01" }),
      access: "member",
      notes: "Raised beds first",
      members: [{ userId: "sam", displayName: "Sam Lee" }],
    },
  ]);
  const closed = finished("closed");
  h.listTaskWorkspace.mockResolvedValue(
    page([
      task("gone", { title: "Dig", assigneeUserId: "someone-who-left", dueAt: null }),
      task("free", { title: "Buy soil", assigneeUserId: null }),
      { ...closed, record: { ...closed.record, title: "Plan", completedAt: null, dueAt: null } },
      finished("sketch"),
    ]),
  );
  show(<ProjectScreen projectId="theirs" title="Shared project" onArrange={() => {}} />);
  expect(await screen.findByRole("heading", { name: "Garden" })).toBeVisible();
  expect(await screen.findByText("Raised beds first")).toBeVisible();
  expect(await screen.findByText(/Finish by March 1/)).toBeVisible();
  // Nobody's name is made up for a person who left, and an unassigned task says only its date.
  expect(screen.getByRole("button", { name: "Open task: Dig" })).toHaveTextContent(/^Dig$/);
  expect(screen.getByText("Due today")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-new",
    params: { projectId: "theirs", listId: "beds" },
  });
});

it("keeps the name a project was opened with while its tasks can't be read", async () => {
  h.listTaskWorkspace.mockRejectedValueOnce(new Error("offline"));
  show(<ProjectScreen projectId="move" title="Move apartments" onArrange={() => {}} />);
  expect(await screen.findByRole("heading", { name: "Move apartments" })).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
  expect(await screen.findByRole("button", { name: "Open task: Renew passport" })).toBeVisible();
  // Nothing says the person may add to a project they don't have.
  expect(screen.queryByRole("button", { name: "Add task" })).toBeNull();
});

it("searches everything from Browse", async () => {
  searching("passport", <BrowsePage />);
  expect(await screen.findByRole("button", { name: "Open task: Renew passport" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Habits" })).toBeNull();
});

it("counts Browse across pages, and stops at a round number", async () => {
  h.fontScale = 2;
  const soon = (id: string, relevantAt: string | null) => ({ ...task(id), relevantAt });
  h.listTaskWorkspace.mockImplementation(async (query) => {
    if (query.workDay === "none") return page([], 0);
    if (query.view === "upcoming")
      return query.cursor
        ? page([soon("b", "2026-12-26T12:00:00Z"), soon("c", null)])
        : page([soon("a", "2026-12-25T12:00:00Z")], 3, "more");
    // This month never ends here, so the count stops and says there is more.
    if (query.view === "history") return page([finished("a")], 900, "more");
    return query.cursor
      ? page([task("u", { tags: ["home"] }), { ...task("r"), kind: "reminder" }])
      : page([task("t", { tags: ["errand"] })], 3, "more");
  });
  show(<BrowsePage />);
  expect(await screen.findByText("2 this week")).toBeVisible();
  expect(await screen.findByText("5+ this month")).toBeVisible();
  expect(await screen.findByText("All sorted")).toBeVisible();
  // Tags in equal use are in alphabetical order.
  const tags = await screen.findAllByRole("button", { name: /^Tasks tagged/ });
  expect(tags.map((tag) => tag.textContent)).toEqual(["errand", "home"]);
});
