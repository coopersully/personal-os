// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import {
  calendarSchema,
  calendarTodaySchema,
  defaultTodayComposition,
  type RitualOccurrence,
  type RitualState,
  resolveTodayDashboard,
  type TodayGlance,
  type TodayGlanceItem,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { PanResponder } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Platform } from "../../../test/native";
import TodayHome from "../../app/(workspaces)/index";
import type { HeaderPage } from "../../components/header-page";
import * as calendarZone from "../calendar/away";
import { createMobileQueryClient } from "../tasks/data";
import * as locationSupport from "./location-support";
import * as savedToday from "./saved-today";
import { scheduleQuestion, untilStart } from "./today";
import * as arc from "./today-arc";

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
  useGlance: vi.fn(),
  data: {} as Record<string, unknown>,
  header: undefined as HeaderPage | undefined,
  timezone: "UTC" as string | undefined,
  push: vi.fn(),
  navigate: vi.fn(),
  open: vi.fn(),
  hero: vi.fn(),
  measures: [] as ((width: number) => void)[],
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  finished: null as { month: string; title: string; line: string; seen: () => void } | null,
  openMonths: vi.fn(),
  toast: { loading: vi.fn(() => "toast-1"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  sky: {} as {
    sky: {
      source: string;
      chromeDark: boolean;
      ink: string;
      secondary: string;
      inkOnDark: boolean;
    };
    label: string;
    weather?: { temperatureF: number; condition: string };
    busy: boolean;
    requestLocation: ReturnType<typeof vi.fn>;
  },
}));
vi.mock("../finances/months-data", () => ({
  openMonths: h.openMonths,
  useMonthFinished: (enabled: boolean) => (enabled ? h.finished : null),
}));
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  const View = ({
    onLayout,
    style,
    ...props
  }: Parameters<typeof native.View>[0] & {
    style?: unknown;
    onLayout?: (event: { nativeEvent: { layout: { width: number; height: number } } }) => void;
  }) => {
    if (onLayout)
      h.measures.push((width) => onLayout({ nativeEvent: { layout: { width, height: 200 } } }));
    const flat = Object.assign({}, ...[style].flat());
    const view = <native.View {...props} />;
    return flat.maxWidth ? <div data-width={flat.maxWidth}>{view}</div> : view;
  };
  return { ...native, View, AppState: { addEventListener: () => ({ remove: () => {} }) } };
});
vi.mock("../../components/header-page", async (original) => ({
  ...(await original<typeof import("../../components/header-page")>()),
  useWorkspaceHeader: (page: HeaderPage) => {
    h.header = page;
  },
}));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => ({}),
  router: { push: h.push, navigate: h.navigate },
  Stack: { Screen: () => null },
  useFocusEffect: () => {},
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-0000000000aa" }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));
vi.mock("../rituals/device", () => ({ ritualDeviceId: async () => "device" }));
vi.mock("../auth/origin", () => ({
  mobileApiOrigin: "https://api.example.test",
  mobileAppOrigin: "https://app.example.test",
}));
vi.mock("../auth/context", () => ({
  mobileAppOrigin: "https://app.example.test",
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: h.timezone } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));
vi.mock("../../components/dashboard-ui", () => ({
  CardOptions: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/sheet-header", () => ({
  SheetHeader: ({ title, onClose }: { title: string; onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      Close {title}
    </button>
  ),
}));
vi.mock("../../components/screen", () => ({
  Screen: ({
    children,
    onScroll,
    onRefresh,
  }: PropsWithChildren<{
    onScroll?: (event: unknown) => void;
    onRefresh?: () => Promise<unknown>;
  }>) => (
    <div>
      {onRefresh && (
        <button type="button" onClick={() => void onRefresh().catch(() => {})}>
          Pull to refresh
        </button>
      )}
      {children}
      {onScroll && (
        <button
          type="button"
          onClick={() => onScroll({ nativeEvent: { contentOffset: { y: 500 } } })}
        >
          Scroll past hero
        </button>
      )}
    </div>
  ),
}));
vi.mock("../../components/workspace-header-inset", async () => {
  const { createContext } = await import("react");
  return {
    useWorkspaceHeaderInset: () => 80,
    WorkspaceHeaderInset: createContext(80),
    WorkspaceHeroVisibility: createContext({ current: h.hero }),
  };
});
vi.mock("../decisions/inbox-stack", () => ({
  InboxStack: ({ workspaces, heading }: { workspaces: string[]; heading?: string }) => (
    <p>{[heading, "stack", ...workspaces].filter(Boolean).join(" ")}</p>
  ),
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-haptics", () => ({
  impactAsync: vi.fn(async () => {}),
  notificationAsync: vi.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light" },
  NotificationFeedbackType: { Success: "success" },
}));
vi.mock("../../components/glass-surface", async () => ({
  GlassSurface: (await import("../../../test/native")).View,
}));
vi.mock("../../components/keyboard-avoiding-page", async () => ({
  KeyboardAvoidingPage: (await import("../../../test/native")).View,
}));
vi.mock("../mail/recap-sheet", () => ({
  RecapSheet: ({ close, open }: { close: () => void; open: (id: string) => void }) => (
    <div role="dialog">
      <button type="button" onClick={close}>
        Close recap
      </button>
      <button type="button" onClick={() => open("thread")}>
        Open thread
      </button>
    </div>
  ),
}));
vi.mock("./today-hero", () => ({ TodayHeroBackdrop: () => null }));
vi.mock("./sky-context", () => ({ useTodaySky: () => h.sky }));
vi.mock("./live-data", async (importOriginal) => {
  const original = await importOriginal<typeof import("./live-data")>();
  return {
    ...original,
    useTodayData: h.useGlance,
    openGlancePath: h.open,
  };
});

const item = (index: number, overrides: Partial<TodayGlanceItem> = {}): TodayGlanceItem => ({
  id: `task:${index}`,
  workspace: "tasks",
  kind: "task",
  recordId: `00000000-0000-4000-8000-00000000000${index}`,
  title: `Task ${index}`,
  context: `Due ${index}:00 PM`,
  urgency: "due_today",
  at: null,
  path: `/tasks?task=${index}`,
  action: "complete",
  reason: `Reason ${index}`,
  ...overrides,
});
function glance(overrides: Partial<TodayGlance> = {}): TodayGlance {
  return {
    version: 1,
    verdict: {
      kind: "clear",
      count: 0,
      lastCheckedAt: "2026-12-07T06:10:00Z",
      uncheckedWorkspace: null,
    },
    needsYou: [],
    checklist: [],
    nextEvent: null,
    money: null,
    handledCount: 0,
    sources: [{ workspace: "tasks", coverage: "covered", checkedAt: "2026-12-07T06:10:00Z" }],
    agentConnected: false,
    timeZone: "UTC",
    generatedAt: "2026-12-07T06:10:00Z",
    ...overrides,
  };
}
function data(value?: TodayGlance) {
  return {
    owner: "owner",
    glance: value,
    loading: false,
    loadFailed: false,
    retryLoad: vi.fn(),
    pull: vi.fn(async () => {}),
    retrySource: vi.fn(),
    complete: vi.fn(),
    toggleChecklist: vi.fn(),
    pending: false,
    decide: vi.fn(async () => ({ outcome: "unconfirmed" })),
    deciding: false,
  };
}
const noComputers = { computers: [], question: null, lately: [], asOf: "2026-12-07T07:00:00Z" };
const occurrence = {
  id: "occurrence",
  ritualId: "ritual",
  definitionRevision: 1,
  scheduledLocalDate: "2026-12-07",
  timeZone: "UTC",
  dueAt: "2026-12-07T07:00:00Z",
  expiresAt: "2026-12-07T12:00:00Z",
  definition: {
    id: "ritual",
    owner: "today",
    template: "morning",
    title: "Morning",
    enabled: true,
    trigger: "schedule",
    eventKind: null,
    time: "07:00",
    windowEnds: "next_ritual",
    notify: true,
    liveActivity: true,
    timeZone: "UTC",
    revision: 1,
    enabledAt: "2026-11-01T00:00:00Z",
    steps: [
      { id: "water", label: "Drink water", kind: "checkbox" },
      { id: "plan", label: "Pick one thing", kind: "checkbox" },
    ],
  },
  status: "pending",
  revision: 2,
  settledAt: null,
  responses: [],
  actions: [],
} satisfies RitualOccurrence;
const ritual = (current: RitualOccurrence | null): RitualState => ({
  definitions: [],
  current,
  serverNow: "2026-12-07T08:00:00Z",
  streakCount: 4,
  syncStatus: "saved",
});

const noMail = { filed: 0, archived: 0, snoozed: 0, drafted: 0 };
const clients: QueryClient[] = [];
function mount(client = new QueryClient()) {
  client.setDefaultOptions({ queries: { retry: false } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <TodayHome />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  h.useGlance.mockImplementation(() => h.data);
  h.measures = [];
  // The verdict names the day relative to now; only Date is faked so waitFor keeps real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T08:00:00Z"));
  h.timezone = "UTC";
  h.sky = {
    sky: { source: "time", chromeDark: true, ink: "white", secondary: "white", inkOnDark: true },
    label: "Time-based sky",
    busy: false,
    requestLocation: vi.fn(),
  };
  h.data = data(glance());
  h.api = {
    getTodayDashboard: vi.fn(async () =>
      resolveTodayDashboard("2026-12-07", 5, {}, defaultTodayComposition, false),
    ),
    getCurrentRitual: vi.fn(async () => ritual(null)),
    getTodayGlance: vi.fn(async () => glance()),
    recordRitualAction: vi.fn(async () => ({
      outcome: "applied",
      state: ritual({ ...occurrence, status: "skipped" }),
    })),
    saveRitualResponse: vi.fn(async () => ritual(occurrence)),
    getMailRecap: vi.fn(async () => ({ counts: { ...noMail } })),
    listComputers: vi.fn(async () => noComputers),
    getCloudStorage: vi.fn(async () => ({ accounts: [], questions: [], changes: [] })),
    listTasksAgentItems: vi.fn(async () => ({ items: [] })),
    listCalendarAgentEvents: vi.fn(async () => ({ events: [] })),
    undoTasksAgentItem: vi.fn(async () => ({})),
    undoCalendarAgentEvent: vi.fn(async () => ({})),
  };
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});

it("opens timezone settings before rendering the briefing", () => {
  h.timezone = undefined;
  mount();
  fireEvent.click(screen.getByRole("button", { name: /Set your timezone/ }));
  expect(h.push).toHaveBeenCalledWith("/settings");
  expect(screen.queryByText("Needs you")).toBeNull();
});

it.each([
  [
    { kind: "needs_you", count: 2, lastCheckedAt: null, uncheckedWorkspace: null },
    "A few things are waiting in your workspaces.",
  ],
  [
    { kind: "clear", count: 0, lastCheckedAt: "2026-12-07T06:10:00Z", uncheckedWorkspace: null },
    "Nothing needs you today.",
  ],
  [
    { kind: "stale", count: 1, lastCheckedAt: "2026-12-07T06:10:00Z", uncheckedWorkspace: null },
    "A few things are waiting in your workspaces.",
  ],
  [
    { kind: "stale", count: 0, lastCheckedAt: "2026-12-06T06:10:00Z", uncheckedWorkspace: null },
    "Nothing needs you so far.",
  ],
  [
    { kind: "not_set_up", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
    "Set up a workspace to start your briefing",
  ],
  [
    { kind: "no_access", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
    "nohmi can't see your workspaces from here",
  ],
] as const)("titles %j with what the day needs, never a check time", (verdict, line) => {
  h.data = data(glance({ verdict }));
  mount();
  expect(screen.getByRole("heading", { name: line })).toBeVisible();
  expect(screen.queryByText(/last checked/i)).toBeNull();
});

it("sets the page in a centered column with its date once it is wide enough", async () => {
  const { container } = mount();
  await waitFor(() => expect(h.api.getTodayDashboard).toHaveBeenCalled());
  await act(async () => {});
  const column = () => container.querySelector('[data-width="1040"]');
  expect(column()).toBeNull();
  expect(screen.queryByText(/Monday, December 7/)).toBeNull();
  // Both the page and its hero report their size; only the page's decides the layout.
  act(() => {
    for (const measure of h.measures.slice()) measure(1000);
  });
  expect(column()).not.toBeNull();
  expect(screen.getByText(/Monday, December 7/)).toBeVisible();
  act(() => {
    for (const measure of h.measures.slice()) measure(600);
  });
  expect(column()).toBeNull();
});

it("shows at most five needs-you rows, each opening its record or completing in place", () => {
  const rows = Array.from({ length: 6 }, (_, index) => item(index + 1));
  h.data = data(
    glance({
      verdict: { kind: "needs_you", count: 8, lastCheckedAt: null, uncheckedWorkspace: null },
      needsYou: rows,
    }),
  );
  mount();
  expect(screen.getAllByRole("button", { name: /^Task \d, Due/ })).toHaveLength(5);
  expect(screen.queryByText("Task 6")).toBeNull();
  expect(screen.getByText("3 more in your workspaces")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Task 1, Due 1:00 PM" }));
  expect(h.open).toHaveBeenCalledWith("/tasks?task=1");
  fireEvent.click(screen.getByRole("checkbox", { name: "Complete Task 2" }));
  expect(h.data.complete).toHaveBeenCalledWith(rows[1]);
});

it("opens each workspace that holds the rows it could not list", () => {
  const verdict = { kind: "needs_you", count: 6, lastCheckedAt: null, uncheckedWorkspace: null };
  h.data = data(
    glance({
      verdict: verdict as TodayGlance["verdict"],
      needsYou: [item(1)],
      more: [
        { workspace: "mail", count: 3 },
        { workspace: "tasks", count: 2 },
      ],
    }),
  );
  mount();
  expect(screen.queryByText(/more in your workspaces/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "3 more in Mail" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/mail");
  fireEvent.click(screen.getByRole("button", { name: "2 more in Tasks" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks?view=today");
});

it("hides agent-only reasons and the decision stack until an agent is connected", async () => {
  const decision = item(9, {
    kind: "decision",
    workspace: "calendar",
    action: "yes_no",
    urgency: "decision",
    title: "Dentist",
    context: "Move to Tue 3:00 PM?",
    reason: "Clears your morning",
    path: "/reviews",
  });
  const rows = [item(1, { action: "open", workspace: "mail" }), decision];
  h.data = data(glance({ needsYou: rows }));
  const view = mount();
  expect(screen.getByText("Task 1")).toBeVisible();
  expect(screen.queryByText(/Reason 1/)).toBeNull();
  expect(screen.queryByText("Decisions")).toBeNull();
  expect(screen.queryByText("Dentist")).toBeNull();
  expect(screen.queryByRole("checkbox", { name: "Complete Task 1" })).toBeNull();
  view.unmount();

  h.data = data(glance({ needsYou: rows, agentConnected: true }));
  mount();
  expect(screen.getByText(/Reason 1/)).toBeVisible();
  // VoiceOver hears the agent's reason with the row, not only sighted readers.
  expect(screen.getByRole("button", { name: "Task 1, Due 1:00 PM" })).toHaveAttribute(
    "aria-description",
    "Reason 1",
  );
  expect(screen.getByRole("heading", { name: "Decisions" })).toBeVisible();
  expect(screen.getByText(/^Clears your morning/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /^Yes: Dentist/ }));
  expect(h.data.decide).toHaveBeenCalledWith(decision, "accept");
  // An unconfirmed answer is one Sonner error and the card comes back.
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t confirm this decision. You can retry.", {
      id: "toast-1",
    }),
  );
  expect(screen.queryByText(/Couldn’t confirm/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^No: Dentist/ }));
  expect(h.data.decide).toHaveBeenLastCalledWith(decision, "decline");
  (h.data.decide as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
    outcome: "applied",
    title: "Schedule updated",
  });
  await waitFor(() => expect(screen.getByRole("button", { name: /^Yes: Dentist/ })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: /^Yes: Dentist/ }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Schedule updated", { id: "toast-1" }),
  );
  expect(screen.queryByText("Dentist")).toBeNull();
  expect(screen.queryByText("Schedule updated")).toBeNull();
});

it("checks daily-checklist items in place without inline result copy", () => {
  const checklist = [
    {
      id: "task:a",
      recordId: "a",
      kind: "task" as const,
      title: "Water plants",
      done: false,
      path: "/tasks?task=a",
    },
    {
      id: "reminder:b",
      recordId: "b",
      kind: "reminder" as const,
      title: "Vitamins",
      done: true,
      path: "/tasks?reminder=b",
    },
  ];
  h.data = data(glance({ checklist }));
  mount();
  expect(screen.getByRole("heading", { name: "Daily checklist" })).toBeVisible();
  const done = screen.getByRole("checkbox", { name: "Reopen Vitamins" });
  expect(done).toHaveAttribute("aria-checked", "true");
  fireEvent.click(screen.getByRole("checkbox", { name: "Complete Water plants" }));
  expect(h.data.toggleChecklist).toHaveBeenCalledWith(checklist[0]);
  fireEvent.click(done);
  expect(h.data.toggleChecklist).toHaveBeenLastCalledWith(checklist[1]);
  expect(screen.queryByText(/completed|reopened|undo/i)).toBeNull();
});

it("shows a record once: Needs you wins over the daily checklist", () => {
  const due = item(1);
  const checklist = [
    {
      id: "task:dup",
      recordId: due.recordId,
      kind: "task" as const,
      title: "Task 1",
      done: false,
      path: due.path,
    },
    {
      id: "task:c",
      recordId: "c",
      kind: "task" as const,
      title: "Stretch",
      done: false,
      path: "/tasks?task=c",
    },
  ];
  h.data = data(
    glance({
      verdict: { kind: "needs_you", count: 1, lastCheckedAt: null, uncheckedWorkspace: null },
      needsYou: [due],
      checklist,
    }),
  );
  mount();
  expect(screen.getAllByRole("checkbox", { name: "Complete Task 1" })).toHaveLength(1);
  const list = screen.getByRole("heading", { name: "Daily checklist" }).parentElement?.parentElement
    ?.parentElement as HTMLElement;
  expect(within(list).queryByText("Task 1")).toBeNull();
  expect(within(list).getByText("Stretch")).toBeVisible();
  // A checklist made only of Needs you records is not shown at all.
  cleanup();
  h.data = data(glance({ needsYou: [due], checklist: [checklist[0] as (typeof checklist)[0]] }));
  mount();
  expect(screen.queryByRole("heading", { name: "Daily checklist" })).toBeNull();
});

it("disables the check while a write is pending, matching the Tasks row", () => {
  h.data = { ...data(glance({ needsYou: [item(1)] })), pending: true };
  mount();
  expect(screen.getByRole("checkbox", { name: "Complete Task 1" })).toBeDisabled();
});

it("shows only the next event with its leave-by time and links to Calendar", () => {
  const event = {
    recordId: "event",
    title: "Lunch with Dana",
    startsAt: "2026-12-07T12:00:00Z",
    endsAt: "2026-12-07T13:00:00Z",
    location: "Cafe",
    leaveBy: "2026-12-07T11:40:00Z",
    path: "/calendar?event=event",
  };
  h.data = data(glance({ nextEvent: event }));
  const view = mount();
  expect(screen.getByRole("heading", { name: "Lunch with Dana at 12:00." })).toBeVisible();
  fireEvent.click(
    screen.getByRole("button", { name: "Lunch with Dana, Cafe · leave by 11:40, 12:00" }),
  );
  expect(h.open).toHaveBeenCalledWith("/calendar?event=event");
  view.unmount();
  h.data = data(
    glance({
      tomorrowEvent: { ...event, title: "Standup", leaveBy: null, location: null },
    }),
  );
  mount();
  expect(screen.queryByRole("heading", { name: "Coming up" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Tomorrow" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Standup, 12:00" })).toBeVisible();
});

it("lists what was handled as real rows, with Undo where it can be taken back", async () => {
  h.api.getMailRecap.mockResolvedValue({ counts: { ...noMail, filed: 9, archived: 3 } });
  h.api.listTasksAgentItems.mockResolvedValue({
    items: [
      {
        id: "closed",
        kind: "close_out",
        status: "closed",
        taskId: "t1",
        title: "Book the vet",
        reason: "Done",
        evidence: { summary: "The vet confirmed Thursday" },
        createdAt: "2026-12-07T07:00:00Z",
      },
      {
        id: "old",
        kind: "close_out",
        status: "closed",
        taskId: null,
        title: "Yesterday’s",
        reason: "",
        evidence: null,
        createdAt: "2026-12-06T07:00:00Z",
      },
    ],
  });
  h.api.listCalendarAgentEvents.mockResolvedValue({
    events: [
      {
        id: "added",
        eventId: "e1",
        status: "added",
        title: "Vet",
        startsAt: "2026-12-10T15:00:00Z",
        createdAt: "2026-12-07T07:30:00Z",
      },
      {
        id: "gone",
        eventId: null,
        status: "undone",
        title: "Undone",
        startsAt: "2026-12-10T15:00:00Z",
        createdAt: "2026-12-07T07:30:00Z",
      },
    ],
  });
  h.data = data(glance({ handledCount: 14, agentConnected: true }));
  mount();
  expect(await screen.findByRole("heading", { name: "Handled for you" })).toBeVisible();
  expect(screen.queryByText(/Yesterday’s|Undone/)).toBeNull();
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Closed “Book the vet”, The vet confirmed Thursday",
    }),
  );
  expect(h.open).toHaveBeenLastCalledWith("/tasks?task=t1");
  fireEvent.click(await screen.findByRole("button", { name: "Added “Vet”, Thu, Dec 10, 3:00 PM" }));
  expect(h.open).toHaveBeenLastCalledWith("/calendar?event=e1");

  // Mail’s work opens its recap in place.
  fireEvent.click(await screen.findByRole("button", { name: /^12 emails handled, / }));
  fireEvent.click(screen.getByRole("button", { name: "Close recap" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^12 emails handled, / }));
  fireEvent.click(screen.getByRole("button", { name: "Open thread" }));
  expect(h.open).toHaveBeenLastCalledWith("/mail?thread=thread");

  fireEvent.click(screen.getByRole("button", { name: "Undo closing Book the vet" }));
  expect(screen.getByRole("button", { name: "Undo closing Book the vet" })).toBeDisabled();
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Reopened Book the vet", { id: "toast-1" }),
  );
  expect(h.api.undoTasksAgentItem).toHaveBeenCalledExactlyOnceWith("closed");
  h.api.undoCalendarAgentEvent.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Undo adding Vet" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t undo", {
      id: "toast-1",
      description: "It may have changed. Refresh and try again.",
    }),
  );
  expect(screen.queryByText(/Couldn’t undo|Reopened/)).toBeNull();
});

