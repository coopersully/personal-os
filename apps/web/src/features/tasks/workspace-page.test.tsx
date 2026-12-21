// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import type { TaskWorkspaceItem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { currentApiOrigin } from "@/api-origin";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createAppQueryClient } from "@/lib/query-client";
import {
  TaskScopeHeader,
  TasksCreateButton,
  TasksPage,
  TasksSidebar,
  taskDescription,
  taskTiming,
} from "./page";
import { TasksAppBarControls } from "./workspace-header";
import { TasksWorkspacePage } from "./workspace-page";

const mocks = vi.hoisted(() => ({
  getWorkspaceSettings: vi.fn().mockResolvedValue({
    revision: 0,
    preferences: { pinnedListIds: [], pinnedProjectIds: ["open", "closed", "orphan"] },
  }),
  listTaskWorkspace: vi.fn(),
  listTaskLists: vi.fn(),
  listTaskProjects: vi.fn(),
  completeTask: vi.fn(),
  completeReminder: vi.fn(),
  getMe: vi.fn().mockResolvedValue({ id: "user-a" }),
  getTask: vi.fn(),
  getReminder: vi.fn(),
  listTasks: vi.fn(),
  reopenTask: vi.fn(),
  restoreTask: vi.fn(),
  trashTask: vi.fn(),
}));
vi.mock("../../api", () => ({ api: mocks, errorMessage: (error: Error) => error.message }));
const task = {
  kind: "task",
  record: {
    id: "t",
    title: "Plan trip",
    listId: "inbox",
    projectId: null,
    lifecycle: "open",
    dueAt: null,
    scheduledAt: null,
    estimateMinutes: 30,
    tags: ["travel"],
    notes: "Compare options",
    revision: 2,
    priority: "medium",
  },
  deletedAt: null,
  readOnly: false,
  relevantAt: null,
  groupKey: "none",
} as TaskWorkspaceItem;
const reminder = {
  kind: "reminder",
  record: {
    id: "r",
    title: "Call Sam",
    completedAt: null,
    dueAt: null,
    priority: "high",
    updatedAt: "2026-09-03T00:00:00.000Z",
  },
  deletedAt: null,
  readOnly: false,
  relevantAt: null,
  groupKey: "none",
} as TaskWorkspaceItem;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.listTaskWorkspace.mockResolvedValue({
    items: [task, reminder],
    nextCursor: null,
    total: 2,
  });
  mocks.listTaskLists.mockResolvedValue({
    items: [{ id: "inbox", name: "Inbox", kind: "inbox", availability: "active" }],
    nextCursor: null,
  });
  mocks.listTaskProjects.mockResolvedValue({ items: [], nextCursor: null });
  mocks.listTasks.mockResolvedValue({ items: [], nextCursor: null });
});
function authenticatedClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], { id: "user-a" });
  return client;
}

function setup(path = "/tasks?view=all", client = authenticatedClient()) {
  const onEdit = vi.fn();
  const onEditReminder = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <TasksAppBarControls search={null} timeZone="America/New_York" />
        <TasksWorkspacePage
          onEdit={onEdit}
          onEditReminder={onEditReminder}
          timeZone="America/New_York"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { browser: userEvent.setup(), onEdit, onEditReminder, client };
}

