// @vitest-environment jsdom
import type { Calendar, CalendarEvent, TaskWorkspaceItem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserCalendar } from "../../../test/browser-calendar";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  timezone: "America/New_York" as string | undefined,
  params: {} as { id?: string },
  foreground: undefined as undefined | ((state: string) => void),
  refreshFailed: vi.fn(),
  push: vi.fn(),
  navigate: vi.fn(),
  openURL: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  loading: vi.fn(),
  dismiss: vi.fn(),
  api: {
    listEvents: vi.fn(),
    listCalendars: vi.fn(),
    getEvent: vi.fn(),
    getWorkspaceSettings: vi.fn(),
    setCalendarSelected: vi.fn(),
    updateWorkspaceSettings: vi.fn(),
    listTaskWorkspace: vi.fn(),
    completeTask: vi.fn(),
    reopenTask: vi.fn(),
    completeReminder: vi.fn(),
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
  AppState: {
    addEventListener: (_event: string, callback: (state: string) => void) => {
      h.foreground = callback;
      return { remove: () => {} };
    },
  },
}));
vi.mock("react-native-svg", () => ({ default: "svg" }));
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("expo-router", () => ({
  router: { push: h.push, navigate: h.navigate },
  useLocalSearchParams: () => h.params,
  Stack: { Screen: () => null },
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner-a", planningTimezone: h.timezone } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: () => {} }));
vi.mock("../auth/origin", () => ({ mobileApiOrigin: "https://api.example.test" }));
vi.mock("sonner-native", () => ({
  toast: { error: h.error, success: h.success, loading: h.loading, dismiss: h.dismiss },
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name, color }: { name: string; color?: string }) => (
    <span data-icon={name} data-color={color} />
  ),
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children, onRefresh }: PropsWithChildren<{ onRefresh?: () => Promise<unknown> }>) => (
    <main>
      {onRefresh && (
        <button type="button" onClick={() => void onRefresh().catch(h.refreshFailed)}>
          Pull to refresh
        </button>
      )}
      {children}
    </main>
  ),
}));

const zone = "America/New_York";
const work = {
  id: "work",
  name: "Work",
  provider: "google",
  color: "#005be6",
  isSelected: true,
  isWritable: true,
  isPrimary: true,
  lastSyncedAt: "2026-12-09T14:41:00.000Z",
  source: {
    accountLabel: "work@example.test",
    health: { state: "ready", message: null, nextSyncAt: null, recovery: null },
    remoteCalendarId: "primary",
    syncError: null,
    syncStatus: "idle",
  },
} as unknown as Calendar;
const standup = {
  id: "standup",
  title: "Standup",
  startsAt: "2026-12-09T14:00:00.000Z",
  endsAt: "2026-12-09T14:30:00.000Z",
  allDay: false,
  provider: "google",
  calendarId: "work",
  timezone: zone,
  status: "confirmed",
  recurrence: [],
  location: null,
  conferenceUrl: null,
  url: null,
  notes: null,
} as unknown as CalendarEvent;

const projection = { deletedAt: null, readOnly: false, relevantAt: null, groupKey: "none" };
const report = {
  kind: "task",
  ...projection,
  record: {
    id: "task-1",
    title: "Send the report",
    dueAt: "2026-12-09T22:00:00.000Z",
    lifecycle: "open",
    revision: 4,
    completedAt: null,
    cancelledAt: null,
    deletedAt: null,
    estimateMinutes: null,
    priority: "medium",
    tags: [],
    listId: "inbox",
    projectId: null,
    scheduledAt: null,
    notes: null,
    why: null,
    timezone: zone,
  },
} as unknown as TaskWorkspaceItem;
const pills = {
  kind: "reminder",
  ...projection,
  record: {
    id: "reminder-1",
    title: "Take vitamins",
    dueAt: "2026-12-09T13:00:00.000Z",
    completedAt: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    priority: "medium",
    tags: [],
    notes: null,
  },
} as unknown as TaskWorkspaceItem;
const tomorrow = {
  ...report,
  record: {
    ...report.record,
    id: "task-2",
    title: "Tomorrow's task",
    dueAt: "2026-12-10T22:00:00.000Z",
  },
} as TaskWorkspaceItem;