it("leaves out Handled for you when there is nothing to list", async () => {
  h.data = data(glance({ handledCount: 2 }));
  mount();
  await waitFor(() => expect(h.api.getMailRecap).toHaveBeenCalled());
  expect(screen.queryByText(/Handled for you/)).toBeNull();
  // Agents’ work is only asked for once one is connected.
  expect(h.api.listTasksAgentItems).not.toHaveBeenCalled();
});

it("raises one alert at a time for a source that fell behind, and the X puts it away", () => {
  h.data = data(
    glance({
      verdict: {
        kind: "stale",
        count: 0,
        lastCheckedAt: "2026-12-07T06:10:00Z",
        uncheckedWorkspace: null,
      },
      sources: [
        { workspace: "tasks", coverage: "covered", checkedAt: "2026-12-07T06:10:00Z" },
        { workspace: "mail", coverage: "not_connected", checkedAt: null },
        { workspace: "finances", coverage: "failed", checkedAt: null },
        { workspace: "calendar", coverage: "stale", checkedAt: "2026-12-07T06:10:00Z" },
      ],
    }),
  );
  const view = mount();
  expect(screen.getByRole("heading", { name: "Nothing needs you so far." })).toBeVisible();
  const alert = screen.getByRole("group", { name: "Couldn’t check Finances" });
  expect(within(alert).getByText("New charges may be missing from today.")).toBeVisible();
  // The likelier answer sits at the bottom right, after the other one.
  expect(
    within(alert)
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? button.textContent),
  ).toEqual(["Open Finances", "Try again", "Dismiss: Couldn’t check Finances"]);
  fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
  expect(h.data.retrySource).toHaveBeenCalledWith("finances");
  fireEvent.click(within(alert).getByRole("button", { name: "Open Finances" }));
  expect(h.navigate).toHaveBeenCalledWith("/finances");
  expect(screen.queryByText(/Calendar stopped/)).toBeNull();
  fireEvent.click(within(alert).getByRole("button", { name: /^Dismiss/ }));
  expect(screen.queryByText("Couldn’t check Finances")).toBeNull();
  const next = screen.getByRole("group", { name: "Calendar stopped updating at 6:10" });
  fireEvent.click(within(next).getByRole("button", { name: /^Dismiss/ }));
  expect(screen.queryByText(/stopped updating/)).toBeNull();
  view.unmount();
  // It stays away for this trouble after a revisit. Nothing nags about a workspace not in use.
  mount();
  expect(screen.queryByText(/stopped updating|Couldn’t check|Add Mail/)).toBeNull();
  // Once the source recovers, its next failure is new trouble.
  cleanup();
  h.data = data(
    glance({ sources: [{ workspace: "finances", coverage: "covered", checkedAt: null }] }),
  );
  mount();
  cleanup();
  h.data = data(
    glance({ sources: [{ workspace: "finances", coverage: "failed", checkedAt: null }] }),
  );
  mount();
  expect(screen.getByRole("group", { name: "Couldn’t check Finances" })).toBeVisible();
});

