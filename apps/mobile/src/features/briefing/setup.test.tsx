// @vitest-environment jsdom
import type {
  RitualDefinition,
  TodayGlance,
  TodayGlanceItem,
  TodaySetup,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode, Ref } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TodayHome from "../../app/(workspaces)/index";
import { DecisionAlertSettings, MorningBriefingSettings } from "./morning-settings";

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
  push: vi.fn(),
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  push_state: null as null | { enabled: boolean; mailEnabled: boolean },
  platform: { OS: "ios" },
  focus: vi.fn(),
  share: vi.fn(async (_content: { message: string }) => ({ action: "sharedAction" as string })),
  pickMinute: 6 * 60 + 45,
  toast: {
    loading: vi.fn(() => "toast-1"),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Platform: h.platform,
    AccessibilityInfo: { sendAccessibilityEvent: h.focus },
    Share: { share: h.share, dismissedAction: "dismissedAction" },
    // Headers keep their ref so the focus move can be observed.
    Text: ({
      children,
      accessibilityRole,
      ref,
    }: PropsWithChildren<{ accessibilityRole?: string; ref?: Ref<HTMLHeadingElement> }>) =>
      accessibilityRole === "header" ? <h2 ref={ref}>{children}</h2> : <span>{children}</span>,
    AppState: { addEventListener: () => ({ remove: () => {} }) },
  };
});
vi.mock("expo-router", () => ({
  router: { push: h.push },
  Stack: { Screen: () => null },
  useFocusEffect: () => {},
}));
vi.mock("expo-crypto", () => {
  let next = 0;
  return {
    randomUUID: () => `00000000-0000-4000-8000-${(next++).toString().padStart(12, "0")}`,
  };
});
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));
vi.mock("../notifications/finance-push-provider", () => ({ useFinancePush: () => h.push_state }));
vi.mock("../rituals/device", () => ({ ritualDeviceId: async () => "device" }));
vi.mock("../tasks/ui", () => ({ confirm: vi.fn() }));
vi.mock("../auth/origin", () => ({
  mobileApiOrigin: "https://api.example.test",
  mobileAppOrigin: "https://app.example.test",
}));
vi.mock("../auth/context", () => ({
  mobileAppOrigin: "https://app.example.test",
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "UTC" } },
    session: { api: () => h.api },
  }),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../settings/profile-time", () => ({
  ProfileTime: ({ label, onChange }: { label: string; onChange: (minute: number) => void }) => (
    <button type="button" onClick={() => onChange(h.pickMinute)}>
      Pick {label}
    </button>
  ),
}));
vi.mock("../../components/forms/form-rows", () => ({
  Section: ({ title, children }: PropsWithChildren<{ title: string }>) => (
    <section aria-label={title}>{children}</section>
  ),
  ToggleRow: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: boolean;
    onChange: (value: boolean) => void;
  }) => (
    <input
      type="checkbox"
      aria-label={label}
      checked={value}
      onChange={(event) => onChange(event.target.checked)}
    />
  ),
}));
vi.mock("../../components/forms/section-content", () => ({
  SectionNote: ({ children }: { children: ReactNode }) => <p>{children}</p>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/workspace-header-inset", async () => {
  const { createContext } = await import("react");
  return {
    useWorkspaceHeaderInset: () => 80,
    WorkspaceHeroVisibility: createContext({ current: vi.fn() }),
  };
});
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
vi.mock("./ritual-card", () => ({ TodayRitualCard: () => null }));
vi.mock("./sky-context", () => ({
  useTodaySky: () => ({
    sky: { source: "time", chromeDark: true, ink: "white", secondary: "white", inkOnDark: true },
    label: "Time-based sky",
    busy: false,
    requestLocation: vi.fn(),
  }),
}));
vi.mock("./live-data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./live-data")>()),
  useTodayData: () => h.data,
  openGlancePath: vi.fn(),
}));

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
    sources: [
      { workspace: "tasks", coverage: "covered", checkedAt: "2026-12-07T06:10:00Z" },
      { workspace: "mail", coverage: "not_connected", checkedAt: null },
      { workspace: "finances", coverage: "not_connected", checkedAt: null },
    ],
    agentConnected: false,
    timeZone: "UTC",
    generatedAt: "2026-12-07T06:10:00Z",
    ...overrides,
  };
}
function setup(overrides: Partial<TodaySetup> = {}): TodaySetup {
  return {
    morningBriefing: { enabled: true, minute: 450 },
    decisionAlerts: { enabled: false },
    status: "not_started",
    agentOrderAskedAt: null,
    agents: { finances: false, mail: false, tasks: false, calendar: false, coordinator: true },
    workspaceSetUp: true,
    ...overrides,
  };
}
const item = (index: number): TodayGlanceItem => ({
  id: `task:${index}`,
  workspace: "tasks",
  kind: "task",
  recordId: `00000000-0000-4000-8000-00000000000${index}`,
  title: `Task ${index}`,
  context: null,
  urgency: "due_today",
  at: null,
  path: `/tasks?task=${index}`,
  action: "open",
  reason: `Reason ${index}`,
});

