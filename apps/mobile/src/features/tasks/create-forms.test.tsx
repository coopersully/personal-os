// @vitest-environment jsdom
/** The New sheets on iPhone. The browser keeps the full editors, which have their own tests. */
import { ApiClientError } from "@personal-os/api-client";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { Keyboard } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TaskNew from "../../app/task-new";
import { ContainerEditorScreen } from "./container-editor";
import { MobileDataProvider } from "./data";
import { GoalEditorScreen } from "./goal-editor";
import { goalPace } from "./goal-logic";
import { HabitEditorScreen } from "./habit-editor";
import { beadAt, timesWords } from "./new-habit-page";
import { sheetRoom } from "./new-task-sheet";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  shared: [] as unknown[],
  back: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  loading: vi.fn(() => "toast"),
  dismiss: vi.fn(),
  sheet: true,
  headerTop: 0,
  api: {
    createTask: vi.fn(),
    trashTask: vi.fn(),
    createTaskList: vi.fn(),
    createTaskProject: vi.fn(),
    inviteFriendToProject: vi.fn(),
    listFriends: vi.fn(),
    listTaskTemplates: vi.fn(),
    listTaskLists: vi.fn(),
    listTaskProjects: vi.fn(),
    listSharedProjects: vi.fn(),
    getWorkspaceSettings: vi.fn(),
    listAppearances: vi.fn(),
    setAppearance: vi.fn(),
    createHabit: vi.fn(),
    createGoal: vi.fn(),
    updateGoal: vi.fn(),
    linkGoal: vi.fn(),
    listGoals: vi.fn(),
    listHabits: vi.fn(),
    listFinanceGoals: vi.fn(),
  },
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  type Touch = { nativeEvent: { locationX: number } };
  const spaceAbove = (props: object) => {
    const { paddingTop, paddingBottom } = ((props as { style?: object }).style ?? {}) as Record<
      string,
      number
    >;
    if (paddingTop && paddingBottom === 6) h.headerTop = paddingTop;
    return null;
  };
  return {
    ...native,
    Platform: { OS: "ios" },
    View: ({
      onAccessibilityAction,
      onResponderMove,
      onLayout,
      ...props
    }: Parameters<typeof native.View>[0] & {
      onAccessibilityAction?: (event: { nativeEvent: { actionName: string } }) => void;
      onResponderMove?: (event: Touch) => void;
      onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
    }) => (
      <>
        {spaceAbove(props)}
        <native.View {...props} />
        {onAccessibilityAction && (
          <>
            <button
              type="button"
              onClick={() => onLayout?.({ nativeEvent: { layout: { width: 350 } } })}
            >
              Lay out
            </button>
            <button
              type="button"
              onClick={() => onResponderMove?.({ nativeEvent: { locationX: 240 } })}
            >
              Drag to five
            </button>
            {["increment", "decrement"].map((actionName) => (
              <button
                key={actionName}
                type="button"
                onClick={() => onAccessibilityAction({ nativeEvent: { actionName } })}
              >
                {actionName}
              </button>
            ))}
          </>
        )}
      </>
    ),
  };
});
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ bottom: 20, top: 59 }),
}));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({ useDirtyDismiss: () => () => {} }));
vi.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "fixture", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));
vi.mock("expo-router", () => ({
  router: { push: h.push, back: h.back, replace: h.replace, canGoBack: () => h.sheet },
  useLocalSearchParams: () => h.params,
  useFocusEffect: () => {},
  Redirect: () => null,
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));
vi.mock("../finances/goal-progress", async (original) => ({
  ...(await original<object>()),
  confirmedProgress: (goal: { confirmed?: number }) =>
    goal.confirmed === undefined ? null : { amount: goal.confirmed },
}));

const inbox = "22222222-2222-4222-8222-222222222222";
const home = "33333333-3333-4333-8333-333333333333";
const sam = "44444444-4444-4444-8444-444444444444";
const fund = "55555555-5555-4555-8555-555555555555";
const list = (id: string, name: string, kind: string) => ({
  id,
  name,
  kind,
  availability: "active",
  deletedAt: null,
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T17:00:00Z") });
  h.params = {};
  h.sheet = true;
  h.api.listTaskLists.mockResolvedValue({
    items: [list(inbox, "Inbox", "inbox"), list(home, "Home", "custom")],
    nextCursor: null,
  });
  h.api.listTaskProjects.mockResolvedValue({ items: [], nextCursor: null });
  h.api.listSharedProjects.mockResolvedValue([]);
  h.api.getWorkspaceSettings.mockResolvedValue({ revision: 1, preferences: {} });
  h.api.listAppearances.mockResolvedValue([]);
  h.api.listTaskTemplates.mockResolvedValue([{ id: "t", name: "Trip" }]);
  h.api.listFriends.mockResolvedValue({
    friends: [{ userId: sam, displayName: "Sam" }],
    blocked: [],
  });
  h.api.trashTask.mockResolvedValue({ id: "new" });
  h.api.inviteFriendToProject.mockResolvedValue({});
  h.api.listGoals.mockResolvedValue([]);
  h.api.listHabits.mockResolvedValue({ habits: [], suggestions: [] });
  h.api.listFinanceGoals.mockResolvedValue({ data: [] });
  h.api.setAppearance.mockImplementation(async (kind, recordId, input) => ({
    kind,
    recordId,
    ...input,
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.resetAllMocks();
  h.loading.mockReturnValue("toast");
});
const show = (node: React.ReactNode) => render(<MobileDataProvider>{node}</MobileDataProvider>);
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const ready = (name: string) =>
  waitFor(() => expect(screen.getByRole("button", { name })).toBeEnabled());

it("adds a task from one line, with the day and time it names, and undoes it", async () => {
  h.api.createTask.mockResolvedValue({ id: "new", revision: 1 });
  show(<TaskNew />);
  expect(screen.getByRole("button", { name: "Today", pressed: true })).toBeVisible();
  type("Task", "dentist friday 2pm");
  // Friday is tomorrow, and the time fills the reminder.
  expect(screen.getByRole("button", { name: "Tomorrow", pressed: true })).toBeVisible();
  expect(screen.getByRole("button", { name: "2:00 PM", pressed: true })).toBeVisible();
  await ready("Add task");
  press("Add task");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createTask).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "dentist",
      workDay: "2026-12-25",
      dueAt: "2026-12-25T19:00:00.000Z",
      timezone: "America/New_York",
      listId: inbox,
    }),
  );
  const [message, options] = h.success.mock.calls.at(-1) ?? [];
  expect(message).toBe("Added · Tomorrow · 2:00 PM");
  options.action.onClick();
  await waitFor(() => expect(h.api.trashTask).toHaveBeenCalledWith("new", { expectedRevision: 1 }));
});

