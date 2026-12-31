// @vitest-environment jsdom
import type { TrackerSession } from "@personal-os/api-client";
import type { HabitList, TrackedHabit } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MobileDataProvider } from "./data";
import { HabitEditorScreen } from "./habit-editor";
import {
  habitChanges,
  habitDraft,
  newHabit,
  parseAmount,
  suggestionCopy,
  timerDetail,
} from "./habit-logic";
import { HabitsScreen } from "./habits";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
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
const h = vi.hoisted(() => ({
  params: {} as { id?: string },
  data: { habits: [], suggestions: [] } as HabitList,
  listHabits: vi.fn(),
  createHabit: vi.fn(),
  updateHabit: vi.fn(),
  checkInHabit: vi.fn(),
  trashObservation: vi.fn(),
  restoreObservation: vi.fn(),
  listTrackerSessions: vi.fn(),
  startTrackerSession: vi.fn(),
  moveTrackerSession: vi.fn(),
  discardTrackerSession: vi.fn(),
  confirmTrackerSession: vi.fn(),
  answerHabitSuggestion: vi.fn(),
  undoHabitSuggestion: vi.fn(),
  push: vi.fn(),
  back: vi.fn(),
  replace: vi.fn(),
  history: true,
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
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: () => {} }));
vi.mock("expo-router", () => ({
  router: { push: h.push, back: h.back, replace: h.replace, canGoBack: () => h.history },
  useLocalSearchParams: () => h.params,
  Stack: {
    Screen: ({ options }: { options: { headerRight?: () => ReactNode } }) => (
      <div>{options.headerRight?.()}</div>
    ),
  },
}));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));

const walk = "11111111-1111-4111-8111-111111111111";
function habit(overrides: Partial<TrackedHabit> = {}, logged: string[] = []): TrackedHabit {
  const dates = [14, 15, 16, 17, 18, 19, 20].map((day) => `2026-12-${day}`);
  return {
    id: walk,
    trackerId: "22222222-2222-4222-8222-222222222222",
    name: "Walk",
    cue: "After lunch",
    kind: "yes_no",
    unit: null,
    sensitive: false,
    paused: false,
    archived: false,
    sessionMinutes: 30,
    daysPerWeek: 3,
    nextDaysPerWeek: null,
    revision: 4,
    createdAt: "2026-12-01T12:00:00.000Z",
    week: {
      start: "2026-12-14",
      timeZone: "UTC",
      completed: logged.length,
      days: dates.map((date) => ({
        date,
        state: logged.includes(date) ? "logged" : date > "2026-12-16" ? "upcoming" : "open",
        entries: logged.includes(date)
          ? [{ id: `entry-${date}`, revision: 1, value: true, source: "direct" as const }]
          : [],
      })),
    },
    ...overrides,
  };
}
const show = (node: ReactNode) => render(<MobileDataProvider>{node}</MobileDataProvider>);
beforeEach(() => {
  vi.clearAllMocks();
  h.history = true;
  h.params = {};
  h.data = { habits: [habit()], suggestions: [] };
  h.listHabits.mockImplementation(async () => h.data);
  h.listTrackerSessions.mockResolvedValue({ sessions: [] });
  h.trashObservation.mockResolvedValue({ observation: { id: "entry", revision: 2 } });
  h.restoreObservation.mockResolvedValue({ observation: { id: "entry", revision: 3 } });
});
afterEach(cleanup);

it("logs today with one tap, reports it in one toast and undoes only that entry", async () => {
  h.checkInHabit.mockResolvedValue(habit({}, ["2026-12-16"]));
  show(<HabitsScreen />);
  const box = await screen.findByRole("checkbox", { name: "Log Walk today" });
  expect(screen.getByText("0 of 3")).toBeVisible();
  fireEvent.click(box);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Walk logged", expect.objectContaining({ id: "toast" })),
  );
  expect(h.checkInHabit).toHaveBeenCalledWith(walk, {
    entryId: expect.any(String),
    date: "2026-12-16",
    value: true,
  });
  expect(screen.queryByText("Walk logged")).toBeNull();
  const [, options] = h.success.mock.calls.at(-1) as [string, { action: { onClick: () => void } }];
  options.action.onClick();
  await waitFor(() =>
    expect(h.trashObservation).toHaveBeenCalledWith({
      id: "entry-2026-12-16",
      requestId: expect.any(String),
      expectedRevision: 1,
    }),
  );
});