it("says when what was handled could not be read, and reads it again on request", async () => {
  h.api.getMailRecap.mockRejectedValueOnce(new Error("offline"));
  h.data = data(glance({ handledCount: 2 }));
  mount();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t check everything that was handled", {
      id: "today-handled-owner",
      action: { label: "Retry", onClick: expect.any(Function) },
    }),
  );
  h.api.getMailRecap.mockResolvedValue({ counts: { ...noMail, filed: 2 } });
  await act(async () => h.toast.error.mock.lastCall?.[1]?.action?.onClick());
  expect(await screen.findByRole("button", { name: /^2 emails handled, / })).toBeVisible();
  // Pulling to refresh reads it again too.
  h.api.getMailRecap.mockResolvedValue({ counts: { ...noMail, filed: 5 } });
  fireEvent.click(screen.getByText("Pull to refresh"));
  expect(await screen.findByRole("button", { name: /^5 emails handled, / })).toBeVisible();
});

it("offers the workspaces to add only while nothing is set up", () => {
  h.data = data(
    glance({
      verdict: { kind: "not_set_up", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
      sources: [{ workspace: "mail", coverage: "not_connected", checkedAt: null }],
    }),
  );
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Add Mail" }));
  expect(h.push).toHaveBeenCalledWith("/settings/mail");
});

it("pulls to refresh through the glance and keeps an initial failure bounded and honest", () => {
  mount();
  fireEvent.click(screen.getByText("Pull to refresh"));
  expect(h.data.pull).toHaveBeenCalledOnce();
  cleanup();
  h.data = { ...data(undefined), loadFailed: true };
  mount();
  expect(screen.getByRole("heading", { name: "Good morning" })).toBeVisible();
  expect(screen.getByText("nohmi couldn’t check your day yet.")).toBeVisible();
  const alert = screen.getByRole("group", { name: "Today couldn’t load" });
  expect(within(alert).getByText(/This doesn’t mean you’re clear/)).toBeVisible();
  expect(screen.queryByRole("progressbar")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(h.data.retryLoad).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Scroll past hero"));
  expect(h.hero).toHaveBeenLastCalledWith(false, true);
});

const ritualCard = () => screen.findByRole("button", { name: /^Morning\. / });

it("rests a due ritual as a card that never opens by itself, and skips in one tap", async () => {
  h.api.getCurrentRitual.mockResolvedValue(ritual(occurrence));
  h.data = data(
    glance({
      verdict: { kind: "needs_you", count: 1, lastCheckedAt: null, uncheckedWorkspace: null },
      needsYou: [item(1)],
    }),
  );
  mount();
  const card = await ritualCard();
  // The streak is a quiet number: no warnings and no week strip.
  expect(screen.getByText("Morning · 4-day streak")).toBeVisible();
  expect(screen.getByRole("heading", { name: "“Task 1” is due." })).toBeVisible();
  expect(screen.getByText("Task 1")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(/lose|break|warning/i)).toBeNull();

  fireEvent.click(card);
  // No confirmation, one toast with Undo.
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Skip today" }));
  await waitFor(() =>
    expect(h.api.recordRitualAction).toHaveBeenCalledExactlyOnceWith(
      "occurrence",
      expect.objectContaining({ kind: "skip", deviceId: "device", expectedRevision: 2 }),
    ),
  );
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Morning skipped", {
      id: "toast-1",
      action: { label: "Undo", onClick: expect.any(Function) },
    }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(/skipped/)).toBeNull();
  await waitFor(() => expect(screen.queryByRole("button", { name: /^Morning\. / })).toBeNull());
});

