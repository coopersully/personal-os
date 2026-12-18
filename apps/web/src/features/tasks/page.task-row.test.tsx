// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { DailyBrief, Task, TaskList, TaskProject } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { TaskRow, taskDescription, taskTiming, toDateTimeLocal } from "./page";

const mocks = vi.hoisted(() => ({
  completeTask: vi.fn(),
  reopenTask: vi.fn(),
  trashTask: vi.fn(),
  restoreTask: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("../../api.js", () => ({ api: mocks }));
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.error, dismiss: vi.fn() },
}));
beforeEach(() => vi.resetAllMocks());

const baseTask: Task = {
  id: "task",
  title: "Plan trip",
  activeReminder: false,
  lifecycle: "open",
  deletedAt: null,
  dueAt: null,
  scheduledAt: null,
  tags: [],
  priority: "medium",
  notes: null,
  estimateMinutes: null,
  revision: 2,
  timezone: "UTC",
  why: null,
  cancelledAt: null,
  completedAt: null,
  createdAt: "2026-09-30T10:00:00Z",
  updatedAt: "2026-09-30T10:00:00Z",
  legacyStatus: null,
  listId: "work",
  projectId: null,
  source: {
    accountId: null,
    provider: "local",
    remoteId: "task",
    revision: "2",
    sourceType: "task",
  },
};

const list = { id: "work", name: "Work" } as TaskList;
const project = { id: "launch", name: "Launch" } as TaskProject;

function task(overrides: Partial<Task>): Task {
  return { ...baseTask, ...overrides };
}

function renderRow(element: ReactElement) {
  return render(<QueryClientProvider client={new QueryClient()}>{element}</QueryClientProvider>);
}