it("gives a word back when its chip is tapped, and hands everything to the full editor", async () => {
  show(<TaskNew />);
  await ready("Inbox");
  type("Task", "watch friday 45m 2pm");
  press("Tomorrow");
  expect(screen.getByRole("button", { name: "Tomorrow" })).not.toHaveAttribute(
    "aria-pressed",
    "true",
  );
  press(/2:00 PM/);
  expect(screen.getByRole("button", { name: "Reminder" })).toBeVisible();
  press("Today");
  press("Inbox");
  press("Home");
  press("More");
  expect(h.replace).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: expect.objectContaining({
      kind: "task",
      listId: home,
      workDay: "2026-12-24",
      title: expect.stringContaining("watch friday"),
    }),
  });
});

it("moves the reminder with the day, and puts the keyboard away for a picker", async () => {
  const dismiss = vi.spyOn(Keyboard, "dismiss");
  h.api.createTask.mockResolvedValue({ id: "new", revision: 1 });
  show(<TaskNew />);
  type("Task", "dentist 2pm");
  expect(screen.getByRole("button", { name: "Today", pressed: true })).toBeVisible();
  press("Tomorrow");
  // The chip shows only a time when the reminder is on the chosen day.
  expect(screen.getByRole("button", { name: "2:00 PM", pressed: true })).toBeVisible();
  expect(dismiss).not.toHaveBeenCalled();
  press("Pick a date");
  expect(dismiss).toHaveBeenCalledOnce();
  await ready("Add task");
  press("Add task");
  await waitFor(() =>
    expect(h.api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ workDay: "2026-12-25", dueAt: "2026-12-25T19:00:00.000Z" }),
    ),
  );
});