it("rests the due ritual last in the header: under the title, above everything else", async () => {
  h.api.getCurrentRitual.mockResolvedValue(ritual(occurrence));
  const decision = item(9, {
    kind: "decision",
    workspace: "calendar",
    action: "yes_no",
    urgency: "decision",
    title: "Dentist",
    path: "/reviews",
  });
  h.data = data(
    glance({
      verdict: { kind: "needs_you", count: 2, lastCheckedAt: null, uncheckedWorkspace: null },
      needsYou: [item(1), decision],
      agentConnected: true,
    }),
  );
  mount();
  const card = await ritualCard();
  const follows = (first: Node, second: Node) =>
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING;
  expect(follows(screen.getByRole("heading", { name: "“Task 1” is due." }), card)).toBeTruthy();
  for (const name of ["Decisions", "Needs you"])
    expect(follows(card, screen.getByRole("heading", { name }))).toBeTruthy();
});

it("still rests the due ritual when the glance fails to load", async () => {
  h.api.getCurrentRitual.mockResolvedValue(ritual(occurrence));
  h.data = { ...data(undefined), loadFailed: true };
  mount();
  expect(await ritualCard()).toBeVisible();
  expect(screen.getByRole("group", { name: "Today couldn’t load" })).toBeVisible();
});

it("saves ritual answers one at a time at the latest revision and reapplies once after a conflict", async () => {
  const at = (revision: number, responses: RitualOccurrence["responses"] = []) =>
    ritual({ ...occurrence, revision, responses });
  h.api.getCurrentRitual.mockResolvedValue(at(2));
  let release: (() => void) | undefined;
  h.api.saveRitualResponse
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(at(3));
        }),
    )
    .mockRejectedValueOnce(
      new ApiClientError({ code: "conflict", message: "This ritual changed.", status: 409 }),
    )
    .mockResolvedValueOnce(at(6));
  mount();
  fireEvent.click(await ritualCard());
  const sheet = screen.getByRole("dialog");
  for (const step of within(sheet).getAllByRole("checkbox")) fireEvent.click(step);
  await waitFor(() => expect(h.api.saveRitualResponse).toHaveBeenCalledOnce());
  // Another device moved the occurrence on before the second answer reached the server.
  h.api.getCurrentRitual.mockResolvedValue(at(5));
  await act(async () => release?.());
  await waitFor(() => expect(h.api.saveRitualResponse).toHaveBeenCalledTimes(3));
  const revisions = h.api.saveRitualResponse.mock.calls.map(
    (call) => (call[2] as { expectedRevision: number }).expectedRevision,
  );
  expect(revisions).toEqual([2, 3, 5]);
  expect(h.api.saveRitualResponse.mock.calls[2]?.[1]).toBe("plan");
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("reapplies finishing early once at the reread revision after a conflict", async () => {
  const definition = {
    ...occurrence.definition,
    steps: [...occurrence.definition.steps, { id: "note", label: "Note", kind: "short_text" }],
  } satisfies RitualOccurrence["definition"];
  const answered = {
    ...occurrence,
    definition,
    responses: occurrence.definition.steps.map((step, index) => ({
      id: `r${index}`,
      requestId: "00000000-0000-4000-8000-0000000000ab",
      stepId: step.id,
      value: true,
      submitted: true,
      observedAt: "2026-12-07T08:00:00Z",
      recordedAt: "2026-12-07T08:00:00Z",
    })),
  } satisfies RitualOccurrence;
  h.api.getCurrentRitual.mockResolvedValue(ritual(answered));
  h.api.recordRitualAction
    .mockResolvedValueOnce({ outcome: "conflict", state: ritual({ ...answered, revision: 4 }) })
    .mockResolvedValueOnce({
      outcome: "applied",
      state: ritual({ ...answered, revision: 5, status: "completed" }),
    });
  mount();
  fireEvent.click(await ritualCard());
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Finish here" }));
  await waitFor(() =>
    expect(within(screen.getByRole("dialog")).getByText("Morning done")).toBeVisible(),
  );
  const revisions = h.api.recordRitualAction.mock.calls.map(
    (call) => (call[1] as { expectedRevision: number }).expectedRevision,
  );
  expect(revisions).toEqual([2, 4]);
});