function setupLegacy(path: string) {
  const onEdit = vi.fn();
  render(
    <QueryClientProvider client={authenticatedClient()}>
      <MemoryRouter initialEntries={[path]}>
        <TasksPage onEdit={onEdit} timeZone="America/New_York" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { browser: userEvent.setup(), onEdit };
}
function setupSidebar() {
  render(
    <QueryClientProvider client={authenticatedClient()}>
      <MemoryRouter>
        <TooltipProvider>
          <SidebarProvider>
            <TasksSidebar onNavigate={vi.fn()} />
          </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
it("mixes concise rows with distinct inspectors and progressive row details", async () => {
  const { browser, onEditReminder } = setup();
  await screen.findByRole("button", { name: "Open Plan trip" });
  expect(screen.getByText("2 items")).toBeInTheDocument();
  expect(screen.queryByText("Compare options")).not.toBeInTheDocument();
  await browser.click(screen.getByRole("button", { name: "Open Call Sam" }));
  expect(onEditReminder).toHaveBeenCalledWith(reminder.record);
  await browser.click(screen.getByRole("button", { name: "Display" }));
  await browser.click(screen.getByRole("menuitemcheckbox", { name: "Notes" }));
  expect(await screen.findByText("Compare options")).toBeInTheDocument();
});
it("creates tasks with placement and opens reminders from the shared plus", async () => {
  const user = userEvent.setup();
  const onCreate = vi.fn();
  const onCreateReminder = vi.fn();
  render(
    <QueryClientProvider client={authenticatedClient()}>
      <MemoryRouter>
        <TasksCreateButton onCreate={onCreate} onCreateReminder={onCreateReminder} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Create in Tasks" }));
  await user.click(screen.getByRole("button", { name: "Task Something to do" }));
  await user.click(await screen.findByRole("button", { name: "Continue" }));
  expect(onCreate).toHaveBeenCalledWith({ listId: "inbox", projectId: null });
  await user.click(screen.getByRole("button", { name: "Create in Tasks" }));
  await user.click(screen.getByRole("button", { name: "Reminder Something to remember" }));
  expect(onCreateReminder).toHaveBeenCalledOnce();
});

it("filters inactive sidebar containers and recovers each navigation dependency", async () => {
  const notice = vi.spyOn(toast, "error");
  mocks.listTaskLists.mockResolvedValueOnce({
    items: [
      { id: "inbox", name: "Inbox", kind: "inbox", availability: "active" },
      { id: "archived", name: "Archived", kind: "custom", availability: "archived" },
    ],
    nextCursor: null,
  });
  mocks.listTaskProjects.mockResolvedValueOnce({
    items: [
      {
        id: "open",
        name: "Open project",
        listId: "inbox",
        lifecycle: "open",
        availability: "active",
      },
      {
        id: "closed",
        name: "Closed project",
        listId: "inbox",
        lifecycle: "completed",
        availability: "active",
      },
      {
        id: "orphan",
        name: "Orphan project",
        listId: "archived",
        lifecycle: "open",
        availability: "active",
      },
    ],
    nextCursor: null,
  });
  setupSidebar();
  expect(await screen.findByText("Open project")).toBeVisible();
  expect(screen.queryByText("Closed project")).not.toBeInTheDocument();
  expect(screen.queryByText("Orphan project")).not.toBeInTheDocument();
  cleanup();
  mocks.listTaskLists.mockRejectedValueOnce(new Error("Lists offline"));
  mocks.listTaskProjects.mockRejectedValueOnce(new Error("Projects offline"));
  const user = setupSidebar();
  await waitFor(() => {
    expect(notice).toHaveBeenCalledWith("Couldn’t load lists.", expect.any(Object));
    expect(notice).toHaveBeenCalledWith("Couldn’t load projects.", expect.any(Object));
  });
  expect(screen.queryByText(/Couldn’t load/)).not.toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Retry Lists" }));
  await user.click(screen.getByRole("button", { name: "Retry Projects" }));
  expect(mocks.listTaskLists).toHaveBeenCalledTimes(3);
  expect(mocks.listTaskProjects).toHaveBeenCalledTimes(3);
  notice.mockRestore();
});
async function completeVisible(browser: ReturnType<typeof userEvent.setup>) {
  await browser.click(await screen.findByRole("button", { name: "Select items" }));
  await browser.click(screen.getByRole("checkbox", { name: "Select visible items" }));
  await browser.click(
    within(screen.getByRole("group", { name: "Selected item actions" })).getByRole("button", {
      name: "Complete",
    }),
  );
}

it("removes a revoked shared row despite a failed refresh and keeps only repairable failures selected", async () => {
  const shared = {
    ...task,
    record: {
      ...task.record,
      id: "shared",
      projectId: "trip",
      title: "Private booking",
      revision: 7,
    },
  };
  mocks.listTaskWorkspace
    .mockResolvedValueOnce({ items: [task, shared, reminder], nextCursor: null, total: 3 })
    .mockRejectedValue(new Error("Offline"));
  mocks.completeTask
    .mockResolvedValueOnce(task.record)
    .mockRejectedValueOnce(
      new ApiClientError({ status: 403, code: "forbidden", message: "Private booking" }),
    );
  mocks.completeReminder.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "conflict", message: "Changed" }),
  );
  const { browser, client } = setup();
  const scope = { accountId: "user-a", origin: currentApiOrigin() };
  const detail = ["tasks", "detail", scope, shared.record.id];
  client.setQueryData(detail, shared.record);
  client.setQueryData(["tasks", "workspace", scope, { view: "today" }], {
    pages: [
      { items: [task], total: 2, nextCursor: "next" },
      { items: [shared], total: 2, nextCursor: null },
    ],
    pageParams: [null, "next"],
  });
  await screen.findByText("Private booking");
  await completeVisible(browser);
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(/Call Sam: Couldn’t/)).toBeVisible();
  await waitFor(() => expect(mocks.listTaskWorkspace).toHaveBeenCalledTimes(2));
  expect(screen.queryAllByText(/Private booking/)).toHaveLength(0);
  expect(client.getQueryData(detail)).toBeUndefined();
  expect(
    JSON.stringify(
      client
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
    ),
  ).not.toContain("Private booking");
  expect(JSON.stringify(client.getQueriesData({ queryKey: ["tasks", "workspace"] }))).not.toContain(
    "Private booking",
  );
  expect(mocks.completeTask.mock.calls).toEqual([
    ["t", { expectedRevision: 2 }],
    ["shared", { expectedRevision: 7 }],
  ]);
  expect(mocks.completeReminder).toHaveBeenCalledExactlyOnceWith(
    "r",
    true,
    "2026-09-03T00:00:00.000Z",
  );
  await browser.click(within(dialog).getByRole("button", { name: "Return to tasks" }));
  expect(screen.getByRole("checkbox", { name: "Select Call Sam" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Select Plan trip" })).not.toBeChecked();
  expect(screen.queryByText(/Private booking|Couldn’t complete/)).not.toBeInTheDocument();
});

it("quarantines unselected Project rows and details after a 404 even if refresh fails", async () => {
  const projectTask = (id: string, title: string) => ({
    ...task,
    record: { ...task.record, id, title, projectId: "trip", notes: "Private itinerary" },
  });
  const denied = projectTask("a", "Private booking");
  const sibling = projectTask("b", "Private transfer");
  const other = projectTask("c", "Private luggage");
  mocks.listTaskWorkspace
    .mockResolvedValueOnce({ items: [denied, sibling, task], nextCursor: null, total: 3 })
    .mockRejectedValue(new Error("Offline"));
  mocks.completeTask
    .mockRejectedValueOnce(
      new ApiClientError({ status: 404, code: "not_found", message: "Missing" }),
    )
    .mockResolvedValueOnce(task.record);
  const { browser, client } = setup();
  const scope = { accountId: "user-a", origin: currentApiOrigin() };
  const detail = ["tasks", "detail", scope, other.record.id];
  client.setQueryData(detail, other.record);
  await browser.click(await screen.findByRole("button", { name: "Select items" }));
  await browser.click(screen.getByRole("checkbox", { name: "Select Private booking" }));
  await browser.click(screen.getByRole("checkbox", { name: "Select Plan trip" }));
  await browser.click(
    within(screen.getByRole("group", { name: "Selected item actions" })).getByRole("button", {
      name: "Complete",
    }),
  );
  await screen.findByRole("button", { name: "Retry Tasks" });
  expect(screen.queryAllByText(/Private/)).toHaveLength(0);
  expect(client.getQueryData(detail)).toBeUndefined();
  expect(screen.getByText("Plan trip")).toBeVisible();
  expect(mocks.completeTask.mock.calls.map(([id]) => id)).toEqual(["a", "t"]);
  expect(JSON.stringify(client.getQueriesData({ queryKey: ["tasks", "workspace"] }))).not.toContain(
    "Private",
  );
});

it.each(["active", "archived"])(
  "discards a late off-page sibling after a Project denial (%s Project)",
  async (availability) => {
    const denied = { ...task, record: { ...task.record, id: "denied", projectId: "trip" } };
    const sibling = {
      ...task.record,
      id: "sibling",
      projectId: "trip",
      title: "Private transfer",
      notes: "Private itinerary",
    };
    const stale = Promise.withResolvers<typeof sibling>();
    mocks.listTaskProjects.mockResolvedValue({
      items: [{ id: "trip", name: "Trip", listId: "inbox", availability, lifecycle: "open" }],
      nextCursor: null,
    });
    mocks.listTaskWorkspace
      .mockResolvedValueOnce({ items: [denied, task], nextCursor: "page-2", total: 3 })
      .mockResolvedValue({ items: [task], nextCursor: null, total: 1 });
    mocks.getTask.mockReturnValueOnce(stale.promise).mockRejectedValue(new Error("Offline"));
    mocks.completeTask
      .mockRejectedValueOnce(
        new ApiClientError({ status: 404, code: "not_found", message: "Missing" }),
      )
      .mockResolvedValueOnce(task.record);
    const { browser, client, onEdit } = setup("/tasks?view=all&task=sibling");
    await waitFor(() => expect(mocks.getTask).toHaveBeenCalledExactlyOnceWith("sibling"));
    await completeVisible(browser);
    // The refresh has started after access loss. Now deliver the older, successful response.
    await waitFor(() => expect(mocks.listTaskWorkspace).toHaveBeenCalledTimes(2));
    await act(async () => {
      stale.resolve(sibling);
      await stale.promise;
    });
    await waitFor(() => expect(client.isMutating()).toBe(0));
    const detail = [
      "tasks",
      "detail",
      { accountId: "user-a", origin: currentApiOrigin() },
      "sibling",
    ];
    expect(client.getQueryData(detail)).toBeUndefined();
    expect(mocks.getTask.mock.calls).toEqual([["sibling"], ["sibling"]]);
    expect(client.getQueryState(detail)?.status).toBe("error");
    expect(onEdit).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryAllByText(/Private/)).toHaveLength(0);
  },
);

it("announces a redacted partial outcome if the view changed during the batch", async () => {
  const info = vi.spyOn(toast, "info");
  const loading = vi.spyOn(toast, "loading");
  const first = Promise.withResolvers<void>();
  mocks.completeTask.mockReturnValueOnce(first.promise);
  mocks.completeReminder.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "conflict", message: "Call Sam" }),
  );
  const { browser } = setup();
  await completeVisible(browser);
  mocks.listTaskWorkspace.mockResolvedValue({ items: [task], total: 1, nextCursor: null });
  await browser.click(screen.getByRole("button", { name: /^Tasks view:/ }));
  await browser.click(screen.getByRole("menuitemradio", { name: "Today" }));
  await screen.findByRole("button", { name: "Tasks view: Today" });
  first.resolve();
  await waitFor(() =>
    expect(info).toHaveBeenCalledExactlyOnceWith("1 updated, 1 not changed.", {
      id: loading.mock.calls[0]?.[1]?.id,
    }),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByText(/Call Sam/)).not.toBeInTheDocument();
  expect(mocks.completeReminder).toHaveBeenCalledOnce();
  info.mockRestore();
  loading.mockRestore();
});

