// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { FinanceGoal, Goal } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { Keyboard, type KeyboardEvent } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MobileDataProvider } from "./data";
import { GoalEditorScreen } from "./goal-editor";
import { TaskGoalLine } from "./goal-line";
import {
  draftMeasure,
  goalDetail,
  goalDraft,
  goalEdits,
  goalForTask,
  newGoal,
  orderGoals,
  parseMeasure,
  timeLeft,
} from "./goal-logic";
import { GoalsScreen } from "./goals";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));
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
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({ useDirtyDismiss: () => () => {} }));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
type Choice = { label: string; options: { value: string; label: string }[] };
vi.mock("./searchable-choice", () => ({
  SearchableChoice: ({
    label,
    options,
    onChange,
  }: Choice & { onChange: (value: string) => void }) => (
    <div>
      {options.map((option) => (
        <button key={option.value} type="button" onClick={() => onChange(option.value)}>
          {`${label}: ${option.label}`}
        </button>
      ))}
    </div>
  ),
}));
const h = vi.hoisted(() => ({
  params: {} as { id?: string },
  goals: [] as Goal[],
  listGoals: vi.fn(),
  createGoal: vi.fn(),
  updateGoal: vi.fn(),
  deleteGoal: vi.fn(),
  linkGoal: vi.fn(),
  unlinkGoal: vi.fn(),
  listHabits: vi.fn(),
  listMotives: vi.fn(),
  listTasks: vi.fn(),
  listFinanceGoals: vi.fn(),
  listTaskLists: vi.fn(),
  listTaskProjects: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  push: vi.fn(),
  back: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(() => "toast"),
  dismiss: vi.fn(),
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "fixture", planningTimezone: "UTC" } },
    session: { api: () => h, epoch: () => 1 },
  }),
}));
type Header = { headerRight?: () => ReactNode };
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: () => {} }));
vi.mock("expo-router", () => ({
  router: { push: h.push, back: h.back },
  useLocalSearchParams: () => h.params,
  Stack: { Screen: ({ options }: { options: Header }) => <div>{options.headerRight?.()}</div> },
}));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));

const id = "11111111-1111-4111-8111-111111111111";
const project = "22222222-2222-4222-8222-222222222222";
const habit = "33333333-3333-4333-8333-333333333333";
const today = "2026-12-22";
const measure = { name: "Longest run", unit: "km", baseline: 2, current: 6, target: 10 };
function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id,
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
  };
}
const linked = () =>
  goal({
    measure,
    progress: 50,
    links: [
      { kind: "project", targetId: project, title: "Train", openTasks: 5, completedTasks: 1 },
      { kind: "habit", targetId: habit, title: "Run" },
    ],
  });
const fund = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "Race trip",
  currentAmount: 0,
  targetAmount: 900,
  deadline: null,
  priority: "medium",
  status: "active",
  version: 1,
  planningEvidence: null,
  createdAt: "2026-12-01T12:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
} as FinanceGoal;
const show = (node: ReactNode) => render(<MobileDataProvider>{node}</MobileDataProvider>);
const undo = () => {
  const [, options] = h.success.mock.calls.at(-1) as [string, { action: { onClick: () => void } }];
  options.action.onClick();
};
beforeEach(() => {
  vi.clearAllMocks();
  h.params = {};
  h.goals = [goal()];
  h.listGoals.mockImplementation(async () => h.goals);
  h.listHabits.mockResolvedValue({
    habits: [
      {
        id: habit,
        name: "Run",
        archived: false,
        paused: false,
        daysPerWeek: 3,
        week: { completed: 2 },
      },
    ],
    suggestions: [],
  });
  h.listMotives.mockResolvedValue([]);
  h.listTasks.mockResolvedValue({ items: [], nextCursor: null });
  h.listFinanceGoals.mockResolvedValue({ data: [] });
  h.listTaskLists.mockResolvedValue({ items: [], nextCursor: null });
  h.listTaskProjects.mockResolvedValue({
    items: [
      { id: project, name: "Train", lifecycle: "open", availability: "active", deletedAt: null },
    ],
    nextCursor: null,
  });
  h.getWorkspaceSettings.mockResolvedValue({ preferences: {}, revision: 1 });
});
afterEach(cleanup);

it("shows each goal with what moves it, and opens those records", async () => {
  h.goals = [linked()];
  show(<GoalsScreen />);
  expect(await screen.findByText("6 of 10 km")).toBeVisible();
  expect(screen.getByTestId(`goal-progress-${id}`)).toBeInTheDocument();
  expect(screen.getByText("5 tasks")).toBeVisible();
  expect(await screen.findByText("2 of 3")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Train" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-browser",
    params: { title: "Train", view: "all", kind: "task", projectId: project },
  });
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-habit", params: { id: habit } });
  fireEvent.click(screen.getByRole("button", { name: "Run a 10K" }));
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-goal", params: { id } });
});