it("says once on the page when the ritual cannot be read", async () => {
  h.api.getCurrentRitual.mockRejectedValue(new Error("offline"));
  mount();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t check your check-in",
      expect.objectContaining({ id: "today-ritual-owner", action: expect.any(Object) }),
    ),
  );
  expect(h.toast.error).toHaveBeenCalledOnce();
  expect(screen.getAllByText("Couldn’t check your check-in")).toHaveLength(1);
});

it("shows no ritual card when nothing is due", async () => {
  mount();
  await waitFor(() => expect(h.api.getCurrentRitual).toHaveBeenCalled());
  expect(screen.queryByRole("button", { name: /^Morning\. / })).toBeNull();
  expect(screen.queryByText(/check-in/)).toBeNull();
});

it.each([
  { owner: "owner", agentConnected: true },
  { owner: "other", agentConnected: true },
  { owner: "owner", agentConnected: false },
  { owner: "other", agentConnected: false },
])(
  "keeps last-card Undo scoped to the answering account after refresh ($owner, connected $agentConnected)",
  async ({ owner, agentConnected }) => {
    const proposal = item(9, {
      kind: "decision",
      action: "yes_no",
      urgency: "decision",
      title: "Dentist",
      path: "/reviews",
      decisionRevision: "1",
    });
    const reopened = { ...proposal, decisionRevision: "3" };
    const pending = Promise.withResolvers<{
      outcome: "applied";
      title: string;
      undo: () => Promise<"undone">;
    }>();
    const decide = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ outcome: "unconfirmed" });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clients.push(client);
    const display = (needsYou: TodayGlanceItem[], account = "owner", connected = true) => {
      h.data = { ...data(glance({ needsYou, agentConnected: connected })), owner: account, decide };
      return (
        <QueryClientProvider client={client}>
          <TodayHome />
        </QueryClientProvider>
      );
    };
    const view = render(display([proposal]));
    const undo = vi.fn(async () => {
      view.rerender(display([reopened]));
      return "undone" as const;
    });
    fireEvent.click(screen.getByRole("button", { name: /^Yes: Dentist/ }));
    // The answer waits for the glance reread, which can remove the last card first.
    // An unreadable agent directory must hide even a proposal still present in the response.
    view.rerender(display(agentConnected ? [] : [proposal], "owner", agentConnected));
    expect(screen.queryByText("Decisions")).toBeNull();
    expect(screen.queryByText("Dentist")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Yes: Dentist/ })).toBeNull();
    await act(async () => pending.resolve({ outcome: "applied", title: "Schedule updated", undo }));
    expect(h.toast.success).toHaveBeenCalledWith("Schedule updated", {
      id: "toast-1",
      action: { label: "Undo", onClick: expect.any(Function) },
    });
    expect(screen.queryByText(/Schedule updated|Undo/)).toBeNull();
    const toast = h.toast.success.mock.lastCall?.[1] as
      | { action: { onClick: () => void } }
      | undefined;
    if (!toast) throw new Error("Expected a decision toast");
    if (owner === "other") view.rerender(display([proposal], owner));
    await act(async () => toast.action.onClick());
    if (owner === "other") {
      expect(undo).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: /^Yes: Dentist/ })).toBeEnabled();
      return;
    }
    expect(undo).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /^No: Dentist/ }));
    expect(decide).toHaveBeenLastCalledWith(reopened, "decline");
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  },
);

it("keeps the reopened proposal visible when the previous revision settles late", async () => {
  const proposal = item(9, {
    kind: "decision",
    workspace: "calendar",
    action: "yes_no",
    urgency: "decision",
    title: "Dentist",
    path: "/reviews",
    decisionRevision: "1",
  });
  const reopened = { ...proposal, decisionRevision: "3" };
  const pending = Promise.withResolvers<{ outcome: "applied"; title: string }>();
  const decide = vi
    .fn()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue({ outcome: "unconfirmed" });
  const display = (row: TodayGlanceItem) => {
    h.data = { ...data(glance({ needsYou: [row], agentConnected: true })), decide };
    return <TodayHome />;
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const gestures = vi.spyOn(PanResponder, "create");
  const view = render(display(proposal), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  const release = gestures.mock.calls.at(-1)?.[0].onPanResponderRelease;
  gestures.mockRestore();
  if (!release) throw Error("Missing schedule swipe");
  fireEvent.click(screen.getByRole("button", { name: /^Yes: Dentist/ }));
  view.rerender(display(reopened));
  await act(async () => pending.resolve({ outcome: "applied", title: "Schedule updated" }));
  await act(async () => release({} as never, { dx: 120, dy: 0 } as never));
  expect(decide).toHaveBeenCalledExactlyOnceWith(proposal, "accept");
  expect(screen.getByRole("button", { name: /^No: Dentist/ })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: /^No: Dentist/ }));
  expect(decide).toHaveBeenLastCalledWith(reopened, "decline");
});

it("counts a stack of decisions and shows only the top one's own words", () => {
  const decision = (index: number) =>
    item(index, {
      kind: "decision",
      workspace: "calendar",
      action: "yes_no",
      urgency: "decision",
      title: `Proposal ${index}`,
      context: "",
      reason: "",
      path: "/reviews",
    });
  h.data = data(glance({ needsYou: [decision(1), decision(2)], agentConnected: true }));
  mount();
  expect(screen.getByRole("heading", { name: "Decisions" })).toBeVisible();
  expect(screen.getByText("1 of 2")).toBeVisible();
  expect(screen.getByRole("button", { name: /^Yes: Proposal 1/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Yes: Proposal 2/ })).toBeNull();
});

it("asks about a computer in the same stack, and keeps the day's own title when there is one", async () => {
  const question = {
    kind: "clear" as const,
    computerId: "mini",
    computerName: "Mac Mini",
    id: "room:mini",
    title: "Clear 23 GB of old game backups?",
    detail: "12 GB is left.",
    yes: "Clear 23 GB",
    no: "Keep them",
    files: false,
  };
  const overview = { computers: [], question, lately: [], asOf: "2026-12-07T08:00:00Z" };
  h.api.listComputers = vi.fn(async () => overview);
  h.api.answerComputerQuestion = vi.fn(async () => ({ ...overview, question: null }));
  h.data = data(glance({ day: { sentence: "A free day until dinner.", refs: [] } } as never));
  mount();
  expect(await screen.findByRole("button", { name: /Clear 23 GB: / })).toBeVisible();
  expect(screen.getByRole("heading", { name: "A free day until dinner." })).toBeVisible();
  cleanup();
  h.data = data(glance());
  mount();
  expect(
    await screen.findByRole("heading", { name: "One question, about the Mac Mini." }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Clear 23 GB: / }));
  await waitFor(() =>
    expect(h.api.answerComputerQuestion).toHaveBeenCalledWith({ id: "room:mini", answer: "yes" }),
  );
  expect(await screen.findByRole("heading", { name: "Nothing needs you today." })).toBeVisible();
});