it("ends above the keyboard with room for the clock and the home indicator", () => {
  expect(sheetRoom(844, { top: 47, bottom: 34 }, 336)).toBe(407);
  expect(sheetRoom(667, { top: 20, bottom: 0 }, 260)).toBe(367);
});

it("opens the pickers, and closes without saving", () => {
  h.params = { listId: home };
  show(<TaskNew />);
  // Opened from a list, a task has no day until someone gives it one.
  expect(screen.queryByRole("button", { pressed: true })).toBeNull();
  press("Pick a date");
  fireEvent.change(screen.getByLabelText(/^Day/), { target: { value: "2026-12-30" } });
  expect(screen.getByRole("button", { name: "Wed, Dec 30", pressed: true })).toBeVisible();
  press("Reminder");
  fireEvent.change(screen.getByLabelText(/^Remind me/), {
    target: { value: "2026-12-29T15:00:00.000Z" },
  });
  expect(screen.getByRole("button", { name: "Tue, Dec 29, 10:00 AM" })).toBeVisible();
  press("Close");
  expect(h.back).toHaveBeenCalledOnce();
  expect(h.api.createTask).not.toHaveBeenCalled();
});

it("keeps a project's task in the project, with a deadline as its reminder", async () => {
  h.params = { projectId: fund, listId: home };
  h.api.listSharedProjects.mockResolvedValue([
    { id: fund, name: "Move", access: "member", members: [], notes: null, targetDate: null },
  ]);
  h.api.createTask.mockResolvedValue({ id: "new", revision: 1 });
  show(<TaskNew />);
  type("Task", "Send form by friday 45m");
  // The project says where it goes, so there is no list to choose and no day until one is given.
  expect(screen.queryByRole("button", { name: "Inbox" })).toBeNull();
  expect(screen.getByRole("button", { name: "Due Tomorrow", pressed: true })).toBeVisible();
  press("More");
  expect(h.replace).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: expect.objectContaining({ projectId: fund, title: "Send form", estimate: "45" }),
  });
  expect(h.replace.mock.calls[0]?.[0].params).not.toHaveProperty("workDay");
  await ready("Add task");
  press("Add task");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createTask).toHaveBeenCalledWith(
    expect.objectContaining({ projectId: fund, listId: home, workDay: null, estimateMinutes: 45 }),
  );
  expect(h.success.mock.calls.at(-1)?.[0]).toBe("Added · Due Tomorrow");
});

it("leaves the list to the project when the page it opened from never said which", async () => {
  // A project opened from a goal or from search names the project only.
  h.params = { projectId: fund };
  h.api.createTask.mockResolvedValue({ id: "new", revision: 1 });
  show(<TaskNew />);
  await waitFor(() => expect(h.api.listTaskLists).toHaveBeenCalled());
  type("Task", "Book movers");
  await ready("Add task");
  press("Add task");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createTask.mock.calls[0]?.[0]).toMatchObject({ projectId: fund });
  // Inbox would be refused, because the project is in another list.
  expect(h.api.createTask.mock.calls[0]?.[0].listId).toBeUndefined();
});

it("hands an empty task to the full editor before the lists have loaded", () => {
  h.api.listTaskLists.mockReturnValue(new Promise(() => {}));
  show(<TaskNew />);
  press("More");
  expect(h.replace).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: { kind: "task", workDay: "2026-12-24" },
  });
});

it("gives a later day back from its chip, and closes a picker from the chip that opened it", () => {
  show(<TaskNew />);
  type("Task", "dentist monday");
  press("Mon, Dec 28");
  expect(screen.queryByRole("button", { name: "Mon, Dec 28" })).toBeNull();
  expect(screen.getByRole("button", { name: "Pick a date" })).toBeVisible();
  press("Reminder");
  expect(screen.getByLabelText(/^Remind me/)).toBeVisible();
  press("Reminder");
  expect(screen.queryByLabelText(/^Remind me/)).toBeNull();
});

