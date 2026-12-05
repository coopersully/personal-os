import React, { useRef, useState } from "react";
import {
  TaskItem,
  TaskItemCompletion,
  TaskItemContent,
  TaskItemDue,
  TaskItemTitle,
} from "@/components/task-item";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ItemGroup } from "@/components/ui/item";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { WorkspaceIcon, workspaceIdentities } from "@/components/workspace-identity";

export function TaskListPreview() {
  const [tasks, setTasks] = useState([
    { id: "books", title: "return library books", due: "today", done: false },
    { id: "walk", title: "plan a walk", due: "", done: false },
    { id: "plants", title: "water the plants", due: "", done: true },
  ]);
  const [editing, setEditing] = useState(false);
  const trigger = useRef(null);
  function close() {
    setEditing(false);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function save(event) {
    event.preventDefault();
    const { title, due } = event.currentTarget.elements;
    if (!title.value.trim()) {
      title.setCustomValidity("Enter a task name.");
      title.reportValidity();
      return;
    }
    setTasks([
      ...tasks,
      { id: crypto.randomUUID(), title: title.value.trim(), due: due.value, done: false },
    ]);
    close();
  }
  return (
    <div className="grid gap-4">
      <header className="flex items-center gap-2">
        <WorkspaceIcon workspace="tasks" size="sm" />
        <strong>{workspaceIdentities.tasks.label}</strong>
        <small aria-live="polite" className="ml-auto text-muted-foreground">
          {tasks.filter((task) => !task.done).length} open
        </small>
      </header>
      <ItemGroup>
        {tasks.map((task, i) => (
          <TaskItem key={task.id} data-completed={task.done}>
            <TaskItemCompletion>
              <Checkbox
                aria-label={(task.done ? "Reopen " : "Complete ") + task.title}
                checked={task.done}
                onCheckedChange={(done) =>
                  setTasks(tasks.map((t, j) => (j === i ? { ...t, done: done === true } : t)))
                }
              />
            </TaskItemCompletion>
            <TaskItemContent>
              <TaskItemTitle>{task.title}</TaskItemTitle>
              {task.due && <TaskItemDue>{task.due}</TaskItemDue>}
            </TaskItemContent>
          </TaskItem>
        ))}
      </ItemGroup>
      {editing ? (
        <form onSubmit={save}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="task-name">task name</FieldLabel>
              <Input
                id="task-name"
                name="title"
                autoFocus
                required
                maxLength={100}
                onInput={(e) => e.currentTarget.setCustomValidity("")}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="task-due">due</FieldLabel>
              <NativeSelect id="task-due" name="due">
                <NativeSelectOption value="">no date</NativeSelectOption>
                <NativeSelectOption>today</NativeSelectOption>
                <NativeSelectOption>tomorrow</NativeSelectOption>
              </NativeSelect>
            </Field>
            <div className="flex gap-2">
              <Button type="submit">save task</Button>
              <Button type="button" variant="secondary" onClick={close}>
                cancel
              </Button>
            </div>
          </FieldGroup>
        </form>
      ) : (
        <Button className="justify-self-start" ref={trigger} onClick={() => setEditing(true)}>
          add task
        </Button>
      )}
    </div>
  );
}
