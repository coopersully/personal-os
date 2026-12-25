// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CalendarAgentScreen } from "./agent-screen";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  share: vi.fn(async (_content: { message: string }) => ({ action: "sharedAction" })),
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
  undo: vi.fn(async () => ({})),
  cancel: vi.fn(async () => ({})),
  setup: vi.fn(),
  events: [
    {
      id: "added-1",
      status: "added",
      eventId: "event-1",
      title: "Dinner",
      startsAt: "2026-10-13T19:00:00Z",
      endsAt: "2026-10-13T21:00:00Z",
      timezone: "UTC",
      mailMessageId: "message-1",
      mailThreadId: "thread-1",
      evidence: { kind: "booking", summary: "Table booked for 7pm." },
      addedBy: "Calendar agent on Claude",
      createdAt: "2026-10-11T15:00:00Z",
      undoneAt: null,
    },
  ],
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Share: { share: h.share },
}));
vi.mock("expo-router", () => ({ Stack: { Screen: () => null } }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner" } },
    session: {
      api: () => ({
        getCalendarAgentSetup: h.setup,
        listCalendarAgentEvents: async () => ({ events: h.events }),
        undoCalendarAgentEvent: h.undo,
        cancelCalendarAgent: h.cancel,
      }),
    },
  }),
}));
const setup = (schedule: object = {}) => ({
  bootstrap: "Run Calendar hourly",
  schedules: [
    {
      id: "schedule-1",
      label: "Calendar agent",
      state: "active",
      version: 1,
      lastObservedAt: null,
      ...schedule,
    },
  ],
});
beforeEach(() => {
  vi.clearAllMocks();
  h.setup.mockResolvedValue(setup());
});
afterEach(cleanup);

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CalendarAgentScreen />
    </QueryClientProvider>,
  );
}

it("shares the setup message and undoes an added event through one Sonner toast", async () => {
  mount();
  expect(await screen.findByText(/Your Calendar agent is connected/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Share Calendar setup message" }));
  await waitFor(() => expect(h.share).toHaveBeenCalledWith({ message: "Run Calendar hourly" }));
  expect(await screen.findByText(/Table booked for 7pm/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Undo Dinner" }));
  await waitFor(() => expect(h.undo).toHaveBeenCalledWith("added-1"));
  expect(h.toast.loading).toHaveBeenCalledWith("Undoing…");
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Removed Dinner", { id: "toast" }),
  );
  // The result is a toast, never inline copy.
  expect(screen.queryByText("Removed Dinner")).toBeNull();
});

it("reports a failed Undo through Sonner only", async () => {
  h.undo.mockRejectedValueOnce(Error("offline"));
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Undo Dinner" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t undo", {
      id: "toast",
      description: "Try again in a moment.",
    }),
  );
  expect(screen.queryByText(/Couldn’t undo/)).toBeNull();
});

it("explains how to start an agent that isn’t connected, and what was already undone", async () => {
  h.setup.mockResolvedValue(setup({ state: "cancelled", lastObservedAt: "2026-10-11T15:00:00Z" }));
  const [dinner] = h.events;
  h.events.push({ ...dinner, id: "added-2", title: "Lunch", status: "undone" } as never);
  mount();
  expect(await screen.findByText(/^Start a dedicated Calendar chat/)).toBeVisible();
  expect(screen.getByText(/Last check/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Disconnect this agent" })).toBeNull();
  expect(await screen.findByText(/^Lunch .*Undone$/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Undo Lunch" })).toBeNull();
  h.events.pop();
  h.share.mockRejectedValueOnce(new Error("closed"));
  fireEvent.click(screen.getByRole("button", { name: "Share Calendar setup message" }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
});

it("offers another try when the setup can’t be read", async () => {
  h.setup.mockRejectedValueOnce(new Error("offline"));
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Retry agent setup" }));
  expect(await screen.findByText(/Your Calendar agent is connected/)).toBeVisible();
});