it("shows no bar for a direction without a measure", async () => {
  show(<GoalsScreen />);
  expect(await screen.findByText("Run a 10K")).toBeVisible();
  expect(screen.queryByTestId(`goal-progress-${id}`)).toBeNull();
});

it("lists a money goal once, and never an unconfirmed amount", async () => {
  h.listFinanceGoals.mockResolvedValue({ data: [fund] });
  const view = show(<GoalsScreen />);
  expect(await screen.findByText("Also in Finances")).toBeVisible();
  expect(screen.getByText("Target $900.00 · progress not confirmed")).toBeVisible();
  view.unmount();
  h.goals = [goal({ links: [{ kind: "finance_goal", targetId: fund.id, title: fund.name }] })];
  show(<GoalsScreen />);
  expect(await screen.findByRole("button", { name: "Race trip" })).toBeVisible();
  expect(screen.queryByText("Also in Finances")).toBeNull();
  expect(screen.getAllByText("Race trip")).toHaveLength(1);
});

it("hides money quietly when Finances cannot be read", async () => {
  h.listFinanceGoals.mockRejectedValue(new Error("forbidden"));
  show(<GoalsScreen />);
  expect(await screen.findByText("Run a 10K")).toBeVisible();
  expect(screen.queryByText("Also in Finances")).toBeNull();
  expect(h.error).not.toHaveBeenCalled();
});

it("says plainly where each connected record stands", async () => {
  const link = (kind: string, targetId: string, title: string, extra = {}) =>
    ({ kind, targetId, title, ...extra }) as Goal["links"][number];
  h.listHabits.mockResolvedValue({
    habits: [
      { id: habit, name: "Run", archived: false, paused: true, daysPerWeek: 3, week: {} },
      { id: "old", name: "Swim", archived: true, paused: false, daysPerWeek: 3, week: {} },
    ],
    suggestions: [],
  });
  h.goals = [
    goal({
      links: [
        link("project", "one", "Plan the route", { openTasks: 1, completedTasks: 0 }),
        link("project", "done", "Buy shoes", { openTasks: 0, completedTasks: 2 }),
        link("project", "empty", "Find a race", { openTasks: 0, completedTasks: 0 }),
        link("task", "open", "Book a hotel", { completed: false }),
        link("task", "finished", "Sign up", { completed: true }),
        link("habit", habit, "Run"),
        link("habit", "old", "Swim"),
        link("habit", "gone", "Row"),
        link("motive", "why", "Stay healthy"),
        link("finance_goal", "missing", "Trip fund"),
      ],
    }),
  ];
  show(<GoalsScreen />);
  expect(await screen.findByText("1 task")).toBeVisible();
  await waitFor(() => expect(screen.getAllByText("Paused")).toHaveLength(2));
  expect(screen.getAllByText("Done")).toHaveLength(2);
  const text = (name: string) => screen.getByRole("button", { name }).textContent;
  expect(text("Find a race")).toBe("Find a race");
  expect(text("Book a hotel")).toBe("Book a hotel");
  expect(text("Row")).toBe("Row");
  // Money without a readable record, and a motive, add no row of their own.
  expect(screen.queryByText("Trip fund")).toBeNull();
  expect(screen.queryByText("Stay healthy")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/task-editor",
    params: { id: "finished", kind: "task" },
  });
});

