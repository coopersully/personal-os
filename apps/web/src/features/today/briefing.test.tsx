// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { TodayGlance, TodayGlanceItem, TodayGlanceSource } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PropsWithChildren } from "react";
import { MemoryRouter } from "react-router-dom";
import { currentApiOrigin } from "@/api-origin";
import { createAppQueryClient } from "@/lib/query-client";
import { TodayBriefing, TodayPage } from "./briefing";

type ToastOptions = {
  id?: string;
  description?: string;
  action?: { label: string; onClick: () => void };
};
const h = vi.hoisted(() => ({
  api: {} as Record<string, unknown>,
  toast: {
    loading: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    success: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    error: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    info: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    dismiss: vi.fn(),
  },
  navigate: vi.fn(),
}));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => h.navigate,
}));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/api", () => ({
  api: new Proxy({}, { get: (_target, key: string) => h.api[key] }),
  errorMessage: (error: Error) => error.message,
}));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const covered = (workspace: TodayGlanceSource["workspace"]): TodayGlanceSource => ({
  workspace,
  coverage: "covered",
  checkedAt: "2026-12-07T14:10:00.000Z",
});

function row(n: number, overrides: Partial<TodayGlanceItem> = {}): TodayGlanceItem {
  return {
    id: `task:${uuid(n)}`,
    workspace: "tasks",
    kind: "task",
    recordId: uuid(n),
    title: `Task ${n}`,
    context: "Due 3:00 PM",
    urgency: "timed_today",
    at: "2026-12-07T21:00:00.000Z",
    path: `/tasks?task=${uuid(n)}`,
    action: "complete",
    reason: null,
    ...overrides,
  };
}

function glance(overrides: Partial<TodayGlance> = {}): TodayGlance {
  return {
    version: 1,
    verdict: {
      kind: "needs_you",
      count: 2,
      lastCheckedAt: "2026-12-07T14:10:00.000Z",
      uncheckedWorkspace: null,
    },
    needsYou: [row(1), row(2)],
    checklist: [],
    nextEvent: null,
    money: null,
    handledCount: 0,
    sources: [covered("tasks"), covered("calendar"), covered("mail"), covered("finances")],
    agentConnected: false,
    timeZone: "UTC",
    generatedAt: "2026-12-07T14:12:00.000Z",
    ...overrides,
  };
}

