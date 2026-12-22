// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import {
  defaultTodayComposition,
  type RitualOccurrence,
  type RitualState,
  resolveTodayDashboard,
  ritualSkipUndoMs,
  type TodayGlance,
  type TodayGlanceItem,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { PanResponder } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Platform } from "../../../test/native";
import TodayHome from "../../app/(workspaces)/index";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  timezone: "UTC" as string | undefined,
  push: vi.fn(),
  navigate: vi.fn(),
  open: vi.fn(),
  hero: vi.fn(),
  measures: [] as ((width: number) => void)[],
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  toast: { loading: vi.fn(() => "toast-1"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  sky: {} as {
    sky: { source: string; chromeDark: boolean; ink: string; secondary: string };
    label: string;
    busy: boolean;
    requestLocation: ReturnType<typeof vi.fn>;
  },
}));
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
    return (
      <div data-width={flat.maxWidth}>
        <native.View {...props} />
      </div>
    );
  };
  return { ...native, View, AppState: { addEventListener: () => ({ remove: () => {} }) } };
});
vi.mock("expo-router", () => ({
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
    session: { api: () => h.api },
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
    WorkspaceHeroVisibility: createContext({ current: h.hero }),
  };
});
vi.mock("../decisions/inbox-stack", () => ({
  InboxStack: ({ workspaces, heading }: { workspaces: string[]; heading?: string }) => (
    <p>{[heading, "stack", ...workspaces].filter(Boolean).join(" ")}</p>
  ),
}));
vi.mock("./today-hero", () => ({ TodayHeroBackdrop: () => null }));
vi.mock("./sky-context", () => ({ useTodaySky: () => h.sky }));
vi.mock("./live-data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./live-data")>()),
  useTodayData: () => h.data,
  openGlancePath: h.open,
}));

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

const clients: QueryClient[] = [];
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <TodayHome />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  h.measures = [];
  // The verdict names the day relative to now; only Date is faked so waitFor keeps real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T08:00:00Z"));
  h.timezone = "UTC";
  h.sky = {
    sky: { source: "time", chromeDark: true, ink: "white", secondary: "white" },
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
    "2 things need you",
  ],
  [
    { kind: "clear", count: 0, lastCheckedAt: "2026-12-07T06:10:00Z", uncheckedWorkspace: null },
    "You're clear",
  ],
  [
    { kind: "stale", count: 1, lastCheckedAt: "2026-12-07T06:10:00Z", uncheckedWorkspace: null },
    "Last checked 6:10",
  ],
  [
    { kind: "not_set_up", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
    "Set up a workspace to start your briefing",
  ],
  [
    { kind: "no_access", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
    "nohmi can't see your workspaces from here",
  ],
  [
    { kind: "stale", count: 0, lastCheckedAt: null, uncheckedWorkspace: "mail" },
    "Couldn't check Mail",
  ],
  [{ kind: "stale", count: 0, lastCheckedAt: null, uncheckedWorkspace: null }, "Not checked yet"],
  [
    { kind: "stale", count: 0, lastCheckedAt: "2026-12-06T06:10:00Z", uncheckedWorkspace: null },
    "Last checked yesterday 6:10",
  ],
] as const)("shows the server verdict %j as one line", (verdict, line) => {
  h.data = data(glance({ verdict }));
  mount();
  expect(screen.getByRole("heading", { name: line })).toBeVisible();
});

