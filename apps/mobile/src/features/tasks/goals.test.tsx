// @vitest-environment jsdom
import type { FinanceGoal, Goal } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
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

it("saves a direction without a target, and reports it only in a toast", async () => {
  h.createGoal.mockResolvedValue(goal());
  show(<GoalEditorScreen />);
  expect(screen.getByText("What would you like to change?")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Goal"), { target: { value: "Be more present" } });
  fireEvent.click(screen.getByRole("button", { name: /save/i }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Goal saved", expect.objectContaining({ id: "toast" })),
  );
  expect(h.createGoal).toHaveBeenCalledWith(
    expect.objectContaining({ id: expect.any(String), title: "Be more present", measure: null }),
  );
  expect(screen.queryByText("Goal saved")).toBeNull();
  expect(h.back).toHaveBeenCalled();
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
  expect(goalDetail(goal({ targetDate: "2026-12-01" }), today)).toBe("December 1");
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
