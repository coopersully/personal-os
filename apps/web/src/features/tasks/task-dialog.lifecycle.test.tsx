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
  previewTaskMove: vi.fn(),
  moveTask: vi.fn(),
}));
const toast = vi.hoisted(() => ({
  dismiss: vi.fn(),
  error: vi.fn(),
  loading: vi.fn((_message: string, _options?: { id: string }) => "completion"),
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

it("confirms release of another assignee separately and keeps the draft through a failed Save", async () => {
  const shared = {
    ...task,
    projectId: "team",
    assigneeUserId: "peer",
    scheduledAt: "2026-12-10T10:00:00Z",
    timezone: "Asia/Tokyo",
  };
  api.listTaskProjects.mockResolvedValue({
    items: [
      { id: "team", listId: "work", name: "Team", availability: "active", lifecycle: "open" },
    ],
    nextCursor: null,
  });
  api.previewTaskMove.mockResolvedValue({
    detachedProjectId: "team",
    destinationListId: "work",
    destinationProjectId: null,
    previewToken: "reviewed",
    taskRevision: 4,
  });
  api.moveTask.mockResolvedValue({ ...task, revision: 5, assigneeUserId: null });
  api.updateTask.mockRejectedValueOnce(new Error("Save unavailable"));
  const { browser, close } = setup(shared);
  const title = () => screen.getByRole("textbox", { name: "Task" });
  const project = () => screen.getByRole("combobox", { name: "Project" });
  const save = () => screen.getByRole("button", { name: "Save changes" });
  await waitFor(() => expect(project()).toHaveValue("team"));
  await browser.type(title(), " privately");
  await browser.type(screen.getByLabelText("Notes"), "Keep this draft");
  const preview = async () => {
    await browser.selectOptions(project(), "");
    await browser.click(save());
    expect(
      await screen.findByText(/removes the assignment and releases any time the assignee reserved/),
    ).toBeVisible();
    expect(screen.queryByText(/Tokyo|10:00/)).not.toBeInTheDocument();
  };
  await preview();
  await browser.click(screen.getByRole("button", { name: "Keep current placement" }));
  expect(api.moveTask).not.toHaveBeenCalled();
  expect(api.updateTask).not.toHaveBeenCalled();
  expect(project()).toHaveValue("team");
  expect(title()).toHaveValue("Write brief privately");
  await preview();
  await browser.click(screen.getByRole("button", { name: "Move task only" }));
  await waitFor(() => expect(save()).toBeEnabled());
  expect(api.moveTask).toHaveBeenCalledWith("t", {
    destinationListId: "work",
    destinationProjectId: null,
    expectedRevision: 4,
    previewToken: "reviewed",
  });
  expect(api.updateTask).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  const moveToast = toast.loading.mock.calls.find(([message]) => message === "Moving task…")?.[1];
  expect(moveToast).toEqual({ id: expect.any(String) });
  expect(toast.success).toHaveBeenCalledWith(
    "Task moved. Other edits are still a draft.",
    moveToast,
  );
  expect(screen.queryByText(/Task moved/)).not.toBeInTheDocument();
  expect(project()).toHaveValue("");
  expect(screen.getByLabelText("Reserved time")).toHaveValue("");
  expect(screen.getByLabelText("Notes")).toHaveValue("Keep this draft");
  await browser.click(save());
  await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  expect(screen.queryByText(toast.error.mock.calls[0]?.[0])).not.toBeInTheDocument();
  expect(title()).toHaveValue("Write brief privately");
  expect(close).not.toHaveBeenCalled();
  expect(api.moveTask).toHaveBeenCalledOnce();
  expect(api.updateTask).toHaveBeenCalledOnce();
  expect(api.updateTask).toHaveBeenCalledWith(
    "t",
    expect.objectContaining({
      title: "Write brief privately",
      notes: "Keep this draft",
      expectedRevision: 5,
    }),
  );
  const patch = api.updateTask.mock.calls[0]?.[1];
  for (const field of ["scheduledAt", "timezone", "dueAt"]) expect(patch).not.toHaveProperty(field);
});