it("checks the latest state after a lost response and failed refresh before allowing another write", async () => {
  const done = {
    ...task,
    record: {
      ...task.record,
      lifecycle: "completed",
      completedAt: "2026-09-03T00:00:00Z",
      revision: 3,
    },
  };
  mocks.listTaskWorkspace
    .mockResolvedValueOnce({ items: [task, reminder], total: 2, nextCursor: null })
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValue({ items: [done], total: 1, nextCursor: null });
  mocks.completeTask.mockRejectedValueOnce(new Error("Response lost"));
  mocks.completeReminder.mockResolvedValueOnce(reminder.record);
  const { browser } = setup();
  await completeVisible(browser);
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("1 updated, 1 unconfirmed")).toBeVisible();
  expect(within(dialog).queryByText(/not changed/)).not.toBeInTheDocument();
  await browser.click(within(dialog).getByRole("button", { name: "Return to tasks" }));
  expect(screen.queryByText("Plan trip")).not.toBeInTheDocument();
  await browser.click(await screen.findByRole("button", { name: "Retry Tasks" }));
  await screen.findByText("Plan trip");
  await browser.click(screen.getByRole("button", { name: "Done selecting" }));
  expect(screen.getByRole("checkbox", { name: "Reopen Plan trip" })).toBeChecked();
  expect(mocks.completeTask).toHaveBeenCalledExactlyOnceWith("t", { expectedRevision: 2 });
  expect(mocks.completeReminder).toHaveBeenCalledOnce();
});

it("announces the whole batch through one Sonner lifecycle without inline results", async () => {
  const loading = vi.spyOn(toast, "loading");
  const success = vi.spyOn(toast, "success");
  const first = Promise.withResolvers<void>();
  mocks.completeTask.mockReturnValueOnce(first.promise);
  mocks.completeReminder.mockResolvedValueOnce(reminder.record);
  const { browser } = setup();
  await completeVisible(browser);
  expect(loading).toHaveBeenCalledExactlyOnceWith("Updating items…", { id: expect.any(String) });
  expect(screen.queryByText(/Updating/)).not.toBeInTheDocument();
  first.resolve();
  await waitFor(() =>
    expect(success).toHaveBeenCalledExactlyOnceWith("2 items updated.", {
      id: loading.mock.calls[0]?.[1]?.id,
    }),
  );
  expect(screen.queryByText(/items updated/)).not.toBeInTheDocument();
  loading.mockRestore();
  success.mockRestore();
});

