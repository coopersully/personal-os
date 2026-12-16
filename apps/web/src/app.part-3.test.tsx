// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { ApiClientError } from "@personal-os/api-client";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  capacity,
  event,
  id,
  inboxTaskList,
  latestTaskPageRequest,
  launchTaskProject,
  mocks,
  now,
  openTaskContainer,
  openTaskCreation,
  readRecovery,
  recoverRead,
  reminder,
  secondId,
  setup,
  task,
  thirdId,
  user,
  workTaskList,
} from "./app.test-support.js";

describe("Personal OS web app", () => {
  it("applies the recoverable List archive resolution with the server revision", async () => {
    const browser = userEvent.setup();
    const conflict = {
      code: "task_list_has_active_contents" as const,
      currentRevisions: { destinationList: null, project: null, sourceList: 9, task: null },
      openContentCounts: { projects: 1, tasks: 3 },
      resolutions: ["move_active_contents", "archive_contents_together", "cancel"] as const,
    };
    const rejectWithConflict = () =>
      mocks.archiveTaskList.mockRejectedValueOnce(
        new ApiClientError({
          code: conflict.code,
          details: conflict,
          message: "Choose what happens to active contents.",
          status: 409,
        }),
      );

    rejectWithConflict();
    const moveView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    await browser.selectOptions(screen.getByLabelText("Destination List"), id);
    await browser.click(screen.getByRole("button", { name: "Move active contents" }));
    await waitFor(() =>
      expect(mocks.archiveTaskList).toHaveBeenLastCalledWith(secondId, {
        destinationListId: id,
        expectedRevision: 9,
        resolution: "move_active_contents",
      }),
    );
    moveView.unmount();

    rejectWithConflict();
    const archiveTogetherView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    await browser.click(screen.getByRole("button", { name: "Archive contents together" }));
    await waitFor(() =>
      expect(mocks.archiveTaskList).toHaveBeenLastCalledWith(secondId, {
        expectedRevision: 9,
        resolution: "archive_contents_together",
      }),
    );
    archiveTogetherView.unmount();
  });

  it("resolves Project completion without inventing child outcomes", async () => {
    const browser = userEvent.setup();
    const destinationProject = {
      ...launchTaskProject,
      id: task.id,
      listId: id,
      name: "Inbox follow-through",
      source: {
        ...launchTaskProject.source,
        remoteId: task.id,
      },
    };
    mocks.listTaskProjects.mockResolvedValue({
      items: [launchTaskProject, destinationProject],
      nextCursor: null,
    });
    const conflict = {
      code: "task_project_has_open_tasks" as const,
      currentRevisions: {
        destinationList: null,
        project: 8,
        sourceList: 4,
        task: null,
      },
      openContentCounts: { projects: 0, tasks: 2 },
      resolutions: [
        "complete_open_tasks",
        "cancel_open_tasks",
        "move_open_tasks",
        "keep_project_open",
      ] as const,
    };
    const rejectWithConflict = () =>
      mocks.completeTaskProject.mockRejectedValueOnce(
        new ApiClientError({
          code: conflict.code,
          details: conflict,
          message: "Choose what happens to open Tasks.",
          status: 409,
        }),
      );

    rejectWithConflict();
    const cancelView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await browser.click(await screen.findByRole("button", { name: "Cancel open Tasks" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        expectedRevision: 8,
        resolution: "cancel_open_tasks",
      }),
    );
    cancelView.unmount();

    rejectWithConflict();
    const moveView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await browser.selectOptions(await screen.findByLabelText("Destination List"), id);
    await browser.selectOptions(screen.getByLabelText("Destination Project"), task.id);
    await browser.click(screen.getByRole("button", { name: "Move open Tasks" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        destinationListId: id,
        destinationProjectId: task.id,
        expectedRevision: 8,
        resolution: "move_open_tasks",
      }),
    );
    moveView.unmount();

    rejectWithConflict();
    const keepView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await browser.click(await screen.findByRole("button", { name: "Keep Project open" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        expectedRevision: 8,
        resolution: "keep_project_open",
      }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    keepView.unmount();
  });

  it("keeps Task and Project move previews recoverable", async () => {
    const browser = userEvent.setup();
    const placedTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [placedTask], nextCursor: null });
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: id,
      destinationListRevision: 2,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: thirdId,
      previewToken: "detach-preview",
      sourceListId: secondId,
      sourceListRevision: 4,
      sourceProjectId: thirdId,
      taskId: task.id,
      taskRevision: 7,
    });
    const taskView = setup(`/tasks?list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), id);
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await browser.click(await screen.findByRole("button", { name: "Keep current placement" }));
    expect(mocks.moveTask).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("Refine task");
    expect(screen.getByLabelText("List")).toHaveValue(secondId);
    expect(screen.getByLabelText("Project")).toHaveValue(thirdId);
    taskView.unmount();

    mocks.listTasks.mockResolvedValue({ items: [task], nextCursor: null });
    mocks.moveTaskProject.mockRejectedValueOnce(new Error("Project move became stale"));
    const projectView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.selectOptions(screen.getByLabelText("Move to List"), id);
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    await browser.click(await screen.findByRole("button", { name: "Move Project and Tasks" }));
    expect(
      await screen.findByText(/confirm whether we could move this project/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Keep current List" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    projectView.unmount();
  });

  it("keeps List and Project edits recoverable after public API failures", async () => {
    const browser = userEvent.setup();

    mocks.updateTaskList.mockRejectedValueOnce(new Error("List update needs a retry"));
    const listView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.clear(screen.getByLabelText("Name"));
    await browser.type(screen.getByLabelText("Name"), "Work retry");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/confirm whether we could save this list/)).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.updateTaskList).toHaveBeenLastCalledWith(
      secondId,
      expect.objectContaining({ expectedRevision: 4, name: "Work retry" }),
    );
    listView.unmount();

    mocks.updateTaskProject.mockRejectedValueOnce(new Error("Project update needs a retry"));
    const projectView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.clear(screen.getByLabelText("Name"));
    await browser.type(screen.getByLabelText("Name"), "Launch retry");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText(/confirm whether we could save this project/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.updateTaskProject).toHaveBeenLastCalledWith(
      thirdId,
      expect.objectContaining({ expectedRevision: 5, name: "Launch retry" }),
    );
    projectView.unmount();

    mocks.previewTaskProjectMove.mockRejectedValueOnce(new Error("Project preview needs a retry"));
    const previewView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.selectOptions(screen.getByLabelText("Move to List"), id);
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    expect(await screen.findByText(/Couldn’t preview this project move/)).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    expect(await screen.findByText("3 Tasks will move")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Keep current List" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    previewView.unmount();
  }, 15_000);

  it("keeps List and Project lifecycle failures inside their editors", async () => {
    const browser = userEvent.setup();

    mocks.archiveTaskList.mockRejectedValueOnce(new Error("List archive needs a retry"));
    const listView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    expect(
      await screen.findByText(/confirm whether we could archive this list/),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Work");
    listView.unmount();

    mocks.completeTaskProject.mockRejectedValueOnce(new Error("Project completion needs a retry"));
    const projectView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    expect(
      await screen.findByText(/confirm whether we could update this project/),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    projectView.unmount();

    mocks.completeTask.mockRejectedValueOnce(new Error("Task completion needs a retry"));
    const taskView = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("checkbox", { name: "Complete Draft brief" }));
    expect(await screen.findByText(/Couldn’t confirm this completion/)).toBeInTheDocument();
    expect(screen.getByText("Draft brief")).toBeInTheDocument();
    taskView.unmount();
  });

  it("keeps the Tasks workspace actionable when Project navigation fails", async () => {
    mocks.listTaskProjects.mockRejectedValueOnce(new Error("Projects are temporarily unavailable"));
    const view = setup("/tasks");
    await recoverRead();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByRole("status"),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByText(
        /Couldn’t load/,
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create in Tasks" })).toBeInTheDocument();
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Complete Draft brief" })).toBeEnabled();
    view.unmount();
  });

  it("keeps Task move failures recoverable and Project moves optional", async () => {
    const browser = userEvent.setup();
    const placedTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [placedTask], nextCursor: null });
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: id,
      destinationListRevision: 2,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: thirdId,
      previewToken: "failed-detach-preview",
      sourceListId: secondId,
      sourceListRevision: 4,
      sourceProjectId: thirdId,
      taskId: task.id,
      taskRevision: 3,
    });
    mocks.moveTask.mockRejectedValueOnce(new Error("Task move needs a retry"));
    const taskView = setup(`/tasks?list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), id);
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await browser.click(await screen.findByRole("button", { name: "Move and detach Project" }));
    const moveDialog = screen.getByRole("dialog");
    expect(
      await screen.findByText(/confirm whether we could move and save this task/),
    ).toBeInTheDocument();
    expect(moveDialog).toHaveTextContent("Move Task without its Project?");
    await browser.click(screen.getByRole("button", { name: "Move and detach Project" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    taskView.unmount();

    mocks.listTasks.mockResolvedValue({ items: [task], nextCursor: null });
    const conflict = {
      code: "task_project_has_open_tasks" as const,
      currentRevisions: { destinationList: null, project: 8, sourceList: 4, task: null },
      openContentCounts: { projects: 0, tasks: 2 },
      resolutions: [
        "complete_open_tasks",
        "cancel_open_tasks",
        "move_open_tasks",
        "keep_project_open",
      ] as const,
    };
    mocks.completeTaskProject.mockRejectedValueOnce(
      new ApiClientError({
        code: conflict.code,
        details: conflict,
        message: "Choose what happens to open Tasks.",
        status: 409,
      }),
    );
    const projectView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await browser.selectOptions(await screen.findByLabelText("Destination List"), id);
    await browser.click(screen.getByRole("button", { name: "Move open Tasks" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        destinationListId: id,
        expectedRevision: 8,
        resolution: "move_open_tasks",
      }),
    );
    projectView.unmount();
  });

  it("closes each Tasks organization editor without mutating material", async () => {
    const browser = userEvent.setup();
    const view = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    for (const name of ["Manage Work", "Manage Launch", "Open Draft brief"]) {
      if (name.startsWith("Manage ")) await openTaskContainer(browser, name.replace("Manage ", ""));
      else await browser.click(screen.getByRole("button", { name }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      await browser.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
    expect(mocks.updateTaskList).not.toHaveBeenCalled();
    expect(mocks.updateTaskProject).not.toHaveBeenCalled();
    expect(mocks.updateTask).not.toHaveBeenCalled();
    view.unmount();
  });

  it("captures List and Project context while their saves are pending", async () => {
    const browser = userEvent.setup();
    const view = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");

    let resolveList: ((value: typeof workTaskList) => void) | undefined;
    mocks.createTaskList.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveList = resolve;
        }),
    );
    await openTaskCreation(browser, "List");
    await browser.type(screen.getByLabelText("Name"), "Household");
    await browser.type(screen.getByLabelText("Description"), "Shared household commitments");
    await browser.click(screen.getByRole("button", { name: "Create List" }));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(mocks.createTaskList).toHaveBeenLastCalledWith({
      color: null,
      description: "Shared household commitments",
      icon: "list",
      name: "Household",
    });
    resolveList?.(workTaskList);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    let resolveProject: ((value: typeof launchTaskProject) => void) | undefined;
    mocks.createTaskProject
      .mockRejectedValueOnce(new Error("Project creation needs a retry"))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveProject = resolve;
          }),
      );
    await openTaskCreation(browser, "Project");
    await browser.type(screen.getByLabelText("Name"), "Kitchen reset");
    await browser.type(screen.getByLabelText("Why it matters"), "Make daily cleanup lighter");
    fireEvent.change(screen.getByLabelText("Target date"), { target: { value: "2026-08-30" } });
    await browser.type(screen.getByLabelText("Notes"), "Start with the pantry");
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    expect(
      await screen.findByText(/confirm whether we could save this project/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(mocks.createTaskProject).toHaveBeenLastCalledWith({
      listId: secondId,
      name: "Kitchen reset",
      notes: "Start with the pantry",
      targetDate: "2026-08-30",
      why: "Make daily cleanup lighter",
    });
    resolveProject?.(launchTaskProject);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    view.unmount();
  });

  it("captures an explicitly selected Task Project", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.type(screen.getByLabelText("Task"), "Prepare launch checklist");
    await browser.selectOptions(screen.getByLabelText("List"), secondId);
    await browser.selectOptions(screen.getByLabelText("Project"), thirdId);
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() =>
      expect(mocks.createTask).toHaveBeenLastCalledWith(
        expect.objectContaining({ listId: secondId, projectId: thirdId }),
      ),
    );
    view.unmount();
  });

  it("captures a Task with its default Inbox placement and trimmed optional material", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.type(screen.getByLabelText("Task"), "Inbox capture");
    await browser.click(screen.getByText("More details"));
    await browser.type(screen.getByLabelText("Why it matters"), "   ");
    await browser.type(screen.getByLabelText("Notes"), "   ");
    await browser.type(screen.getByLabelText("Tags"), "alpha, , beta");
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() =>
      expect(mocks.createTask).toHaveBeenLastCalledWith({
        dueAt: null,
        estimateMinutes: null,
        lifecycle: "open",
        listId: id,
        notes: null,
        priority: "medium",
        scheduledAt: null,
        tags: ["alpha", "beta"],
        timezone: null,
        title: "Inbox capture",
        why: null,
      }),
    );
    view.unmount();
  });

  it("describes Task placement without inventing missing containers", async () => {
    const noPlacement = {
      ...task,
      dueAt: null,
      estimateMinutes: null,
      id: "77777777-7777-4777-8777-777777777777",
      listId: "99999999-9999-4999-8999-999999999999",
      notes: null,
      projectId: null,
      title: "Unresolved placement",
    };
    mocks.listTasks.mockResolvedValue({
      items: [
        { ...task, id: thirdId, listId: secondId, projectId: thirdId, title: "Both containers" },
        { ...task, id: secondId, listId: secondId, title: "List container" },
        {
          ...task,
          id: "66666666-6666-4666-8666-666666666666",
          listId: noPlacement.listId,
          projectId: thirdId,
          title: "Project container",
        },
        noPlacement,
      ],
      nextCursor: null,
    });
    const view = setup("/tasks?view=today");
    await screen.findByText("Both containers");
    const taskRows = within(screen.getByRole("main"));
    const bothRow = taskRows.getByText("Both containers").closest('[role="listitem"]');
    const listRow = taskRows.getByText("List container").closest('[role="listitem"]');
    expect(bothRow).not.toBeNull();
    expect(listRow).not.toBeNull();
    expect(within(bothRow as HTMLElement).getByText(/Work \/ Launch/)).toBeInTheDocument();
    expect(
      within(listRow as HTMLElement).getByRole("button", { name: "Open List container" }),
    ).toHaveTextContent("Work · 30 min");
    view.unmount();
  });

  it("dismisses a Task List archive conflict without committing a choice", async () => {
    const browser = userEvent.setup();
    const listConflict = {
      code: "task_list_has_active_contents" as const,
      currentRevisions: { destinationList: null, project: null, sourceList: 9, task: null },
      openContentCounts: { projects: 1, tasks: 3 },
      resolutions: ["move_active_contents", "archive_contents_together", "cancel"] as const,
    };
    mocks.archiveTaskList.mockRejectedValueOnce(
      new ApiClientError({
        code: listConflict.code,
        details: listConflict,
        message: "Choose what happens to active contents.",
        status: 409,
      }),
    );
    const listView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    await screen.findByText("Choose what happens to active contents");
    await browser.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.archiveTaskList).toHaveBeenCalledTimes(1);
    listView.unmount();
  });

  it("dismisses a Project completion conflict without committing a choice", async () => {
    const browser = userEvent.setup();
    const completionConflict = {
      code: "task_project_has_open_tasks" as const,
      currentRevisions: { destinationList: null, project: 8, sourceList: 4, task: null },
      openContentCounts: { projects: 0, tasks: 2 },
      resolutions: [
        "complete_open_tasks",
        "cancel_open_tasks",
        "move_open_tasks",
        "keep_project_open",
      ] as const,
    };
    mocks.completeTaskProject.mockRejectedValueOnce(
      new ApiClientError({
        code: completionConflict.code,
        details: completionConflict,
        message: "Choose what happens to open Tasks.",
        status: 409,
      }),
    );
    const completionView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await screen.findByText("Choose what happens to open Tasks");
    await browser.keyboard("{Escape}");
    expect(screen.queryByText("Choose what happens to open Tasks")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    expect(mocks.completeTaskProject).toHaveBeenCalledTimes(1);
    completionView.unmount();
  });

  it("dismisses a Project move preview without moving the Project", async () => {
    const browser = userEvent.setup();
    const previewView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.selectOptions(screen.getByLabelText("Move to List"), id);
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    await screen.findByText("Move Project?");
    await browser.keyboard("{Escape}");
    expect(screen.queryByText("Move Project?")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    expect(mocks.moveTaskProject).not.toHaveBeenCalled();
    previewView.unmount();
  });

  it("dismisses a Task move preview without detaching its Project", async () => {
    const browser = userEvent.setup();
    const placedTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [placedTask], nextCursor: null });
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: id,
      destinationListRevision: 2,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: thirdId,
      previewToken: "dismiss-detach-preview",
      sourceListId: secondId,
      sourceListRevision: 4,
      sourceProjectId: thirdId,
      taskId: task.id,
      taskRevision: 3,
    });
    const taskMoveView = setup(`/tasks?list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), id);
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Move Task without its Project?");
    await browser.keyboard("{Escape}");
    expect(screen.queryByText("Move Task without its Project?")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Refine task");
    expect(mocks.moveTask).not.toHaveBeenCalled();
    taskMoveView.unmount();
  });

  it("communicates Tasks pagination while the next page is pending", async () => {
    const browser = userEvent.setup();
    let resolveNextPage:
      | ((value: { items: (typeof task)[]; nextCursor: null }) => void)
      | undefined;
    mocks.listTasks.mockImplementation((query) => {
      if (query.cursor === "tasks-next" && query.listId === id) {
        return new Promise((resolve) => {
          resolveNextPage = resolve;
        });
      }
      return Promise.resolve({
        items: [task],
        nextCursor: query.listId === id ? "tasks-next" : null,
      });
    });
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Load more items" }));
    expect(screen.getByRole("button", { name: "Loading more…" })).toBeDisabled();
    resolveNextPage?.({
      items: [{ ...task, id: thirdId, title: "Next page Task" }],
      nextCursor: null,
    });
    expect(await screen.findByText("Next page Task")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more items" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("keeps loaded Tasks visible and retries a failed next page", async () => {
    const browser = userEvent.setup();
    let nextPageAttempts = 0;
    mocks.listTasks.mockImplementation((query) => {
      if (query.cursor === "tasks-next" && query.listId === id) {
        nextPageAttempts += 1;
        return nextPageAttempts === 1
          ? Promise.reject(new Error("More Tasks are temporarily unavailable"))
          : Promise.resolve({
              items: [{ ...task, id: thirdId, title: "Recovered next page Task" }],
              nextCursor: null,
            });
      }
      return Promise.resolve({
        items: [task],
        nextCursor: query.listId === id ? "tasks-next" : null,
      });
    });

    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Load more items" }));
    await waitFor(() =>
      expect(mocks.listTaskWorkspace).toHaveBeenCalledWith(
        expect.objectContaining({ cursor: "tasks-next", listId: id }),
      ),
    );

    expect(await readRecovery()).toBeInTheDocument();
    expect(screen.getByText("Draft brief")).toBeInTheDocument();
    await browser.click(within(await readRecovery()).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Recovered next page Task")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry loading more items" })).toBeNull();
    view.unmount();
  });

  it("canonicalizes Inbox and rewrites a mismatched List to the selected Project's List", async () => {
    const browser = userEvent.setup();
    const inboxView = setup(`/tasks?list=${id}`);
    await screen.findByText("Draft brief");
    await waitFor(() => expect(inboxView.location.value).toBe("/tasks"));
    inboxView.unmount();

    const projectTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [projectTask], nextCursor: null });
    const projectView = setup(`/tasks?list=${id}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await waitFor(() =>
      expect(projectView.location.value).toBe(`/tasks?list=${secondId}&project=${thirdId}`),
    );
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    expect(screen.getByLabelText("List")).toHaveValue(secondId);
    expect(screen.getByLabelText("Project")).toHaveValue(thirdId);
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    projectView.unmount();
  });

  it("uses revision-guarded Tasks lifecycle, Trash, and restore actions", async () => {
    const browser = userEvent.setup();
    const openView = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.click(screen.getByRole("button", { name: "Cancel task" }));
    await waitFor(() =>
      expect(mocks.cancelTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
    openView.unmount();

    mocks.listTasks.mockResolvedValue({
      items: [{ ...task, cancelledAt: now, lifecycle: "cancelled" }],
      nextCursor: null,
    });
    const cancelledView = setup("/tasks?view=cancelled");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.click(screen.getByRole("button", { name: "Reopen task" }));
    await waitFor(() =>
      expect(mocks.reopenTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
    cancelledView.unmount();

    mocks.listTasks.mockResolvedValue({
      items: [{ ...task, deletedAt: now }],
      nextCursor: null,
    });
    const trashView = setup("/tasks?view=trash");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("In Trash · Restore to make changes.");
    await browser.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() =>
      expect(mocks.restoreTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
    trashView.unmount();
  });

  it("completes Tasks from both the row and lifecycle dialog", async () => {
    const browser = userEvent.setup();
    const openView = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.click(screen.getByRole("button", { name: "Complete task" }));
    await waitFor(() =>
      expect(mocks.completeTask).toHaveBeenLastCalledWith(task.id, { expectedRevision: 3 }),
    );
    openView.unmount();

    const completedTask = { ...task, completedAt: now, lifecycle: "completed" as const };
    mocks.listTasks.mockResolvedValue({ items: [completedTask], nextCursor: null });
    const completedView = setup("/tasks?view=completed");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("checkbox", { name: "Reopen Draft brief" }));
    await waitFor(() =>
      expect(mocks.reopenTask).toHaveBeenLastCalledWith(task.id, { expectedRevision: 3 }),
    );
    completedView.unmount();
  });

  it("captures Tasks without schedules cleanly and communicates a pending save", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.type(screen.getByLabelText("Task"), "Unscheduled capture");
    let resolveCreate: ((value: typeof task) => void) | undefined;
    mocks.createTask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(mocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        dueAt: null,
        estimateMinutes: null,
        scheduledAt: null,
        timezone: null,
      }),
    );
    resolveCreate?.(task);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.type(screen.getByLabelText("Task"), "Reserved capture");
    fireEvent.change(screen.getByLabelText("Reserved time"), {
      target: { value: "2026-07-14T09:00" },
    });
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() =>
      expect(mocks.createTask).toHaveBeenLastCalledWith(
        expect.objectContaining({
          scheduledAt: "2026-07-14T09:00:00.000Z",
          timezone: "UTC",
        }),
      ),
    );
    view.unmount();
  });

  it("edits Tasks and renders failures without hiding Task metadata", async () => {
    const browser = userEvent.setup();
    const first = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Refine task");
    expect(screen.getByLabelText("Task")).toHaveValue("Draft brief");
    expect(screen.getByLabelText("Notes")).toHaveValue("Keep it concise");
    expect(screen.getByLabelText("Tags")).toHaveValue("planning");
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    mocks.updateTask.mockRejectedValueOnce(new Error("Task update failed"));
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could save this task/),
    ).toBeInTheDocument();
    first.unmount();

    mocks.listTasks.mockResolvedValue({ items: [{ ...task, tags: [] }], nextCursor: null });
    mocks.trashTask.mockRejectedValue(new Error("Task trash failed"));
    const second = setup("/tasks");
    await screen.findByText("Draft brief");
    expect(screen.queryByLabelText("Task tags")).not.toBeInTheDocument();
    expect(screen.getByText("High priority")).toHaveClass("sr-only");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.click(screen.getByRole("button", { name: "Move to Trash" }));
    await waitFor(() =>
      expect(mocks.trashTask).toHaveBeenCalledWith(task.id, { expectedRevision: task.revision }),
    );
    second.unmount();
  });

  it("keeps Tasks views useful when loading fails or there is nothing to organize", async () => {
    const loadWorkspace = mocks.listTaskWorkspace.getMockImplementation();
    if (!loadWorkspace) throw new Error("Missing task workspace fixture implementation.");
    const pendingWorkspace = new Promise<Awaited<ReturnType<typeof mocks.listTaskWorkspace>>>(
      () => undefined,
    );
    mocks.listTaskWorkspace.mockImplementation((query) =>
      query.view === "today" ? pendingWorkspace : loadWorkspace(query),
    );
    const loading = setup("/tasks?view=today");
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Loading tasks" })).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
        sort: "default",
        group: "none",
        limit: 50,
        view: "today",
      }),
    );
    loading.unmount();
    mocks.listTaskWorkspace.mockImplementation(loadWorkspace);

    mocks.listTasks.mockRejectedValue(new Error("Tasks are temporarily unavailable"));
    const failed = setup("/tasks?view=upcoming");
    expect(await readRecovery()).toBeInTheDocument();
    failed.unmount();

    mocks.listTasks.mockResolvedValue({ items: [], nextCursor: null });
    const empty = setup("/tasks?view=scheduled");
    await waitFor(() =>
      expect(empty.location.value).toBe("/tasks?view=all&reserved=scheduled&sort=reserved"),
    );
    expect(await screen.findByText("No matching items")).toBeInTheDocument();
    expect(screen.getByText("Try another filter or search.")).toBeInTheDocument();
    expect(empty.location.value).toBe("/tasks?view=all&reserved=scheduled&sort=reserved");
    expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
      group: "none",
      limit: 50,
      view: "all",
      reserved: "scheduled",
      sort: "reserved",
    });
    empty.unmount();

    mocks.listTasks.mockResolvedValue({ items: [], nextCursor: null });
    const completed = setup("/tasks?view=completed");
    expect(await screen.findByText("No matching items")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute("aria-current", "page");
    expect(completed.location.value).toBe("/tasks?view=history&status=completed");
    expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
      sort: "default",
      group: "none",
      limit: 50,
      view: "history",
      status: "completed",
    });
    completed.unmount();
  });

  it("paginates Tasks organization and opens archived containers through explicit history URLs", async () => {
    const archivedList = { ...workTaskList, archivedAt: now, availability: "archived" as const };
    const archivedProject = {
      ...launchTaskProject,
      archivedAt: now,
      availability: "archived" as const,
    };
    mocks.listTaskLists.mockImplementation(async (query) =>
      query?.cursor === "lists-2"
        ? { items: [inboxTaskList, archivedList], nextCursor: null }
        : { items: [], nextCursor: "lists-2" },
    );
    mocks.listTaskProjects.mockImplementation(async (query) =>
      query?.cursor === "projects-2"
        ? { items: [archivedProject], nextCursor: null }
        : { items: [], nextCursor: "projects-2" },
    );
    mocks.listTasks.mockImplementation(async (query) =>
      query.cursor === "tasks-2"
        ? { items: [{ ...task, id: thirdId, title: "Second page task" }], nextCursor: null }
        : { items: [task], nextCursor: "tasks-2" },
    );

    const view = setup("/tasks");
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    expect(mocks.listTaskLists).toHaveBeenCalledWith({ cursor: "lists-2", limit: 100 });
    expect(mocks.listTaskProjects).toHaveBeenCalledWith({ cursor: "projects-2", limit: 100 });
    await userEvent.setup().click(screen.getByRole("button", { name: "Load more items" }));
    await waitFor(() =>
      expect(mocks.listTaskWorkspace).toHaveBeenCalledWith(
        expect.objectContaining({ cursor: "tasks-2", limit: 50 }),
      ),
    );
    expect(await screen.findByText("Second page task")).toBeInTheDocument();
    view.unmount();

    mocks.listTasks.mockResolvedValue({ items: [task], nextCursor: null });
    const archivedView = setup("/tasks?archive=all");
    expect(await screen.findByRole("list", { name: "Archive" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Work" })).toHaveAttribute(
      "href",
      `/tasks?archive=list&list=${secondId}`,
    );
    await userEvent.setup().click(screen.getByRole("link", { name: "Launch" }));
    await waitFor(() =>
      expect(archivedView.location.value).toBe(`/tasks?archive=project&project=${thirdId}`),
    );
    await waitFor(() =>
      expect(mocks.listTasks).toHaveBeenCalledWith({
        includeUnavailableProject: true,
        limit: 100,
        projectId: thirdId,
      }),
    );
    archivedView.unmount();

    const archivedListView = setup(`/tasks?archive=list&list=${secondId}`);
    expect(await screen.findByRole("button", { name: "Tasks view: Work" })).toBeInTheDocument();
    expect(archivedListView.location.value).toBe(`/tasks?archive=list&list=${secondId}`);
    expect(mocks.listTasks).toHaveBeenLastCalledWith({
      limit: 100,
      listId: secondId,
    });
    archivedListView.unmount();
  });

  it("explains an empty Tasks archive", async () => {
    mocks.listTaskLists.mockResolvedValue({
      items: [inboxTaskList, workTaskList],
      nextCursor: null,
    });
    mocks.listTaskProjects.mockResolvedValue({ items: [launchTaskProject], nextCursor: null });

    const view = setup("/tasks?archive=all");
    expect(await screen.findByRole("list", { name: "Archive" })).toBeInTheDocument();
    expect(await screen.findByText("Archive is empty")).toBeInTheDocument();
    expect(
      screen.getByText("Archived lists and finished projects will appear here."),
    ).toBeInTheDocument();
    view.unmount();
  });

  it("canonicalizes Tasks project-only and mixed workspace URLs", async () => {
    const projectOnly = setup(`/tasks?project=${thirdId}`);
    await screen.findByText("Draft brief");
    await waitFor(() =>
      expect(new URLSearchParams(projectOnly.location.value.split("?")[1]).get("list")).toBe(
        secondId,
      ),
    );
    projectOnly.unmount();

    const mixed = setup(`/tasks?view=today&list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    expect(mixed.location.value).toBe(`/tasks?view=today&list=${secondId}&project=${thirdId}`);
    expect(latestTaskPageRequest()).toEqual({
      sort: "default",
      group: "none",
      view: "today",
      kind: "task",
      listId: secondId,
      projectId: thirdId,
      limit: 50,
    });
    mixed.unmount();
  });

  it("keeps unavailable Tasks Projects out of ordinary navigation and destinations", async () => {
    const archivedList = { ...workTaskList, archivedAt: now, availability: "archived" as const };
    mocks.listTaskProjects.mockResolvedValue({
      items: [
        launchTaskProject,
        {
          ...launchTaskProject,
          archivedAt: now,
          availability: "archived" as const,
          id: "44444444-4444-4444-8444-444444444444",
          listId: id,
          name: "Archived Project",
        },
        {
          ...launchTaskProject,
          completedAt: now,
          id: "55555555-5555-4555-8555-555555555555",
          lifecycle: "completed" as const,
          listId: id,
          name: "Completed Project",
        },
        {
          ...launchTaskProject,
          cancelledAt: now,
          id: "66666666-6666-4666-8666-666666666666",
          lifecycle: "cancelled" as const,
          listId: id,
          name: "Cancelled Project",
        },
      ],
      nextCursor: null,
    });
    mocks.listTaskLists.mockResolvedValue({
      items: [inboxTaskList, archivedList],
      nextCursor: null,
    });
    const browser = userEvent.setup();
    const view = setup(`/tasks?project=${thirdId}`);
    await screen.findByText("Draft brief");
    await waitFor(() => expect(view.location.value).toBe("/tasks"));
    const sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    for (const name of ["Launch", "Archived Project", "Completed Project", "Cancelled Project"]) {
      expect(within(sidebar).queryByRole("link", { name })).not.toBeInTheDocument();
    }
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    for (const name of ["Launch", "Archived Project", "Completed Project", "Cancelled Project"]) {
      expect(screen.getByLabelText("Project")).not.toHaveTextContent(name);
    }
    expect(mocks.listTaskWorkspace).not.toHaveBeenCalledWith(
      expect.objectContaining({ listId: archivedList.id }),
    );
    view.unmount();
  });

  it("retries named Tasks workspace dependencies after initial load failures", async () => {
    const browser = userEvent.setup();

    mocks.listTaskLists.mockRejectedValueOnce(new Error("Lists are temporarily unavailable"));
    const listFailure = setup("/tasks");
    await recoverRead();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByRole("status"),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByText(
        /Couldn’t load/,
      ),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    listFailure.unmount();

    mocks.listTaskProjects.mockRejectedValueOnce(new Error("Projects are temporarily unavailable"));
    const projectFailure = setup("/tasks");
    await recoverRead();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByRole("status"),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByText(
        /Couldn’t load/,
      ),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    projectFailure.unmount();

    let failedTaskPage = false;
    mocks.listTasks.mockImplementation((query) => {
      if (query.listId === id && query.limit !== 1 && !failedTaskPage) {
        failedTaskPage = true;
        return Promise.reject(new Error("Tasks are temporarily unavailable"));
      }
      return Promise.resolve({ items: [task], nextCursor: null });
    });
    const taskFailure = setup("/tasks");
    expect(await readRecovery()).toBeInTheDocument();
    await browser.click(within(await readRecovery()).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    taskFailure.unmount();
  });

  it("shows Tasks capture dependency failures by name", async () => {
    mocks.listTaskLists.mockRejectedValue(new Error("Lists are temporarily unavailable"));
    const browser = userEvent.setup();
    const listFailure = setup("/tasks?view=today");
    await readRecovery();
    mocks.listTaskLists.mockResolvedValue({
      items: [inboxTaskList, workTaskList],
      nextCursor: null,
    });
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    listFailure.unmount();

    mocks.listTaskProjects.mockRejectedValue(new Error("Projects are temporarily unavailable"));
    const projectFailure = setup("/tasks?view=today");
    await readRecovery();
    mocks.listTaskProjects.mockResolvedValue({ items: [launchTaskProject], nextCursor: null });
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    projectFailure.unmount();
  });

  it("searches Tasks and Reminders without changing the selected workspace view", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks?view=today");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("combobox", { name: "Search Tasks" }));
    await browser.type(screen.getByRole("combobox", { name: "Search Tasks" }), "missing");
    expect(await screen.findByText("No matches found.")).toBeInTheDocument();
    expect(mocks.searchWorkspace).toHaveBeenCalledWith(
      "tasks",
      expect.objectContaining({ q: "missing" }),
      expect.any(AbortSignal),
    );
    expect(view.location.value).toBe("/tasks?view=today");
    expect(screen.getByText("Draft brief")).toBeInTheDocument();
    await browser.keyboard("{Escape}");
    view.unmount();
    const remindersView = setup("/reminders");
    await screen.findByText("Test reminder");
    await browser.click(screen.getByRole("combobox", { name: "Search Tasks" }));
    await browser.type(screen.getByRole("combobox", { name: "Search Tasks" }), "reviews");
    await browser.click(screen.getByRole("option", { name: /Items needing review/ }));
    expect(remindersView.location.value).toContain("review=open");
    remindersView.unmount();
  });

  it("keeps reminder rows actionable when completion or confirmed trash fails", async () => {
    const browser = userEvent.setup();
    mocks.completeReminder.mockRejectedValueOnce(new Error("Reminder completion failed"));
    const completionView = setup("/reminders");
    await screen.findByText("Test reminder");
    await browser.click(screen.getByRole("checkbox", { name: "Complete Test reminder" }));
    expect(await screen.findByText(/Test reminder: Couldn’t confirm/)).toBeInTheDocument();
    expect(mocks.completeReminder).toHaveBeenCalledWith(reminder.id, true, reminder.updatedAt);
    completionView.unmount();

    mocks.trashReminder.mockRejectedValueOnce(new Error("Reminder trash failed"));
    const deletionView = setup("/reminders");
    await screen.findByText("Test reminder");
    await browser.click(screen.getByRole("button", { name: "Test reminder options" }));
    await browser.click(screen.getByRole("menuitem", { name: "Move to Trash" }));
    expect(mocks.trashReminder).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Move to Trash" }));
    expect(await screen.findByText(/Test reminder: Couldn’t confirm/)).toBeInTheDocument();
    expect(mocks.trashReminder).toHaveBeenCalledWith(reminder.id, reminder.updatedAt);
    await browser.click(screen.getByRole("button", { name: "Return to tasks" }));
    expect(screen.getByRole("button", { name: "Test reminder options" })).toBeEnabled();
    deletionView.unmount();
  });

  it("does not invent an up-next event when something is already happening", async () => {
    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity,
      completedTasks: [],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [event],
      overdue: [],
      tasks: [],
      timeZone: "UTC",
      today: [],
      tomorrow: [],
    });
    const view = setup();
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    expect(screen.queryByText("Up next")).not.toBeInTheDocument();
    view.unmount();
  });

  it("hides the former global Reviews page", async () => {
    const view = setup("/settings?page=reviews&workspace=mail&kind=attention");
    await waitFor(() => expect(view.location.value).toBe("/settings?page=profile"));
    expect(screen.queryByRole("link", { name: "Back to Today" })).not.toBeInTheDocument();
  });

  it("keeps secondary settings searchable and highlights their parent", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=security&subpage=sessions");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    expect(within(sidebar).getByRole("link", { name: "Security & Access" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Back to Security & Access" })).toBeInTheDocument();
    await browser.click(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("searchbox", {
        name: "Search settings",
      }),
    );
    await browser.type(
      screen.getByRole("searchbox", { name: "Search settings" }),
      "connected agents",
    );
    expect(screen.getByRole("link", { name: /Connected agents Connect/i })).toHaveAttribute(
      "href",
      "/settings?page=connections&subpage=agent-connections",
    );
  });

  it("opens subpages from a Settings context menu", async () => {
    const browser = userEvent.setup();
    const view = setup("/settings?page=profile");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.pointer({
      target: within(sidebar).getByRole("link", { name: "Profile" }),
      keys: "[MouseRight]",
    });
    expect(within(await screen.findByRole("menu")).getByText("Profile")).toBeInTheDocument();
    await browser.click(await screen.findByRole("menuitem", { name: "Setup" }));
    await waitFor(() => expect(view.location.value).toBe("/settings?page=profile&subpage=setup"));
    expect(screen.getByRole("link", { name: "Back to Profile" })).toBeInTheDocument();
  });

  it("uses a destructive Logout action and cancels without ending the session", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=security");
    const trigger = await screen.findByRole("button", { name: "Log out" });
    expect(trigger).toHaveAttribute("data-settings-variant", "danger");
    await browser.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Log out?" });
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(mocks.logout).not.toHaveBeenCalled();
    await browser.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.logout).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps password reset behind a compact settings row", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=security");
    await browser.click(await screen.findByRole("button", { name: "Edit Password" }));
    expect(mocks.requestPasswordReset).not.toHaveBeenCalled();
    await browser.click(
      within(screen.getByRole("dialog", { name: "Change password" })).getByRole("button", {
        name: "Send link",
      }),
    );
    await waitFor(() =>
      expect(mocks.requestPasswordReset).toHaveBeenCalledWith({ email: user.email }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps the legacy account settings URL compatible", async () => {
    setup("/settings?section=account");
    expect(await screen.findByRole("heading", { name: "Profile", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Setup" })).toHaveAttribute(
      "href",
      "/settings?page=profile&subpage=setup",
    );
    expect(
      screen
        .getAllByRole("link", { name: "Profile" })
        .some((link) => link.getAttribute("aria-current") === "page"),
    ).toBe(true);
  });
});