it("sets the page in a centered column with its date once it is wide enough", async () => {
  const { container } = mount();
  await waitFor(() => expect(h.api.getTodayDashboard).toHaveBeenCalled());
  await act(async () => {});
  const column = () => container.querySelector('[data-width="1040"]');
  expect(column()).toBeNull();
  expect(screen.queryByText("Monday, December 7")).toBeNull();
  // Both the page and its hero report their size; only the page's decides the layout.
  act(() => {
    for (const measure of h.measures.slice()) measure(1000);
  });
  expect(column()).not.toBeNull();
  expect(screen.getByText("Monday, December 7")).toBeVisible();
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
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks");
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
  expect(screen.queryByText("Decide")).toBeNull();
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
  expect(screen.getByRole("heading", { name: "Decide" })).toBeVisible();
  expect(screen.getByText("Clears your morning")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Yes: Dentist" }));
  expect(h.data.decide).toHaveBeenCalledWith(decision, "accept");
  // An unconfirmed answer is one Sonner error and the card comes back.
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t confirm this decision. You can retry.", {
      id: "toast-1",
    }),
  );
  expect(screen.queryByText(/Couldn’t confirm/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "No: Dentist" }));
  expect(h.data.decide).toHaveBeenLastCalledWith(decision, "decline");
  (h.data.decide as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
    outcome: "applied",
    title: "Schedule updated",
  });
  await waitFor(() => expect(screen.getByRole("button", { name: "Yes: Dentist" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Yes: Dentist" }));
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
  const list = screen.getByRole("heading", { name: "Daily checklist" })
    .parentElement as HTMLElement;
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
  h.data = data(glance({ nextEvent: event, handledCount: 3 }));
  const view = mount();
  fireEvent.click(
    screen.getByRole("button", { name: "Lunch with Dana, Leave by 11:40 AM · Cafe" }),
  );
  expect(h.open).toHaveBeenCalledWith("/calendar?event=event");
  expect(screen.getByText("Handled for you · 3 today")).toBeVisible();
  view.unmount();
  h.data = data(glance({ nextEvent: { ...event, leaveBy: null, location: null } }));
  mount();
  expect(screen.getByRole("button", { name: "Lunch with Dana, Starts 12:00 PM" })).toBeVisible();
  expect(screen.queryByText(/Handled for you/)).toBeNull();
});

it("shows honest coverage with one-tap setup and retry for unconnected or lagging sources", () => {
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
        { workspace: "finances", coverage: "failed", checkedAt: "2026-12-07T05:00:00Z" },
        { workspace: "calendar", coverage: "stale", checkedAt: "2026-12-07T06:10:00Z" },
      ],
    }),
  );
  mount();
  const coverage = screen.getByRole("group", { name: "Coverage" });
  expect(within(coverage).getByText("Tasks · Checked 6:10")).toBeVisible();
  expect(within(coverage).getByText("Mail · Not connected · Add Mail")).toBeVisible();
  expect(within(coverage).getByText("Finances · Couldn’t check · Retry")).toBeVisible();
  // A stale source is still syncing: no failure or reconnect wording.
  expect(
    within(coverage).getByText("Calendar · Still syncing · last checked 6:10 · Retry"),
  ).toBeVisible();
  expect(screen.queryByText(/reconnect/i)).toBeNull();
  expect(screen.queryByText("You're clear")).toBeNull();
  // The label carries the whole line; the repair is the hint.
  const add = screen.getByRole("button", { name: "Mail, Not connected" });
  expect(add).toHaveAttribute("aria-description", "Add Mail");
  fireEvent.click(add);
  expect(h.push).toHaveBeenCalledWith("/settings/mail");
  const retry = screen.getByRole("button", { name: "Finances, Couldn’t check" });
  expect(retry).toHaveAttribute("aria-description", "Retry");
  fireEvent.click(retry);
  expect(h.data.retrySource).toHaveBeenCalledWith("finances");
  fireEvent.click(
    screen.getByRole("button", { name: "Calendar, Still syncing, last checked 6:10" }),
  );
  expect(h.data.retrySource).toHaveBeenLastCalledWith("calendar");
});

it("names the day on a coverage line checked before today", () => {
  h.data = data(
    glance({
      sources: [
        { workspace: "tasks", coverage: "covered", checkedAt: "2026-12-06T06:10:00Z" },
        { workspace: "calendar", coverage: "stale", checkedAt: "2026-12-06T06:10:00Z" },
        { workspace: "mail", coverage: "stale", checkedAt: "2026-12-04T06:10:00Z" },
      ],
    }),
  );
  mount();
  const coverage = screen.getByRole("group", { name: "Coverage" });
  expect(within(coverage).getByText("Tasks · Checked yesterday 6:10")).toBeVisible();
  expect(
    within(coverage).getByText("Calendar · Still syncing · last checked yesterday 6:10 · Retry"),
  ).toBeVisible();
  expect(
    within(coverage).getByText("Mail · Still syncing · last checked Dec 4 6:10 · Retry"),
  ).toBeVisible();
});