let saved: TodaySetup;
const clients: QueryClient[] = [];
function mount(node: ReactNode = <TodayHome />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
beforeEach(() => {
  vi.clearAllMocks();
  // The title depends on the time of day; only Date is faked so waitFor keeps real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T08:00:00Z"));
  h.push_state = null;
  h.platform.OS = "ios";
  h.pickMinute = 6 * 60 + 45;
  saved = setup();
  h.data = {
    owner: "owner",
    glance: glance(),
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
  h.api = {
    getTodaySetup: vi.fn(async () => saved),
    recordTodaySetupStep: vi.fn(async (step: string) => {
      saved = {
        ...saved,
        status:
          step === "completed" ? "completed" : saved.status === "completed" ? "completed" : "seen",
        ...(step === "agent_order_asked" ? { agentOrderAskedAt: "2026-12-07T08:00:00Z" } : {}),
      };
      return saved;
    }),
    updateMorningBriefing: vi.fn(async (change: Partial<TodaySetup["morningBriefing"]>) => {
      saved = { ...saved, morningBriefing: { ...saved.morningBriefing, ...change } };
      return saved;
    }),
    updateDecisionAlerts: vi.fn(async (decisionAlerts: TodaySetup["decisionAlerts"]) => {
      saved = { ...saved, decisionAlerts };
      return saved;
    }),
    getCoordinatorHostSetup: vi.fn(async () => ({ bootstrap: "Run nohmi hourly", schedules: [] })),
    listRituals: vi.fn(async () => ({ rituals: [] as RitualDefinition[] })),
    saveRitual: vi.fn(async () => ({})),
    listTasksAgentItems: vi.fn(async () => ({ items: [] })),
    listCalendarAgentEvents: vi.fn(async () => ({ events: [] })),
  };
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});

const inlineResult = /saved|turned on|turned off|couldn.t save|failed/i;

it("walks the first-time setup on the real briefing with taps only", async () => {
  mount();
  expect(await screen.findByRole("heading", { name: "Here's your day" })).toBeVisible();
  // The real briefing is underneath; its last rows add unconnected workspaces in one tap.
  expect(screen.getByRole("heading", { name: "You’re clear today" })).toBeVisible();
  expect(h.api.recordTodaySetupStep).toHaveBeenCalledWith("seen");
  fireEvent.click(screen.getByRole("button", { name: "Add Mail" }));
  expect(h.push).toHaveBeenCalledWith("/settings/mail");
  fireEvent.click(screen.getByRole("button", { name: "Add Finances" }));
  expect(h.push).toHaveBeenCalledWith("/finance-setup");

  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(
    screen.getByRole("heading", { name: "Send your morning briefing at 7:30 AM?" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  expect(
    await screen.findByRole("heading", { name: "Want a one-minute morning check-in?" }),
  ).toBeVisible();
  expect(h.api.updateMorningBriefing).not.toHaveBeenCalled();
  expect(screen.getByText("Glance at today's briefing")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  expect(
    await screen.findByRole("heading", { name: "Want a one-minute evening check-in?" }),
  ).toBeVisible();
  expect(h.api.saveRitual).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() => expect(h.push).toHaveBeenCalledWith("/today-set-up"));
  expect(h.api.updateMorningBriefing).toHaveBeenCalledWith({ enabled: true, minute: 450 });
  expect(h.api.saveRitual).toHaveBeenCalledTimes(1);
  expect(h.api.saveRitual.mock.calls[0]?.[1]).toMatchObject({
    owner: "today",
    template: "morning",
    enabled: true,
    expectedRevision: 0,
    timeZone: "UTC",
    steps: [
      { label: "Glance at today's briefing", kind: "checkbox" },
      { label: "Pick the one thing that matters most", kind: "checkbox" },
    ],
  });

  // No evening ritual existed, so "No" writes nothing.
  expect(h.api.saveRitual).toHaveBeenCalledTimes(1);
  expect(h.api.recordTodaySetupStep).toHaveBeenCalledWith("completed");
  expect(screen.queryByLabelText("Today setup")).toBeNull();
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("offers nohmi first when it isn't added, and moves on once the message is shared", async () => {
  saved = setup({ agents: { ...setup().agents, coordinator: false } });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  expect(screen.getByRole("heading", { name: "Add nohmi to your Claude or Codex?" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Share message" }));
  await waitFor(() => expect(h.share).toHaveBeenCalledWith({ message: "Run nohmi hourly" }));
  expect(
    await screen.findByRole("heading", { name: "Send your morning briefing at 7:30 AM?" }),
  ).toBeVisible();
});

it("keeps the nohmi question when sharing is dismissed, and Not now moves on", async () => {
  saved = setup({ agents: { ...setup().agents, coordinator: false } });
  h.share.mockResolvedValueOnce({ action: "dismissedAction" });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Share message" }));
  await waitFor(() => expect(h.share).toHaveBeenCalled());
  expect(screen.getByRole("heading", { name: "Add nohmi to your Claude or Codex?" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(
    screen.getByRole("heading", { name: "Send your morning briefing at 7:30 AM?" }),
  ).toBeVisible();
});

it("reports a failed nohmi message with one Sonner error and stays on the question", async () => {
  saved = setup({ agents: { ...setup().agents, coordinator: false } });
  h.api.getCoordinatorHostSetup = vi.fn(async () => {
    throw new Error("Offline");
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Share message" }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  expect(h.share).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Add nohmi to your Claude or Codex?" })).toBeVisible();
});

it("changes the briefing time with the picker, no typing", async () => {
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Change time" }));
  fireEvent.click(screen.getByRole("button", { name: "Pick Briefing time" }));
  fireEvent.click(screen.getByRole("button", { name: "Use 6:45 AM" }));
  await screen.findByRole("heading", { name: "Want a one-minute morning check-in?" });
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() =>
    expect(h.api.updateMorningBriefing).toHaveBeenCalledWith({ enabled: true, minute: 405 }),
  );
});

it("turns an existing enabled evening check-in off when the answer is No", async () => {
  h.api.listRituals = vi.fn(async () => ({
    rituals: [
      {
        id: "night",
        trigger: "schedule",
        eventKind: null,
        windowEnds: "end_of_day",
        notify: false,
        liveActivity: false,
        owner: "today",
        template: "evening",
        title: "Wind down",
        enabled: true,
        time: "21:00",
        timeZone: "UTC",
        revision: 3,
        enabledAt: "2026-11-01T00:00:00Z",
        steps: [{ id: "s", label: "Stretch", kind: "checkbox" }],
      } satisfies RitualDefinition,
    ],
  }));
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  await screen.findByRole("heading", { name: "Want a one-minute morning check-in?" });
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await screen.findByRole("heading", { name: "Want a one-minute evening check-in?" });
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() => expect(h.push).toHaveBeenCalledWith("/today-set-up"));
  expect(h.api.saveRitual).toHaveBeenCalledTimes(1);
  expect(h.api.saveRitual.mock.calls[0]?.[1]).toMatchObject({
    owner: "today",
    template: "evening",
    enabled: false,
    expectedRevision: 3,
    title: "Wind down",
    time: "21:00",
  });
});

it("reports a failed answer with Sonner and stays on the question", async () => {
  h.api.updateMorningBriefing = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  h.api.saveRitual = vi.fn(async () => {
    throw new Error("Ritual conflict");
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Morning briefing not saved", {
      description: "Check your connection and try again.",
    }),
  );
  expect(
    screen.getByRole("heading", { name: "Send your morning briefing at 7:30 AM?" }),
  ).toBeVisible();
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it("stays in setup and can retry when completion is not saved", async () => {
  const record = h.api.recordTodaySetupStep as (step: string) => Promise<unknown>;
  let failCompletion = true;
  h.api.recordTodaySetupStep = vi.fn(async (step: string) => {
    if (step === "completed" && failCompletion) throw new TypeError("Failed to fetch");
    return record(step);
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  await screen.findByRole("heading", { name: "Want a one-minute morning check-in?" });
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await screen.findByRole("heading", { name: "Want a one-minute evening check-in?" });
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Today setup not saved", {
      description: "Check your connection and try again.",
    }),
  );
  expect(h.push).not.toHaveBeenCalledWith("/today-set-up");
  expect(
    screen.getByRole("heading", { name: "Want a one-minute evening check-in?" }),
  ).toBeVisible();
  expect(screen.queryByText(inlineResult)).toBeNull();

  failCompletion = false;
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() => expect(h.push).toHaveBeenCalledWith("/today-set-up"));
});

it("reports a failed check-in answer with Sonner, even without an error message", async () => {
  h.api.saveRitual = vi.fn(async () => {
    throw "offline";
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  await screen.findByRole("heading", { name: "Want a one-minute morning check-in?" });
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Morning check-in not turned on", {
      description: "Try again in a moment.",
    }),
  );
  // The question stays so the person can answer again; nothing reports inline.
  expect(
    screen.getByRole("heading", { name: "Want a one-minute morning check-in?" }),
  ).toBeVisible();
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it("falls back to a plain retry line when a briefing save fails without a message", async () => {
  h.api.updateMorningBriefing = vi.fn(async () => {
    throw new Error("");
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Morning briefing not saved", {
      description: "Try again in a moment.",
    }),
  );
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it.each([
  ["after it was seen and left", setup({ status: "seen" })],
  ["after it was completed", setup({ status: "completed" })],
])("does not show again %s; the defaults stand", async (_label, state) => {
  saved = state;
  mount();
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalled());
  expect(screen.getByRole("heading", { name: "You’re clear today" })).toBeVisible();
  expect(screen.queryByLabelText("Today setup")).toBeNull();
  expect(h.api.recordTodaySetupStep).not.toHaveBeenCalled();
  expect(h.api.updateMorningBriefing).not.toHaveBeenCalled();
  expect(h.api.saveRitual).not.toHaveBeenCalled();
});

it.each([
  ["nothing is set up yet", false],
  ["the account could not be checked", null],
])("waits while %s, even though the briefing covers Tasks", async (_label, workspaceSetUp) => {
  // A brand-new account's glance still says "You’re clear today": Tasks is always readable.
  saved = setup({ workspaceSetUp });
  mount();
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalled());
  expect(screen.getByRole("heading", { name: "You’re clear today" })).toBeVisible();
  expect(screen.queryByLabelText("Today setup")).toBeNull();
  expect(h.api.recordTodaySetupStep).not.toHaveBeenCalled();
});

it("moves VoiceOver focus to each new setup question", async () => {
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  const heading = screen.getByRole("heading", { name: "Send your morning briefing at 7:30 AM?" });
  expect(h.focus).toHaveBeenLastCalledWith(heading, "focus");
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  const next = await screen.findByRole("heading", { name: "Want a one-minute morning check-in?" });
  await waitFor(() => expect(h.focus).toHaveBeenLastCalledWith(next, "focus"));
});

it("cannot use a time that is not a time", async () => {
  h.pickMinute = Number.NaN;
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Change time" }));
  fireEvent.click(screen.getByRole("button", { name: "Pick Briefing time" }));
  const use = screen.getByRole("button", { name: "Choose a time" });
  expect(use).toBeDisabled();
  fireEvent.click(use);
  expect(h.api.updateMorningBriefing).not.toHaveBeenCalled();
});

it("hides setup and the briefing setting on the web until web setup exists", async () => {
  h.platform.OS = "web";
  mount(
    <>
      <TodayHome />
      <MorningBriefingSettings />
    </>,
  );
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalled());
  expect(screen.getByRole("heading", { name: "You’re clear today" })).toBeVisible();
  expect(screen.queryByLabelText("Today setup")).toBeNull();
  expect(screen.queryByRole("region", { name: "Morning briefing" })).toBeNull();
  expect(h.api.recordTodaySetupStep).not.toHaveBeenCalled();
});

it("reports a setup step that could not be saved with one Sonner error", async () => {
  h.api.recordTodaySetupStep = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  mount();
  expect(await screen.findByRole("heading", { name: "Here's your day" })).toBeVisible();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Today setup not saved", {
      description: "Check your connection and try again.",
    }),
  );
  expect(h.toast.error).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it("asks the agent order question once after an agent is added", async () => {
  saved = setup({ status: "completed" });
  h.data = {
    ...h.data,
    glance: glance({
      agentConnected: true,
      needsYou: [item(1), item(2)],
      verdict: { kind: "needs_you", count: 2, lastCheckedAt: null, uncheckedWorkspace: null },
    }),
  };
  mount();
  expect(await screen.findByRole("heading", { name: "Is this the right order?" })).toBeVisible();
  expect(screen.getByText("Your agent put “Task 1” first.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Change it" }));
  expect(h.push).toHaveBeenCalledWith("/agent-chat");
  await waitFor(() =>
    expect(screen.queryByRole("heading", { name: "Is this the right order?" })).toBeNull(),
  );
  expect(h.api.recordTodaySetupStep).toHaveBeenCalledWith("agent_order_asked");
});

it("holds the order question back while a source alert shows", async () => {
  saved = setup({ status: "completed" });
  h.data = {
    ...h.data,
    owner: "one-alert",
    glance: glance({
      agentConnected: true,
      needsYou: [item(1), item(2)],
      sources: [{ workspace: "mail", coverage: "stale", checkedAt: "2026-12-07T06:10:00Z" }],
      verdict: { kind: "needs_you", count: 2, lastCheckedAt: null, uncheckedWorkspace: null },
    }),
  };
  mount();
  const mail = await screen.findByRole("button", { name: /^Dismiss: Mail stopped updating/ });
  expect(screen.queryByRole("heading", { name: "Is this the right order?" })).toBeNull();
  fireEvent.click(mail);
  expect(await screen.findByRole("heading", { name: "Is this the right order?" })).toBeVisible();
});

it("does not ask the order question again after it was answered, even if saving failed", async () => {
  saved = setup({ status: "completed" });
  h.api.recordTodaySetupStep = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  h.data = {
    ...h.data,
    glance: glance({
      agentConnected: true,
      needsYou: [item(1), item(2)],
      verdict: { kind: "needs_you", count: 2, lastCheckedAt: null, uncheckedWorkspace: null },
    }),
  };
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss: Is this the right order?" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Answer not saved", {
      description: "Check your connection and try again.",
    }),
  );
  expect(screen.queryByRole("heading", { name: "Is this the right order?" })).toBeNull();
  expect(h.push).not.toHaveBeenCalledWith("/agent-chat");
});

it("does not ask the order question without an agent or after it was asked", async () => {
  saved = setup({ status: "completed", agentOrderAskedAt: "2026-12-06T08:00:00Z" });
  h.data = {
    ...h.data,
    glance: glance({ agentConnected: true, needsYou: [item(1), item(2)] }),
  };
  const view = mount();
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalled());
  expect(screen.queryByText("Is this the right order?")).toBeNull();
  view.unmount();
  saved = setup({ status: "completed" });
  h.data = { ...h.data, glance: glance({ needsYou: [item(1), item(2)] }) };
  mount();
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalledTimes(2));
  expect(screen.queryByText("Is this the right order?")).toBeNull();
});

it("autosaves the morning briefing switch and time silently", async () => {
  mount(<MorningBriefingSettings />);
  const toggle = await screen.findByRole("checkbox", { name: "Morning briefing" });
  expect(toggle).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Pick Time" }));
  await waitFor(() => expect(h.api.updateMorningBriefing).toHaveBeenCalledWith({ minute: 405 }));
  fireEvent.click(toggle);
  await waitFor(() => expect(h.api.updateMorningBriefing).toHaveBeenCalledWith({ enabled: false }));
  expect(screen.getByRole("checkbox", { name: "Morning briefing" })).not.toBeChecked();
  expect(screen.queryByRole("button", { name: "Pick Time" })).toBeNull();
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it("saves picker changes in order and never lets an older response overwrite a newer value", async () => {
  const pending: Array<(setup: TodaySetup) => void> = [];
  h.api.updateMorningBriefing = vi.fn(
    (_change: Partial<TodaySetup["morningBriefing"]>) =>
      new Promise<TodaySetup>((resolve) => pending.push(resolve)),
  );
  mount(<MorningBriefingSettings />);
  const toggle = await screen.findByRole("checkbox", { name: "Morning briefing" });
  h.pickMinute = 6 * 60;
  fireEvent.click(screen.getByRole("button", { name: "Pick Time" }));
  h.pickMinute = 6 * 60 + 45;
  fireEvent.click(screen.getByRole("button", { name: "Pick Time" }));
  fireEvent.click(toggle);
  // One save at a time: the later changes wait for the first.
  await waitFor(() => expect(h.api.updateMorningBriefing).toHaveBeenCalledTimes(1));
  expect(h.api.updateMorningBriefing).toHaveBeenLastCalledWith({ minute: 360 });
  expect(screen.getByRole("checkbox", { name: "Morning briefing" })).not.toBeChecked();
  await act(async () =>
    pending[0]?.(setup({ status: "seen", morningBriefing: { enabled: true, minute: 360 } })),
  );
  await waitFor(() => expect(h.api.updateMorningBriefing).toHaveBeenCalledTimes(2));
  expect(h.api.updateMorningBriefing).toHaveBeenLastCalledWith({ minute: 405 });
  // The first response said "on"; the newer "off" still shows.
  expect(screen.getByRole("checkbox", { name: "Morning briefing" })).not.toBeChecked();
  await act(async () =>
    pending[1]?.(setup({ status: "seen", morningBriefing: { enabled: true, minute: 405 } })),
  );
  await waitFor(() => expect(h.api.updateMorningBriefing).toHaveBeenCalledTimes(3));
  expect(h.api.updateMorningBriefing).toHaveBeenLastCalledWith({ enabled: false });
  expect(screen.getByRole("checkbox", { name: "Morning briefing" })).not.toBeChecked();
  await act(async () =>
    pending[2]?.(setup({ status: "seen", morningBriefing: { enabled: false, minute: 405 } })),
  );
  expect(screen.getByRole("checkbox", { name: "Morning briefing" })).not.toBeChecked();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("restores the saved value and reports a failed autosave with one Sonner error", async () => {
  h.api.updateMorningBriefing = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  mount(<MorningBriefingSettings />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Morning briefing" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Morning briefing not saved", {
      description: "Check your connection and try again.",
    }),
  );
  expect(h.toast.error).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(screen.getByRole("checkbox", { name: "Morning briefing" })).toBeChecked(),
  );
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it("reports a failing burst of picker changes with one Sonner error", async () => {
  const pending: Array<(error: Error) => void> = [];
  h.api.updateMorningBriefing = vi.fn(
    (_change: Partial<TodaySetup["morningBriefing"]>) =>
      new Promise<TodaySetup>((_resolve, reject) => pending.push(reject)),
  );
  mount(<MorningBriefingSettings />);
  await screen.findByRole("checkbox", { name: "Morning briefing" });
  for (const minute of [6 * 60, 6 * 60 + 15, 6 * 60 + 45]) {
    h.pickMinute = minute;
    fireEvent.click(screen.getByRole("button", { name: "Pick Time" }));
  }
  for (const call of [1, 2, 3]) {
    await waitFor(() => expect(h.api.updateMorningBriefing).toHaveBeenCalledTimes(call));
    await act(async () => pending[call - 1]?.(new TypeError("Failed to fetch")));
  }
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Morning briefing not saved", {
      description: "Check your connection and try again.",
    }),
  );
  expect(h.toast.error).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it("still reports a failed time change when a later switch change saves", async () => {
  const settle: Array<{ resolve: (setup: TodaySetup) => void; reject: (error: Error) => void }> =
    [];
  h.api.updateMorningBriefing = vi.fn(
    (_change: Partial<TodaySetup["morningBriefing"]>) =>
      new Promise<TodaySetup>((resolve, reject) => settle.push({ resolve, reject })),
  );
  mount(<MorningBriefingSettings />);
  await screen.findByRole("checkbox", { name: "Morning briefing" });
  h.pickMinute = 8 * 60;
  fireEvent.click(screen.getByRole("button", { name: "Pick Time" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Morning briefing" }));
  await waitFor(() => expect(h.api.updateMorningBriefing).toHaveBeenCalledTimes(1));
  await act(async () => settle[0]?.reject(new TypeError("Failed to fetch")));
  await waitFor(() => expect(h.api.updateMorningBriefing).toHaveBeenCalledTimes(2));
  await act(async () =>
    settle[1]?.resolve(setup({ morningBriefing: { enabled: false, minute: 450 } })),
  );
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Morning briefing not saved", {
      description: "Check your connection and try again.",
    }),
  );
  expect(h.toast.error).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it("keeps the decision alert off until asked, and restores it when a save fails", async () => {
  mount(<DecisionAlertSettings />);
  const name = "Before a decision closes";
  expect(await screen.findByRole("checkbox", { name })).not.toBeChecked();
  fireEvent.click(screen.getByRole("checkbox", { name }));
  await waitFor(() => expect(h.api.updateDecisionAlerts).toHaveBeenCalledWith({ enabled: true }));
  expect(screen.getByRole("checkbox", { name })).toBeChecked();
  expect(h.toast.success).not.toHaveBeenCalled();
  h.api.updateDecisionAlerts = vi.fn().mockRejectedValue(new Error("offline"));
  await waitFor(() => expect(screen.getByRole("checkbox", { name })).toBeChecked());
  fireEvent.click(screen.getByRole("checkbox", { name }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("checkbox", { name })).toBeChecked();
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it("hides the decision alert until an agent is added", async () => {
  saved = setup({
    agents: { finances: false, mail: false, tasks: false, calendar: false, coordinator: false },
  });
  mount(<DecisionAlertSettings />);
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalled());
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("says how to receive the briefing when this iPhone has no push opt-in", async () => {
  h.push_state = { enabled: false, mailEnabled: false };
  mount(<MorningBriefingSettings />);
  expect(
    await screen.findByText(
      "Turn on Finance or Mail notifications above to get it on this iPhone.",
    ),
  ).toBeVisible();
});

it("leaves both the briefing and rituals untouched when abandoned at the last question", async () => {
  const view = mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Change time" }));
  fireEvent.click(screen.getByRole("button", { name: "Pick Briefing time" }));
  fireEvent.click(screen.getByRole("button", { name: "Use 6:45 AM" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  await screen.findByText("Want a one-minute evening check-in?");
  view.unmount();
  expect(h.api.updateMorningBriefing).not.toHaveBeenCalled();
  expect(h.api.saveRitual).not.toHaveBeenCalled();
  expect(saved.status).toBe("seen");
});

it.each([450, 360])(
  "keeps the confirmed minute %i after a burst and a failed reread",
  async (confirmed) => {
    h.api.getTodaySetup = vi
      .fn()
      .mockResolvedValueOnce(saved)
      .mockRejectedValue(new Error("offline"));
    h.api.updateMorningBriefing = vi.fn().mockRejectedValue(new Error("offline"));
    if (confirmed === 360)
      h.api.updateMorningBriefing.mockResolvedValueOnce(
        setup({ morningBriefing: { enabled: true, minute: 360 } }),
      );
    mount(<MorningBriefingSettings />);
    const pick = await screen.findByRole("button", { name: "Pick Time" });
    act(() => {
      for (const minute of [360, 375, 405]) {
        h.pickMinute = minute;
        fireEvent.click(pick);
      }
    });
    await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalledTimes(2));
    expect(h.api.updateMorningBriefing).toHaveBeenCalledTimes(3);
    expect(
      clients[0]?.getQueryData<TodaySetup>(["today", "owner", "setup"])?.morningBriefing.minute,
    ).toBe(confirmed);
    expect(h.toast.error).toHaveBeenCalledTimes(1);
  },
);
