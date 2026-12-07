// @vitest-environment jsdom
import type {
  RitualDefinition,
  TodayGlance,
  TodayGlanceItem,
  TodaySetup,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TodayHome from "../../app/(workspaces)/index";
import { MorningBriefingSettings } from "./morning-settings";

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
  toast: {
    loading: vi.fn(() => "toast-1"),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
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
    <button type="button" onClick={() => onChange(6 * 60 + 45)}>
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
vi.mock("./today-hero", () => ({ TodayHeroBackdrop: () => null }));
vi.mock("./ritual-card", () => ({ TodayRitualCard: () => null }));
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
  openGlancePath: vi.fn(),
}));

function glance(overrides: Partial<TodayGlance> = {}): TodayGlance {
  return {
    version: 1,
    verdict: { kind: "clear", count: 0, lastCheckedAt: "2026-12-07T06:10:00Z" },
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
    status: "not_started",
    agentOrderAskedAt: null,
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
  h.push_state = null;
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
    listRituals: vi.fn(async () => ({ rituals: [] as RitualDefinition[] })),
    saveRitual: vi.fn(async () => ({})),
  };
});
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});

const inlineResult = /saved|turned on|turned off|couldn.t save|failed/i;

it("walks the first-time setup on the real briefing with taps only", async () => {
  mount();
  expect(await screen.findByRole("heading", { name: "Here's your day" })).toBeVisible();
  // The real briefing is underneath; its coverage rows add unconnected workspaces in one tap.
  expect(screen.getByRole("heading", { name: "You're clear" })).toBeVisible();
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
  expect(h.api.updateMorningBriefing).toHaveBeenCalledWith({ enabled: true, minute: 450 });
  expect(screen.getByText("Glance at today's briefing")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  expect(
    await screen.findByRole("heading", { name: "Want a one-minute evening check-in?" }),
  ).toBeVisible();
  expect(h.api.saveRitual).toHaveBeenCalledTimes(1);
  expect(h.api.saveRitual.mock.calls[0]?.[0]).toMatchObject({
    kind: "morning",
    enabled: true,
    expectedRevision: 0,
    timeZone: "UTC",
    steps: [
      { label: "Glance at today's briefing", kind: "checkbox" },
      { label: "Pick the one thing that matters most", kind: "checkbox" },
    ],
  });

  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() => expect(h.push).toHaveBeenCalledWith("/today-set-up"));
  // No evening ritual existed, so "No" writes nothing.
  expect(h.api.saveRitual).toHaveBeenCalledTimes(1);
  expect(h.api.recordTodaySetupStep).toHaveBeenCalledWith("completed");
  expect(screen.queryByLabelText("Today setup")).toBeNull();
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("changes the briefing time with the picker, no typing", async () => {
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Change time" }));
  fireEvent.click(screen.getByRole("button", { name: "Pick Briefing time" }));
  fireEvent.click(screen.getByRole("button", { name: "Use 6:45 AM" }));
  await screen.findByRole("heading", { name: "Want a one-minute morning check-in?" });
  expect(h.api.updateMorningBriefing).toHaveBeenCalledWith({ enabled: true, minute: 405 });
});

it("turns an existing enabled evening check-in off when the answer is No", async () => {
  h.api.listRituals = vi.fn(async () => ({
    rituals: [
      {
        id: "night",
        kind: "night",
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
  expect(h.api.saveRitual.mock.calls[0]?.[0]).toMatchObject({
    kind: "night",
    enabled: false,
    expectedRevision: 3,
    title: "Wind down",
    time: "21:00",
  });
});

it("reports a failed answer with Sonner and stays on the question", async () => {
  h.api.updateMorningBriefing = vi.fn(async () => {
    throw new Error("Network unavailable");
  });
  h.api.saveRitual = vi.fn(async () => {
    throw new Error("Ritual conflict");
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Morning briefing not saved", {
      description: "Network unavailable",
    }),
  );
  expect(
    screen.getByRole("heading", { name: "Send your morning briefing at 7:30 AM?" }),
  ).toBeVisible();
  expect(screen.queryByText(inlineResult)).toBeNull();
});

it.each([
  ["after it was seen and left", setup({ status: "seen" })],
  ["after it was completed", setup({ status: "completed" })],
])("does not show again %s; the defaults stand", async (_label, state) => {
  saved = state;
  mount();
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalled());
  expect(screen.getByRole("heading", { name: "You're clear" })).toBeVisible();
  expect(screen.queryByLabelText("Today setup")).toBeNull();
  expect(h.api.recordTodaySetupStep).not.toHaveBeenCalled();
  expect(h.api.updateMorningBriefing).not.toHaveBeenCalled();
  expect(h.api.saveRitual).not.toHaveBeenCalled();
});

it("waits until a workspace is set up", async () => {
  h.data = {
    ...h.data,
    glance: glance({ verdict: { kind: "not_set_up", count: 0, lastCheckedAt: null } }),
  };
  mount();
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalled());
  expect(screen.queryByLabelText("Today setup")).toBeNull();
  expect(h.api.recordTodaySetupStep).not.toHaveBeenCalled();
});

it("asks the agent order question once after an agent is added", async () => {
  saved = setup({ status: "completed" });
  h.data = {
    ...h.data,
    glance: glance({
      agentConnected: true,
      needsYou: [item(1), item(2)],
      verdict: { kind: "needs_you", count: 2, lastCheckedAt: null },
    }),
  };
  mount();
  expect(
    await screen.findByRole("heading", { name: "Is this the right order for today?" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Not quite" }));
  expect(h.push).toHaveBeenCalledWith("/agent-chat");
  await waitFor(() =>
    expect(
      screen.queryByRole("heading", { name: "Is this the right order for today?" }),
    ).toBeNull(),
  );
  expect(h.api.recordTodaySetupStep).toHaveBeenCalledWith("agent_order_asked");
});

it("does not ask the order question without an agent or after it was asked", async () => {
  saved = setup({ status: "completed", agentOrderAskedAt: "2026-12-06T08:00:00Z" });
  h.data = {
    ...h.data,
    glance: glance({ agentConnected: true, needsYou: [item(1), item(2)] }),
  };
  const view = mount();
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalled());
  expect(screen.queryByText("Is this the right order for today?")).toBeNull();
  view.unmount();
  saved = setup({ status: "completed" });
  h.data = { ...h.data, glance: glance({ needsYou: [item(1), item(2)] }) };
  mount();
  await waitFor(() => expect(h.api.getTodaySetup).toHaveBeenCalledTimes(2));
  expect(screen.queryByText("Is this the right order for today?")).toBeNull();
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

it("restores the saved value and reports a failed autosave with one Sonner error", async () => {
  h.api.updateMorningBriefing = vi.fn(async () => {
    throw new Error("Network unavailable");
  });
  mount(<MorningBriefingSettings />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Morning briefing" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Morning briefing not saved", {
      description: "Network unavailable",
    }),
  );
  expect(h.toast.error).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(screen.getByRole("checkbox", { name: "Morning briefing" })).toBeChecked(),
  );
  expect(screen.queryByText(inlineResult)).toBeNull();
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