it("asks about cloud storage last, and names what a quiet day is about", async () => {
  const question = (kind: "empty_trash" | "stop_paying", provider: "google" | "dropbox") => ({
    accountId: provider,
    kind,
    provider,
    title: `About ${provider}?`,
    reason: "It costs money.",
    yesLabel: "Open it",
    noLabel: "Leave it",
    url: "https://example.com/storage",
    batchId: null,
  });
  const storage = (questions: ReturnType<typeof question>[]) => ({
    accounts: [],
    questions,
    changes: [],
    available: [],
    googleAddresses: [],
  });
  const google = question("empty_trash", "google");
  const show = (questions: ReturnType<typeof question>[]) => {
    cleanup();
    h.api.getCloudStorage = vi.fn(async () => storage(questions));
    h.data = data(glance());
    mount();
  };
  h.api.listComputers = vi.fn(async () => ({
    computers: [],
    question: null,
    lately: [],
    asOf: "2026-12-07T08:00:00Z",
  }));
  show([google, question("stop_paying", "dropbox")]);
  expect(
    await screen.findByRole("heading", { name: "2 questions, about your storage." }),
  ).toBeVisible();
  show([google]);
  expect(await screen.findByRole("heading", { name: "One question, about Google." })).toBeVisible();
  h.api.answerCloudQuestion = vi.fn(async () => storage([]));
  fireEvent.click(screen.getByRole("button", { name: /^Leave it: / }));
  await waitFor(() =>
    expect(h.api.answerCloudQuestion).toHaveBeenCalledWith("google", {
      kind: "empty_trash",
      yes: false,
    }),
  );
  expect(await screen.findByRole("heading", { name: "Nothing needs you today." })).toBeVisible();
});

it("stacks decisions beyond the first five needs and counts only what is left out", () => {
  const choices = [6, 7].map((index) =>
    item(index, {
      kind: "decision",
      action: "yes_no",
      urgency: "decision",
      title: `Proposal ${index}`,
      path: "/reviews",
    }),
  );
  h.data = data(
    glance({
      needsYou: [1, 2, 3, 4, 5].map((index) => item(index)),
      decisions: choices,
      agentConnected: true,
      verdict: { kind: "needs_you", count: 9, lastCheckedAt: null, uncheckedWorkspace: null },
    }),
  );
  mount();
  expect(screen.getByRole("heading", { name: "Decisions" })).toBeVisible();
  expect(screen.getByText("1 of 2")).toBeVisible();
  expect(screen.getByRole("button", { name: /^Yes: Proposal 6/ })).toBeVisible();
  expect(screen.getByText("2 more in your workspaces")).toBeVisible();
});

it("shows the money line under Coming up and names an untitled event", () => {
  h.data = data(glance({ money: { text: "$420 left to spend this month", path: "/finances" } }));
  const view = mount();
  expect(screen.getByRole("heading", { name: "Coming up" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "$420 left to spend this month" }));
  expect(h.open).toHaveBeenCalledWith("/finances");
  expect(screen.queryByText(/leave by/i)).toBeNull();
  view.unmount();

  h.data = data(
    glance({
      nextEvent: {
        recordId: "event",
        title: "",
        startsAt: "2026-12-07T12:00:00Z",
        endsAt: "2026-12-07T13:00:00Z",
        location: null,
        leaveBy: null,
        path: "/calendar?event=event",
      },
    }),
  );
  mount();
  expect(screen.getByRole("button", { name: "Untitled event, 12:00" })).toBeVisible();
});

it.each(["web", "ios"] as const)("says once how last month went, on %s", (platform) => {
  Platform.OS = platform;
  const seen = vi.fn();
  h.finished = {
    month: "2026-11",
    title: "You kept $1,643 in November.",
    line: "Net worth is up $1,923.",
    seen,
  };
  const money = { text: "$420 left to spend this month", path: "/finances" };
  try {
    h.data = data(glance({ money }));
    const without = mount();
    expect(screen.queryByText("You kept $1,643 in November.")).toBeNull();
    without.unmount();
    h.data = data(
      glance({
        money,
        sources: [
          { workspace: "finances", coverage: "covered", checkedAt: "2026-12-07T06:10:00Z" },
        ],
      }),
    );
    mount();
    fireEvent.click(screen.getByRole("button", { name: /^You kept \$1,643 in November\./ }));
    expect(seen).toHaveBeenCalledOnce();
    expect(h.openMonths).toHaveBeenCalledWith({ month: "2026-11" });
    expect(screen.queryByText("You kept $1,643 in November.")).toBeNull();
  } finally {
    h.finished = null;
    Platform.OS = "web";
  }
});

it("keeps the iPhone briefing in one column: the checklist sits under the rest of today", () => {
  Platform.OS = "ios";
  try {
    h.data = data(
      glance({
        checklist: [
          {
            id: "task:a",
            recordId: "a",
            kind: "task",
            title: "Water plants",
            done: false,
            path: "/tasks?task=a",
          },
        ],
      }),
    );
    mount();
    expect(screen.queryByRole("heading", { name: "Coming up" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Daily checklist" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Water plants" }));
    expect(h.open).toHaveBeenCalledWith("/tasks?task=a");
    expect(h.api.getTodayDashboard).not.toHaveBeenCalled();
  } finally {
    Platform.OS = "web";
  }
});

it("greets the person over the shape of the page while the first glance loads", () => {
  h.data = { ...data(undefined), loading: true };
  mount();
  expect(screen.getByRole("heading", { name: "Good morning" })).toBeVisible();
  expect(screen.getByRole("progressbar", { name: "Loading today" })).toBeVisible();
  expect(screen.queryByText("Today couldn’t load")).toBeNull();
});

