// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import type { Task, User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { TaskDialog } from "./task-dialog";

const api = vi.hoisted(() => ({
  completeTask: vi.fn(),
  getTask: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  listTaskLists: vi.fn(),
  listTaskProjects: vi.fn(),
  updateTask: vi.fn(),
}));
const toast = vi.hoisted(() => ({
  dismiss: vi.fn(),
  error: vi.fn(),
  loading: vi.fn(() => "completion"),
  success: vi.fn(),
}));
vi.mock("../../api", () => ({ api, errorMessage: (error: Error) => error.message }));
vi.mock("sonner", () => ({ toast }));

const task = {
  id: "t",
  title: "Write brief",
  listId: "work",
  projectId: null,
  lifecycle: "open",
  deletedAt: null,
  revision: 4,
  tags: [],
  notes: null,
  why: null,
  priority: "medium",
  dueAt: null,
  scheduledAt: null,
  estimateMinutes: null,
  createdAt: "2026-10-01T12:00:00.000Z",
  updatedAt: "2026-10-01T12:00:00.000Z",
  source: { provider: "local" },
} as unknown as Task;

beforeEach(() => {
  vi.clearAllMocks();
  api.getWorkspaceSettings.mockResolvedValue({
    workspace: "tasks",
    revision: 0,
    preferences: { defaultCaptureListId: "work" },
  });
  api.listTaskLists.mockResolvedValue({
    items: [{ id: "work", name: "Work", kind: "standard", availability: "active" }],
    nextCursor: null,
  });
  api.listTaskProjects.mockResolvedValue({ items: [], nextCursor: null });
});

function setup(shown: Task = task) {
  const close = vi.fn();
  const user = { id: "owner", planningTimezone: "UTC" } as User;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], user);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/tasks"]}>
        <TaskDialog close={close} task={shown} user={user} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { browser: userEvent.setup(), close };
}

it("closes after a confirmed completion and reports it through Sonner", async () => {
  api.completeTask.mockResolvedValue({ ...task, lifecycle: "completed", revision: 5 });
  const { browser, close } = setup();
  await browser.click(screen.getByRole("button", { name: "Complete task" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(api.completeTask).toHaveBeenCalledWith("t", { expectedRevision: 4 });
  expect(toast.success).toHaveBeenCalledWith(
    "Task completed.",
    expect.objectContaining({ id: "completion" }),
  );
});

it("closes when the task disappeared before completion", async () => {
  api.completeTask.mockRejectedValue(
    new ApiClientError({ code: "not_found", message: "Missing", status: 404 }),
  );
  const { browser, close } = setup();
  await browser.click(screen.getByRole("button", { name: "Complete task" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(toast.error).toHaveBeenCalled();
});

it("shows the authoritative task when completion conflicts with another change", async () => {
  api.completeTask.mockRejectedValue(new Error("connection reset"));
  api.getTask.mockResolvedValue({ ...task, lifecycle: "cancelled", revision: 6 });
  const { browser, close } = setup();
  await browser.click(screen.getByRole("button", { name: "Complete task" }));
  expect(await screen.findByRole("button", { name: "Reopen task" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Complete task" })).not.toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledWith(
    "This task changed elsewhere.",
    expect.objectContaining({ description: "It is already cancelled." }),
  );
});

it("offers Retry when a completion did not apply and completes on retry", async () => {
  api.completeTask
    .mockRejectedValueOnce(new Error("connection reset"))
    .mockResolvedValue({ ...task, lifecycle: "completed", revision: 5 });
  api.getTask.mockResolvedValue(task);
  const { browser, close } = setup();
  await browser.click(screen.getByRole("button", { name: "Complete task" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t complete this task.",
      expect.objectContaining({ action: expect.objectContaining({ label: "Retry" }) }),
    ),
  );
  expect(close).not.toHaveBeenCalled();
  const retry = toast.error.mock.calls[0]?.[1].action.onClick as () => void;
  await act(async () => retry());
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Task completed.", expect.any(Object)),
  );
  expect(api.completeTask).toHaveBeenLastCalledWith("t", { expectedRevision: 4 });
});

it("rereads an unconfirmed completion before writing again", async () => {
  api.completeTask.mockRejectedValue(new Error("offline"));
  api.getTask
    .mockRejectedValueOnce(new Error("still offline"))
    .mockResolvedValue({ ...task, lifecycle: "completed", revision: 5 });
  const { browser, close } = setup();
  await browser.click(screen.getByRole("button", { name: "Complete task" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn’t confirm this completion.",
      expect.objectContaining({ action: expect.objectContaining({ label: "Check again" }) }),
    ),
  );
  await browser.click(screen.getByRole("button", { name: "Complete task" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(api.completeTask).toHaveBeenCalledOnce();
  expect(toast.success).toHaveBeenCalledWith(
    "Task completed.",
    expect.objectContaining({ description: "Confirmed after reconnecting." }),
  );
});

it("reports a definitive completion rejection without closing", async () => {
  api.completeTask.mockRejectedValue(
    new ApiClientError({ code: "forbidden", message: "Private reason", status: 403 }),
  );
  const { browser, close } = setup();
  await browser.click(screen.getByRole("button", { name: "Complete task" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(toast.error.mock.calls[0]?.[0]).not.toContain("Private reason");
  expect(close).not.toHaveBeenCalled();
});

it("saves unmoved edits to a task without a project at its current revision", async () => {
  api.updateTask.mockResolvedValue({ ...task, title: "Write the brief", revision: 5 });
  const { browser, close } = setup();
  const title = screen.getByRole("textbox", { name: "Task" });
  await browser.clear(title);
  await browser.type(title, "Write the brief");
  await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
  await browser.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(api.updateTask).toHaveBeenCalledWith(
    "t",
    expect.objectContaining({ title: "Write the brief", notes: null, expectedRevision: 4 }),
  );
  expect(toast.success).toHaveBeenCalledWith("Task updated.");
});

it.each([
  { assigneeUserId: "peer", joined: false },
  { assigneeUserId: null, joined: true },
])(
  "saves a title without overwriting another planner's private timing (joined=$joined)",
  async ({ assigneeUserId, joined }) => {
    if (!joined)
      api.listTaskProjects.mockResolvedValue({
        items: [
          { id: "shared", listId: "work", name: "Move", availability: "active", lifecycle: "open" },
        ],
        nextCursor: null,
      });
    const shared = {
      ...task,
      projectId: "shared",
      listId: joined ? "their-list" : "work",
      assigneeUserId,
      timezone: "America/New_York",
    };
    api.updateTask.mockResolvedValue({ ...shared, revision: 5 });
    const { browser, close } = setup(shared);
    await browser.type(screen.getByRole("textbox", { name: "Task" }), " today");
    expect(screen.queryByLabelText("Reserved time")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(api.updateTask).toHaveBeenCalledWith(
      "t",
      expect.objectContaining({ title: "Write brief today", expectedRevision: 4 }),
    );
    const edits = api.updateTask.mock.calls[0]?.[1];
    for (const key of ["scheduledAt", "timezone", "dueAt"]) expect(edits).not.toHaveProperty(key);
  },
);