it("lets a refused task be changed, since it was never saved", async () => {
  h.api.createTask.mockRejectedValueOnce(
    new ApiClientError({ status: 400, code: "bad", message: "Too long" }),
  );
  show(<TaskNew />);
  type("Task", "Renew passport");
  await ready("Add task");
  press("Add task");
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
  await ready("Add task");
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  expect(h.back).not.toHaveBeenCalled();
});

it("sends an unsure save again exactly as it was", async () => {
  h.api.createTask.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ id: "new" });
  show(<TaskNew />);
  type("Task", "Renew passport");
  await ready("Add task");
  press("Add task");
  await ready("Try again");
  press("Try again");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createTask.mock.calls[1]).toEqual(h.api.createTask.mock.calls[0]);
});

it("creates a project as its preview shows it, and invites the person chosen", async () => {
  h.params = { kind: "project" };
  h.api.createTaskProject.mockResolvedValue({ id: "move", name: "Move apartments" });
  show(<ContainerEditorScreen />);
  type("Name", "Move apartments");
  type("Description", "Everything for the new place");
  fireEvent.click(screen.getByRole("radio", { name: "Home" }));
  press("Finish by");
  fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: "2027-01-30" } });
  press("Share with");
  await ready("Sam");
  press("Sam");
  press("More options");
  type("Why it matters", "More light");
  press("List");
  press("Home");
  press("Create project");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createTaskProject).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "Move apartments",
      notes: "Everything for the new place",
      why: "More light",
      targetDate: "2027-01-30",
      listId: home,
    }),
  );
  // The color on the preview was never tapped, and is still the one that is kept.
  expect(h.api.setAppearance).toHaveBeenCalledWith("task_project", "move", {
    icon: "home",
    color: "#b8480b",
  });
  expect(h.api.inviteFriendToProject).toHaveBeenCalledWith("move", sam);
  expect(h.success.mock.calls.at(-1)?.[0]).toBe("Move apartments created · Invite sent to Sam");
});

it("keeps the project when the invite fails, and leads someone new to Share", async () => {
  h.params = { kind: "project" };
  h.api.createTaskProject.mockResolvedValue({ id: "move", name: "Move" });
  h.api.inviteFriendToProject.mockRejectedValue(new Error("offline"));
  const view = show(<ContainerEditorScreen />);
  type("Name", "Move");
  press("Share with");
  await ready("Sam");
  press("Sam");
  press("Create project");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.error.mock.calls.at(-1)?.[0]).toMatch(/^Move created, but Sam wasn’t invited/);
  view.unmount();
  show(<ContainerEditorScreen />);
  type("Name", "Move");
  press("Share with");
  press("Someone new");
  await ready("Create project");
  press("Create project");
  await waitFor(() =>
    expect(h.replace).toHaveBeenCalledWith({ pathname: "/project-share", params: { id: "move" } }),
  );
});

it("creates a list, and only offers to try again when it may have been saved", async () => {
  h.params = { kind: "list" };
  h.api.createTaskList
    .mockRejectedValueOnce(new ApiClientError({ status: 400, code: "bad", message: "No" }))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ id: "read", name: "Want to read" });
  show(<ContainerEditorScreen />);
  type("Name", "Want to read");
  fireEvent.click(screen.getByRole("radio", { name: "Pink" }));
  press("Create list");
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
  await ready("Create list");
  press("Create list");
  await ready("Try again");
  press("Try again");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.setAppearance).toHaveBeenCalledWith("task_list", "read", { color: "#d4005a" });
  expect(screen.queryByRole("button", { name: "Share with" })).toBeNull();
});

