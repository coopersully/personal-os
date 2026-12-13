// @vitest-environment jsdom
import type { AutomationHostSchedule } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TasksUpkeepScreen from "../../app/tasks/upkeep";
import { TasksUpkeepStatus, tasksUpkeepInstalled } from "./upkeep";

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
  back: vi.fn(),
  canGoBack: vi.fn(() => false),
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
  router: { replace: h.replace, push: h.push, back: h.back, canGoBack: h.canGoBack },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../../components/setup-avatar", () => ({
  SetupAvatarMotion: ({ children }: PropsWithChildren) => children,
  SetupAvatar: ({ step }: { step: number }) => <span data-testid="avatar-step">{step}</span>,
}));
vi.mock("../../components/glass-button", () => ({
  GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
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

it("removes the disconnected agent before the refresh resolves with one Sonner toast", async () => {
  let finish!: () => void;
  const refresh = new Promise<void>((resolve) => {
    finish = resolve;
  });
  h.setup
    .mockResolvedValueOnce({ bootstrap: "Install Tasks upkeep.", schedules: [host()] })
    .mockImplementationOnce(async () => {
      await refresh;
      return { bootstrap: "", schedules: [] };
    });
  h.cancel.mockResolvedValueOnce({ schedule: host({ state: "revoked", nextExpectedAt: null }) });
  view(<TasksUpkeepScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect this agent" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Tasks agent disconnected", { id: "toast" }),
  );
  expect(h.cancel).toHaveBeenCalledWith(host().id, 1);
  await waitFor(() => expect(screen.queryByText("Open decisions")).toBeNull());
  expect(screen.queryByText("Tasks agent disconnected")).toBeNull();
  finish();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Check connection" })).toBeEnabled(),
  );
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
      "Tasks follows Mail’s alert setting. Once a day. You can have 1 card waiting at once.",
    ),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Change in Mail" }));
  expect(h.push).toHaveBeenCalledWith("/mail/managed");
});

it("hides cached registration after a failed refresh without retracting confirmed disconnect", async () => {
  h.setup
    .mockResolvedValueOnce({ bootstrap: "", schedules: [host()] })
    .mockRejectedValueOnce(Error("offline"));
  h.cancel.mockResolvedValueOnce({ schedule: host({ state: "revoked", nextExpectedAt: null }) });
  view(<TasksUpkeepScreen />);
  fireEvent.click(await screen.findByText("Disconnect this agent"));
  const retry = await screen.findByText("Retry loading Tasks upkeep setup");
  expect(screen.queryByText("Open decisions")).toBeNull();
  expect(screen.queryByText("Disconnect this agent")).toBeNull();
  expect(h.toast.success).toHaveBeenCalledWith("Tasks agent disconnected", { id: "toast" });
  expect(h.toast.error).not.toHaveBeenCalled();
  fireEvent.click(retry);
  expect(await screen.findByText("View instructions")).toBeVisible();
});
it("retains registration on rejected disconnect and reports the error only via Sonner", async () => {
  h.setup.mockResolvedValue({
    bootstrap: "",
    interrupt: "as_it_happens",
    schedules: [host({ lastObservedAt: "2026-12-06T15:00:00Z" })],
  });
  h.cancel.mockRejectedValueOnce(Error("conflict"));
  view(<TasksUpkeepScreen />);
  expect(await screen.findByText(/6 cards waiting/)).toBeVisible();
  expect(screen.getByText(/Last check/)).toBeVisible();
  fireEvent.click(screen.getByText("Disconnect this agent"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Couldn’t disconnect"), {
      id: "toast",
    }),
  );
  expect(screen.queryByText(/Couldn’t disconnect/)).toBeNull();
  expect(screen.getByText("Open decisions")).toBeVisible();
});
it("retries a failed check and handles a rejected share without inline results", async () => {
  view(<TasksUpkeepScreen />);
  fireEvent.click(screen.getByText("Continue"));
  h.share.mockRejectedValueOnce(Error("offline"));
  fireEvent.click(await screen.findByText("Share Tasks setup instructions"));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Couldn’t share instructions."));
  h.setup.mockRejectedValueOnce(Error("offline"));
  fireEvent.click(screen.getByText("Check connection"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t check the Tasks connection.",
      expect.objectContaining({ id: "toast" }),
    ),
  );
  expect(screen.queryByText(/Couldn’t/)).toBeNull();
  h.toast.error.mock.calls.at(-1)?.[1]?.action?.onClick();
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith("Waiting for your agent to register", {
      id: "toast",
    }),
  );
});
it("does not present registration as a completed check", async () => {
  h.setup.mockResolvedValue({ schedules: [host()] });
  view(<TasksUpkeepStatus />);
  expect(await screen.findByText("Upkeep · waiting for the first check")).toBeVisible();
});
it("uses only the latest actual check across active hosts", async () => {
  h.setup.mockResolvedValue({
    schedules: [
      host(),
      host({ lastObservedAt: "2026-12-01T15:00:00Z" }),
      host({ lastObservedAt: "2026-11-24T15:00:00Z" }),
      host({ state: "revoked", lastObservedAt: "2026-12-04T15:00:00Z" }),
    ],
  });
  view(<TasksUpkeepStatus />);
  expect(await screen.findByText(/^Upkeep · last check/)).toHaveTextContent(
    new Date("2026-12-01T15:00:00Z").toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }),
  );
});

it("leaves setup from a failed initial read and returns to the tour from instructions", async () => {
  h.setup.mockRejectedValueOnce(Error("offline"));
  view(<TasksUpkeepScreen />);
  await screen.findByText("Retry loading Tasks upkeep setup");
  fireEvent.click(screen.getByText("Back"));
  expect(h.replace).toHaveBeenCalledWith("/tasks");
  cleanup();
  view(<TasksUpkeepScreen />);
  fireEvent.click(screen.getByText("Continue"));
  await screen.findByText("View instructions");
  fireEvent.click(screen.getByText("Back"));
  expect(screen.getByText("Continue")).toBeVisible();
  h.canGoBack.mockReturnValueOnce(true);
  fireEvent.click(screen.getByText("Close"));
  expect(h.back).toHaveBeenCalledOnce();
});