it("opens the saved city when the browser cannot offer location", () => {
  mount();
  expect(screen.queryByText(/Monday, December 7/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Edit saved city for weather" }));
  expect(h.push).toHaveBeenCalledWith("/settings/profile");
  expect(h.sky.requestLocation).not.toHaveBeenCalled();
});

it("offers local weather for a time-based sky on a supported browser", () => {
  const supported = vi.spyOn(locationSupport, "supportsLocalWeather").mockReturnValue(true);
  try {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Use current location for the Today sky" }));
    expect(h.sky.requestLocation).toHaveBeenCalledOnce();
    expect(screen.getByText("Use local weather")).toBeVisible();
  } finally {
    supported.mockRestore();
  }
});

it("names the iPhone day and shows the current weather instead of a location action", async () => {
  Platform.OS = "ios";
  try {
    h.sky = {
      ...h.sky,
      sky: { ...h.sky.sky, source: "weather" },
      weather: { temperatureF: 33.6, condition: "Clear" },
      label: "Local weather",
    };
    mount();
    expect(screen.getByRole("heading", { name: "Monday" })).toBeVisible();
    expect(await screen.findByText(/^34° and clear\./)).toBeVisible();
    expect(screen.queryByText(/Use local weather/)).toBeNull();
  } finally {
    Platform.OS = "web";
  }
});

it("uses the shared card position and revision and reflects the saved pin", async () => {
  h.api.updateTodayPreference = vi.fn(async () =>
    resolveTodayDashboard("2026-12-07", 6, { tasks: { pin: 0 } }, defaultTodayComposition, false),
  );
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Cards" }));
  fireEvent.click(screen.getByRole("button", { name: "Dock at 1 · Daily checklist" }));
  await screen.findByRole("button", { name: "Unpin · Daily checklist" });
  expect(h.api.updateTodayPreference).toHaveBeenCalledWith({
    card: "tasks",
    action: "pin",
    slot: 0,
    date: "2026-12-07",
    revision: 5,
  });
  expect(h.toast.success).toHaveBeenCalledWith("Layout saved", { id: "toast-1" });
});

describe("on iPhone", () => {
  beforeEach(() => {
    Platform.OS = "ios";
  });
  afterEach(() => {
    Platform.OS = "web";
  });

  it("shows mail as letters and tasks as short rows checked by their circle", () => {
    h.data = data(
      glance({
        needsYou: [
          item(1, {
            kind: "mail_thread",
            workspace: "mail",
            action: "open",
            title: "Lease renewal",
            person: "Dana Kim",
            actBy: "2026-12-07T20:00:00Z",
          }),
          item(2, {
            kind: "mail_thread",
            workspace: "mail",
            action: "open",
            title: "Picnic",
            person: "Maya",
            personAddress: "maya@example.test",
            at: "2026-12-06T18:00:00Z",
          }),
          item(3, { title: "Renew passport", context: "Due 5:00 PM" }),
        ],
      }),
    );
    mount();
    expect(
      screen.getByRole("button", { name: "Reply to Dana Kim, Lease renewal, due today" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Reply to Maya, Picnic, Since yesterday" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Renew passport, Due 5:00 PM" })).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "Complete Renew passport" }));
    expect(h.data.complete).toHaveBeenCalledOnce();
  });

  const nextEvent = {
    recordId: "event",
    title: "Lunch with Maya",
    startsAt: "2026-12-07T12:30:00Z",
    endsAt: "2026-12-07T13:00:00Z",
    location: "Olmsted",
    leaveBy: "2026-12-07T12:05:00Z",
    path: "/calendar?event=event",
  };
  const work = calendarSchema.parse({
    id: "00000000-0000-4000-8000-000000000001",
    accountId: "00000000-0000-4000-8000-000000000002",
    name: "Work",
    provider: "google",
    timezone: "UTC",
    color: "#005be6",
    isSelected: true,
    isWritable: true,
    isPrimary: true,
    lastSyncedAt: null,
  });
  const occurrenceOf = (title: string, startsAt: string, endsAt: string, extra = {}) => ({
    event: {
      id:
        startsAt === nextEvent.startsAt
          ? "00000000-0000-4000-8000-000000000003"
          : "00000000-0000-4000-8000-000000000004",
      title,
      startsAt,
      endsAt,
      allDay: false,
      provider: "google",
      calendarId: work.id,
      remoteEventId: null,
      createdAt: "2026-12-07T07:00:00Z",
      updatedAt: "2026-12-07T07:00:00Z",
      timezone: "UTC",
      status: "confirmed",
      recurrence: [],
      location: null,
      ...extra,
    },
    startsAt,
    endsAt,
    repeating: false,
  });
  const calendarToday = () =>
    calendarTodaySchema.parse({
      generatedAt: "2026-12-07T08:00:00Z",
      timeZone: "UTC",
      date: "2026-12-07",
      next: {
        occurrence: occurrenceOf("Lunch with Maya", nextEvent.startsAt, nextEvent.endsAt, {
          location: "Olmsted",
        }),
        startsInMinutes: 270,
        joinUrl: null,
      },
      happeningNow: [],
      later: [occurrenceOf("Design review", "2026-12-07T15:00:00Z", "2026-12-07T16:00:00Z")],
      allDay: [],
      nothingLeft: false,
      ahead: { from: "2026-12-08", through: "2026-12-12", tasksIncluded: true, items: [] },
      freeTime: {
        coverage: { complete: true, reasons: [] },
        window: { startsAt: "2026-12-07T11:30:00Z", endsAt: "2026-12-07T16:00:00Z" },
        minimumBlockMinutes: 15,
        countedCalendarIds: [work.id],
        unexpandedRepeatingEvents: 0,
        blocks: [],
        totalMinutes: 180,
        othersCalendars: [],
      },
      checks: {
        meals: [],
        overload: null,
        mustDos: {
          included: true,
          tasks: [],
          estimatedMinutes: 0,
          unestimated: 0,
          freeMinutes: 180,
        },
      },
    });
  const withCalendar = () =>
    glance({
      nextEvent,
      sources: [{ workspace: "calendar", coverage: "covered", checkedAt: "2026-12-07T06:10:00Z" }],
    });

  const savedDay = (): savedToday.SavedToday => ({
    glance: withCalendar(),
    savedAt: Date.now() - 45_000,
    calendar: { today: calendarToday(), calendars: [work] },
  });

  it("waits for the list of calendars before showing free time on a pull", async () => {
    const read = vi.spyOn(savedToday, "readSavedToday").mockReturnValue(savedDay());
    let finish!: () => void;
    h.api.listCalendars = vi.fn(
      () =>
        new Promise((resolve) => {
          finish = () => resolve([work]);
        }),
    );
    h.api.getCalendarToday = vi.fn(async () => calendarToday());
    h.data = data(withCalendar());
    try {
      mount();
      fireEvent.click(screen.getByText("Pull to refresh"));
      await waitFor(() =>
        expect(
          clients.at(-1)?.getQueryData(["calendar", "owner", 1, "today", "unknown"]),
        ).toBeDefined(),
      );
      expect(screen.getByRole("button", { name: "Design review" })).toBeVisible();
      expect(screen.queryByText("3 hr free")).toBeNull();
      await act(async () => finish());
      expect(await screen.findByText("3 hr free")).toBeVisible();
    } finally {
      read.mockRestore();
    }
  });

  it("ignores denials from a different account, session or Calendar read", async () => {
    const { useTodayData } = await vi.importActual<typeof import("./live-data")>("./live-data");
    h.useGlance.mockImplementation(useTodayData);
    h.api.getTodayGlance.mockResolvedValue(withCalendar());
    h.api.listCalendars = vi.fn(async () => [work]);
    h.api.getCalendarToday = vi.fn(async () => calendarToday());
    const client = createMobileQueryClient();
    const forget = vi.spyOn(savedToday, "forgetToday");
    try {
      mount(client);
      expect(await screen.findByRole("button", { name: "Design review" })).toBeVisible();
      const denied = new ApiClientError({ status: 403, code: "DENIED", message: "Denied" });
      for (const queryKey of [
        ["calendar", "other", 1, "today", "work:true"],
        ["settings", "owner", 0, "calendar-sources"],
        ["calendar", "owner", 1, "event", "other-event"],
      ]) {
        await expect(
          client.fetchQuery({
            queryKey,
            queryFn: async () => {
              throw denied;
            },
            meta: { scopedReadFeedback: true },
          }),
        ).rejects.toBe(denied);
      }
      expect(forget).not.toHaveBeenCalled();
      expect(client.getQueryData(["today", "owner", "glance"])).toEqual(withCalendar());
    } finally {
      forget.mockRestore();
    }
  });

  it.each(["sources", "events", "offline", "glance", "interrupted", "cold", "clock"])(
    "keeps the saved schedule through an outage but clears it on denial (%s)",
    async (failure) => {
      const saved = savedDay();
      // A future copy is still fresh. Use a stale copy for the interrupted opening
      // read, and keep the device at home so a zone change can't start it instead.
      if (failure === "clock") saved.savedAt = Date.now() + 60_000;
      const zone = vi.spyOn(calendarZone, "deviceTimeZone").mockReturnValue(null);
      const read = vi
        .spyOn(savedToday, "readSavedToday")
        .mockReturnValue(failure === "cold" ? null : saved);
      const forget = vi.spyOn(savedToday, "forgetToday").mockImplementation(() => {
        read.mockReturnValue(null);
      });
      const drawing = vi.spyOn(arc, "TodayArc");
      const denied = new ApiClientError({ status: 403, code: "DENIED", message: "Denied" });
      const { useTodayData } = await vi.importActual<typeof import("./live-data")>("./live-data");
      h.useGlance.mockImplementation(useTodayData);
      h.api.getTodayGlance = vi.fn(async () => {
        throw failure === "glance" ? denied : new TypeError("offline");
      });
      let finish!: () => void;
      const interrupted = failure === "interrupted" || failure === "cold";
      if (interrupted)
        h.api.getTodayGlance.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finish = () => resolve(withCalendar());
            }),
        );
      h.api.listCalendars = vi.fn(async () => {
        if (failure === "sources" || failure === "clock" || interrupted) throw denied;
        if (failure === "offline") throw new TypeError("offline");
        return [work];
      });
      h.api.getCalendarToday = vi.fn(async () => {
        throw failure === "events" ? denied : new TypeError("offline");
      });
      try {
        const view = mount(createMobileQueryClient());
        if (interrupted) expect(h.api.getTodayGlance).toHaveBeenCalledOnce();
        if (failure === "clock") expect(h.api.getTodayGlance).not.toHaveBeenCalled();
        if (failure === "cold") {
          await waitFor(() =>
            expect(
              clients.at(-1)?.getQueryState(["settings", "owner", 1, "calendar-sources"])?.error,
            ).toBe(denied),
          );
        } else {
          expect(screen.getByRole("button", { name: "Design review" })).toBeVisible();
          expect(drawing.mock.calls.at(-1)?.[0].events).toHaveLength(2);
        }
        if (failure === "offline") {
          await waitFor(() => expect(clients.at(-1)?.isFetching()).toBe(0));
          expect(screen.getByRole("button", { name: "Design review" })).toBeVisible();
          expect(screen.queryByText("3 hr free")).toBeNull();
          expect(forget).not.toHaveBeenCalled();
        } else {
          await waitFor(() => expect(drawing.mock.calls.at(-1)?.[0].events).toHaveLength(0));
          expect(screen.queryByRole("button", { name: "Design review" })).toBeNull();
          expect(document.body).not.toHaveTextContent(/Lunch with Maya|Olmsted/);
          expect(clients.at(-1)?.getQueryData(["today", "owner", "glance"])).toBeUndefined();
          if (interrupted) {
            vi.setSystemTime(Date.now() + 1_000);
            await act(async () => finish());
            expect(clients.at(-1)?.getQueryData(["today", "owner", "glance"])).toBeUndefined();
          } else {
            view.unmount();
            mount(createMobileQueryClient());
          }
          expect(forget).toHaveBeenCalled();
          expect(await screen.findByText("Today couldn’t load")).toBeVisible();
          expect(document.body).not.toHaveTextContent(/Lunch with Maya|Olmsted/);
          h.api.getTodayGlance.mockResolvedValue(withCalendar());
          h.api.listCalendars.mockResolvedValue([work]);
          h.api.getCalendarToday.mockResolvedValue(calendarToday());
          vi.setSystemTime(Date.now() + 1_000);
          fireEvent.click(screen.getByText("Try again"));
          expect(await screen.findByRole("button", { name: "Design review" })).toBeVisible();
        }
      } finally {
        drawing.mockRestore();
        zone.mockRestore();
        read.mockRestore();
        forget.mockRestore();
      }
    },
  );

  it("lists the rest of today in Calendar's own rows, under the day drawn in the sky", async () => {
    h.api.listCalendars = vi.fn(async () => [work]);
    h.api.getCalendarToday = vi.fn(async () => calendarToday());
    h.data = data(withCalendar());
    mount();
    expect(screen.getByTestId("today-arc")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Loading your calendar" })).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Lunch with Maya" }));
    expect(h.push).toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: /^Rest of today/ })).toBeVisible();
    expect(screen.getByRole("button", { name: "Design review" })).toBeVisible();
    expect(screen.queryByRole("progressbar")).toBeNull();
    fireEvent.click(screen.getByText("Pull to refresh"));
    await waitFor(() => expect(h.api.getCalendarToday).toHaveBeenCalledTimes(2));
  });

  it("puts the day in two lines on the page, which X takes away until the menu brings them back", async () => {
    h.sky = { ...h.sky, sky: { ...h.sky.sky, source: "time" } };
    mount();
    expect(screen.getByRole("heading", { name: "Monday" })).toBeVisible();
    const words = () => screen.getAllByRole("heading").map((title) => title.textContent);
    await waitFor(() => expect(h.header?.close).toBeTruthy());
    const shown = words();
    act(() => h.header?.close?.onPress());
    expect(words()).toEqual(shown.filter((_, index) => index !== 1));
    expect(h.header?.close).toBeUndefined();
    expect(h.header?.menu?.map(({ label }) => label)).toEqual([
      "Show summary",
      "Use local weather",
    ]);
    h.header?.menu?.[1]?.onPress();
    expect(h.sky.requestLocation).toHaveBeenCalled();
    act(() => h.header?.menu?.[0]?.onPress());
    expect(words()).toEqual(shown);
  });

  it("puts the due ritual where the day is drawn", async () => {
    h.api.getCurrentRitual.mockResolvedValue(ritual(occurrence));
    mount();
    expect(await ritualCard()).toBeVisible();
    expect(screen.queryByTestId("today-arc")).toBeNull();
  });

  it("falls back to the next event when Calendar can't be read, and spreads the money", async () => {
    h.api.listCalendars = vi.fn(async () => {
      throw new ApiClientError({ code: "UNAVAILABLE", message: "offline", status: 503 });
    });
    h.data = data({
      ...withCalendar(),
      money: {
        text: "$1,260 left until Friday",
        daily: "$180 a day until payday",
        verdict: "You’re okay",
        path: "/finances",
      },
    });
    mount();
    fireEvent.click(
      await screen.findByRole("button", {
        name: /^Lunch with Maya, 12:30 at Olmsted · leave by 12:05, /,
      }),
    );
    expect(h.open).toHaveBeenLastCalledWith("/calendar?event=event");
    expect(screen.getByRole("heading", { name: "Next" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "$180 a day until payday, You’re okay" }));
    expect(h.open).toHaveBeenLastCalledWith("/finances");
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it("fills a task's circle at the tap and opens it again when the save fails", async () => {
    h.data = data(glance({ needsYou: [item(1)] }));
    let settle = () => {};
    (h.data.complete as ReturnType<typeof vi.fn>).mockReturnValue(
      new Promise<void>((resolve) => {
        settle = resolve;
      }),
    );
    mount();
    const circle = screen.getByRole("checkbox", { name: "Complete Task 1" });
    fireEvent.click(circle);
    expect(circle).toHaveAttribute("aria-checked", "true");
    await act(async () => settle());
    expect(circle).toHaveAttribute("aria-checked", "false");
  });

  it("looks ahead at tomorrow's events and tasks", () => {
    const row = { recordId: "a", location: null, path: "/calendar?event=a" };
    h.data = data(
      glance({
        tomorrow: [
          { ...row, kind: "event", title: "Standup", at: "2026-12-08T09:30:00Z", location: "Home" },
          { ...row, recordId: "b", kind: "event", title: "", at: "2026-12-08T10:00:00Z" },
          { ...row, kind: "planned", title: "Pack", at: "2026-12-08T11:00:00Z" },
          { ...row, recordId: "c", kind: "due", title: "Rent", at: "2026-12-08T17:00:00Z" },
        ],
      }),
    );
    mount();
    for (const name of [
      "Standup, 9:30 · Home",
      "Untitled event, 10:00",
      "Pack, Planned for 11:00",
      "Rent, Due 5:00",
    ])
      expect(screen.getByRole("button", { name })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Pack, Planned for 11:00" }));
    expect(h.open).toHaveBeenLastCalledWith("/calendar?event=a");
  });

  it("asks a schedule choice as one question that Yes and No can answer", () => {
    h.data = data(
      glance({
        agentConnected: true,
        needsYou: [
          item(9, {
            kind: "decision",
            workspace: "calendar",
            action: "yes_no",
            title: "Pack",
            at: "2026-12-07T11:00:00Z",
            context: "Move to Dec 7, 11:00 AM? · Decide by 10:00 AM",
            reason: "Your flight moved to 2:40.",
            path: "/reviews",
          }),
        ],
      }),
    );
    mount();
    expect(screen.getByRole("button", { name: "Move: Move “Pack” to 11:00?" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Keep: Move “Pack” to 11:00?" })).toBeEnabled();
    expect(screen.getByText("Your flight moved to 2:40. Decide by 10:00 AM")).toBeVisible();
    const task = item(8, { at: "2026-12-08T09:00:00Z", title: "Passport" });
    expect(scheduleQuestion(task, "UTC").question).toBe("Do “Passport” on Tuesday at 9:00?");
    expect(scheduleQuestion({ ...task, at: null }, "UTC")).toMatchObject({
      question: "Passport",
      detail: "Due 8:00 PM",
      reason: "Reason 8",
    });
  });
});

it("says how long until something starts in the fewest words", () => {
  const now = new Date("2026-12-07T09:00:00Z");
  expect(untilStart("2026-12-07T09:52:00Z", now)).toBe("52 min");
  expect(untilStart("2026-12-07T10:00:00Z", now)).toBe("1 hr");
  expect(untilStart("2026-12-07T11:15:00Z", now)).toBe("2 hr 15 min");
  expect(untilStart("2026-12-07T08:59:00Z", now)).toBe("0 min");
});

it.each(["listComputers", "getCloudStorage"] as const)(
  "gives no all-clear while %s fails",
  async (read) => {
    h.api[read].mockRejectedValue(new Error("offline"));
    h.data = data(glance());
    mount();
    expect(await screen.findByText("Nothing needs you so far.")).toBeVisible();
  },
);