let queryClient: QueryClient;
function Wrapper({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/today"]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}
const today = new Date("2026-12-07T15:00:00.000Z");
const show = (value: TodayGlance, now = today) =>
  render(<TodayBriefing glance={value} now={now} />, { wrapper: Wrapper });

beforeEach(() => {
  vi.clearAllMocks();
  h.api = { getMe: vi.fn(async () => ({ id: "user-a" })) };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryDefaults(["me"], { staleTime: Number.POSITIVE_INFINITY });
  queryClient.setQueryData(["me"], { id: "user-a" });
});

describe("verdict", () => {
  it("opens on the server's verdict line", () => {
    show(glance());
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("2 things need you");
  });

  it("says clear only when the server says clear", () => {
    show(
      glance({
        verdict: { kind: "clear", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
        needsYou: [],
      }),
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("You're clear");
    expect(screen.queryByRole("list", { name: "Needs you" })).not.toBeInTheDocument();
  });

  it("replaces the verdict with the last check time when a source is stale", () => {
    show(
      glance({
        verdict: {
          kind: "stale",
          count: 1,
          lastCheckedAt: "2026-12-07T06:10:00.000Z",
          uncheckedWorkspace: null,
        },
        needsYou: [row(1)],
        sources: [
          covered("tasks"),
          { workspace: "mail", coverage: "stale", checkedAt: "2026-12-07T06:10:00.000Z" },
        ],
      }),
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Last checked 6:10");
    expect(screen.queryByText(/You're clear|need you/)).not.toBeInTheDocument();
    // Items already known still show under a stale verdict.
    expect(screen.getByRole("link", { name: "Task 1" })).toBeInTheDocument();
  });

  it("names the day of a last check from an earlier day", () => {
    show(
      glance({
        verdict: {
          kind: "stale",
          count: 0,
          lastCheckedAt: "2026-12-06T18:10:00.000Z",
          uncheckedWorkspace: null,
        },
        needsYou: [],
      }),
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "Last checked yesterday 6:10",
    );
  });

  it("says nohmi can't see the workspaces when the grant hides them, never clear or set up", () => {
    show(
      glance({
        verdict: { kind: "no_access", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
        needsYou: [],
        sources: [
          { workspace: "tasks", coverage: "no_access", checkedAt: null },
          { workspace: "calendar", coverage: "no_access", checkedAt: null },
        ],
      }),
    );
    const verdict = screen.getByRole("heading", { level: 2 });
    expect(verdict).toHaveTextContent("nohmi can't see your workspaces from here");
    expect(verdict).toHaveAttribute("data-verdict", "no_access");
    expect(screen.queryByText(/You're clear|Set up a workspace/)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Coming up" })).not.toBeInTheDocument();
    const coverage = screen.getByRole("region", { name: "Coverage" });
    expect(within(coverage).getAllByText("No access")).toHaveLength(2);
    expect(within(coverage).queryByRole("link")).not.toBeInTheDocument();
  });

  it("asks for setup when no workspace is connected", () => {
    show(
      glance({
        verdict: { kind: "not_set_up", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
        needsYou: [],
      }),
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "Set up a workspace to start your briefing",
    );
  });
});

describe("needs you", () => {
  it("shows at most five rows with title, one context line, workspace identity and record link", () => {
    const rows = [1, 2, 3, 4, 5, 6].map((n) => row(n));
    rows[1] = row(2, {
      workspace: "mail",
      kind: "mail_thread",
      action: "open",
      title: "Lease renewal",
      context: "From Dana · waiting 2 days",
      path: `/mail?thread=${uuid(2)}`,
    });
    show(
      glance({
        verdict: { kind: "needs_you", count: 9, lastCheckedAt: null, uncheckedWorkspace: null },
        needsYou: rows,
      }),
    );
    const list = screen.getByRole("list", { name: "Needs you" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    expect(within(list).queryByRole("link", { name: "Task 6" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("9 things need you");
    const mail = within(list).getByRole("link", { name: "Lease renewal" });
    expect(mail).toHaveAttribute("href", `/mail?thread=${uuid(2)}`);
    const mailRow = mail.closest("[data-workspace]");
    expect(mailRow).toHaveAttribute("data-workspace", "mail");
    expect(within(mailRow as HTMLElement).getByText("From Dana · waiting 2 days")).toBeVisible();
    // Open-only rows have no completion control.
    expect(screen.queryByRole("checkbox", { name: "Complete Lease renewal" })).toBeNull();
  });

  it("completes a task in place through Tasks with one Sonner toast and Undo", async () => {
    const task = { id: uuid(1), revision: 3, lifecycle: "open" };
    h.api.getTask = vi.fn(async () => task);
    h.api.completeTask = vi.fn(async () => ({ ...task, lifecycle: "completed", revision: 4 }));
    h.api.reopenTask = vi.fn(async () => ({ ...task, revision: 5 }));
    show(glance());
    await userEvent.click(screen.getByRole("checkbox", { name: "Complete Task 1" }));
    await waitFor(() =>
      expect(h.api.completeTask).toHaveBeenCalledWith(uuid(1), { expectedRevision: 3 }),
    );
    expect(h.toast.loading).toHaveBeenCalledWith("Completing task…");
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(
        "Task completed.",
        expect.objectContaining({
          id: "toast-1",
          action: expect.objectContaining({ label: "Undo" }),
        }),
      ),
    );
    expect(screen.queryByText(/Task completed/)).not.toBeInTheDocument();
  });

  it("completes a reminder at its current version and Undo guards on the returned version", async () => {
    h.api.getReminder = vi.fn(async () => ({ id: uuid(7), updatedAt: "2026-12-07T10:00:00.000Z" }));
    h.api.completeReminder = vi.fn(async (_id: string, done: boolean) => ({
      id: uuid(7),
      updatedAt: done ? "2026-12-07T14:20:00.000Z" : "2026-12-07T14:21:00.000Z",
    }));
    show(
      glance({
        needsYou: [
          row(7, { kind: "reminder", title: "Call the bank", path: `/tasks?reminder=${uuid(7)}` }),
        ],
      }),
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Complete Call the bank" }));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(
        "Reminder completed.",
        expect.objectContaining({ id: "toast-1" }),
      ),
    );
    expect(h.toast.loading).toHaveBeenCalledWith("Completing reminder…");
    expect(h.api.completeReminder).toHaveBeenCalledWith(uuid(7), true, "2026-12-07T10:00:00.000Z");
    const undo = h.toast.success.mock.calls[0]?.[1]?.action;
    expect(undo?.label).toBe("Undo");
    await act(async () => undo?.onClick());
    await waitFor(() =>
      expect(h.api.completeReminder).toHaveBeenLastCalledWith(
        uuid(7),
        false,
        "2026-12-07T14:20:00.000Z",
      ),
    );
    // Undo writes against the version the completion returned, without a fresh read.
    expect(h.api.getReminder).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenLastCalledWith("Reminder reopened.", { id: "toast-1" }),
    );
    expect(screen.queryByText(/Reminder completed/)).not.toBeInTheDocument();
  });

  it("reports a reminder changed elsewhere through Sonner and writes nothing else", async () => {
    h.api.getReminder = vi.fn(async () => ({ id: uuid(8), updatedAt: "2026-12-07T10:00:00.000Z" }));
    h.api.completeReminder = vi.fn(async () => {
      throw new Error("changed");
    });
    show(glance({ needsYou: [row(8, { kind: "reminder", title: "Renew passport" })] }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Complete Renew passport" }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
    expect(h.api.completeReminder).toHaveBeenCalledOnce();
    expect(h.toast.success).not.toHaveBeenCalled();
  });
});

function controlled<T>() {
  let release: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => (release = done));
  return { promise, release };
}

describe("needs you focus", () => {
  it("abandons completion if the account changes during the task read", async () => {
    const read = controlled<{ id: string; revision: number; lifecycle: string }>();
    h.api.getTask = vi.fn(() => read.promise);
    h.api.completeTask = vi.fn();
    show(glance());
    await userEvent.click(screen.getByRole("checkbox", { name: "Complete Task 1" }));
    expect(h.api.getTask).toHaveBeenCalledOnce();
    act(() => queryClient.setQueryData(["me"], { id: "user-b" }));
    await act(async () => read.release({ id: uuid(1), revision: 3, lifecycle: "open" }));
    expect(h.api.completeTask).not.toHaveBeenCalled();
    expect(h.toast.loading).not.toHaveBeenCalled();
  });

  it("keeps a failed task read from showing an error in the next account", async () => {
    h.api.getTask = vi.fn(async () => {
      queryClient.setQueryData(["me"], { id: "user-b" });
      throw new Error("Old account failed");
    });
    h.api.completeTask = vi.fn();
    show(glance());
    await userEvent.click(screen.getByRole("checkbox", { name: "Complete Task 1" }));
    expect(h.api.getTask).toHaveBeenCalledOnce();
    expect(h.api.completeTask).not.toHaveBeenCalled();
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it("keeps a pending control focusable and moves focus to the next row when the row leaves", async () => {
    const task = { id: uuid(1), revision: 3, lifecycle: "open" };
    const write = controlled<typeof task>();
    h.api.getTask = vi.fn(async () => task);
    h.api.completeTask = vi.fn(() => write.promise);
    const { rerender } = show(glance({ needsYou: [row(1), row(2), row(3)] }));
    const first = screen.getByRole("checkbox", { name: "Complete Task 1" });
    first.focus();
    await userEvent.keyboard(" ");
    await waitFor(() => expect(h.api.completeTask).toHaveBeenCalledOnce());
    // Pending: still focused and announced as unavailable, not disabled.
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute("aria-disabled", "true");
    expect(first).not.toBeDisabled();
    await userEvent.keyboard(" ");
    expect(h.api.completeTask).toHaveBeenCalledOnce();

    await act(async () => write.release({ ...task, lifecycle: "completed", revision: 4 }));
    rerender(<TodayBriefing now={today} glance={glance({ needsYou: [row(2), row(3)] })} />);
    expect(screen.getByRole("checkbox", { name: "Complete Task 2" })).toHaveFocus();
  });

  it("moves focus to the section heading when the last focused row leaves", () => {
    const { rerender } = show(glance({ needsYou: [row(1), row(2)] }));
    screen.getByRole("checkbox", { name: "Complete Task 2" }).focus();
    rerender(<TodayBriefing now={today} glance={glance({ needsYou: [row(1)] })} />);
    expect(screen.getByRole("heading", { name: "Needs you" })).toHaveFocus();
  });

  it("moves focus to the verdict when the section empties", () => {
    const { rerender } = show(glance({ needsYou: [row(1)] }));
    screen.getByRole("checkbox", { name: "Complete Task 1" }).focus();
    rerender(
      <TodayBriefing
        now={today}
        glance={glance({
          verdict: { kind: "clear", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
          needsYou: [],
        })}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
  });

  it("does not steal focus back from Activity when a task disappears", () => {
    const { rerender } = show(glance({ handledCount: 2 }));
    screen.getByRole("checkbox", { name: "Complete Task 1" }).focus();
    const activity = screen.getByRole("link", { name: "2 things handled today" });
    activity.focus();
    rerender(
      <TodayBriefing now={today} glance={glance({ handledCount: 2, needsYou: [row(2)] })} />,
    );
    expect(activity).toHaveFocus();
  });

  it("leaves focus alone when it already moved elsewhere", async () => {
    const { rerender } = show(glance({ needsYou: [row(1), row(2)] }));
    screen.getByRole("checkbox", { name: "Complete Task 1" }).focus();
    screen.getByRole("link", { name: "Task 2" }).focus();
    rerender(<TodayBriefing now={today} glance={glance({ needsYou: [row(2)] })} />);
    expect(screen.getByRole("link", { name: "Task 2" })).toHaveFocus();
  });
});

describe("daily checklist", () => {
  const checklist: TodayGlance["checklist"] = [
    {
      id: `checklist:${uuid(11)}`,
      recordId: uuid(11),
      kind: "task",
      title: "Stretch",
      done: false,
      path: `/tasks?task=${uuid(11)}`,
    },
    {
      id: `checklist:${uuid(12)}`,
      recordId: uuid(12),
      kind: "task",
      title: "Water plants",
      done: true,
      path: `/tasks?task=${uuid(12)}`,
    },
  ];

  it("checks an item in place by writing to Tasks", async () => {
    h.api.getTask = vi.fn(async (id: string) => ({ id, revision: 1, lifecycle: "open" }));
    h.api.completeTask = vi.fn(async (id: string) => ({ id, revision: 2, lifecycle: "completed" }));
    show(glance({ checklist }));
    const list = screen.getByRole("list", { name: "Daily checklist" });
    expect(
      within(list).getByRole("checkbox", { name: "Mark Water plants not done" }),
    ).toBeChecked();
    await userEvent.click(within(list).getByRole("checkbox", { name: "Complete Stretch" }));
    await waitFor(() =>
      expect(h.api.completeTask).toHaveBeenCalledWith(uuid(11), { expectedRevision: 1 }),
    );
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Task completed.", expect.anything()),
    );
    expect(screen.queryByText(/Task completed/)).not.toBeInTheDocument();
  });

  it("unchecks a done item by reopening it in Tasks, with a ten-second Undo", async () => {
    h.api.getTask = vi.fn(async (id: string) => ({ id, revision: 6, lifecycle: "completed" }));
    h.api.reopenTask = vi.fn(async (id: string) => ({ id, revision: 7, lifecycle: "open" }));
    h.api.completeTask = vi.fn(async (id: string) => ({ id, revision: 8, lifecycle: "completed" }));
    show(glance({ checklist }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Mark Water plants not done" }));
    await waitFor(() =>
      expect(h.api.reopenTask).toHaveBeenCalledWith(uuid(12), { expectedRevision: 6 }),
    );
    expect(h.toast.loading).toHaveBeenCalledWith("Reopening task…");
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(
        "Task reopened.",
        expect.objectContaining({
          id: "toast-1",
          duration: 10_000,
          action: expect.objectContaining({ label: "Undo" }),
        }),
      ),
    );
    expect(screen.queryByText(/Task reopened/)).not.toBeInTheDocument();
    // Undo completes the exact revision the reopen returned.
    await act(async () => h.toast.success.mock.lastCall?.[1]?.action?.onClick());
    await waitFor(() =>
      expect(h.api.completeTask).toHaveBeenCalledWith(uuid(12), { expectedRevision: 7 }),
    );
  });

  it("reports a failed check through Sonner only", async () => {
    h.api.getTask = vi.fn(async (id: string) => ({ id, revision: 1, lifecycle: "open" }));
    h.api.completeTask = vi.fn(async () => {
      throw new Error("offline");
    });
    show(glance({ checklist }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Complete Stretch" }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/Couldn’t/)).not.toBeInTheDocument();
  });
});

describe("coming up", () => {
  it("shows only the next event with its leave-by time and links to Calendar", () => {
    show(
      glance({
        nextEvent: {
          recordId: uuid(30),
          title: "Dentist",
          startsAt: "2026-12-07T16:00:00.000Z",
          endsAt: "2026-12-07T17:00:00.000Z",
          location: "Main St",
          leaveBy: "2026-12-07T15:35:00.000Z",
          path: `/calendar?event=${uuid(30)}`,
        },
      }),
    );
    const link = screen.getByRole("link", { name: /Dentist/ });
    expect(link).toHaveAttribute("href", `/calendar?event=${uuid(30)}`);
    expect(link).toHaveTextContent("Leave by 3:35 PM · Main St");
    expect(screen.queryByRole("region", { name: "Today's calendar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "All-day occasions" })).not.toBeInTheDocument();
    expect(document.querySelector(".today-timeline")).toBeNull();
  });

  it("shows the start time when there is no travel estimate", () => {
    show(
      glance({
        nextEvent: {
          recordId: uuid(31),
          title: "Standup",
          startsAt: "2026-12-07T16:00:00.000Z",
          endsAt: "2026-12-07T16:15:00.000Z",
          location: null,
          leaveBy: null,
          path: `/calendar?event=${uuid(31)}`,
        },
      }),
    );
    expect(screen.getByRole("link", { name: /Standup/ })).toHaveTextContent("Starts 4:00 PM");
  });

  it("shows the money line as a row linking to Finances", () => {
    show(
      glance({
        money: { text: "$420 left to spend this month", path: "/finances" },
        sources: [
          covered("tasks"),
          { workspace: "calendar", coverage: "not_connected", checkedAt: null },
        ],
      }),
    );
    expect(screen.getByRole("heading", { name: "Coming up" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "$420 left to spend this month" })).toHaveAttribute(
      "href",
      "/finances",
    );
    // Money alone never implies an empty calendar.
    expect(screen.queryByText(/Nothing else on your calendar/)).not.toBeInTheDocument();
  });

  it("never calls an unconnected calendar empty", () => {
    show(
      glance({
        sources: [
          covered("tasks"),
          { workspace: "calendar", coverage: "not_connected", checkedAt: null },
        ],
      }),
    );
    expect(screen.queryByRole("heading", { name: "Coming up" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing else on your calendar/)).not.toBeInTheDocument();
  });
});

describe("handled and coverage", () => {
  it("shows the handled count and a coverage row per source with honest states", () => {
    show(
      glance({
        handledCount: 4,
        sources: [
          covered("tasks"),
          { workspace: "calendar", coverage: "failed", checkedAt: "2026-12-07T05:00:00.000Z" },
          { workspace: "mail", coverage: "not_connected", checkedAt: null },
          { workspace: "finances", coverage: "stale", checkedAt: "2026-12-07T06:10:00.000Z" },
        ],
      }),
    );
    expect(screen.getByRole("link", { name: "4 things handled today" })).toHaveAttribute(
      "href",
      "/activity",
    );
    const coverage = screen.getByRole("region", { name: "Coverage" });
    const rows = within(coverage).getAllByRole("listitem");
    expect(rows.map((item) => item.textContent?.trim())).toEqual([
      "TasksChecked 2:10",
      "CalendarCouldn’t checkRetry",
      "MailNot connectedAdd Mail",
      "FinancesStill syncing · last checked 6:10Retry",
    ]);
    expect(within(coverage).getByRole("link", { name: "Add Mail" })).toHaveAttribute(
      "href",
      "/settings?page=connections",
    );
    // A stale source is still syncing: no failure or reconnect advice.
    expect(within(coverage).queryByText(/reconnect/i)).not.toBeInTheDocument();
    // An unconnected or failed source never reads as clear.
    expect(within(coverage).queryByText(/clear/i)).not.toBeInTheDocument();
  });

  it("does not invent times or reconnect advice for sources without a last check", () => {
    show(
      glance({
        needsYou: [row(1, { context: null })],
        sources: [
          { workspace: "tasks", coverage: "not_connected", checkedAt: null },
          { workspace: "mail", coverage: "stale", checkedAt: null },
          { workspace: "calendar", coverage: "covered", checkedAt: null },
        ],
      }),
    );
    expect(screen.getByRole("link", { name: "Task 1" })).toBeVisible();
    expect(screen.queryByText("Due 3:00 PM")).toBeNull();
    expect(screen.getByRole("link", { name: "Add Tasks" })).toHaveAttribute("href", "/tasks");
    expect(screen.getByText("Still syncing · not checked yet")).toBeVisible();
    expect(screen.getByText("Checked")).toBeVisible();
    expect(screen.queryByText(/Reconnect/)).toBeNull();
  });

  it("rereads after discovery fails and never claims success for an omitted source", async () => {
    h.api.listConnectors = vi.fn().mockRejectedValue(new Error("Unavailable"));
    h.api.getTodayGlance = vi.fn(async () => glance({ sources: [covered("tasks")] }));
    show(glance({ sources: [{ workspace: "mail", coverage: "stale", checkedAt: null }] }));
    await userEvent.click(screen.getByRole("button", { name: "Retry Mail" }));
    expect(h.api.listConnectors).toHaveBeenCalledOnce();
    expect(h.api.getTodayGlance).toHaveBeenCalledOnce();
    expect(h.toast.error).toHaveBeenCalledWith(
      "Mail still couldn’t be checked.",
      expect.objectContaining({ id: "toast-1" }),
    );
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("abandons a finance retry if the account changes while discovering bank links", async () => {
    h.api.listFinanceAccounts = vi.fn(async () => {
      queryClient.setQueryData(["me"], { id: "user-b" });
      return { accounts: [{ id: "checking", provider: "plaid", status: "connected" }] };
    });
    h.api.syncFinanceAccount = vi.fn();
    h.api.getTodayGlance = vi.fn();
    show(glance({ sources: [{ workspace: "finances", coverage: "stale", checkedAt: null }] }));
    await userEvent.click(screen.getByRole("button", { name: "Retry Finances" }));
    expect(h.api.listFinanceAccounts).toHaveBeenCalledOnce();
    expect(h.api.syncFinanceAccount).not.toHaveBeenCalled();
    expect(h.api.getTodayGlance).not.toHaveBeenCalled();
    expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
  });

  it("discards a retry failure after switching accounts during the glance read", async () => {
    h.api.getTodayGlance = vi.fn(async () => {
      queryClient.setQueryData(["me"], { id: "user-b" });
      throw new Error("Previous account");
    });
    show(glance({ sources: [{ workspace: "tasks", coverage: "failed", checkedAt: null }] }));
    await userEvent.click(screen.getByRole("button", { name: "Retry Tasks" }));
    expect(h.api.getTodayGlance).toHaveBeenCalledOnce();
    expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
    expect(h.toast.error).not.toHaveBeenCalled();
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("names the day on a coverage line checked before today", () => {
    show(
      glance({
        sources: [
          { workspace: "tasks", coverage: "covered", checkedAt: "2026-12-06T06:10:00.000Z" },
          { workspace: "mail", coverage: "stale", checkedAt: "2026-12-06T06:10:00.000Z" },
          { workspace: "finances", coverage: "stale", checkedAt: "2026-12-04T06:10:00.000Z" },
        ],
      }),
    );
    const coverage = screen.getByRole("region", { name: "Coverage" });
    expect(within(coverage).getByText("Checked yesterday 6:10")).toBeInTheDocument();
    expect(
      within(coverage).getByText("Still syncing · last checked yesterday 6:10"),
    ).toBeInTheDocument();
    expect(
      within(coverage).getByText("Still syncing · last checked Dec 4 6:10"),
    ).toBeInTheDocument();
  });

  it("offers Reconnect only when the failed source's own connection health says so", async () => {
    h.api.listConnectors = vi.fn(async () => [
      { id: "google", mailEnabled: true, calendarEnabled: false, health: { state: "reconnect" } },
      { id: "work", mailEnabled: false, calendarEnabled: true, health: { state: "retrying" } },
    ]);
    h.api.listFinanceAccounts = vi.fn(async () => ({
      accounts: [{ id: "checking", provider: "plaid", status: "needs_reauth" }],
    }));
    show(
      glance({
        sources: [
          { workspace: "mail", coverage: "failed", checkedAt: null },
          { workspace: "calendar", coverage: "failed", checkedAt: null },
          { workspace: "finances", coverage: "failed", checkedAt: null },
        ],
      }),
    );
    const coverage = screen.getByRole("region", { name: "Coverage" });
    expect(await within(coverage).findByRole("link", { name: "Reconnect Mail" })).toHaveAttribute(
      "href",
      "/settings?page=connections",
    );
    expect(
      await within(coverage).findByRole("link", { name: "Reconnect Finances" }),
    ).toHaveAttribute("href", "/finances/accounts");
    // Calendar's connector is only retrying: Retry, but no reconnect advice.
    expect(within(coverage).getByRole("button", { name: "Retry Calendar" })).toBeInTheDocument();
    expect(within(coverage).queryByRole("link", { name: "Reconnect Calendar" })).toBeNull();
  });

  it("retries a failed source by syncing its workspace and rereading the glance in one toast", async () => {
    const user = userEvent.setup();
    h.api.listConnectors = vi.fn(async () => [
      { id: "google", mailEnabled: true, calendarEnabled: true, health: { state: "retrying" } },
      { id: "work", mailEnabled: false, calendarEnabled: true, health: { state: "ready" } },
    ]);
    h.api.syncConnector = vi.fn(async () => ({ changed: 0, pending: true, nextSyncAt: null }));
    const failed = glance({
      sources: [{ workspace: "mail", coverage: "failed", checkedAt: null }],
    });
    h.api.getTodayGlance = vi.fn(async () => failed);
    show(failed);
    await user.click(screen.getByRole("button", { name: "Retry Mail" }));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith("Mail still couldn’t be checked.", {
        id: "toast-1",
        description: "nohmi will keep trying. You can retry later.",
      }),
    );
    expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Checking Mail…");
    // Only Mail's connectors sync, and the glance is reread.
    expect(h.api.syncConnector).toHaveBeenCalledExactlyOnceWith("google");
    expect(h.api.getTodayGlance).toHaveBeenCalled();

    // Covered after the reread: one success on the same toast.
    h.api.getTodayGlance = vi.fn(async () => glance({ sources: [covered("mail")] }));
    await user.click(screen.getByRole("button", { name: "Retry Mail" }));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Mail checked.", { id: "toast-1" }),
    );

    // Still syncing after the reread: informational, with the day-named line and no reconnect.
    h.api.getTodayGlance = vi.fn(async () =>
      glance({
        sources: [{ workspace: "mail", coverage: "stale", checkedAt: "2026-12-06T06:10:00.000Z" }],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Retry Mail" }));
    await waitFor(() => expect(h.toast.info).toHaveBeenCalledOnce());
    expect(h.toast.info.mock.lastCall?.[0]).toBe("Mail is still syncing.");
    expect(h.toast.info.mock.lastCall?.[1]?.description).toMatch(
      /^Still syncing · last checked (yesterday |Dec 6 )6:10$/,
    );
  });

  it("points a source whose connection needs reconnecting to its repair, without syncing it", async () => {
    const user = userEvent.setup();
    h.api.listConnectors = vi.fn(async () => [
      { id: "google", mailEnabled: false, calendarEnabled: true, health: { state: "reconnect" } },
    ]);
    h.api.syncConnector = vi.fn();
    const failed = glance({
      sources: [{ workspace: "calendar", coverage: "failed", checkedAt: null }],
    });
    h.api.getTodayGlance = vi.fn(async () => failed);
    show(failed);
    await user.click(screen.getByRole("button", { name: "Retry Calendar" }));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "Calendar needs to be reconnected.",
        expect.objectContaining({
          id: "toast-1",
          description: "Open Settings › Connections to reconnect it.",
        }),
      ),
    );
    expect(h.api.syncConnector).not.toHaveBeenCalled();
    act(() => h.toast.error.mock.lastCall?.[1]?.action?.onClick());
    expect(h.navigate).toHaveBeenCalledWith("/settings?page=connections");
  });

  it("syncs each connected finance link once when Finances is retried", async () => {
    const user = userEvent.setup();
    h.api.listFinanceAccounts = vi.fn(async () => ({
      accounts: [
        { id: "checking", provider: "plaid", status: "connected", providerConnectionId: "link" },
        { id: "savings", provider: "plaid", status: "connected", providerConnectionId: "link" },
        { id: "cash", provider: "manual", status: "manual", providerConnectionId: null },
        { id: "other", provider: "plaid", status: "connected", providerConnectionId: null },
      ],
    }));
    h.api.syncFinanceAccount = vi.fn(async () => 0);
    const failed = glance({
      sources: [{ workspace: "finances", coverage: "failed", checkedAt: null }],
    });
    h.api.getTodayGlance = vi.fn(async () => glance({ sources: [covered("finances")] }));
    show(failed);
    await user.click(screen.getByRole("button", { name: "Retry Finances" }));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Finances checked.", { id: "toast-1" }),
    );
    expect(h.api.syncFinanceAccount).toHaveBeenCalledTimes(2);
    expect(h.api.syncFinanceAccount).toHaveBeenCalledWith("savings");
    expect(h.api.syncFinanceAccount).toHaveBeenCalledWith("other");
  });

  it("ignores a second Retry tap while the same source is still being checked", async () => {
    const user = userEvent.setup();
    let release = () => {};
    h.api.listConnectors = vi.fn(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve([
              {
                id: "google",
                mailEnabled: true,
                calendarEnabled: true,
                health: { state: "ready" },
              },
            ]);
        }),
    );
    h.api.syncConnector = vi.fn(async () => ({ changed: 0, pending: false, nextSyncAt: null }));
    const failed = glance({
      sources: [{ workspace: "mail", coverage: "failed", checkedAt: null }],
    });
    h.api.getTodayGlance = vi.fn(async () => glance({ sources: [covered("mail")] }));
    show(failed);
    const retry = screen.getByRole("button", { name: "Retry Mail" });
    await user.click(retry);
    await user.click(retry);
    expect(h.toast.loading).toHaveBeenCalledOnce();
    act(() => release());
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Mail checked.", { id: "toast-1" }),
    );
    expect(h.toast.loading).toHaveBeenCalledOnce();
    expect(h.api.syncConnector).toHaveBeenCalledOnce();
  });

  it("drops a retry whose account was replaced mid-sync: no reread and no result", async () => {
    const user = userEvent.setup();
    let release = () => {};
    h.api.listConnectors = vi.fn(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve([
              {
                id: "google",
                mailEnabled: true,
                calendarEnabled: true,
                health: { state: "ready" },
              },
            ]);
        }),
    );
    h.api.syncConnector = vi.fn(async () => ({ changed: 0, pending: false, nextSyncAt: null }));
    h.api.getTodayGlance = vi.fn(async () => glance({ sources: [covered("mail")] }));
    show(glance({ sources: [{ workspace: "mail", coverage: "failed", checkedAt: null }] }));
    await user.click(screen.getByRole("button", { name: "Retry Mail" }));
    act(() => queryClient.setQueryData(["me"], { id: "user-b" }));
    await act(async () => release());
    await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1"));
    expect(h.api.getTodayGlance).not.toHaveBeenCalled();
    expect(h.api.syncConnector).not.toHaveBeenCalled();
    expect(queryClient.getQueriesData({ queryKey: ["today-glance"] })).toEqual([]);
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.toast.error).not.toHaveBeenCalled();
    expect(h.toast.info).not.toHaveBeenCalled();
  });

  it("reports a still-syncing source as information with the day-named line", async () => {
    const user = userEvent.setup();
    h.api.listConnectors = vi.fn(async () => []);
    h.api.getTodayGlance = vi.fn(async () =>
      glance({
        sources: [{ workspace: "mail", coverage: "stale", checkedAt: "2026-12-06T06:10:00.000Z" }],
      }),
    );
    show(glance({ sources: [{ workspace: "mail", coverage: "failed", checkedAt: null }] }));
    await user.click(screen.getByRole("button", { name: "Retry Mail" }));
    await waitFor(() => expect(h.toast.info).toHaveBeenCalledOnce());
    const [title, options] = h.toast.info.mock.lastCall ?? [];
    expect(title).toBe("Mail is still syncing.");
    expect(options?.id).toBe("toast-1");
    expect(options?.description).toMatch(/^Still syncing · last checked .*6:10$/);
    expect(options?.action).toBeUndefined();
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it("reports a failed reread on the same toast", async () => {
    const user = userEvent.setup();
    h.api.listConnectors = vi.fn(async () => []);
    h.api.getTodayGlance = vi.fn(async () => {
      throw new Error("Network down");
    });
    show(glance({ sources: [{ workspace: "calendar", coverage: "failed", checkedAt: null }] }));
    await user.click(screen.getByRole("button", { name: "Retry Calendar" }));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith("Couldn’t check Calendar.", {
        id: "toast-1",
        description: "Network down",
      }),
    );
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("offers Add when the reread finds the source is not connected", async () => {
    const user = userEvent.setup();
    h.api.listFinanceAccounts = vi.fn(async () => ({ accounts: [] }));
    h.api.getTodayGlance = vi.fn(async () =>
      glance({ sources: [{ workspace: "finances", coverage: "not_connected", checkedAt: null }] }),
    );
    show(glance({ sources: [{ workspace: "finances", coverage: "failed", checkedAt: null }] }));
    await user.click(screen.getByRole("button", { name: "Retry Finances" }));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "Finances isn’t connected.",
        expect.objectContaining({
          id: "toast-1",
          action: expect.objectContaining({ label: "Add" }),
        }),
      ),
    );
    act(() => h.toast.error.mock.lastCall?.[1]?.action?.onClick());
    expect(h.navigate).toHaveBeenCalledWith("/finances");
  });

  it("names the Finances accounts page in its reconnect advice", async () => {
    const user = userEvent.setup();
    h.api.listFinanceAccounts = vi.fn(async () => ({
      accounts: [{ id: "checking", provider: "plaid", status: "needs_reauth" }],
    }));
    const failed = glance({
      sources: [{ workspace: "finances", coverage: "failed", checkedAt: null }],
    });
    h.api.getTodayGlance = vi.fn(async () => failed);
    show(failed);
    await user.click(screen.getByRole("button", { name: "Retry Finances" }));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "Finances needs to be reconnected.",
        expect.objectContaining({
          description: "Open Finances accounts to reconnect your bank.",
        }),
      ),
    );
    act(() => h.toast.error.mock.lastCall?.[1]?.action?.onClick());
    expect(h.navigate).toHaveBeenCalledWith("/finances/accounts");
  });

  it("keeps Retry disabled until the signed-in account is known", async () => {
    queryClient.removeQueries({ queryKey: ["me"] });
    let resolveMe: (value: { id: string }) => void = () => {};
    h.api.getMe = vi.fn(() => new Promise((resolve) => (resolveMe = resolve)));
    show(glance({ sources: [{ workspace: "mail", coverage: "failed", checkedAt: null }] }));
    expect(screen.getByRole("button", { name: "Retry Mail" })).toBeDisabled();
    await act(async () => resolveMe({ id: "user-a" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry Mail" })).toBeEnabled());
  });

  it("retries a failed first-party Tasks source by rereading the glance", async () => {
    const user = userEvent.setup();
    const failed = glance({
      sources: [{ workspace: "tasks", coverage: "failed", checkedAt: null }],
    });
    h.api.getTodayGlance = vi.fn(async () => glance({ sources: [covered("tasks")] }));
    show(failed);
    const coverage = screen.getByRole("region", { name: "Coverage" });
    expect(within(coverage).queryByText(/Reconnect Tasks/)).not.toBeInTheDocument();
    await user.click(within(coverage).getByRole("button", { name: "Retry Tasks" }));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Tasks checked.", { id: "toast-1" }),
    );
    expect(h.api.getTodayGlance).toHaveBeenCalledOnce();
  });

  it("hides the handled section when nothing was handled", () => {
    show(glance());
    expect(screen.queryByRole("heading", { name: "Handled for you" })).not.toBeInTheDocument();
  });
});

describe("agent-only parts", () => {
  const decision = row(40, {
    id: `decision:calendar:${uuid(40)}`,
    workspace: "calendar",
    kind: "decision",
    title: "Move focus block",
    context: "Move to Tue 9:00 AM?",
    urgency: "decision",
    action: "yes_no",
    path: "/reviews",
    reason: "Your morning is free",
  });
  const reasoned = row(41, { reason: "Due before your 4pm meeting" });

  it("stays hidden without an agent", () => {
    show(glance({ needsYou: [reasoned, decision] }));
    expect(screen.queryByText("Due before your 4pm meeting")).not.toBeInTheDocument();
    expect(screen.queryByText("Move focus block")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Yes,/ })).not.toBeInTheDocument();
  });

  it("keeps one proposal actionable, ignores competing taps and advances after confirmation", async () => {
    const second = {
      ...decision,
      id: "next",
      workspace: "tasks" as const,
      recordId: uuid(42),
      title: "Schedule review",
    };
    let release = () => {};
    h.api.answerScheduleProposal = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      )
      .mockResolvedValue({});
    show(glance({ agentConnected: true, needsYou: [decision, second, reasoned] }));
    expect(screen.getByRole("heading", { name: "Decide · 1 of 2" })).toBeVisible();
    expect(screen.queryByText(second.title)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Yes, Move focus block" }));
    const no = screen.getByRole("button", { name: "No, Move focus block" });
    expect(no).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(no);
    expect(h.api.answerScheduleProposal).toHaveBeenCalledOnce();
    await act(async () => release());
    expect(screen.getByRole("heading", { name: "Decide" })).toHaveFocus();
    expect(screen.queryByText(decision.title)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "No, Schedule review" }));
    expect(h.api.answerScheduleProposal).toHaveBeenLastCalledWith("tasks", uuid(42), "decline");
    expect(h.toast.success).toHaveBeenLastCalledWith("Proposal declined.", { id: "toast-1" });
    expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
  });

  it("leaves a rejected proposal available for a deliberate retry", async () => {
    h.api.answerScheduleProposal = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({});
    show(glance({ agentConnected: true, needsYou: [decision] }));
    const no = screen.getByRole("button", { name: "No, Move focus block" });
    await userEvent.click(no);
    expect(h.toast.error).toHaveBeenCalledWith(expect.any(String), { id: "toast-1" });
    expect(screen.queryByText("offline")).toBeNull();
    await userEvent.click(no);
    expect(h.api.answerScheduleProposal).toHaveBeenCalledTimes(2);
    expect(h.toast.success).toHaveBeenCalledOnce();
  });

  it("drops a late answer before refreshing a replacement account", async () => {
    let release = () => {};
    h.api.answerScheduleProposal = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    show(glance({ agentConnected: true, needsYou: [decision] }));
    await userEvent.click(screen.getByRole("button", { name: "No, Move focus block" }));
    act(() => queryClient.setQueryData(["me"], { id: "user-b" }));
    await act(async () => release());
    expect(invalidate).not.toHaveBeenCalled();
    expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it.each([
    "rejection",
    "refresh",
  ])("discards a proposal result when the session ends during %s", async (phase) => {
    const switchAccount = () => queryClient.setQueryData(["me"], { id: "user-b" });
    h.api.answerScheduleProposal = vi.fn(async () => {
      if (phase === "rejection") {
        switchAccount();
        throw new Error("Previous account");
      }
    });
    vi.spyOn(queryClient, "invalidateQueries").mockImplementationOnce(async () => {
      switchAccount();
    });
    show(glance({ agentConnected: true, needsYou: [decision] }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, Move focus block" }));
    expect(h.api.answerScheduleProposal).toHaveBeenCalledOnce();
    expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1");
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it("shows reasons and answers a decision yes/no through schedule proposals", async () => {
    h.api.answerScheduleProposal = vi.fn(async () => ({}));
    show(glance({ agentConnected: true, needsYou: [reasoned, decision] }));
    expect(screen.getByText("Due before your 4pm meeting")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Yes, Move focus block" }));
    await waitFor(() =>
      expect(h.api.answerScheduleProposal).toHaveBeenCalledWith("calendar", uuid(40), "accept"),
    );
    expect(h.toast.loading).toHaveBeenCalledWith("Saving your answer…");
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Schedule updated.", { id: "toast-1" }),
    );
    expect(screen.queryByText(/Schedule updated/)).not.toBeInTheDocument();
  });
});

describe("TodayPage", () => {
  it("waits for an account before fetching either the ritual or the briefing", async () => {
    queryClient.removeQueries({ queryKey: ["me"] });
    const account = controlled<{ id: string }>();
    h.api.getMe = vi.fn(() => account.promise);
    h.api.getTodayGlance = vi.fn(async () => glance());
    h.api.getCurrentRitual = vi.fn(async () => ({ current: null }));
    render(<TodayPage />, { wrapper: Wrapper });
    expect(h.api.getMe).toHaveBeenCalled();
    expect(h.api.getTodayGlance).not.toHaveBeenCalled();
    expect(h.api.getCurrentRitual).not.toHaveBeenCalled();
    await act(async () => account.release({ id: "user-b" }));
    expect(await screen.findByRole("region", { name: "Today briefing" })).toBeVisible();
    expect(h.api.getCurrentRitual).toHaveBeenCalledOnce();
  });

  it.each(["ready", "failed"])("returns focus after Skip when the glance is %s", async (status) => {
    const now = Date.now();
    const current = {
      id: "today",
      revision: 1,
      status: "pending",
      dueAt: new Date(now - 1000).toISOString(),
      expiresAt: new Date(now + 3600000).toISOString(),
      responses: [],
      actions: [],
      definition: {
        title: "Morning check-in",
        owner: "today",
        template: "morning",
        steps: [{ id: "water", label: "Drink water", kind: "checkbox" }],
      },
    };
    const state = {
      current,
      serverNow: new Date(now).toISOString(),
      streakCount: 0,
      syncStatus: "saved",
    };
    h.api.getCurrentRitual = vi.fn(async () => state);
    h.api.recordRitualAction = vi.fn(async () => ({
      outcome: "applied",
      state: { ...state, current: { ...current, status: "skipped", revision: 2 } },
    }));
    const read = vi.fn(async () => glance());
    if (status === "failed") read.mockRejectedValueOnce(new Error("Glance unavailable"));
    h.api.getTodayGlance = read;
    render(
      <main id="main-content">
        <TodayPage />
      </main>,
      { wrapper: Wrapper },
    );
    const main = screen.getByRole("main");
    const target =
      status === "ready" ? await screen.findByRole("heading", { name: "2 things need you" }) : main;
    if (status === "failed")
      expect(await screen.findByRole("button", { name: "Try again" })).toBeVisible();
    await userEvent.click(await screen.findByRole("button", { name: "Skip" }));
    await waitFor(() => expect(target).toHaveFocus());
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    expect(h.api.recordRitualAction).toHaveBeenCalledWith(
      "today",
      expect.objectContaining({ kind: "skip", expectedRevision: 1 }),
    );
    if (status === "failed") {
      await userEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(main).not.toHaveAttribute("tabindex");
      expect(await screen.findByRole("region", { name: "Today briefing" })).toBeVisible();
      expect(read).toHaveBeenCalledTimes(2);
    }
  });

  it("clears the old briefing immediately while another account loads", async () => {
    queryClient = createAppQueryClient(
      { queries: { retry: false, staleTime: Infinity } },
      { origin: currentApiOrigin },
    );
    queryClient.setQueryData(["me"], { id: "user-a" });
    h.api.getCurrentRitual = vi.fn(async () => ({ current: null }));
    let release: (value: TodayGlance) => void = () => {};
    h.api.getTodayGlance = vi
      .fn()
      .mockResolvedValueOnce(glance())
      .mockImplementationOnce(
        () =>
          new Promise<TodayGlance>((resolve) => {
            release = resolve;
          }),
      );
    render(<TodayPage />, { wrapper: Wrapper });
    expect(await screen.findByText("Task 1")).toBeVisible();
    act(() => queryClient.setQueryData(["me"], { id: "user-b" }));
    await waitFor(() => expect(h.api.getTodayGlance).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Task 1")).toBeNull();
    await act(async () => release(glance({ needsYou: [row(3)] })));
    expect(await screen.findByText("Task 3")).toBeVisible();
  });

  it("updates day words on return across midnight even without a new payload", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-07T23:59:00Z"));
      h.api.getCurrentRitual = vi.fn(async () => ({ current: null }));
      h.api.getTodayGlance = vi.fn(async () => glance({ needsYou: [] }));
      render(<TodayPage />, { wrapper: Wrapper });
      expect((await screen.findAllByText("Checked 2:10")).length).toBe(4);
      vi.setSystemTime(new Date("2026-12-08T00:00:01Z"));
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(screen.getAllByText("Checked yesterday 2:10")).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("loads the glance from the API", async () => {
    h.api.getCurrentRitual = vi.fn(async () => ({ current: null }));
    h.api.getTodayGlance = vi.fn(async () => glance({ handledCount: 1 }));
    render(<TodayPage />, { wrapper: Wrapper });
    expect(await screen.findByRole("heading", { level: 2 })).toHaveTextContent("2 things need you");
    expect(screen.getByRole("link", { name: "1 thing handled today" })).toBeInTheDocument();
  });
});
