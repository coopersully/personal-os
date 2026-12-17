import React from "react";
import { useSearchParams } from "react-router-dom";
import {
  ReminderItem,
  ReminderItemCompletion,
  ReminderItemContent,
  ReminderItemDue,
  ReminderItemTitle,
} from "@/components/reminder-item";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ItemGroup } from "@/components/ui/item";
import { TaskContainersPage } from "@/features/tasks/containers-page";
import { ProjectConflictDialog } from "@/features/tasks/project-conflict-dialog";
import { TaskDialog } from "@/features/tasks/task-dialog";
import { TaskListDialog } from "@/features/tasks/task-list-dialog";
import { TaskNavigation } from "@/features/tasks/task-navigation";
import {
  WorkspaceDisplay,
  WorkspaceFilterChips,
  WorkspaceFilters,
  WorkspaceSort,
} from "@/features/tasks/workspace-controls";
import { Reopen } from "./stories/host";
import { readTasks, taskLists, taskUser } from "./stories/task-fixtures";
import { TaskListPreview } from "./task-list";

function ConflictExample() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>complete project</Button>
      {open && (
        <ProjectConflictDialog
          close={() => setOpen(false)}
          onResolve={() => setOpen(false)}
          pending={false}
          lists={[]}
          projects={[]}
          conflict={{
            openContentCounts: { tasks: 3 },
            resolutions: ["complete_open_tasks", "cancel_open_tasks"],
          }}
        />
      )}
    </>
  );
}
function FilterExample() {
  const [params] = useSearchParams();
  const scope = { params, timeZone: "UTC", lists: taskLists, projects: [] };
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <WorkspaceFilters {...scope} />
        <WorkspaceSort params={params} />
        <WorkspaceDisplay params={params} />
      </div>
      <WorkspaceFilterChips {...scope} />
    </div>
  );
}

export const workspaceSpecimens = {
  "workspace-tasks-reminder": () => (
    <ItemGroup>
      <ReminderItem>
        <ReminderItemCompletion>
          <Checkbox aria-label="Complete take the bread out" />
        </ReminderItemCompletion>
        <ReminderItemContent>
          <ReminderItemTitle>take the bread out</ReminderItemTitle>
          <ReminderItemDue>4:20 pm</ReminderItemDue>
        </ReminderItemContent>
      </ReminderItem>
    </ItemGroup>
  ),
  "workspace-tasks-editor": ({ value: editing }) => (
    <Reopen label={editing ? "Edit task" : "New task"}>
      {(close) => (
        <TaskDialog task={editing ? readTasks()[0] : undefined} user={taskUser} close={close} />
      )}
    </Reopen>
  ),
  "workspace-tasks-container": () => <TaskContainersPage kind="lists" />,
  "workspace-tasks-filters": FilterExample,
  "workspace-tasks-conflict": ConflictExample,
  "workspace-tasks-navigation": () => (
    <TaskNavigation lists={taskLists} projects={[]} onNavigate={() => {}} />
  ),
  "workspace-tasks-list-editor": ({ value: editing }) => (
    <Reopen label={editing ? "Edit list" : "New list"}>
      {(close) => (
        <TaskListDialog list={editing ? taskLists[1] : undefined} lists={taskLists} close={close} />
      )}
    </Reopen>
  ),
  "workspace-today-commitment": () => <TaskListPreview single today />,
};