it("starts a habit from its name and a drag across the week", async () => {
  h.api.createHabit.mockResolvedValue({ id: "walk", name: "Go for a walk" });
  show(<HabitEditorScreen />);
  type("Habit", "Go for a walk");
  expect(screen.getByText("3 times a week. Drag to change.")).toBeVisible();
  press("Lay out");
  press("Drag to five");
  expect(screen.getAllByTestId("bead-filled")).toHaveLength(5);
  press("increment");
  press("decrement");
  press("Good time");
  press("Evenings");
  press("More options");
  press("How you log it");
  press("An amount");
  expect(screen.getByRole("button", { name: "Start habit" })).toBeDisabled();
  type("Unit", "miles");
  press("Time to plan");
  press("45 minutes");
  press("Start habit");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createHabit).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "Go for a walk",
      daysPerWeek: 5,
      cue: "Evenings",
      kind: "quantity",
      unit: "miles",
      sessionMinutes: 45,
    }),
  );
  expect(h.api.setAppearance).toHaveBeenCalledWith("habit", "walk", { color: "#d4005a" });
  expect([beadAt(-4, 350), beadAt(1, 350), beadAt(999, 350), beadAt(9, 0)]).toEqual([1, 1, 7, 7]);
  expect([1, 4, 7].map(timesWords)).toEqual(["Once a week", "4 times a week", "Every day"]);
});

it("sets a money goal that starts from what is really saved", async () => {
  h.api.listFinanceGoals.mockResolvedValue({
    data: [{ id: fund, name: "Car fund", status: "active", confirmed: 4200 }],
  });
  h.api.createGoal.mockResolvedValue({ id: "car" });
  h.api.linkGoal.mockResolvedValue({ id: "car" });
  show(<GoalEditorScreen />);
  type("Goal", "A car by December");
  type("Reach", "10,000");
  await ready("Counts from");
  press("Counts from");
  press("Car fund");
  press("By");
  fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: "2027-12-01" } });
  expect(screen.getByText("$517 a month")).toBeVisible();
  press("Set goal");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createGoal).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "A car by December",
      targetDate: "2027-12-01",
      measure: { name: null, unit: "$", baseline: 0, current: 4200, target: 10000 },
    }),
  );
  expect(h.api.linkGoal).toHaveBeenCalledWith("car", { kind: "finance_goal", targetId: fund });
});

it("retries just the connection when the fund changes after the goal was saved", async () => {
  const account = { id: fund, name: "Car fund", status: "active" };
  h.api.listFinanceGoals
    .mockResolvedValueOnce({ data: [{ ...account, confirmed: 4200 }] })
    .mockResolvedValue({ data: [{ ...account, confirmed: 4500 }] });
  h.api.createGoal.mockResolvedValue({ id: "car" });
  h.api.linkGoal.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue({ id: "car" });
  show(<GoalEditorScreen />);
  type("Goal", "A car by December");
  type("Reach", "10,000");
  await ready("Counts from");
  press("Counts from");
  press("Car fund");
  press("Set goal");
  await ready("Retry connection");
  expect(screen.getByText("Goal saved")).toBeVisible();
  expect(screen.getByText(/connection to Car fund/)).toBeVisible();
  expect(h.back).not.toHaveBeenCalled();
  expect(h.api.listFinanceGoals).toHaveBeenCalledTimes(2);
  expect(h.api.createGoal.mock.calls[0]?.[0].measure.current).toBe(4200);
  press("Retry connection");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createGoal).toHaveBeenCalledOnce();
  expect(h.api.linkGoal).toHaveBeenCalledTimes(2);
  expect(h.api.linkGoal.mock.calls[1]).toEqual(["car", { kind: "finance_goal", targetId: fund }]);
});

const savedMeasure = { name: null, unit: null, baseline: 0, current: 3, target: 12 };
it.each([
  { method: "An amount", measure: { ...savedMeasure, unit: "$" }, targetDate: null },
  { method: "A count", measure: savedMeasure, targetDate: null },
  { method: "A date", measure: null, targetDate: "2027-12-01" },
  { method: "I’ll just know", measure: null, targetDate: null },
])(
  "restores the saved goal as $method without posting a second write",
  async ({ method, measure, targetDate }) => {
    const saved = {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Saved plan",
      status: "active",
      description: null,
      measure,
      targetDate,
      progress: measure ? 25 : 0,
      horizon: null,
      priority: "medium",
    };
    h.api.listGoals.mockResolvedValue([saved]);
    h.api.createGoal.mockRejectedValueOnce(
      new ApiClientError({ status: 409, message: "Changed", code: "conflict" }),
    );
    show(<GoalEditorScreen />);
    type("Goal", "Local plan");
    type("Reach", "500");
    press("Set goal");
    await screen.findByText("Use saved version");
    expect(screen.getByLabelText("Goal")).toHaveValue("Local plan");
    expect(screen.getByRole("button", { name: "Set goal" })).toBeDisabled();
    if (measure) expect(screen.getByText(/3 of 12/)).toBeVisible();
    fireEvent.click(screen.getByText("Use saved version"));
    expect(screen.getByLabelText("Goal")).toHaveValue(saved.title);
    expect(screen.getByRole("button", { name: method, pressed: true })).toBeVisible();
    if (measure) expect(screen.getByLabelText("Reach")).toHaveValue("12");
    else expect(screen.queryByLabelText("Reach")).toBeNull();
    press("Save changes");
    await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
    expect(h.api.createGoal).toHaveBeenCalledOnce();
    expect(h.api.updateGoal).not.toHaveBeenCalled();
  },
);