it("keeps completed goals reachable and offers a retry when goals cannot be read", async () => {
  h.goals = [goal({ status: "completed" })];
  const view = show(<GoalsScreen />);
  expect(await screen.findByText("Completed")).toBeVisible();
  expect(screen.queryByText(/What would you like to change/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Run a 10K" }));
  expect(h.push).toHaveBeenLastCalledWith({ pathname: "/task-goal", params: { id } });
  view.unmount();
  h.goals = [];
  const empty = show(<GoalsScreen />);
  expect(await screen.findByText(/What would you like to change/)).toBeVisible();
  empty.unmount();
  h.listGoals.mockRejectedValueOnce(new Error("offline"));
  h.goals = [goal()];
  show(<GoalsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
  expect(await screen.findByText("Run a 10K")).toBeVisible();
});

it("completes a goal with Undo, and deletes one only after asking", async () => {
  h.params = { id };
  h.updateGoal.mockResolvedValue(goal({ status: "completed" }));
  h.deleteGoal.mockResolvedValue(undefined);
  const view = show(<GoalEditorScreen />);
  const menu = () => fireEvent.click(screen.getByRole("button", { name: "Goal actions" }));
  await screen.findByLabelText("Goal");
  menu();
  fireEvent.click(await screen.findByText("Mark complete"));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Goal completed", expect.anything()));
  expect(h.updateGoal).toHaveBeenLastCalledWith(id, {
    expectedUpdatedAt: goal().updatedAt,
    status: "completed",
  });
  undo();
  await waitFor(() =>
    expect(h.updateGoal).toHaveBeenLastCalledWith(id, {
      expectedUpdatedAt: goal().updatedAt,
      status: "active",
    }),
  );
  view.unmount();
  const ask = vi.spyOn(globalThis, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  h.goals = [goal({ status: "paused" })];
  show(<GoalEditorScreen />);
  await screen.findByLabelText("Goal");
  menu();
  expect(await screen.findByText("Make active")).toBeVisible();
  fireEvent.click(screen.getByText("Delete goal"));
  await waitFor(() => expect(ask).toHaveBeenCalledOnce());
  expect(h.deleteGoal).not.toHaveBeenCalled();
  menu();
  fireEvent.click(await screen.findByText("Delete goal"));
  await waitFor(() => expect(h.deleteGoal).toHaveBeenCalledExactlyOnceWith(id, goal().updatedAt));
  ask.mockRestore();
});

it("sends only the edited fields, and says when a goal is unavailable", async () => {
  h.params = { id };
  h.goals = [goal({ measure, progress: 50 })];
  h.updateGoal.mockResolvedValue(goal());
  const view = show(<GoalEditorScreen />);
  fireEvent.change(await screen.findByLabelText("Now"), { target: { value: "8" } });
  fireEvent.click(screen.getByRole("button", { name: /save/i }));
  await waitFor(() =>
    expect(h.updateGoal).toHaveBeenCalledWith(id, {
      expectedUpdatedAt: goal().updatedAt,
      measure: { ...measure, current: 8 },
    }),
  );
  view.unmount();
  h.goals = [];
  show(<GoalEditorScreen />);
  expect(await screen.findByText("This goal is unavailable.")).toBeVisible();
});

it("saves a direction without a target, and reports it only in a toast", async () => {
  h.createGoal.mockResolvedValue(goal());
  show(<GoalEditorScreen />);
  expect(screen.getByText("What do you want?")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Goal"), { target: { value: "Be more present" } });
  fireEvent.click(screen.getByRole("button", { name: "Add goal" }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Goal saved", expect.objectContaining({ id: "toast" })),
  );
  expect(h.createGoal).toHaveBeenCalledWith(
    expect.objectContaining({ id: expect.any(String), title: "Be more present", measure: null }),
  );
  expect(screen.queryByText("Goal saved")).toBeNull();
  expect(h.back).toHaveBeenCalled();
});

it("recovers a changed create after a lost response without replacing later edits", async () => {
  h.goals = [];
  h.createGoal.mockRejectedValueOnce(new Error("Offline"));
  show(<GoalEditorScreen />);
  const title = screen.getByLabelText("Goal");
  fireEvent.change(title, { target: { value: "Run" } });
  fireEvent.click(screen.getByRole("button", { name: "Add goal" }));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  const created = goal({
    id: h.createGoal.mock.calls[0]?.[0].id,
    title: "Run",
    description: "Saturday",
  });
  h.goals = [created];
  fireEvent.change(title, { target: { value: "Run outside" } });
  fireEvent.click(screen.getByRole("button", { name: "Add goal" }));
  fireEvent.click(await screen.findByText("Review my edits"));
  expect(title).toHaveValue("Run outside");
  expect(screen.getByLabelText("Why it matters, Saturday")).toBeVisible();
  h.updateGoal.mockResolvedValue(created);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(h.updateGoal).toHaveBeenCalledWith(created.id, {
      title: "Run outside",
      expectedUpdatedAt: created.updatedAt,
    }),
  );
  expect(h.createGoal).toHaveBeenCalledOnce();
});

const previousParent = { kind: "parent" as const, targetId: "old", title: "Stay active" };

it("shows the replacement parent without offering Undo that would leave no parent", async () => {
  h.params = { id };
  const next = goal({ id: "new", title: "Build endurance" });
  const target = { kind: "parent" as const, targetId: next.id };
  h.goals = [goal({ links: [previousParent] }), next];
  h.linkGoal.mockImplementationOnce(async () => {
    const saved = goal({ links: [{ ...target, title: next.title }] });
    h.goals = [saved, next];
    return saved;
  });
  show(<GoalEditorScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Part of: Build endurance" }));
  expect(await screen.findByRole("button", { name: "Disconnect Build endurance" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Disconnect Stay active" })).toBeNull();
  expect(h.linkGoal).toHaveBeenCalledWith(id, target);
  expect(h.success).toHaveBeenCalledExactlyOnceWith("Build endurance connected", {
    id: "toast",
    action: undefined,
  });
  expect(screen.queryByText("Build endurance connected")).toBeNull();
  expect(h.error).not.toHaveBeenCalled();
});

it("disconnects a parent without offering Undo that could overwrite a newer parent", async () => {
  h.params = { id };
  h.goals = [goal({ links: [previousParent] })];
  h.unlinkGoal.mockImplementationOnce(async () => {
    h.goals = [goal()];
    return goal();
  });
  show(<GoalEditorScreen />);
  const disconnect = await screen.findByRole("button", { name: "Disconnect Stay active" });
  fireEvent.click(disconnect);
  await waitFor(() => expect(disconnect).not.toBeInTheDocument());
  expect(h.unlinkGoal).toHaveBeenCalledWith(id, {
    kind: "parent",
    targetId: previousParent.targetId,
  });
  expect(h.success).toHaveBeenCalledExactlyOnceWith("Stay active disconnected", {
    id: "toast",
    action: undefined,
  });
  expect(screen.queryByText("Stay active disconnected")).toBeNull();
  expect(h.error).not.toHaveBeenCalled();
});

it("connects and disconnects a project, each with Undo", async () => {
  h.params = { id };
  h.linkGoal.mockResolvedValue(linked());
  h.unlinkGoal.mockResolvedValue(goal());
  show(<GoalEditorScreen />);
  const target = { kind: "project", targetId: project };
  fireEvent.click(await screen.findByRole("button", { name: "Project: Train" }));
  await waitFor(() => expect(h.linkGoal).toHaveBeenCalledWith(id, target));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Train connected", expect.anything()));
  undo();
  await waitFor(() => expect(h.unlinkGoal).toHaveBeenCalledWith(id, target));
  cleanup();
  h.goals = [linked()];
  show(<GoalEditorScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect Train" }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Train disconnected", expect.anything()),
  );
  // A connected record is not offered again.
  expect(screen.queryByRole("button", { name: "Project: Train" })).toBeNull();
  h.linkGoal.mockClear();
  undo();
  await waitFor(() => expect(h.linkGoal).toHaveBeenCalledWith(id, target));
});

it("names one goal under a task, directly or through its project", async () => {
  h.goals = [linked()];
  const task = { id: "task", projectId: project } as Parameters<typeof TaskGoalLine>[0]["task"];
  show(<TaskGoalLine task={task} disabled={false} />);
  fireEvent.click(await screen.findByRole("button", { name: "Goal, Run a 10K" }));
  expect(h.push).toHaveBeenCalledWith({ pathname: "/task-goal", params: { id } });
  const direct = goal({
    id: "direct",
    links: [{ kind: "task", targetId: "task", title: "Task", completed: false }],
  });
  expect(goalForTask([linked(), direct], task)?.id).toBe("direct");
  expect(goalForTask([{ ...linked(), status: "paused" }], task)).toBeUndefined();
  expect(goalForTask([linked()], { id: "other", projectId: null })).toBeUndefined();
});

it("describes a goal plainly", () => {
  expect(goalDetail(goal({ targetDate: "2027-04-12" }), today)).toBe("April 12, 2027 · 15 weeks");
  expect(goalDetail(goal({ targetDate: "2026-12-23" }), today)).toBe("December 23 · tomorrow");
  expect(goalDetail(goal({ targetDate: "2026-12-01" }), today)).toBe("Was due December 1");
  expect(
    goalDetail(
      goal({
        status: "paused",
        horizon: "year",
        measure: { ...measure, baseline: 80, current: 75, target: 70, unit: "kg" },
        links: [{ kind: "parent", targetId: "p", title: "Get fit" }],
      }),
      today,
    ),
  ).toBe("Paused · 75 kg, down to 70 · This year · Part of Get fit");
  const order = orderGoals([
    goal({ id: "paused", status: "paused", priority: "high" }),
    goal({ id: "later", targetDate: "2027-05-01" }),
    goal({ id: "sooner", targetDate: "2027-01-01" }),
    goal({ id: "high", priority: "high" }),
  ]);
  expect(order.map((item) => item.id)).toEqual(["high", "sooner", "later", "paused"]);
});

it("states time left in the largest useful unit", () => {
  expect(
    ["2026-12-22", "2026-12-25", "2027-02-02", "2027-12-22"].map((date) => timeLeft(date, today)),
  ).toEqual(["today", "3 days", "6 weeks", "11 months"]);
  expect(goalDetail(goal({ horizon: "quarter" }), today)).toBe("This quarter");
});

it("reads amounts strictly and sends only what changed", () => {
  expect(parseMeasure("1,250.5")).toBe(1250.5);
  expect(parseMeasure("-3")).toBe(-3);
  for (const text of ["12,50", "", "ten", "1e9"]) expect(parseMeasure(text)).toBeNull();
  const draft = goalDraft(goal({ measure }));
  expect(goalEdits(goal({ measure }), draft)).toEqual({});
  expect(goalEdits(goal({ measure }), { ...draft, current: "8", title: " Run a 10K " })).toEqual({
    measure: { ...measure, current: 8 },
  });
  expect(goalEdits(goal({ measure }), { ...draft, measured: false })).toEqual({ measure: null });
  expect(draftMeasure({ ...draft, target: "2" })).toBeUndefined();
  expect(
    newGoal(id, { ...goalDraft(), title: "Read", measured: true, target: "12", unit: "books" }),
  ).toMatchObject({
    id,
    measure: { name: null, unit: "books", baseline: 0, current: 0, target: 12 },
  });
});

it("ends a new goal above its button, with and without the keyboard", async () => {
  const frames = new Set<(event: KeyboardEvent) => void>();
  const listen = vi.spyOn(Keyboard, "addListener").mockImplementation(((
    name: string,
    listener: (event: KeyboardEvent) => void,
  ) => {
    if (name === "keyboardWillChangeFrame") frames.add(listener);
    return { remove: () => frames.delete(listener) };
  }) as never);
  show(<GoalEditorScreen />);
  expect(screen.getByTestId("form-save-space")).toBeInTheDocument();
  act(() => {
    for (const listener of frames) listener({ endCoordinates: { screenY: 0 } } as KeyboardEvent);
  });
  expect(screen.getByTestId("form-save-space")).toBeInTheDocument();
  listen.mockRestore();
});

/** The words of the menu that holding a row opens, in order. */
function held(row: HTMLElement) {
  fireEvent.contextMenu(row);
  const menu = screen.getByRole("dialog");
  return within(menu)
    .getAllByRole("button")
    .map((item) => item.textContent)
    .filter(Boolean);
}

it("completes, pauses and deletes a goal from the list", async () => {
  h.goals = [goal()];
  h.updateGoal.mockResolvedValue(goal({ status: "completed" }));
  show(<GoalsScreen />);
  await screen.findByText("Run a 10K");
  const row = screen.getAllByRole("button", { name: /Run a 10K/ })[0] as HTMLElement;
  expect(held(row)).toEqual(["Mark complete", expect.stringMatching(/Pause/), "Delete goal"]);
  fireEvent.click(screen.getByRole("button", { name: "Mark complete" }));
  await waitFor(() =>
    expect(h.updateGoal).toHaveBeenLastCalledWith(id, {
      expectedUpdatedAt: goal().updatedAt,
      status: "completed",
    }),
  );
});

it("keeps local goal edits for review and retries against the version explicitly chosen", async () => {
  h.params = { id };
  h.goals = [goal({ description: "Plan" })];
  h.updateGoal.mockRejectedValueOnce(
    new ApiClientError({ status: 409, message: "Changed", code: "conflict" }),
  );
  show(<GoalEditorScreen />);
  const title = await screen.findByLabelText("Goal");
  fireEvent.change(title, { target: { value: "Local plan" } });
  const updatedAt = "2026-12-29T13:00:00.000Z";
  h.goals = [goal({ title: "Updated name", description: "Saved plan", progress: 45, updatedAt })];
  fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
  expect(await screen.findByText(/Saved plan.*45%/)).toBeVisible();
  expect(title).toHaveValue("Local plan");
  expect(screen.getByRole("button", { name: /Save changes/ })).toBeDisabled();
  fireEvent.click(screen.getByText("Review my edits"));
  expect(screen.getByLabelText("Why it matters, Saved plan")).toBeVisible();
  h.updateGoal.mockResolvedValue(goal());
  fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
  await waitFor(() =>
    expect(h.updateGoal).toHaveBeenLastCalledWith(id, {
      title: "Local plan",
      expectedUpdatedAt: updatedAt,
    }),
  );
});