it("removes a logged day and can restore it", async () => {
  h.data = { habits: [habit({}, ["2026-12-16"])], suggestions: [] };
  show(<HabitsScreen />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Log Walk today" }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Walk entry removed", expect.anything()),
  );
  const [, options] = h.success.mock.calls.at(-1) as [string, { action: { onClick: () => void } }];
  options.action.onClick();
  await waitFor(() =>
    expect(h.restoreObservation).toHaveBeenCalledWith(
      expect.objectContaining({ id: "entry", expectedRevision: 2 }),
    ),
  );
});

it("asks one question for a habit that is behind and sends the answer once", async () => {
  h.data.suggestions = [
    {
      habitId: walk,
      weekStart: "2026-12-14",
      evidence: "sha256:one",
      name: "Walk",
      completed: 1,
      daysPerWeek: 3,
      startsAt: "2026-12-17T18:00:00.000Z",
      endsAt: "2026-12-17T18:30:00.000Z",
      timeZone: "UTC",
    },
  ];
  h.answerHabitSuggestion.mockResolvedValue({ status: "accepted", taskId: "task" });
  h.undoHabitSuggestion.mockResolvedValue(undefined);
  show(<HabitsScreen />);
  const question = "Walk Thursday at 6 PM?";
  fireEvent.click(await screen.findByRole("button", { name: `Add it: ${question}` }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Added to your tasks", expect.anything()),
  );
  expect(h.answerHabitSuggestion).toHaveBeenCalledExactlyOnceWith(walk, {
    weekStart: "2026-12-14",
    evidence: "sha256:one",
    startsAt: "2026-12-17T18:00:00.000Z",
    answer: "accepted",
  });
  expect(screen.queryByText(question)).toBeNull();
});

it("opens an amount habit to log a number, then adds it to the chosen day", async () => {
  const read = habit({ name: "Read", kind: "duration", unit: "minutes", cue: null });
  h.data = { habits: [read], suggestions: [] };
  h.checkInHabit.mockResolvedValue(read);
  const { unmount } = show(<HabitsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Log Read today" }));
  expect(h.push).toHaveBeenCalledWith({ pathname: "/task-habit", params: { id: walk } });
  expect(h.checkInHabit).not.toHaveBeenCalled();
  unmount();
  h.params = { id: walk };
  show(<HabitEditorScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Tuesday" }));
  fireEvent.change(screen.getByLabelText("Add minutes"), { target: { value: "20" } });
  fireEvent.click(screen.getByRole("button", { name: "Log 20 for Tuesday" }));
  await waitFor(() =>
    expect(h.checkInHabit).toHaveBeenCalledWith(
      walk,
      expect.objectContaining({ date: "2026-12-15", value: 20 }),
    ),
  );
});

const session = (overrides: Partial<TrackerSession> = {}): TrackerSession => ({
  id: "33333333-3333-4333-8333-333333333333",
  trackerId: "22222222-2222-4222-8222-222222222222",
  status: "running",
  outcome: null,
  revision: 1,
  startedAt: "2026-12-16T12:00:00.000Z",
  pausedAt: null,
  stoppedAt: null,
  timeZone: "UTC",
  activeMs: 65_000,
  confirmationRevision: 0,
  observationId: null,
  ...overrides,
});
const timed = () => habit({ kind: "duration", unit: "minutes" });

it("starts, pauses and stops a timer without logging anything", async () => {
  h.params = { id: walk };
  h.data = { habits: [timed()], suggestions: [] };
  h.startTrackerSession.mockResolvedValue({ session: session() });
  h.moveTrackerSession.mockResolvedValue({ session: session() });
  show(<HabitEditorScreen />);
  const start = await screen.findByRole("button", { name: "Start timer" });
  h.listTrackerSessions.mockResolvedValue({ sessions: [session()] });
  fireEvent.click(start);
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Timer running", expect.anything()));
  expect(h.startTrackerSession).toHaveBeenCalledWith({
    id: expect.any(String),
    trackerId: session().trackerId,
    timeZone: "UTC",
  });
  expect(await screen.findByText(/^0?1:0\d$/)).toBeVisible();
  const paused = session({ status: "paused", revision: 2 });
  h.listTrackerSessions.mockResolvedValue({ sessions: [paused] });
  await waitFor(() => expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  await waitFor(() => expect(h.moveTrackerSession).toHaveBeenLastCalledWith(paused.id, "pause", 1));
  await waitFor(() => expect(screen.getByRole("button", { name: "Resume" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  await waitFor(() => expect(h.moveTrackerSession).toHaveBeenLastCalledWith(paused.id, "stop", 2));
  expect(h.confirmTrackerSession).not.toHaveBeenCalled();
  expect(h.checkInHabit).not.toHaveBeenCalled();
});

it("logs the minutes shown, corrected or not, and undoes only that entry", async () => {
  h.params = { id: walk };
  h.data = { habits: [timed()], suggestions: [] };
  const stopped = session({ status: "stopped", revision: 3, activeMs: 18.4 * 60_000 });
  h.listTrackerSessions.mockResolvedValue({ sessions: [stopped] });
  h.confirmTrackerSession.mockResolvedValue({
    session: stopped,
    observation: { id: "entry", revision: 1 },
  });
  show(<HabitEditorScreen />);
  expect(await screen.findByText("Log 18 minutes?")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "" } });
  expect(screen.getByRole("button", { name: "Log" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "15" } });
  fireEvent.click(screen.getByRole("button", { name: "Log 15 minutes" }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("15 minutes of Walk logged", expect.anything()),
  );
  expect(h.confirmTrackerSession).toHaveBeenCalledExactlyOnceWith(stopped.id, {
    confirmationRevision: 1,
    correctedMinutes: 15,
  });
  const [, options] = h.success.mock.calls.at(-1) as [string, { action: { onClick: () => void } }];
  options.action.onClick();
  await waitFor(() =>
    expect(h.trashObservation).toHaveBeenCalledWith(
      expect.objectContaining({ id: "entry", expectedRevision: 1 }),
    ),
  );
});

it("retries a timer it could not read, and catches up after a refused step", async () => {
  h.params = { id: walk };
  h.data = { habits: [timed()], suggestions: [] };
  h.listTrackerSessions.mockRejectedValueOnce(new Error("offline"));
  show(<HabitEditorScreen />);
  const retry = await screen.findByRole("button", { name: "Retry loading" });
  h.listTrackerSessions.mockResolvedValue({ sessions: [session()] });
  fireEvent.click(retry);
  const pause = await screen.findByRole("button", { name: "Pause" });
  // Another device already paused it, so this page's revision is refused.
  h.listTrackerSessions.mockResolvedValue({
    sessions: [session({ status: "paused", revision: 2 })],
  });
  h.moveTrackerSession.mockRejectedValueOnce(new Error("changed"));
  fireEvent.click(pause);
  expect(await screen.findByRole("button", { name: "Resume" })).toBeVisible();
  expect(h.success).not.toHaveBeenCalled();
});

it("discards a session only after asking, and logs nothing", async () => {
  h.params = { id: walk };
  h.data = { habits: [timed()], suggestions: [] };
  const stopped = session({ status: "stopped", revision: 3, activeMs: 60_000 });
  h.listTrackerSessions.mockResolvedValue({ sessions: [stopped] });
  h.discardTrackerSession.mockResolvedValue({ session: stopped });
  const ask = vi.spyOn(globalThis, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  show(<HabitEditorScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
  await waitFor(() => expect(ask).toHaveBeenCalledOnce());
  expect(h.discardTrackerSession).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Session discarded", expect.anything()),
  );
  expect(h.discardTrackerSession).toHaveBeenCalledExactlyOnceWith(stopped.id);
  expect(h.confirmTrackerSession).not.toHaveBeenCalled();
  ask.mockRestore();
});

it("shows a timer on its row, and never offers one to a check-off habit", async () => {
  h.data = { habits: [timed()], suggestions: [] };
  h.listTrackerSessions.mockResolvedValue({ sessions: [session()] });
  const { unmount } = show(<HabitsScreen />);
  expect(await screen.findByText("Timer running")).toBeVisible();
  unmount();
  h.listTrackerSessions.mockClear();
  h.params = { id: walk };
  h.data = { habits: [habit()], suggestions: [] };
  show(<HabitEditorScreen />);
  await screen.findByRole("checkbox", { name: "Today" });
  expect(screen.queryByRole("button", { name: "Start timer" })).toBeNull();
  expect(h.listTrackerSessions).not.toHaveBeenCalled();
  const stopped = session({ status: "stopped", activeMs: 4000 });
  expect(timerDetail([stopped], stopped.trackerId)).toBe("Log 1 min?");
  expect(timerDetail([stopped], "other")).toBeUndefined();
});

it("archives a habit from its page with Undo and restores it from the list", async () => {
  h.params = { id: walk };
  h.updateHabit.mockResolvedValue(habit({ archived: true, revision: 5 }));
  const { unmount } = show(<HabitEditorScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Archive habit" }));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.updateHabit).toHaveBeenCalledWith(walk, { expectedRevision: 4, archived: true });
  unmount();
  h.data = { habits: [habit({ archived: true, revision: 5 })], suggestions: [] };
  show(<HabitsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Restore Walk" }));
  await waitFor(() =>
    expect(h.updateHabit).toHaveBeenLastCalledWith(walk, { expectedRevision: 5, archived: false }),
  );
});

it("pauses a habit and removes a wrong amount from its week", async () => {
  const read = habit({ name: "Read", kind: "duration", unit: "minutes", cue: null });
  const [monday, ...rest] = read.week.days;
  if (!monday) throw new Error("Expected a week");
  const entries = [
    { id: "a", revision: 1, value: 20, source: "direct" as const },
    { id: "b", revision: 2, value: 15, source: "direct" as const },
  ];
  read.week = {
    ...read.week,
    completed: 1,
    days: [{ ...monday, state: "logged", entries }, ...rest],
  };
  h.params = { id: walk };
  h.data = { habits: [read], suggestions: [] };
  h.updateHabit.mockResolvedValue({ ...read, paused: true, revision: 5 });
  show(<HabitEditorScreen />);
  const day = await screen.findByRole("button", { name: "Monday" });
  expect(day).toHaveTextContent("35 minutes");
  fireEvent.click(day);
  fireEvent.click(screen.getByRole("button", { name: "Remove 15 minutes" }));
  await waitFor(() =>
    expect(h.trashObservation).toHaveBeenCalledWith(
      expect.objectContaining({ id: "b", expectedRevision: 2 }),
    ),
  );
  await waitFor(() => expect(screen.getByRole("switch", { name: /Paused/ })).toBeEnabled());
  fireEvent.click(screen.getByRole("switch", { name: /Paused/ }));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Habit paused", expect.anything()));
  expect(h.updateHabit).toHaveBeenCalledWith(walk, { expectedRevision: 4, paused: true });
});

it("undoes the amount just logged, not one that arrived from elsewhere", async () => {
  const read = habit({ name: "Read", kind: "count", unit: "pages", cue: null });
  h.params = { id: walk };
  h.data = { habits: [read], suggestions: [] };
  // Another device logged 3 pages after this page was read.
  const entries = [
    { id: "theirs", revision: 1, value: 3, source: "direct" as const },
    { id: "mine", revision: 1, value: 20, source: "direct" as const },
  ];
  h.checkInHabit.mockResolvedValue({
    ...read,
    week: {
      ...read.week,
      days: read.week.days.map((day) =>
        day.date === "2026-12-16" ? { ...day, state: "logged" as const, entries } : day,
      ),
    },
  });
  show(<HabitEditorScreen />);
  fireEvent.change(await screen.findByLabelText("Add pages"), { target: { value: "20" } });
  fireEvent.click(screen.getByRole("button", { name: /^Log 20 for/ }));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Read logged", expect.anything()));
  const [, options] = h.success.mock.calls.at(-1) as [string, { action: { onClick: () => void } }];
  options.action.onClick();
  await waitFor(() =>
    expect(h.trashObservation).toHaveBeenCalledWith(expect.objectContaining({ id: "mine" })),
  );
});

it("skips a suggestion for the week, and drops one that changed", async () => {
  const suggestion = {
    habitId: walk,
    weekStart: "2026-12-14",
    evidence: "sha256:one",
    name: "Walk",
    completed: 1,
    daysPerWeek: 3,
    startsAt: "2026-12-17T18:00:00.000Z",
    endsAt: "2026-12-17T18:30:00.000Z",
    timeZone: "UTC",
  };
  const question = "Walk Thursday at 6 PM?";
  h.data.suggestions = [suggestion];
  h.answerHabitSuggestion.mockResolvedValueOnce({ status: "dismissed", taskId: null });
  h.undoHabitSuggestion.mockResolvedValue(undefined);
  const view = show(<HabitsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: `Skip this week: ${question}` }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Skipped for this week", expect.anything()),
  );
  const [, options] = h.success.mock.calls.at(-1) as [string, { action: { onClick: () => void } }];
  options.action.onClick();
  await waitFor(() => expect(h.undoHabitSuggestion).toHaveBeenCalledWith(walk, "2026-12-14"));
  view.unmount();
  const reads = h.listHabits.mock.calls.length;
  h.answerHabitSuggestion.mockRejectedValueOnce(
    Object.assign(new Error("changed"), { status: 409 }),
  );
  show(<HabitsScreen />);
  fireEvent.click(await screen.findByRole("button", { name: `Add it: ${question}` }));
  await waitFor(() => expect(h.listHabits.mock.calls.length).toBeGreaterThan(reads + 1));
  expect(h.success).not.toHaveBeenCalledWith("Added to your tasks", expect.anything());
});

it("asks for a unit only where one is needed, and explains an empty or missing habit", async () => {
  h.data = { habits: [], suggestions: [] };
  const list = show(<HabitsScreen />);
  expect(await screen.findByText(/What would you like to do more often/)).toBeVisible();
  list.unmount();
  h.params = { id: "unknown" };
  const missing = show(<HabitEditorScreen />);
  expect(await screen.findByText("This habit is unavailable.")).toBeVisible();
  missing.unmount();
  const draft = { ...habitDraft(), name: "Run" };
  expect(newHabit(walk, { ...draft, kind: "quantity", unit: " miles " }).unit).toBe("miles");
  expect(newHabit(walk, { ...draft, kind: "count", unit: "" }).unit).toBeNull();
});

it("opens the habit list after a save when the form was the tab's first page", async () => {
  h.history = false;
  h.createHabit.mockResolvedValue(habit());
  show(<HabitEditorScreen />);
  fireEvent.change(screen.getByLabelText("Habit"), { target: { value: "Walk" } });
  fireEvent.click(screen.getByRole("button", { name: "Add habit" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/tasks/habits"));
  expect(h.back).not.toHaveBeenCalled();
});

it("creates a habit from its name and target, and says when a new target starts", async () => {
  h.createHabit.mockResolvedValue(habit());
  const { unmount } = show(<HabitEditorScreen />);
  fireEvent.change(screen.getByLabelText("Habit"), { target: { value: "Walk" } });
  fireEvent.click(screen.getByRole("button", { name: "Add habit" }));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.createHabit).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Walk", daysPerWeek: 3, kind: "yes_no", unit: null }),
  );
  unmount();
  h.params = { id: walk };
  h.updateHabit.mockResolvedValue(habit({ nextDaysPerWeek: 5 }));
  show(<HabitEditorScreen />);
  fireEvent.change(await screen.findByLabelText("Habit"), { target: { value: "Long walk" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(h.success).toHaveBeenLastCalledWith(
      "Saved. The new target starts Monday.",
      expect.anything(),
    ),
  );
  expect(h.updateHabit).toHaveBeenCalledWith(walk, { expectedRevision: 4, name: "Long walk" });
});

it("never describes an open day as missed", async () => {
  h.params = { id: walk };
  show(<HabitEditorScreen />);
  await screen.findByRole("checkbox", { name: "Today" });
  expect(document.body.textContent).not.toMatch(/miss|streak|fail|late/i);
});

it("keeps drafts, amounts and suggestion copy exact", () => {
  const before = habit({ nextDaysPerWeek: 5 });
  expect(habitDraft(before).daysPerWeek).toBe(5);
  expect(habitChanges(before, { ...habitDraft(before), cue: " " })).toEqual({
    expectedRevision: 4,
    cue: null,
  });
  expect(newHabit(walk, { ...habitDraft(), name: "Run", kind: "duration", unit: "x" }).unit).toBe(
    null,
  );
  expect(["", "0", "-2", "abc", "1,200", "2.5"].map(parseAmount)).toEqual([
    null,
    null,
    null,
    null,
    1200,
    2.5,
  ]);
  expect(
    suggestionCopy({
      habitId: walk,
      weekStart: "2026-12-14",
      evidence: "e",
      name: "Walk",
      completed: 1,
      daysPerWeek: 3,
      startsAt: "2026-12-17T23:00:00.000Z",
      endsAt: "2026-12-17T23:30:00.000Z",
      timeZone: "America/New_York",
    }).question,
  ).toBe("Walk Thursday at 6 PM?");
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

it("logs, pauses and archives a habit from its row", async () => {
  h.data = { habits: [habit()], suggestions: [] };
  h.updateHabit.mockResolvedValue(habit({ archived: true, revision: 5 }));
  show(<HabitsScreen />);
  const row = (await screen.findAllByRole("button", { name: /^Walk/ }))[0] as HTMLElement;
  expect(held(row)).toEqual([expect.stringMatching(/today/), "Pause habit", "Archive habit"]);
  fireEvent.click(screen.getByRole("button", { name: "Archive habit" }));
  await waitFor(() =>
    expect(h.updateHabit).toHaveBeenCalledWith(walk, { expectedRevision: 4, archived: true }),
  );
});