it("takes a count, a date or nothing as a way to know", async () => {
  h.api.createGoal.mockResolvedValue({ id: "books" });
  show(<GoalEditorScreen />);
  type("Goal", "Read more");
  expect(screen.getByRole("button", { name: "Set goal" })).toBeDisabled();
  press("A date");
  expect(screen.getByRole("button", { name: "Set goal" })).toBeDisabled();
  press("A count");
  type("Reach", "12");
  type("Of what", "books");
  press("More options");
  type("Why it matters", "Quiet evenings");
  type("Now", "3");
  type("Started at", "1");
  press("Timeframe");
  press("This year");
  press("Priority");
  press("High");
  press("Set goal");
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce());
  expect(h.api.createGoal).toHaveBeenCalledWith(
    expect.objectContaining({
      description: "Quiet evenings",
      horizon: "year",
      priority: "high",
      measure: { name: null, unit: "books", baseline: 1, current: 3, target: 12 },
    }),
  );
  press("I’ll just know");
  expect(screen.queryByLabelText("Reach")).toBeNull();
  press("Set goal");
  await waitFor(() => expect(h.api.createGoal).toHaveBeenCalledTimes(2));
  expect(h.api.createGoal.mock.lastCall?.[0]).toMatchObject({ measure: null, targetDate: null });
});

it("spreads what is left over the time there is", () => {
  const measure = { name: null, unit: "km", baseline: 0, current: 4, target: 10 };
  const pace = (date: string, change: object = {}) =>
    goalPace({ ...measure, ...change }, date, "2026-12-24");
  expect(pace("2026-12-30")).toEqual({ have: "You have 4 km.", rate: "6 km more" });
  expect(pace("2027-01-21")?.rate).toBe("2 km a week");
  expect(pace("2026-12-24")).toBeNull();
  expect(pace("2027-01-21", { current: 10 })).toBeNull();
  expect(pace("2027-01-21", { baseline: 20, current: 9 })).toBeNull();
});

it("keeps a new record clear of the clock only when no sheet holds it", () => {
  h.params = { kind: "list" };
  const sheet = show(<ContainerEditorScreen />);
  expect(h.headerTop).toBe(20);
  sheet.unmount();
  h.sheet = false;
  show(<ContainerEditorScreen />);
  expect(h.headerTop).toBe(59);
});

it("requires a real deadline before adding a quick task or opening its full editor", async () => {
  vi.setSystemTime(new Date("2027-03-13T17:00:00Z"));
  h.api.createTask.mockResolvedValue({ id: "new", revision: 1 });
  show(<TaskNew />);
  type("Task", "Call today due tomorrow at 2:30am");
  expect(screen.getByText(/The clock skips that time/)).toBeVisible();
  expect(screen.getByRole("button", { name: "More" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Add task" })).toBeDisabled();
  expect(h.api.createTask).not.toHaveBeenCalled();
  type("Task", "Call today due tomorrow at 2:30am.");
  expect(screen.getByText(/The clock skips that time/)).toBeVisible();
  type("Task", "Call today due tomorrow at 3:30am");
  expect(screen.queryByText(/The clock skips that time/)).toBeNull();
  await ready("Add task");
  press("Add task");
  await waitFor(() =>
    expect(h.api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ workDay: "2027-03-13", dueAt: "2027-03-14T07:30:00.000Z" }),
    ),
  );
});
