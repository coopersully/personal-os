// @vitest-environment jsdom
import type { AutomationHostSchedule } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TasksUpkeepStatus, tasksUpkeepInstalled } from "./upkeep";
import { TasksUpkeepScreen } from "./upkeep-screen";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
type ToastOptions = { id?: string; action?: { label: string; onClick: () => void } };
const h = vi.hoisted(() => ({
  push: vi.fn(),
  setup: vi.fn(),
  cancel: vi.fn(),
  replace: vi.fn(),
  share: vi.fn(async () => ({})),
  toast: {
    loading: vi.fn((_title: string) => "toast"),
    success: vi.fn((_title: string, _options?: ToastOptions) => "toast"),
    info: vi.fn((_title: string, _options?: ToastOptions) => "toast"),
    error: vi.fn((_title: string, _options?: ToastOptions) => "toast"),
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  router: { replace: h.replace, push: h.push, back: vi.fn(), canGoBack: () => false },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../../components/setup-avatar", () => ({
  SetupAvatarMotion: ({ children }: PropsWithChildren) => children,
  SetupAvatar: ({ step }: { step: number }) => <span data-testid="avatar-step">{step}</span>,
}));
vi.mock("../../components/glass-button", () => ({ GlassButton: () => null }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Share: { share: h.share },
    ActivityIndicator: ({ accessibilityLabel }: { accessibilityLabel?: string }) => (
      <span role="progressbar" aria-label={accessibilityLabel} />
    ),
  };
});
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => undefined,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner" } },
    session: { api: () => ({ getTasksHostSetup: h.setup, cancelTasksHost: h.cancel }) },
  }),
}));

const host = (patch: Partial<AutomationHostSchedule> = {}) =>
  ({
    id: "00000000-0000-4000-8000-000000000184",
    tenantAuthorizationConnectionId: "00000000-0000-4000-8000-000000000001",
    label: "Tasks upkeep",
    effectiveScopes: ["tasks:read", "today:publish"],
    lastObservedAt: null,
    version: 1,
    createdAt: "2026-12-06T15:00:00.000Z",
    updatedAt: "2026-12-06T15:00:00.000Z",
    hostSurface: "claude_code_routine",
    hostAutomationId: "routine",
    trigger: { type: "scheduled", localTimes: ["08:00"], timeZone: "UTC" },
    state: "active",
    nextExpectedAt: "2026-12-07T08:00:00.000Z",
    ...patch,
  }) as AutomationHostSchedule;

function view(node: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
beforeEach(() => {
  h.setup.mockResolvedValue({ bootstrap: "Install Tasks upkeep.", schedules: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("counts only an active host as a registered Tasks agent", () => {
  expect(tasksUpkeepInstalled(undefined)).toBe(false);
  expect(tasksUpkeepInstalled([host({ state: "revoked", nextExpectedAt: null })])).toBe(false);
  expect(tasksUpkeepInstalled([host()])).toBe(true);
});

it("shows no status line until a Tasks agent is registered", async () => {
  const { container } = view(<TasksUpkeepStatus />);
  await waitFor(() => expect(h.setup).toHaveBeenCalled());
  expect(container.textContent).toBe("");
  cleanup();
  h.setup.mockResolvedValue({
    bootstrap: "",
    schedules: [host({ lastObservedAt: "2026-12-06T15:00:00.000Z" })],
  });
  view(<TasksUpkeepStatus />);
  expect(await screen.findByText(/^Upkeep · last check/)).toBeTruthy();
});

it("tours setup, waits for the agent to register itself, then opens Decisions", async () => {
  view(<TasksUpkeepScreen />);
  expect(screen.getByText("Tasks upkeep")).toBeTruthy();
  expect(screen.getByText(/Nothing changes until you answer/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText("Connect agent")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "View instructions" }));
  expect(screen.getByText("Install Tasks upkeep.")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Check connection" }));
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith("Waiting for your agent to register", {
      id: "toast",
    }),
  );
  expect(h.toast.loading).toHaveBeenCalledWith("Checking Tasks connection…");

  h.setup.mockResolvedValue({ bootstrap: "Install Tasks upkeep.", schedules: [host()] });
  fireEvent.click(screen.getByRole("button", { name: "Check connection" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Tasks upkeep connected", { id: "toast" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Open decisions" }));
  expect(h.replace).toHaveBeenCalledWith("/tasks/review");
  // Feedback is Sonner only: no inline result copy.
  expect(screen.queryByText("Tasks upkeep connected")).toBeNull();
});

it("disconnects a registered agent with one Sonner toast", async () => {
  h.setup.mockResolvedValue({ bootstrap: "Install Tasks upkeep.", schedules: [host()] });
  h.cancel.mockResolvedValue({ schedule: host({ state: "revoked", nextExpectedAt: null }) });
  view(<TasksUpkeepScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect this agent" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Tasks agent disconnected", { id: "toast" }),
  );
  expect(h.cancel).toHaveBeenCalledWith(host().id, 1);
  expect(screen.queryByText("Tasks agent disconnected")).toBeNull();
});

it("reuses Mail's interrupt setting instead of asking again", async () => {
  h.setup.mockResolvedValue({
    bootstrap: "Install Tasks upkeep.",
    interrupt: "daily",
    schedules: [host()],
  });
  view(<TasksUpkeepScreen />);
  expect(
    await screen.findByText(
      "Tasks uses Mail’s “How often should I interrupt you?” setting: Once a day. Up to 1 Tasks card waits at once.",
    ),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Change in Mail" }));
  expect(h.push).toHaveBeenCalledWith("/mail/managed");
});