describe("TaskRow", () => {
  it("shows a dense row's priority, overdue timing, and location in one summary line", () => {
    renderRow(
      <TaskRow
        dense
        list={list}
        onEdit={() => {}}
        project={project}
        task={task({ dueAt: "2020-01-01T10:00:00Z", priority: "high", notes: "Hidden note" })}
        timeZone="UTC"
      />,
    );
    expect(screen.getByText("High priority")).toHaveClass("sr-only");
    const due = screen.getByText(/^Due /);
    expect(due).toHaveClass("text-destructive");
    expect(screen.getByText("Work / Launch")).toBeInTheDocument();
    // Dense rows omit notes from the summary.
    expect(screen.queryByText(/Hidden note/)).not.toBeInTheDocument();
  });

  it("labels low priority on a dense row with no timing or description", () => {
    renderRow(<TaskRow dense onEdit={() => {}} task={task({ priority: "low" })} timeZone="UTC" />);
    expect(screen.getByText("Low priority")).toBeInTheDocument();
    expect(screen.queryByText(/ · /)).not.toBeInTheDocument();
  });

  it("shows a dense row's description without timing", () => {
    renderRow(
      <TaskRow
        dense
        list={list}
        onEdit={() => {}}
        task={task({ estimateMinutes: 25 })}
        timeZone="UTC"
      />,
    );
    expect(screen.getByText("Work · 25 min")).toBeInTheDocument();
    expect(screen.queryByText(/^Due /)).not.toBeInTheDocument();
  });

  it("opens and trashes a dense row from its options menu", async () => {
    const onEdit = vi.fn();
    mocks.trashTask.mockResolvedValue(task({ deletedAt: "2026-09-30T12:00:00Z", revision: 3 }));
    renderRow(
      <TaskRow
        dense
        onEdit={onEdit}
        task={task({ scheduledAt: "2030-01-01T10:00:00Z" })}
        timeZone="UTC"
      />,
    );
    expect(screen.getByText(/^Reserved /)).not.toHaveClass("text-destructive");
    await userEvent.click(screen.getByRole("button", { name: "Plan trip options" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Open task" }));
    expect(onEdit).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Plan trip options" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to Trash" }));
    await waitFor(() =>
      expect(mocks.success).toHaveBeenCalledWith("Task moved to Trash.", expect.any(Object)),
    );
    expect(mocks.trashTask).toHaveBeenCalledWith("task", { expectedRevision: 2 });
  });

  it("renders recommendation, priority, and tags on a full row", () => {
    const recommendation = {
      capacity: "fits_remaining_time",
      urgency: "next",
    } as DailyBrief["recommendedTasks"][number];
    renderRow(
      <TaskRow
        onEdit={() => {}}
        project={project}
        recommendation={recommendation}
        task={task({ priority: "low", tags: ["errand"], notes: "Book flights" })}
        timeZone="UTC"
      />,
    );
    expect(
      screen.getByText("Ready next · fits in the remaining planning window"),
    ).toBeInTheDocument();
    expect(screen.getByText("Launch · Book flights")).toBeInTheDocument();
    const tags = screen.getByRole("list", { name: "Task tags" });
    expect(within(tags).getByText("Low priority")).toBeInTheDocument();
    expect(within(tags).getByText("errand")).toBeInTheDocument();
  });

  it("hides description and tags on a compact row but keeps overdue timing", () => {
    renderRow(
      <TaskRow
        compact
        list={list}
        onEdit={() => {}}
        task={task({ dueAt: "2020-01-01T10:00:00Z", priority: "high", tags: ["home"] })}
        timeZone="UTC"
      />,
    );
    expect(screen.getByText(/^Due /)).toHaveClass("text-destructive");
    expect(screen.queryByText("Work")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Task tags" })).not.toBeInTheDocument();
  });

  it("reopens a completed task and confirms it with Sonner", async () => {
    mocks.reopenTask.mockResolvedValue(task({}));
    renderRow(
      <TaskRow
        onEdit={() => {}}
        task={task({ lifecycle: "completed", completedAt: "2026-09-30T11:00:00Z" })}
        timeZone="UTC"
      />,
    );
    expect(screen.getByText("Completed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Reopen Plan trip" }));
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Task reopened."));
    expect(mocks.reopenTask).toHaveBeenCalledWith("task", { expectedRevision: 2 });
    expect(mocks.completeTask).not.toHaveBeenCalled();
  });

  it("completes an open task and confirms it with Sonner", async () => {
    mocks.completeTask.mockResolvedValue(task({ lifecycle: "completed" }));
    renderRow(<TaskRow onEdit={() => {}} task={task({})} timeZone="UTC" />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Complete Plan trip" }));
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Task completed."));
  });

  it("offers no completion or removal for a cancelled or trashed task", () => {
    const { unmount } = renderRow(
      <TaskRow
        onEdit={() => {}}
        task={task({ lifecycle: "cancelled", cancelledAt: "2026-09-30T11:00:00Z" })}
        timeZone="UTC"
      />,
    );
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
    unmount();
    renderRow(
      <TaskRow
        onEdit={() => {}}
        task={task({ deletedAt: "2026-09-30T11:00:00Z", dueAt: "2020-01-01T10:00:00Z" })}
        timeZone="UTC"
      />,
    );
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove Plan trip" })).not.toBeInTheDocument();
    expect(screen.getByText("Trash")).toBeInTheDocument();
    expect(screen.getByText(/^Due /)).not.toHaveClass("text-destructive");
  });
});

describe("task formatting helpers", () => {
  it("returns no timing or description when a task has none", () => {
    expect(taskTiming(baseTask, "UTC")).toBeNull();
    expect(taskDescription(baseTask)).toBeNull();
    expect(taskDescription(task({ notes: "Note" }), undefined, undefined, false)).toBeNull();
  });

  it("formats invalid or missing local dates as empty input values", () => {
    expect(toDateTimeLocal(null, "UTC")).toBe("");
    expect(toDateTimeLocal("not a date", "UTC")).toBe("");
    expect(toDateTimeLocal("2026-09-30T00:05:00Z", "UTC")).toBe("2026-09-30T00:05");
  });
});
