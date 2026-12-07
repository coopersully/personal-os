// @vitest-environment jsdom
import type {
  RitualOccurrence,
  RitualState,
  TodayGlance,
  TodayGlanceItem,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
  open: vi.fn(),
  confirm: vi.fn(),
  hero: vi.fn(),
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  toast: { loading: vi.fn(() => "toast-1"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return { ...native, AppState: { addEventListener: () => ({ remove: () => {} }) } };
});
vi.mock("expo-router", () => ({
  router: { push: h.push },
  Stack: { Screen: () => null },
  useFocusEffect: () => {},
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-0000000000aa" }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));
vi.mock("../rituals/device", () => ({ ritualDeviceId: async () => "device" }));
vi.mock("../tasks/ui", () => ({ confirm: h.confirm }));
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
vi.mock("./today-hero", () => ({ TodayHeroBackdrop: () => null }));
vi.mock("./sky-context", () => ({
  useTodaySky: () => ({
    sky: { source: "time", chromeDark: true, ink: "white", secondary: "white" },
    label: "Time-based sky",
    busy: false,
    requestLocation: vi.fn(),
  }),
}));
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
    verdict: { kind: "clear", count: 0, lastCheckedAt: "2026-12-07T06:10:00Z" },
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
    decide: vi.fn(),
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
    kind: "morning",
    title: "Morning",
    enabled: true,
    time: "07:00",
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
  snoozedUntil: null,
  settledAt: null,
  responses: [],
  actions: [],
} satisfies RitualOccurrence;
const ritual = (current: RitualOccurrence | null): RitualState => ({
  definitions: [],
  current,
  serverNow: "2026-12-07T08:00:00Z",
  snoozeCount: 0,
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
  h.timezone = "UTC";
  h.data = data(glance());
  h.api = {
    getCurrentRitual: vi.fn(async () => ritual(null)),
    recordRitualAction: vi.fn(async () => ({
      outcome: "applied",
      state: ritual({ ...occurrence, status: "skipped" }),
    })),
    saveRitualResponse: vi.fn(async () => ritual(occurrence)),
  };
});
afterEach(() => {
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
  [{ kind: "needs_you", count: 2, lastCheckedAt: null }, "2 things need you"],
  [{ kind: "clear", count: 0, lastCheckedAt: "2026-12-07T06:10:00Z" }, "You're clear"],
  [{ kind: "stale", count: 1, lastCheckedAt: "2026-12-07T06:10:00Z" }, "Last checked 6:10"],
  [
    { kind: "not_set_up", count: 0, lastCheckedAt: null },
    "Set up a workspace to start your briefing",
  ],
] as const)("shows the server verdict %j as one line", (verdict, line) => {
  h.data = data(glance({ verdict }));
  mount();
  expect(screen.getByRole("heading", { name: line })).toBeVisible();
});

it("shows at most five needs-you rows, each opening its record or completing in place", () => {
  const rows = Array.from({ length: 6 }, (_, index) => item(index + 1));
  h.data = data(
    glance({ verdict: { kind: "needs_you", count: 8, lastCheckedAt: null }, needsYou: rows }),
  );
  mount();
  expect(screen.getAllByRole("button", { name: /^Task \d, Due/ })).toHaveLength(5);
  expect(screen.queryByText("Task 6")).toBeNull();
  expect(screen.getByText("2 more in your workspaces")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Task 1, Due 1:00 PM" }));
  expect(h.open).toHaveBeenCalledWith("/tasks?task=1");
  fireEvent.click(screen.getByRole("checkbox", { name: "Complete Task 2" }));
  expect(h.data.complete).toHaveBeenCalledWith(rows[1]);
});

it("hides agent-only reasons and the decision stack until an agent is connected", () => {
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
  expect(screen.getByRole("heading", { name: "Decide" })).toBeVisible();
  expect(screen.getByText("Clears your morning")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Yes: Dentist" }));
  expect(h.data.decide).toHaveBeenCalledWith(decision, "accept");
  fireEvent.click(screen.getByRole("button", { name: "No: Dentist" }));
  expect(h.data.decide).toHaveBeenLastCalledWith(decision, "decline");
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

it("shows honest coverage with one-tap setup and retry for unconnected or failed sources", () => {
  h.data = data(
    glance({
      verdict: { kind: "stale", count: 0, lastCheckedAt: "2026-12-07T06:10:00Z" },
      sources: [
        { workspace: "tasks", coverage: "covered", checkedAt: "2026-12-07T06:10:00Z" },
        { workspace: "mail", coverage: "not_connected", checkedAt: null },
        { workspace: "finances", coverage: "failed", checkedAt: "2026-12-07T05:00:00Z" },
      ],
    }),
  );
  mount();
  const coverage = screen.getByRole("group", { name: "Coverage" });
  expect(within(coverage).getByText("Tasks · Checked 6:10")).toBeVisible();
  expect(within(coverage).getByText("Mail · Not connected · Add Mail")).toBeVisible();
  expect(within(coverage).getByText("Finances · Couldn’t check · Retry")).toBeVisible();
  expect(screen.queryByText("You're clear")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add Mail" }));
  expect(h.push).toHaveBeenCalledWith("/settings/mail");
  fireEvent.click(screen.getByRole("button", { name: "Retry Finances" }));
  expect(h.data.retrySource).toHaveBeenCalledWith("finances");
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

it("rests a due ritual as a card that never covers Today, opens on request and skips after one confirmation", async () => {
  h.api.getCurrentRitual.mockResolvedValue(ritual(occurrence));
  h.data = data(
    glance({ verdict: { kind: "needs_you", count: 1, lastCheckedAt: null }, needsYou: [item(1)] }),
  );
  mount();
  const card = await screen.findByRole("group", { name: "Morning check-in" });
  expect(within(card).getByText("2 steps · 4-day streak")).toBeVisible();
  // The briefing stays on screen and nothing opens by itself.
  expect(screen.getByRole("heading", { name: "1 thing needs you" })).toBeVisible();
  expect(screen.getByText("Task 1")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(/lose|break|warning/i)).toBeNull();

  fireEvent.click(within(card).getByRole("button", { name: "Open" }));
  const sheet = screen.getByRole("dialog");
  fireEvent.click(within(sheet).getByRole("checkbox", { name: "Drink water" }));
  await waitFor(() =>
    expect(h.api.saveRitualResponse).toHaveBeenCalledWith(
      "occurrence",
      "water",
      expect.objectContaining({ value: true, submitted: true, expectedRevision: 2 }),
    ),
  );
  expect(within(sheet).getByRole("button", { name: "Done" })).toBeDisabled();
  fireEvent.click(within(sheet).getByRole("button", { name: "Close Morning check-in" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  fireEvent.click(within(card).getByRole("button", { name: "Skip" }));
  expect(h.confirm).toHaveBeenCalledOnce();
  expect(h.api.recordRitualAction).not.toHaveBeenCalled();
  const accept = h.confirm.mock.calls[0]?.[2] as () => void;
  act(() => accept());
  await waitFor(() =>
    expect(h.api.recordRitualAction).toHaveBeenCalledWith(
      "occurrence",
      expect.objectContaining({ kind: "skip", deviceId: "device", expectedRevision: 2 }),
    ),
  );
  expect(h.api.recordRitualAction).toHaveBeenCalledOnce();
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Check-in skipped", { id: "toast-1" }),
  );
  await waitFor(() => expect(screen.queryByRole("group", { name: "Morning check-in" })).toBeNull());
});

it("shows no ritual card when nothing is due", async () => {
  mount();
  await waitFor(() => expect(h.api.getCurrentRitual).toHaveBeenCalled());
  expect(screen.queryByText(/check-in/)).toBeNull();
});