it("stops a batch on session rejection and clears private rows instead of offering repair", async () => {
  const client = createAppQueryClient({ queries: { retry: false } }, { origin: currentApiOrigin });
  client.setQueryData(["me"], { id: "user-a" });
  mocks.completeTask.mockRejectedValueOnce(
    new ApiClientError({ status: 401, code: "unauthorized", message: "Expired" }),
  );
  const { browser } = setup(undefined, client);
  await completeVisible(browser);
  await waitFor(() => expect(client.getQueryData(["me"])).toBeUndefined());
  expect(mocks.completeReminder).not.toHaveBeenCalled();
  expect(screen.queryByText(/Plan trip|Call Sam/)).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("drops a pending batch and its recovery when the signed-in user changes", async () => {
  const first = Promise.withResolvers<void>();
  mocks.completeTask.mockReturnValueOnce(first.promise);
  const { browser, client } = setup();
  await completeVisible(browser);
  mocks.listTaskWorkspace.mockResolvedValue({ items: [], total: 0, nextCursor: null });
  mocks.getMe.mockResolvedValueOnce({ id: "user-b" });
  act(() => {
    client.setQueryData(["me"], { id: "user-b" });
  });
  await waitFor(() => expect(screen.queryByText("Plan trip")).not.toBeInTheDocument());
  first.reject(new Error("Offline"));
  await waitFor(() => expect(client.isMutating()).toBe(0));
  expect(mocks.completeReminder).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByText(/Plan trip|Call Sam/)).not.toBeInTheDocument();
});

it("reports a removed item through the pending toast without offering to retry it", async () => {
  const loading = vi.spyOn(toast, "loading");
  const info = vi.spyOn(toast, "info");
  mocks.completeTask.mockResolvedValueOnce(task.record);
  mocks.completeReminder.mockRejectedValueOnce(
    new ApiClientError({ status: 404, code: "not_found", message: "Call Sam" }),
  );
  const { browser } = setup();
  await screen.findByText("Call Sam");
  mocks.listTaskWorkspace.mockResolvedValue({ items: [task], total: 1, nextCursor: null });
  await completeVisible(browser);
  await waitFor(() =>
    expect(info).toHaveBeenCalledExactlyOnceWith("1 updated, 1 unavailable.", {
      id: loading.mock.calls[0]?.[1]?.id,
    }),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByText(/Call Sam|unavailable|Updating items/)).not.toBeInTheDocument();
  expect(mocks.completeReminder).toHaveBeenCalledOnce();
  loading.mockRestore();
  info.mockRestore();
});

it("shows exact partial batch failures and never labels them all successful", async () => {
  mocks.completeTask.mockResolvedValue(task.record);
  mocks.completeReminder.mockRejectedValue(new Error("Changed elsewhere"));
  const { browser, client } = setup();
  await completeVisible(browser);
  expect(await screen.findByText("1 updated, 1 unconfirmed")).toBeInTheDocument();
  expect(screen.getByText(/Call Sam: Couldn’t confirm/)).toBeInTheDocument();
  mocks.listTaskWorkspace.mockResolvedValue({ items: [], total: 0, nextCursor: null });
  mocks.getMe.mockResolvedValueOnce({ id: "user-b" });
  act(() => {
    client.setQueryData(["me"], { id: "user-b" });
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.queryByText(/Call Sam/)).not.toBeInTheDocument();
  expect(mocks.completeReminder).toHaveBeenCalledOnce();
});

it("keeps global items available when navigation dependencies fail", async () => {
  mocks.listTaskLists.mockRejectedValue(new Error("Lists unavailable"));
  mocks.listTaskProjects.mockRejectedValue(new Error("Projects unavailable"));
  setup();
  expect(await screen.findByRole("button", { name: "Open Plan trip" })).toBeInTheDocument();
});

it("keeps loaded rows and retries a failed next page", async () => {
  mocks.listTaskWorkspace
    .mockResolvedValueOnce({ items: [task], nextCursor: "page-2", total: 2 })
    .mockRejectedValueOnce(new Error("Page unavailable"))
    .mockResolvedValueOnce({ items: [reminder], nextCursor: null, total: 2 });
  const { browser } = setup();
  await browser.click(await screen.findByRole("button", { name: "Load more items" }));
  expect(await screen.findByText("Couldn’t load this material.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open Plan trip" })).toBeInTheDocument();
  await browser.click(screen.getByRole("button", { name: "Retry loading more items" }));
  expect(await screen.findByRole("button", { name: "Open Call Sam" })).toBeInTheDocument();
  expect(mocks.listTaskWorkspace.mock.calls.at(-1)?.[0]).toMatchObject({ cursor: "page-2" });
});

it("opens read-only projections without exposing the mutable inspector", async () => {
  mocks.listTaskWorkspace.mockResolvedValue({
    items: [{ ...task, readOnly: true }],
    nextCursor: null,
    total: 1,
  });
  const { browser, onEdit } = setup("/tasks?view=history");
  await browser.click(await screen.findByRole("button", { name: "Open Plan trip" }));
  expect(await screen.findByRole("dialog", { name: "Plan trip" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View archived context" })).toBeInTheDocument();
  expect(onEdit).not.toHaveBeenCalled();
});

it("checks archived ownership before opening off-page task links", async () => {
  mocks.listTaskWorkspace.mockResolvedValue({ items: [], nextCursor: null, total: 0 });
  mocks.getTask.mockResolvedValue({ ...task.record, listId: "archived" });
  mocks.listTaskLists.mockResolvedValue({
    items: [{ id: "archived", name: "Old list", kind: "custom", availability: "archived" }],
    nextCursor: null,
  });
  const { onEdit } = setup("/tasks?view=history&task=t");
  expect(await screen.findByRole("dialog", { name: "Plan trip" })).toBeInTheDocument();
  expect(onEdit).not.toHaveBeenCalled();
});

it("offers a retry when off-page inspection cannot verify its container", async () => {
  mocks.listTaskWorkspace.mockResolvedValue({ items: [], nextCursor: null, total: 0 });
  mocks.getTask.mockResolvedValue(task.record);
  mocks.listTaskProjects.mockRejectedValueOnce(new Error("Project lookup failed"));
  const { browser, onEdit } = setup("/tasks?view=all&task=t");
  expect(await screen.findByText("Couldn’t load this material.")).toBeInTheDocument();
  expect(onEdit).not.toHaveBeenCalled();
  await browser.click(screen.getByRole("button", { name: "Retry task details" }));
  await vi.waitFor(() => expect(onEdit).toHaveBeenCalledWith(task.record));
});

it("deduplicates edited items that reappear on a later page before selecting", async () => {
  mocks.listTaskWorkspace
    .mockResolvedValueOnce({ items: [task], nextCursor: "page-2", total: 2 })
    .mockResolvedValueOnce({
      items: [{ ...task, record: { ...task.record, revision: 3 } }, reminder],
      nextCursor: null,
      total: 2,
    });
  mocks.completeTask.mockResolvedValue(task.record);
  const { browser } = setup();
  await browser.click(await screen.findByRole("button", { name: "Load more items" }));
  await screen.findByRole("button", { name: "Open Call Sam" });
  expect(screen.getAllByRole("button", { name: "Open Plan trip" })).toHaveLength(1);
  await browser.click(screen.getByRole("button", { name: "Select items" }));
  await browser.click(screen.getByRole("checkbox", { name: "Select Plan trip" }));
  await browser.click(
    within(screen.getByRole("group", { name: "Selected item actions" })).getByRole("button", {
      name: "Complete",
    }),
  );
  expect(mocks.completeTask).toHaveBeenCalledExactlyOnceWith("t", { expectedRevision: 3 });
});

it("accepts valid offset-aware date ranges when applying another filter", async () => {
  const { browser } = setup(
    "/tasks?view=all&dueAfter=2026-09-03T01%3A00%3A00%2B02%3A00&dueBefore=2026-09-03T00%3A00%3A00Z",
  );
  await browser.click(await screen.findByRole("button", { name: "Filters (2)" }));
  await browser.selectOptions(screen.getByRole("combobox", { name: "Priority" }), "high");
  await browser.click(screen.getByRole("button", { name: "Apply filters" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(mocks.listTaskWorkspace).toHaveBeenLastCalledWith(
    expect.objectContaining({ priority: "high" }),
  );
});

it("keeps archived lists inspectable and their retained tasks actionable", async () => {
  const archivedTask = {
    ...task.record,
    cancelledAt: null,
    completedAt: "2026-09-02T12:00:00.000Z",
    createdAt: "2026-09-01T12:00:00.000Z",
    deletedAt: null,
    legacyStatus: "completed",
    lifecycle: "completed",
    listId: "archived",
    source: {
      accountId: null,
      provider: "local",
      remoteId: "t",
      revision: "2",
      sourceType: "task",
    },
    updatedAt: "2026-09-02T12:00:00.000Z",
    why: null,
  } as const;
  mocks.listTaskLists.mockResolvedValue({
    items: [
      { id: "inbox", name: "Inbox", kind: "inbox", availability: "active" },
      {
        id: "archived",
        name: "Someday",
        kind: "standard",
        availability: "archived",
        description: "Ideas retained for later",
      },
    ],
    nextCursor: null,
  });
  mocks.listTasks.mockResolvedValue({ items: [archivedTask], nextCursor: null });
  mocks.reopenTask.mockResolvedValue({ ...archivedTask, lifecycle: "open" });
  mocks.trashTask.mockResolvedValue({ ...archivedTask, deletedAt: "2026-09-03T12:00:00.000Z" });
  const { browser, onEdit } = setup("/tasks?archive=list&list=archived");

  await browser.click(await screen.findByRole("button", { name: "Open Plan trip" }));
  expect(onEdit).toHaveBeenCalledWith(archivedTask);
  await browser.click(screen.getByRole("checkbox", { name: "Reopen Plan trip" }));
  await vi.waitFor(() =>
    expect(mocks.reopenTask).toHaveBeenCalledWith("t", { expectedRevision: 2 }),
  );
  await browser.click(screen.getByRole("button", { name: "Plan trip options" }));
  await browser.click(screen.getByRole("menuitem", { name: "Move to Trash" }));
  await vi.waitFor(() =>
    expect(mocks.trashTask).toHaveBeenCalledWith("t", { expectedRevision: 2 }),
  );
});

it("lists every archived container from the retained-work overview", async () => {
  mocks.listTaskLists.mockResolvedValue({
    items: [
      {
        id: "archived",
        name: "Someday",
        kind: "standard",
        availability: "archived",
        updatedAt: "2026-10-01",
        createdAt: "2026-10-01",
      },
    ],
    nextCursor: null,
  });
  mocks.listTaskProjects.mockResolvedValue({
    items: [
      {
        id: "finished",
        name: "Kitchen refresh",
        updatedAt: "2026-10-01",
        createdAt: "2026-10-01",
        listId: "archived",
        availability: "active",
        lifecycle: "completed",
      },
    ],
    nextCursor: null,
  });
  setup("/tasks?archive=all");
  expect(await screen.findByRole("link", { name: "Someday" })).toHaveAttribute(
    "href",
    "/tasks?archive=list&list=archived",
  );
  expect(screen.getByRole("link", { name: "Kitchen refresh" })).toHaveAttribute(
    "href",
    "/tasks?archive=project&project=finished",
  );
});

it("keeps the retained task filter surface complete and reversible", async () => {
  mocks.listTaskLists.mockResolvedValue({
    items: [{ id: "inbox", name: "Inbox", kind: "inbox", availability: "active" }],
    nextCursor: null,
  });
  const { browser } = setupLegacy(
    "/tasks?lifecycle=completed&dueAfter=2026-09-01T00%3A00%3A00.000Z&dueBefore=2026-09-30T23%3A59%3A00.000Z&scheduledAfter=2026-09-01T00%3A00%3A00.000Z&scheduledBefore=2026-09-30T23%3A59%3A00.000Z",
  );

  await browser.click(await screen.findByRole("button", { name: "Filters (5)" }));
  expect(screen.getByRole("dialog", { name: "Task filters" })).toBeVisible();
  await browser.selectOptions(screen.getByLabelText("Deadline"), "today");
  await browser.selectOptions(screen.getByLabelText("Reserved time"), "custom");
  expect(screen.getByLabelText("Deadline after")).toBeVisible();
  await browser.clear(screen.getByLabelText("Reserved after"));
  await browser.type(screen.getByLabelText("Reserved after"), "2026-09-08T09:30");
  await browser.selectOptions(screen.getByLabelText("Show"), "cancelled");
  await browser.click(screen.getByRole("button", { name: "Apply filters" }));

  await browser.click(await screen.findByRole("button", { name: /Filters \(/ }));
  await browser.click(screen.getByRole("button", { name: "Clear" }));
  expect(await screen.findByRole("button", { name: "Filters" })).toBeVisible();
});

it("renders every retained task lifecycle without exposing invalid actions", async () => {
  const base = {
    cancelledAt: null,
    completedAt: null,
    createdAt: "2026-09-01T12:00:00.000Z",
    deletedAt: null,
    dueAt: "2026-09-02T12:00:00.000Z",
    estimateMinutes: 20,
    legacyStatus: "inbox",
    lifecycle: "open",
    listId: "inbox",
    notes: "Keep the evidence",
    priority: "high",
    projectId: null,
    revision: 2,
    scheduledAt: "2026-09-03T12:00:00.000Z",
    source: {
      accountId: null,
      provider: "local",
      remoteId: "base",
      revision: "2",
      sourceType: "task",
    },
    tags: ["planning"],
    timezone: "America/New_York",
    title: "Open task",
    updatedAt: "2026-09-01T12:00:00.000Z",
    why: null,
  } as const;
  mocks.listTaskLists.mockResolvedValue({
    items: [{ id: "inbox", name: "Inbox", kind: "inbox", availability: "active" }],
    nextCursor: null,
  });
  mocks.listTasks.mockResolvedValue({
    items: [
      { ...base, id: "open" },
      {
        ...base,
        completedAt: "2026-09-02T12:00:00.000Z",
        id: "complete",
        legacyStatus: "completed",
        lifecycle: "completed",
        priority: "low",
        title: "Completed task",
      },
      {
        ...base,
        cancelledAt: "2026-09-02T12:00:00.000Z",
        id: "cancelled",
        legacyStatus: "cancelled",
        lifecycle: "cancelled",
        priority: "medium",
        title: "Cancelled task",
      },
      {
        ...base,
        deletedAt: "2026-09-02T12:00:00.000Z",
        id: "trash",
        title: "Trashed task",
      },
    ],
    nextCursor: null,
  });

  setupLegacy("/tasks");
  expect(await screen.findByRole("checkbox", { name: "Complete Open task" })).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "Reopen Completed task" })).toBeChecked();
  expect(screen.queryByRole("checkbox", { name: /Cancelled task/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Trashed task options" })).not.toBeInTheDocument();
  expect(screen.getByText("Cancelled")).toBeVisible();
  expect(screen.getByText("Trash")).toBeVisible();
});

it("retries retained task pagination without dropping the first page", async () => {
  const openTask = {
    ...task.record,
    cancelledAt: null,
    completedAt: null,
    createdAt: "2026-09-01T12:00:00.000Z",
    deletedAt: null,
    legacyStatus: "inbox",
    lifecycle: "open",
    source: {
      accountId: null,
      provider: "local",
      remoteId: "t",
      revision: "2",
      sourceType: "task",
    },
    updatedAt: "2026-09-01T12:00:00.000Z",
    why: null,
  } as const;
  mocks.listTaskLists.mockResolvedValue({
    items: [{ id: "inbox", name: "Inbox", kind: "inbox", availability: "active" }],
    nextCursor: null,
  });
  mocks.listTasks
    .mockResolvedValueOnce({ items: [openTask], nextCursor: "next-page" })
    .mockRejectedValueOnce(new Error("More tasks unavailable"))
    .mockResolvedValueOnce({
      items: [{ ...openTask, id: "later", title: "Later task" }],
      nextCursor: null,
    });
  const { browser } = setupLegacy("/tasks");
  await browser.click(await screen.findByRole("button", { name: "Load more Tasks" }));
  expect((await screen.findAllByText("Couldn’t load this material.")).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Open Plan trip" })).toBeVisible();
  await browser.click(screen.getByRole("button", { name: "Retry loading more Tasks" }));
  expect(await screen.findByRole("button", { name: "Open Later task" })).toBeVisible();
});

it("formats every concise task metadata combination", () => {
  const base = task.record;
  expect(taskTiming({ ...base, dueAt: null, scheduledAt: null } as never, "UTC")).toBeNull();
  expect(
    taskTiming(
      {
        ...base,
        dueAt: "2026-09-08T12:00:00.000Z",
        scheduledAt: "2026-09-08T10:00:00.000Z",
      } as never,
      "UTC",
    ),
  ).toContain("Reserved");
  expect(taskDescription({ ...base, estimateMinutes: null, notes: null } as never)).toBeNull();
  expect(
    taskDescription(
      { ...base, estimateMinutes: 15, notes: "Details" } as never,
      { id: "work", name: "Work" } as never,
      { id: "launch", name: "Launch" } as never,
    ),
  ).toBe("Work / Launch · 15 min · Details");
  expect(
    taskDescription(base as never, undefined, { id: "launch", name: "Launch" } as never, false),
  ).toBe("Launch · 30 min");
  expect(taskDescription(base as never, { id: "work", name: "Work" } as never)).toContain("Work");
});

it("keeps each legacy dependency and empty scope state explicit", async () => {
  mocks.listTasks.mockRejectedValueOnce(new Error("Tasks failed"));
  const failed = setupLegacy("/tasks");
  expect((await screen.findAllByText("Couldn’t load this material.")).length).toBeGreaterThan(0);
  await failed.browser.click(screen.getByRole("button", { name: "Retry Tasks" }));
  expect(await screen.findByText("Nothing here yet")).toBeVisible();
  cleanup();

  setupLegacy("/tasks?q=missing");
  expect(await screen.findByText("No matching tasks")).toBeVisible();
  expect(screen.getByText("Try another title or note.")).toBeVisible();
  cleanup();

  setupLegacy("/tasks?dueAfter=2026-09-01T00%3A00%3A00.000Z");
  expect(
    await screen.findByText("Try a different filter or clear the current filters."),
  ).toBeVisible();
  cleanup();

  setupLegacy("/tasks?archive=all");
  expect(await screen.findByText("No archived Lists.")).toBeVisible();
  expect(screen.getByText("No finished Projects.")).toBeVisible();
});

it("describes a selected project and exposes its scoped task metadata", async () => {
  mocks.listTaskLists.mockResolvedValue({
    items: [
      {
        id: "work",
        name: "Work",
        kind: "standard",
        availability: "active",
        description: "Work commitments",
      },
    ],
    nextCursor: null,
  });
  mocks.listTaskProjects.mockResolvedValue({
    items: [
      {
        id: "launch",
        name: "Launch",
        listId: "work",
        lifecycle: "open",
        availability: "active",
        why: "Ship the release",
        targetDate: "2026-09-30",
      },
    ],
    nextCursor: null,
  });
  mocks.listTasks.mockResolvedValue({
    items: [{ ...task.record, listId: "work", projectId: "launch" }],
    nextCursor: null,
  });
  setupLegacy("/tasks?list=work&project=launch");
  expect(await screen.findByText("Launch")).toBeVisible();
  expect(screen.getByText("Work")).toBeVisible();
  expect(screen.getByText("Ship the release")).toBeVisible();
  expect(screen.getByText(/Target Sep 30, 2026/)).toBeVisible();
});

it("renders grouped workspace fallbacks and every contextual empty message", async () => {
  const groupedTask = {
    ...task,
    groupKey: "2026-09-08",
    record: { ...task.record, listId: "missing", projectId: "missing" },
  } as TaskWorkspaceItem;
  mocks.listTaskWorkspace.mockResolvedValue({ items: [groupedTask], nextCursor: null, total: 3 });
  setup("/tasks?view=all&group=date");
  expect(await screen.findByText(/Tue, Sep 8/)).toBeVisible();
  expect(screen.getByText("3 items • 1 shown")).toBeVisible();
  cleanup();

  for (const [path, copy] of [
    ["/tasks?view=today", "Nothing is due or reserved for today."],
    ["/tasks?view=history", "Completed and cancelled items will appear here."],
    ["/tasks?view=trash", "Removed items stay here until you restore them."],
    ["/tasks?view=all&q=missing", "Try another filter or search."],
  ] as const) {
    mocks.listTaskWorkspace.mockResolvedValueOnce({ items: [], nextCursor: null, total: 0 });
    setup(path);
    expect(await screen.findByText(copy)).toBeVisible();
    cleanup();
  }
});

it("surfaces direct task and reminder inspection failures", async () => {
  mocks.listTaskWorkspace.mockResolvedValue({ items: [], nextCursor: null, total: 0 });
  mocks.getTask.mockRejectedValueOnce(new Error("Task unavailable"));
  setup("/tasks?view=all&task=missing");
  expect((await screen.findAllByText("Couldn’t load this material.")).length).toBeGreaterThan(0);
  cleanup();
  mocks.getReminder.mockRejectedValueOnce(new Error("Reminder unavailable"));
  setup("/tasks?view=all&reminder=missing");
  expect((await screen.findAllByText("Couldn’t load this material.")).length).toBeGreaterThan(0);
});

it("keeps task scope headings concise across lists, projects, and counts", () => {
  const list = { id: "work", name: "Work", description: "Work commitments" } as never;
  const project = {
    id: "launch",
    name: "Launch",
    why: "Ship the release",
    targetDate: "2026-09-30",
  } as never;
  const { rerender } = render(
    <TaskScopeHeader list={list} scopeName="Work" taskCount={1} hasMore={false} />,
  );
  expect(screen.getByText("1 task")).toBeVisible();
  expect(screen.getByText("Work commitments")).toBeVisible();
  rerender(
    <TaskScopeHeader
      list={list}
      project={project}
      scopeName="Launch"
      taskCount={2}
      hasMore
      taskLifecycle="completed"
    />,
  );
  expect(screen.getByText("2+ completed tasks")).toBeVisible();
  expect(screen.getByText("Ship the release")).toBeVisible();
  expect(screen.getByText(/Target Sep 30, 2026/)).toBeVisible();
});

it("labels each grouped workspace fallback", async () => {
  for (const [group, item, label] of [
    ["date", task, "No date"],
    ["project", task, "No project"],
    ["list", { ...task, groupKey: "unknown" }, "List"],
    ["project", { ...task, groupKey: "unknown" }, "Project"],
    ["list", reminder, "Reminders"],
  ] as const) {
    mocks.listTaskWorkspace.mockResolvedValueOnce({ items: [item], nextCursor: null, total: 1 });
    setup(`/tasks?view=all&group=${group}`);
    expect(await screen.findByText(label)).toBeVisible();
    cleanup();
  }
});

it("toggles visible selection and confirms destructive workspace actions", async () => {
  mocks.trashTask.mockResolvedValue({ ...task.record, deletedAt: "2026-09-07T12:00:00.000Z" });
  const { browser } = setup();
  await screen.findByRole("button", { name: "Open Plan trip" });
  await browser.click(screen.getByRole("button", { name: "Select items" }));
  await browser.click(screen.getByRole("checkbox", { name: "Select Plan trip" }));
  expect(screen.getByText("2 items • 1 selected")).toBeVisible();
  await browser.click(screen.getByRole("checkbox", { name: "Select Plan trip" }));
  await browser.click(screen.getByRole("checkbox", { name: "Select visible items" }));
  expect(screen.getByText("2 items • 2 selected")).toBeVisible();
  await browser.click(screen.getByRole("checkbox", { name: "Select visible items" }));
  await browser.click(screen.getByRole("checkbox", { name: "Select Plan trip" }));
  await browser.click(
    within(screen.getByRole("group", { name: "Selected item actions" })).getByRole("button", {
      name: "Move to Trash",
    }),
  );
  expect(await screen.findByRole("dialog", { name: "Move item to Trash?" })).toBeVisible();
  await browser.click(screen.getByRole("button", { name: "Cancel" }));
  await browser.click(
    within(screen.getByRole("group", { name: "Selected item actions" })).getByRole("button", {
      name: "Move to Trash",
    }),
  );
  await browser.click(screen.getByRole("button", { name: "Move to Trash" }));
  await vi.waitFor(() =>
    expect(mocks.trashTask).toHaveBeenCalledWith("t", { expectedRevision: 2 }),
  );
});

it("switches the header between Inbox, Today, Upcoming, and All", async () => {
  const { browser } = setup();
  for (const label of [
    "Inbox",
    "Today",
    "Upcoming",
    "All Lists",
    "Projects",
    "History",
    "Trash",
    "Archive",
  ]) {
    await browser.click(screen.getByRole("button", { name: /^Tasks view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: label }));
    expect(await screen.findByRole("button", { name: `Tasks view: ${label}` })).toBeVisible();
  }
});

it.each(["/tasks?list=work", "/tasks?view=retired&list=work&list=inbox"])(
  "names the selected list in the header and clears its scope when switching views from %s",
  async (path) => {
    mocks.listTaskLists.mockResolvedValue({
      items: [
        { id: "inbox", name: "Inbox", kind: "inbox", availability: "active" },
        { id: "work", name: "Work projects", kind: "custom", availability: "active" },
      ],
      nextCursor: null,
    });
    const { browser } = setup(path);
    await waitFor(() =>
      expect(mocks.listTaskWorkspace).toHaveBeenLastCalledWith(
        expect.objectContaining({ listId: "work" }),
      ),
    );
    await browser.click(await screen.findByRole("button", { name: "Tasks view: Work projects" }));
    expect(screen.queryByRole("menuitemradio", { name: "Work projects" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("menuitemradio", { name: "Today" }));
    expect(await screen.findByRole("button", { name: "Tasks view: Today" })).toBeVisible();
    await waitFor(() =>
      expect(mocks.listTaskWorkspace).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: "today" }),
      ),
    );
    expect(mocks.listTaskWorkspace.mock.lastCall?.[0].listId).toBeUndefined();
  },
);

it("separates the destructive row action from ordinary actions", async () => {
  const { browser } = setup();
  await browser.click(await screen.findByRole("button", { name: "Plan trip options" }));
  const trash = screen.getByRole("menuitem", { name: "Move to Trash" });
  expect(trash).toHaveAttribute("data-variant", "destructive");
  expect(trash.previousElementSibling).toHaveAttribute("role", "separator");
});

it.each([
  ["task", task],
  ["reminder", reminder],
] as const)("opens a loaded %s deep link exactly once", async (kind, item) => {
  const { onEdit, onEditReminder } = setup(`/tasks?view=all&${kind}=${item.record.id}`);
  const callback = kind === "task" ? onEdit : onEditReminder;
  await waitFor(() => expect(callback).toHaveBeenCalledExactlyOnceWith(item.record));
});

it("opens an off-page reminder after retrieving its record", async () => {
  mocks.listTaskWorkspace.mockResolvedValue({ items: [], nextCursor: null, total: 0 });
  mocks.getReminder.mockResolvedValue(reminder.record);
  const { onEditReminder } = setup("/tasks?view=all&reminder=r");
  await waitFor(() => expect(onEditReminder).toHaveBeenCalledExactlyOnceWith(reminder.record));
});

it.each([true, false])("previews a trashed task deep link when loaded=%s", async (loaded) => {
  const deletedAt = "2026-10-01T12:00:00.000Z";
  const trashed = { ...task, deletedAt, record: { ...task.record, deletedAt } };
  mocks.listTaskWorkspace.mockResolvedValue({
    items: loaded ? [trashed] : [],
    nextCursor: null,
    total: loaded ? 1 : 0,
  });
  mocks.getTask.mockResolvedValue(trashed.record);
  const { onEdit } = setup("/tasks?view=trash&task=t");
  expect(await screen.findByRole("dialog", { name: "Plan trip" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Restore" })).toBeVisible();
  expect(onEdit).not.toHaveBeenCalled();
});

it.each([
  ["active", "completed"],
  ["archived", "open"],
] as const)("previews an off-page task in a %s, %s project", async (availability, lifecycle) => {
  mocks.listTaskWorkspace.mockResolvedValue({ items: [], nextCursor: null, total: 0 });
  mocks.getTask.mockResolvedValue({ ...task.record, projectId: "project" });
  mocks.listTaskProjects.mockResolvedValue({
    items: [{ id: "project", name: "Retained project", listId: "inbox", availability, lifecycle }],
    nextCursor: null,
  });
  const { onEdit } = setup("/tasks?view=history&task=t");
  expect(await screen.findByRole("dialog", { name: "Plan trip" })).toBeVisible();
  expect(onEdit).not.toHaveBeenCalled();
});

it.each(["why", "targetDate"] as const)(
  "shows scoped project %s without requiring the other metadata",
  async (field) => {
    mocks.listTaskProjects.mockResolvedValue({
      items: [
        {
          id: "launch",
          name: "Launch",
          listId: "inbox",
          availability: "active",
          lifecycle: "open",
          [field]: field === "why" ? "Ship carefully" : "2026-10-10",
        },
      ],
      nextCursor: null,
    });
    setup("/tasks?list=inbox&project=launch");
    expect(
      await screen.findByText(field === "why" ? "Ship carefully" : "Target Oct 10, 2026"),
    ).toBeVisible();
  },
);

it.each(["list", "project"] as const)("uses known %s names for grouped rows", async (group) => {
  mocks.listTaskProjects.mockResolvedValue({
    items: [
      { id: "launch", name: "Launch", listId: "inbox", availability: "active", lifecycle: "open" },
    ],
    nextCursor: null,
  });
  mocks.listTaskWorkspace.mockResolvedValue({
    items: [{ ...task, groupKey: group === "list" ? "inbox" : "launch" }],
    nextCursor: null,
  });
  setup(`/tasks?view=all&group=${group}`);
  expect(
    await screen.findByRole("heading", { name: group === "list" ? "Inbox" : "Launch" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Open Plan trip" })).toBeVisible();
});

it("opens a retained task deep link and retains list and project context in a system view", async () => {
  const project = {
    id: "launch",
    name: "Launch",
    listId: "inbox",
    availability: "active",
    lifecycle: "open",
  };
  mocks.listTaskProjects.mockResolvedValue({ items: [project], nextCursor: null });
  const record = { ...task.record, projectId: "launch" };
  mocks.listTasks.mockResolvedValue({ items: [record], nextCursor: "next" });
  const { onEdit } = setupLegacy("/tasks?view=today&task=t");
  await waitFor(() => expect(onEdit).toHaveBeenCalledExactlyOnceWith(record));
  expect(screen.getByRole("button", { name: "Load more Tasks" })).toBeVisible();
  expect(screen.getByText(/Inbox \/ Launch/)).toBeVisible();
});

it.each(["archived", "completed"] as const)(
  "opens retained project scope for %s projects",
  async (state) => {
    mocks.listTaskProjects.mockResolvedValue({
      items: [
        {
          id: "launch",
          name: "Launch",
          listId: "inbox",
          availability: state === "archived" ? "archived" : "active",
          lifecycle: state === "completed" ? "completed" : "open",
        },
      ],
      nextCursor: null,
    });
    setupLegacy("/tasks?archive=project&project=launch");
    expect(await screen.findByText("Nothing here yet")).toBeVisible();
    expect(mocks.listTasks).toHaveBeenCalledWith(expect.objectContaining({ projectId: "launch" }));
  },
);

it("completes one listed task through the shared contract with one Sonner toast", async () => {
  const loading = vi.spyOn(toast, "loading").mockReturnValue("completion");
  const success = vi.spyOn(toast, "success");
  mocks.completeTask.mockResolvedValue({ ...task.record, lifecycle: "completed", revision: 3 });
  const { browser } = setup("/tasks?list=inbox");
  await browser.click(await screen.findByRole("checkbox", { name: "Complete Plan trip" }));
  await waitFor(() =>
    expect(success).toHaveBeenCalledExactlyOnceWith("Task completed.", { id: "completion" }),
  );
  expect(loading).toHaveBeenCalledWith("Completing task…");
  expect(mocks.completeTask).toHaveBeenCalledExactlyOnceWith("t", { expectedRevision: 2 });
  expect(screen.queryByText(/updated/)).not.toBeInTheDocument();
  loading.mockRestore();
  success.mockRestore();
});

it("names a task deleted elsewhere in the completion toast, not inline", async () => {
  const error = vi.spyOn(toast, "error");
  mocks.completeTask.mockRejectedValue(
    new ApiClientError({ status: 404, code: "not_found", message: "Missing" }),
  );
  const { browser } = setup();
  await browser.click(await screen.findByRole("checkbox", { name: "Complete Plan trip" }));
  await waitFor(() =>
    expect(error).toHaveBeenCalledWith(
      "This task is no longer available.",
      expect.objectContaining({ duration: Number.POSITIVE_INFINITY }),
    ),
  );
  expect(screen.queryByText("This task is no longer available.")).not.toBeInTheDocument();
  error.mockRestore();
});

it.each([
  ["/tasks", "To Do List"],
  ["/tasks?view=history", "Task History"],
  ["/tasks?view=upcoming", "Upcoming Tasks"],
  ["/tasks?archive=all", "Task Archive"],
  ["/tasks?list=work", "Today"],
  ["/tasks?list=work&project=launch", "History"],
])(
  "distinguishes built-in desktop task pages and preserves custom names at %s",
  async (path, title) => {
    vi.stubGlobal("isTauri", true);
    try {
      const client = authenticatedClient();
      client.setQueryData(["task-lists"], {
        items: [
          { id: "inbox", kind: "inbox", name: "Inbox", availability: "active" },
          { id: "work", kind: "standard", name: "Today", availability: "active" },
        ],
      });
      client.setQueryData(["task-projects"], {
        items: [
          {
            id: "launch",
            listId: "work",
            name: "History",
            availability: "active",
            lifecycle: "open",
          },
        ],
      });
      client.setDefaultOptions({ queries: { staleTime: Infinity } });
      render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[path]}>
            <TasksAppBarControls search={null} timeZone="America/New_York" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(screen.getByTitle(title)).toHaveTextContent(title);
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it("matches all selected task dimensions across server pages without displaying other rows", async () => {
  const filtered = {
    ...task,
    record: { ...task.record, projectId: "trip", listId: "work", priority: "low" },
  };
  mocks.listTaskWorkspace
    .mockResolvedValueOnce({ items: [task, reminder], nextCursor: "later", total: 9 })
    .mockResolvedValueOnce({ items: [filtered], nextCursor: null, total: 9 });
  setup(
    "/tasks?view=all&list=inbox&list=work&project=other&project=trip&priority=medium&priority=low",
  );
  expect(await screen.findByRole("button", { name: "Open Plan trip" })).toBeInTheDocument();
  expect(screen.queryByText("Call Sam")).toBeNull();
  const query = mocks.listTaskWorkspace.mock.lastCall?.[0];
  expect(query.cursor).toBe("later");
  for (const key of ["listId", "projectId", "priority"]) expect(query[key]).toBeUndefined();
});