const settings = (showTasksAndReminders: boolean, revision = 3) => ({
  workspace: "calendar",
  revision,
  preferences: { weekStartsOn: "sunday", showTasksAndReminders },
});

let client: QueryClient;
function mount(node: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
/** Day counts what is due among its all-day events, and lists it on a tap. */
const listDue = async (count: number) =>
  fireEvent.click(await screen.findByRole("button", { name: `${count} due, show` }));
const toggle = () => screen.getByRole("switch", { name: "Show tasks and reminders" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T15:00:00.000Z"));
  vi.clearAllMocks();
  h.timezone = zone;
  h.api.listEvents.mockReset().mockResolvedValue([standup]);
  h.api.listCalendars.mockReset().mockResolvedValue([work]);
  h.api.getWorkspaceSettings.mockReset().mockResolvedValue(settings(false));
  h.api.updateWorkspaceSettings
    .mockReset()
    .mockImplementation(async (_workspace, input) =>
      settings(input.preferences.showTasksAndReminders, 4),
    );
  h.api.listTaskWorkspace
    .mockReset()
    .mockResolvedValue({ items: [report, pills, tomorrow], nextCursor: null, total: 3 });
  h.api.completeReminder.mockReset().mockResolvedValue({ ...pills.record, completedAt: "x" });
  h.api.completeTask.mockReset().mockResolvedValue({ ...report.record, lifecycle: "completed" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("keeps tasks and reminders hidden while the saved choice is off, then shows the day's beside its events", async () => {
  mount(<BrowserCalendar search="?view=day" />);
  expect(await screen.findByText("Standup")).toBeVisible();
  await waitFor(() => expect(toggle()).not.toBeDisabled());
  expect(toggle()).toHaveAttribute("aria-checked", "false");
  expect(h.api.listTaskWorkspace).not.toHaveBeenCalled();
  expect(screen.queryByText("Send the report")).toBeNull();

  fireEvent.click(toggle());
  await waitFor(() => expect(toggle()).toHaveAttribute("aria-checked", "true"));
  expect(screen.queryByText("Send the report")).toBeNull();
  await listDue(2);
  expect(await screen.findByText("Send the report")).toBeVisible();
  expect(screen.getByText("Take vitamins")).toBeVisible();
  // Only items due on the day on screen.
  expect(screen.queryByText("Tomorrow's task")).toBeNull();
  expect(h.api.updateWorkspaceSettings).toHaveBeenCalledWith("calendar", {
    expectedRevision: 3,
    preferences: { showTasksAndReminders: true },
  });
  expect(h.api.listTaskWorkspace).toHaveBeenCalledWith(
    expect.objectContaining({ due: "dated", status: "open_and_completed", kind: "all" }),
  );
  // A saved display choice is silent.
  expect(h.success).not.toHaveBeenCalled();
});

it("shows them at once when the saved choice is on", async () => {
  h.api.getWorkspaceSettings.mockResolvedValue(settings(true));
  mount(<BrowserCalendar search="?view=day" />);
  await listDue(2);
  expect(await screen.findByText("Send the report")).toBeVisible();
  expect(toggle()).toHaveAttribute("aria-checked", "true");
  fireEvent.click(toggle());
  await waitFor(() => expect(screen.queryByText("Send the report")).toBeNull());
  expect(h.api.updateWorkspaceSettings).toHaveBeenCalledWith("calendar", {
    expectedRevision: 3,
    preferences: { showTasksAndReminders: false },
  });
});

it("re-reads tasks and reminders when the page is pulled to refresh", async () => {
  h.api.getWorkspaceSettings.mockResolvedValue(settings(true));
  // Agenda is the list that pulls; Day's own grid scrolls instead.
  mount(<BrowserCalendar search="?view=agenda" />);
  await screen.findByText("Send the report");
  // Completed or moved somewhere else since.
  h.api.listTaskWorkspace.mockResolvedValue({ items: [pills], nextCursor: null, total: 1 });
  fireEvent.click(screen.getByRole("button", { name: "Pull to refresh" }));
  await waitFor(() => expect(screen.queryByText("Send the report")).toBeNull());
  expect(screen.getByText("Take vitamins")).toBeVisible();
});

it("puts the choice back with one Sonner error when it cannot be saved", async () => {
  h.api.updateWorkspaceSettings.mockRejectedValue(new Error("offline"));
  mount(<BrowserCalendar search="?view=day" />);
  await screen.findByText("Standup");
  await waitFor(() => expect(toggle()).not.toBeDisabled());
  fireEvent.click(toggle());
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t show tasks and reminders", expect.anything()),
  );
  expect(toggle()).toHaveAttribute("aria-checked", "false");
  expect(screen.queryByText(/Couldn’t show/)).toBeNull();
});

it("completes and opens the same Tasks records", async () => {
  h.api.getWorkspaceSettings.mockResolvedValue(settings(true));
  mount(<BrowserCalendar search="?view=day" />);
  await listDue(2);
  await screen.findByText("Take vitamins");
  fireEvent.click(screen.getByRole("checkbox", { name: "Complete Take vitamins" }));
  await waitFor(() =>
    expect(h.api.completeReminder).toHaveBeenCalledWith(
      "reminder-1",
      true,
      "2026-12-01T00:00:00.000Z",
    ),
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Complete Send the report" }));
  await waitFor(() =>
    expect(h.api.completeTask).toHaveBeenCalledWith("task-1", { expectedRevision: 4 }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Open task: Send the report" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: { id: "task-1", kind: "task", readOnly: "0", deleted: "0" },
  });
});

it("shows them by default when the account has never chosen", async () => {
  // An older server or cache without the field falls back to the same product default.
  h.api.getWorkspaceSettings.mockResolvedValue({
    workspace: "calendar",
    revision: 0,
    preferences: { weekStartsOn: "sunday" },
  });
  mount(<BrowserCalendar search="?view=day" />);
  await listDue(2);
  expect(await screen.findByText("Send the report")).toBeVisible();
  expect(toggle()).toHaveAttribute("aria-checked", "true");
  fireEvent.click(toggle());
  await waitFor(() => expect(screen.queryByText("Send the report")).toBeNull());
  expect(h.api.updateWorkspaceSettings).toHaveBeenCalledWith("calendar", {
    expectedRevision: 0,
    preferences: { showTasksAndReminders: false },
  });
});

it("reopens a completed task and opens a read-only record as read-only", async () => {
  const finished = {
    ...report,
    record: { ...report.record, lifecycle: "completed", completedAt: "2026-12-09T12:00:00.000Z" },
  } as unknown as TaskWorkspaceItem;
  const archived = {
    ...report,
    readOnly: true,
    deletedAt: "2026-12-08T00:00:00.000Z",
    record: { ...report.record, id: "task-3", title: "Old report" },
  } as unknown as TaskWorkspaceItem;
  h.api.getWorkspaceSettings.mockResolvedValue(settings(true));
  h.api.listTaskWorkspace.mockResolvedValue({
    items: [finished, archived],
    nextCursor: null,
    total: 2,
  });
  h.api.reopenTask.mockResolvedValue({ ...report.record, lifecycle: "open", revision: 5 });
  mount(<BrowserCalendar search="?view=day" />);
  await listDue(2);
  await screen.findByText("Old report");
  fireEvent.click(screen.getByRole("button", { name: /^Open task: Old report/ }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: { id: "task-3", kind: "task", readOnly: "1", deleted: "1" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: /Send the report/ }));
  await waitFor(() => expect(h.api.reopenTask).toHaveBeenCalledWith("task-1", expect.anything()));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Task reopened", expect.anything()));
});