it("pulls to refresh through the glance and keeps an initial failure bounded and honest", () => {
  mount();
  fireEvent.click(screen.getByText("Pull to refresh"));
  expect(h.data.pull).toHaveBeenCalledOnce();
  cleanup();
  h.data = { ...data(undefined), loadFailed: true };
  mount();
  expect(screen.getByRole("heading", { name: "Today couldn’t load" })).toBeVisible();
  expect(screen.getByText(/so this is not an all-clear/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(h.data.retryLoad).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Scroll past hero"));
  expect(h.hero).toHaveBeenLastCalledWith(false);
});

it("rests a due ritual as a card that never covers Today, opens on request and skips in one tap", async () => {
  h.api.getCurrentRitual.mockResolvedValue(ritual(occurrence));
  h.data = data(
    glance({
      verdict: { kind: "needs_you", count: 1, lastCheckedAt: null, uncheckedWorkspace: null },
      needsYou: [item(1)],
    }),
  );
  mount();
  const card = await screen.findByRole("group", { name: "Morning" });
  // The streak is a quiet number: no warnings and no week strip.
  expect(within(card).getByText("2 steps · 4-day streak")).toBeVisible();
  // The briefing stays on screen and nothing opens by itself.
  expect(screen.getByRole("heading", { name: "1 thing needs you" })).toBeVisible();
  expect(screen.getByText("Task 1")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(/lose|break|warning/i)).toBeNull();

  fireEvent.click(within(card).getByRole("button", { name: "Open morning" }));
  const sheet = screen.getByRole("dialog");
  fireEvent.click(within(sheet).getByRole("checkbox", { name: "Drink water" }));
  await waitFor(() =>
    expect(h.api.saveRitualResponse).toHaveBeenCalledWith(
      "occurrence",
      "water",
      expect.objectContaining({ value: true, submitted: true, expectedRevision: 2 }),
    ),
  );
  // Every step is required, so the ritual finishes on its last answer and offers no Done.
  expect(within(sheet).queryByRole("button", { name: "Done" })).toBeNull();
  fireEvent.click(within(sheet).getByRole("button", { name: "Close Morning" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  // Skip is one tap: no confirmation, one Sonner result with a ten-second Undo.
  fireEvent.click(within(card).getByRole("button", { name: "Skip morning" }));
  await waitFor(() =>
    expect(h.api.recordRitualAction).toHaveBeenCalledWith(
      "occurrence",
      expect.objectContaining({ kind: "skip", deviceId: "device", expectedRevision: 2 }),
    ),
  );
  expect(h.api.recordRitualAction).toHaveBeenCalledOnce();
  expect(h.toast.loading).toHaveBeenCalledWith("Skipping check-in…");
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Morning skipped", {
      id: "toast-1",
      duration: ritualSkipUndoMs,
      action: { label: "Undo", onClick: expect.any(Function) },
    }),
  );
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByText(/skipped/)).toBeNull();
  await waitFor(() => expect(screen.queryByRole("group", { name: "Morning" })).toBeNull());
});

it("rests the due ritual above the verdict line, the decision stack and Needs you", async () => {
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
      handledCount: 3,
      agentConnected: true,
    }),
  );
  mount();
  const card = await screen.findByRole("group", { name: "Morning" });
  // The date (page chrome) may stay above the card; the verdict text comes after it.
  const after = [
    screen.getByRole("heading", { name: "2 things need you" }),
    screen.getByRole("heading", { name: "Decide" }),
    screen.getByRole("heading", { name: "Needs you" }),
    screen.getByText("Task 1"),
    screen.getByText("Handled for you · 3 today"),
    screen.getByRole("group", { name: "Coverage" }),
  ];
  for (const node of after)
    expect(card.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("still rests the due ritual when the glance fails to load", async () => {
  h.api.getCurrentRitual.mockResolvedValue(ritual(occurrence));
  h.data = { ...data(undefined), loadFailed: true };
  mount();
  const card = await screen.findByRole("group", { name: "Morning" });
  for (const node of [
    screen.getByRole("heading", { name: "Today couldn’t load" }),
    screen.getByText(/so this is not an all-clear/),
  ])
    expect(card.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(card).getByRole("button", { name: "Open morning" })).toBeVisible();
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
  fireEvent.click(await screen.findByRole("button", { name: "Open morning" }));
  const sheet = screen.getByRole("dialog");
  fireEvent.click(within(sheet).getByRole("checkbox", { name: "Drink water" }));
  fireEvent.click(within(sheet).getByRole("checkbox", { name: "Pick one thing" }));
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

it("reapplies Done once at the reread revision after a conflict", async () => {
  // Done is offered only when a step is optional.
  const definition = {
    ...occurrence.definition,
    steps: [
      ...occurrence.definition.steps,
      { id: "note", label: "Note", kind: "short_text", optional: true },
    ],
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
  fireEvent.click(await screen.findByRole("button", { name: "Open morning" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Done" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Morning complete", { id: "toast-1" }),
  );
  const revisions = h.api.recordRitualAction.mock.calls.map(
    (call) => (call[1] as { expectedRevision: number }).expectedRevision,
  );
  expect(revisions).toEqual([2, 4]);
});

it("raises one Sonner error when the ritual cannot be read", async () => {
  h.api.getCurrentRitual.mockRejectedValue(new Error("offline"));
  mount();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t check your check-in",
      expect.objectContaining({ id: "today-ritual-owner", action: expect.any(Object) }),
    ),
  );
  expect(h.toast.error).toHaveBeenCalledOnce();
  expect(screen.queryByText(/check-in/)).toBeNull();
});

it("shows no ritual card when nothing is due", async () => {
  mount();
  await waitFor(() => expect(h.api.getCurrentRitual).toHaveBeenCalled());
  expect(screen.queryByRole("group", { name: "Morning" })).toBeNull();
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
    fireEvent.click(screen.getByRole("button", { name: "Yes: Dentist" }));
    // The answer waits for the glance reread, which can remove the last card first.
    // An unreadable agent directory must hide even a proposal still present in the response.
    view.rerender(display(agentConnected ? [] : [proposal], "owner", agentConnected));
    expect(screen.queryByText("Decide")).toBeNull();
    expect(screen.queryByText("Dentist")).toBeNull();
    expect(screen.queryByRole("button", { name: "Yes: Dentist" })).toBeNull();
    await act(async () => pending.resolve({ outcome: "applied", title: "Schedule updated", undo }));
    expect(h.toast.success).toHaveBeenCalledWith("Schedule updated", {
      id: "toast-1",
      duration: 10_000,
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
      expect(screen.getByRole("button", { name: "Yes: Dentist" })).toBeEnabled();
      return;
    }
    expect(undo).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "No: Dentist" }));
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
  fireEvent.click(screen.getByRole("button", { name: "Yes: Dentist" }));
  view.rerender(display(reopened));
  await act(async () => pending.resolve({ outcome: "applied", title: "Schedule updated" }));
  await act(async () => release({} as never, { dx: 120, dy: 0 } as never));
  expect(decide).toHaveBeenCalledExactlyOnceWith(proposal, "accept");
  expect(screen.getByRole("button", { name: "No: Dentist" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "No: Dentist" }));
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
  expect(screen.getByRole("heading", { name: "Decide · 1 of 2" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Yes: Proposal 1" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Yes: Proposal 2" })).toBeNull();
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
  expect(screen.getByRole("heading", { name: "Decide · 1 of 2" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Yes: Proposal 6" })).toBeVisible();
  expect(screen.getByText("2 more in your workspaces")).toBeVisible();
});

it("shows the money line under Coming up and names an untitled event", () => {
  h.data = data(glance({ money: { text: "$420 left to spend this month", path: "/finances" } }));
  const view = mount();
  expect(screen.getByRole("heading", { name: "Coming up" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "$420 left to spend this month" }));
  expect(h.open).toHaveBeenCalledWith("/finances");
  expect(screen.queryByText(/Starts|Leave by/)).toBeNull();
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
  expect(screen.getByRole("button", { name: "Untitled event, Starts 12:00 PM" })).toBeVisible();
});

it("says a covered source with no check time is checked, and offers no repair for no access", () => {
  h.data = data(
    glance({
      sources: [
        { workspace: "tasks", coverage: "covered", checkedAt: null },
        { workspace: "mail", coverage: "no_access", checkedAt: null },
      ],
    }),
  );
  const view = mount();
  const coverage = screen.getByRole("group", { name: "Coverage" });
  expect(within(coverage).getByText("Tasks · Checked")).toBeVisible();
  expect(within(coverage).getByText("Mail · No access")).toBeVisible();
  expect(within(coverage).queryByRole("button")).toBeNull();
  view.unmount();

  h.data = data(glance({ sources: [] }));
  mount();
  expect(screen.queryByRole("group", { name: "Coverage" })).toBeNull();
});

it("says it is checking the day while the first glance loads", () => {
  h.data = { ...data(undefined), loading: true };
  mount();
  expect(screen.getByRole("heading", { name: "Checking your day…" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Today couldn’t load" })).toBeNull();
});

it("dates the iPhone briefing and offers local weather only for a time-based sky", () => {
  const view = mount();
  expect(screen.queryByText("Monday, December 7")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Use current location for the Today sky" }));
  expect(h.sky.requestLocation).toHaveBeenCalledOnce();
  expect(screen.getByText("Time-based sky · Use local weather")).toBeVisible();
  view.unmount();

  Platform.OS = "ios";
  try {
    h.sky = {
      ...h.sky,
      sky: { ...h.sky.sky, source: "weather" },
      label: "Local weather",
    };
    mount();
    expect(screen.getByText("Monday, December 7")).toBeVisible();
    expect(screen.getByText("Local weather")).toBeVisible();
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
  fireEvent.click(screen.getByRole("button", { name: "Dock at 1 · Tasks & reminders" }));
  await screen.findByRole("button", { name: "Unpin · Tasks & reminders" });
  expect(h.api.updateTodayPreference).toHaveBeenCalledWith({
    card: "tasks",
    action: "pin",
    slot: 0,
    date: "2026-12-07",
    revision: 5,
  });
  expect(h.toast.success).toHaveBeenCalledWith("Layout saved", { id: "toast-1" });
});
