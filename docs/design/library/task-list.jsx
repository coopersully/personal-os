import React, { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { ItemGroup } from "@/components/ui/item";
import { WorkspaceIcon, workspaceIdentities } from "@/components/workspace-identity";
import { TaskDialog } from "@/features/tasks/task-dialog";
import { TodayCommitmentRow } from "@/features/tasks/today-row";
import { WorkspaceRow } from "@/features/tasks/workspace-row";
import { runWorkspaceBatch } from "@/features/tasks/workspace-actions";
import { readTasks, subscribeTasks, taskUser } from "./stories/task-fixtures";

export function TaskListPreview({ single = false, today = false }) {
  const tasks = useSyncExternalStore(subscribeTasks, readTasks).filter((task) => !task.deletedAt);
  const [editor, setEditor] = useState(null);
  return (
    <div className="grid gap-4">
      {!single && (
        <header className="flex items-center gap-2">
          <WorkspaceIcon workspace="tasks" size="sm" />
          <strong>{workspaceIdentities.tasks.label}</strong>
          <small className="ml-auto text-muted-foreground">
            {tasks.filter((t) => t.lifecycle === "open").length} open
          </small>
        </header>
      )}
      <ItemGroup>
        {(single ? tasks.slice(0, 1) : tasks).map((record) => {
          const item = { kind: "task", record, deletedAt: null, readOnly: false };
          return today ? (
            <TodayCommitmentRow
              key={record.id}
              kind="task"
              record={record}
              timeZone="UTC"
              onOpen={() => setEditor(record)}
            />
          ) : (
            <WorkspaceRow
              key={record.id}
              item={item}
              timeZone="UTC"
              details={["estimate"]}
              onOpen={() => setEditor(record)}
              onAction={(action) => runWorkspaceBatch([item], action)}
            />
          );
        })}
      </ItemGroup>
      {!single && (
        <Button className="justify-self-start" onClick={() => setEditor({})}>
          Add task
        </Button>
      )}
      {editor && (
        <TaskDialog
          user={taskUser}
          task={editor.id ? editor : undefined}
          close={() => setEditor(null)}
        />
      )}
    </div>
  );
}
