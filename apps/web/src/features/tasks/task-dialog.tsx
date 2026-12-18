import type { Task, TaskMovePreview, UpdateTaskInput, User } from "@personal-os/domain";
import {
  addLocalDays,
  localDateAt,
  localDateTimeToUtc,
  localDateToIso,
  parseLocalDate,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useEffect, useId, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../api.js";
import { InlineError } from "../../components/async-state.js";
import { FeedbackForm } from "../../components/feedback-form.js";
import { MutationFeedback } from "../../components/mutation-feedback.js";
import { invalidateMaterial } from "../../lib/material-queries.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";
import { hasGlass } from "../desktop/glass";
import {
  ActiveReminderField,
  activeReminderInput,
} from "../notifications/active-reminder-settings.js";
import { useWorkspacePreferences } from "../workspace-settings/preferences";
import { taskCaptureList } from "./capture-default";
import { TaskCreationProgress } from "./creation-progress";
import { restoreTaskFocusReturn } from "./focus-return";
import { listAllTaskLists, listAllTaskProjects } from "./page.js";
import { useTaskCompletion } from "./task-completion";
import { recordTaskMotion } from "./task-motion";

type TaskFields = {
  activeReminder?: boolean;
  dueAt: string | null;
  estimateMinutes: number | null;
  notes: string | null;
  priority: "high" | "low" | "medium";
  scheduledAt: string | null;
  tags: string[];
  timezone: string | null;
  title: string;
  why: string | null;
};

type PendingMove = {
  fields: UpdateTaskInput;
  preview: TaskMovePreview;
};

export function TaskDialog({
  placement,
  close,
  task,
  user,
}: {
  close: () => void;
  task: Task | undefined;
  placement?: { listId: string; projectId: string | null } | undefined;
  user: User;
}) {
  const [searchParams] = useSearchParams();
  const formId = useId();
  const desktop = hasGlass();
  const [defaultDue] = useState(() => {
    if (task || !desktop) return toDateTimeLocal(task?.dueAt, user.planningTimezone);
    const day = localDateAt(new Date(), user.planningTimezone);
    return (
      localDateToIso(searchParams.get("view") === "upcoming" ? addLocalDays(day, 1) : day) +
      "T23:59"
    );
  });
  const queryClient = useQueryClient();
  const preferences = useWorkspacePreferences("tasks");
  const lists = useQuery({ queryFn: listAllTaskLists, queryKey: ["task-lists"] });
  const projects = useQuery({
    queryFn: listAllTaskProjects,
    queryKey: ["task-projects"],
  });
  const requestedProjectId = placement
    ? (placement.projectId ?? "")
    : (searchParams.get("project") ?? "");
  const [currentTask, setCurrentTask] = useState(task);
  const [listId, setListId] = useState(task?.listId ?? placement?.listId ?? "");
  const [projectId, setProjectId] = useState(task?.projectId ?? placement?.projectId ?? "");
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);
  const [movedSeparately, setMovedSeparately] = useState(false);
  const shownTask = currentTask ?? task;
  const otherAssignee = !!shownTask?.assigneeUserId && shownTask.assigneeUserId !== user.id;
  const reviewingRelease = otherAssignee && !!pendingMove?.preview.detachedProjectId;
  const previewingRelease =
    otherAssignee && !!shownTask?.projectId && projectId !== shownTask.projectId;
  // The Projects directory contains only the viewer's own Projects.
  const joined =
    !!shownTask?.projectId &&
    projects.isSuccess &&
    !projects.data.items.some((row) => row.id === shownTask.projectId);
  const plansThisTask = shownTask?.assigneeUserId
    ? shownTask.assigneeUserId === user.id
    : !shownTask?.projectId || (projects.isSuccess && !joined);
  const changes = ({ scheduledAt, dueAt, timezone, ...content }: TaskFields): UpdateTaskInput => {
    const editedDeadline = toDateTimeLocal(dueAt, user.planningTimezone) !== defaultDue;
    // After a separate move the draft never included the previous assignee’s private timing.
    if (movedSeparately && !editedDeadline && scheduledAt === shownTask?.scheduledAt)
      return content;
    return {
      ...content,
      ...(plansThisTask ? { scheduledAt } : {}),
      ...(plansThisTask || editedDeadline ? { dueAt, timezone } : {}),
    };
  };
  // The dialog edits an in-memory record, so a task that disappeared surfaces at completion:
  // the shared `missing` outcome closes it with the destination notice.
  const completion = useTaskCompletion();
  const completeTask = async () => {
    if (!shownTask) return;
    const result = await completion.complete(shownTask);
    if (!result) return;
    if (result.kind === "completed" || result.kind === "missing") close();
    // Show the authoritative record; its lifecycle actions follow the current state.
    else if (result.kind === "conflict" || result.kind === "not_applied")
      setCurrentTask(result.task);
  };
  const unscoped = !task && !placement && !searchParams.has("list") && !searchParams.has("project");
  const captureList = taskCaptureList(
    lists.data?.items ?? [],
    unscoped ? preferences.data?.preferences.defaultCaptureListId : null,
  );
  const activeLists = lists.data?.items.filter((list) => list.availability === "active") ?? [];
  const requestedProject = projects.data?.items.find(
    (project) =>
      project.id === requestedProjectId &&
      project.availability === "active" &&
      project.lifecycle === "open" &&
      activeLists.some((list) => list.id === project.listId),
  );
  const requestedList = lists.data?.items.find(
    (list) => list.id === searchParams.get("list") && list.availability === "active",
  );

  useEffect(() => {
    if (listId || (unscoped && preferences.isPending) || (requestedProjectId && projects.isPending))
      return;
    setListId(requestedProject?.listId ?? requestedList?.id ?? captureList?.id ?? "");
  }, [
    captureList?.id,
    listId,
    preferences.isPending,
    projects.isPending,
    requestedList?.id,
    requestedProject?.listId,
    requestedProjectId,
    unscoped,
  ]);
  useEffect(() => {
    if (!task && requestedProject && !projectId) setProjectId(requestedProject.id);
  }, [projectId, requestedProject, task]);

  const availableProjects =
    projects.data?.items.filter(
      (project) =>
        project.availability === "active" &&
        project.lifecycle === "open" &&
        project.listId === listId,
    ) ?? [];

  const finish = async (message?: string) => {
    if (message) toast.success(message);
    await invalidateMaterial(queryClient);
    close();
  };

  const save = useFeedbackMutation({
    feedback: {
      action: "save this task",
      safeToRetry: false,
      form: true,
      ...(previewingRelease
        ? { pending: "Checking move…" }
        : movedSeparately
          ? { pending: "Saving changes…" }
          : {}),
    },
    resultFeedback: (result) => {
      if (!result && previewingRelease) return { resolved: true, message: "Move ready to review." };
      if (result && movedSeparately) return { resolved: true, message: "Task updated." };
    },
    mutationFn: async ({ fields }: { fields: TaskFields }) => {
      if (!task) {
        return api.createTask({
          ...fields,
          lifecycle: "open",
          ...(listId ? { listId } : {}),
          ...(projectId ? { projectId } : {}),
        });
      }
      const persistedTask = currentTask ?? task;
      const edits = changes(fields);
      const moved =
        persistedTask.listId !== listId || (persistedTask.projectId ?? "") !== projectId;
      if (!moved) {
        return api.updateTask(task.id, {
          ...edits,
          expectedRevision: persistedTask.revision,
        });
      }
      const preview = await api.previewTaskMove(task.id, {
        destinationListId: listId,
        destinationProjectId: projectId || null,
        expectedRevision: persistedTask.revision,
      });
      if (preview.detachedProjectId) {
        setPendingMove({ fields: edits, preview });
        return null;
      }
      const movedTask = await api.moveTask(task.id, {
        destinationListId: listId,
        destinationProjectId: projectId || null,
        expectedRevision: persistedTask.revision,
        previewToken: preview.previewToken,
      });
      setCurrentTask(movedTask);
      return api.updateTask(task.id, { ...edits, expectedRevision: movedTask.revision });
    },
    onError: async (_error) => {
      await invalidateMaterial(queryClient);
    },
    onSuccess: async (result) => {
      if (result)
        await finish(movedSeparately ? undefined : task ? "Task updated." : "Task created.");
    },
  });

  const confirmMove = useFeedbackMutation({
    feedback: {
      action: reviewingRelease ? "move this task" : "move and save this task",
      safeToRetry: false,
      form: true,
      ...(reviewingRelease ? { pending: "Moving task…" } : {}),
    },
    resultFeedback: (result) =>
      result === null
        ? { resolved: true, message: "Task moved. Other edits are still a draft." }
        : undefined,
    mutationFn: async () => {
      if (!task || !pendingMove) throw new Error("The Task move preview is no longer available.");
      const movedTask = await api.moveTask(task.id, {
        destinationListId: pendingMove.preview.destinationListId,
        destinationProjectId: pendingMove.preview.destinationProjectId,
        expectedRevision: pendingMove.preview.taskRevision,
        previewToken: pendingMove.preview.previewToken,
      });
      setCurrentTask(movedTask);
      setListId(movedTask.listId);
      setProjectId(movedTask.projectId ?? "");
      setPendingMove(null);
      if (reviewingRelease) {
        setMovedSeparately(true);
        return null;
      }
      return api.updateTask(task.id, {
        ...pendingMove.fields,
        expectedRevision: movedTask.revision,
      });
    },
    onError: async (_error) => {
      await invalidateMaterial(queryClient);
    },
    onSuccess: (result) =>
      result ? finish("Task moved and updated.") : invalidateMaterial(queryClient),
  });

  const transition = useFeedbackMutation({
    feedback: { action: "update this task", safeToRetry: false, form: false },
    // Completion goes through useTaskCompletion, which reconciles an unacknowledged write.
    mutationFn: async (action: "cancel" | "reopen" | "restore" | "trash") => {
      const persistedTask = currentTask ?? task;
      if (!persistedTask) throw new Error("Save the Task before changing its lifecycle.");
      const input = { expectedRevision: persistedTask.revision };
      if (action === "cancel") return api.cancelTask(persistedTask.id, input);
      if (action === "restore") return api.restoreTask(persistedTask.id, input);
      if (action === "trash") return api.trashTask(persistedTask.id, input);
      return api.reopenTask(persistedTask.id, input);
    },
    onSuccess: (result, action) => {
      if (action !== "cancel") recordTaskMotion(queryClient, `task:${result.id}`, action);
      return finish(taskActionResult(action));
    },
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const dueAt = String(form.get("dueAt") ?? "");
    const scheduledAt = String(form.get("scheduledAt") ?? "");
    const estimate = String(form.get("estimateMinutes") ?? "");
    save.mutate({
      fields: {
        ...activeReminderInput(form),
        dueAt: dueAt ? dateTimeLocalToIso(dueAt, user.planningTimezone) : null,
        estimateMinutes: estimate ? Number(estimate) : null,
        notes: nullable(form.get("notes")),
        priority: String(form.get("priority")) as TaskFields["priority"],
        scheduledAt: scheduledAt ? dateTimeLocalToIso(scheduledAt, user.planningTimezone) : null,
        tags: String(form.get("tags") ?? "")
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        timezone: dueAt || scheduledAt ? user.planningTimezone : null,
        title: String(form.get("title") ?? ""),
        why: nullable(form.get("why")),
      },
    });
  };

  const pending =
    save.isPending || confirmMove.isPending || transition.isPending || completion.pending;
  const EditorRoot = ResponsiveDialog;
  const EditorContent = ResponsiveDialogContent;
  const EditorHeader = ResponsiveDialogHeader;
  const EditorTitle = ResponsiveDialogTitle;
  const EditorDescription = ResponsiveDialogDescription;
  const EditorFooter = ResponsiveDialogFooter;
  return (
    <>
      {/* Keep the uncontrolled draft mounted while confirming a separate move. */}
      <EditorRoot
        open={!pendingMove || reviewingRelease}
        onOpenChange={(open) => !open && !pendingMove && close()}
      >
        <EditorContent
          onCloseAutoFocus={(event) => {
            // Return keyboard focus to the row that opened this editor, when one did.
            if (restoreTaskFocusReturn()) event.preventDefault();
          }}
          className={
            task
              ? "max-sm:px-4 w-full overflow-y-auto sm:max-w-lg"
              : "max-sm:px-4 max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg"
          }
        >
          <EditorHeader>
            <EditorTitle>{task ? "Refine task" : "Capture a task"}</EditorTitle>
            <EditorDescription>
              Keep the commitment separate from its deadline and reserved time.
            </EditorDescription>
            {!task ? <TaskCreationProgress step={3} total={3} /> : null}
          </EditorHeader>
          <ResponsiveDialogBody>
            <MutationFeedback feedback={transition.feedback} />
            {lists.isError ? (
              <div className="flex flex-col gap-3">
                <InlineError
                  error={lists.error}
                  retry={lists.refetch}
                  stale={lists.data !== undefined}
                />
                <Button onClick={() => lists.refetch()} type="button" variant="outline">
                  Retry Lists
                </Button>
              </div>
            ) : null}
            {projects.isError ? (
              <div className="flex flex-col gap-3">
                <InlineError
                  error={projects.error}
                  retry={projects.refetch}
                  stale={projects.data !== undefined}
                />
                <Button onClick={() => projects.refetch()} type="button" variant="outline">
                  Retry Projects
                </Button>
              </div>
            ) : null}
            <FeedbackForm id={formId} feedback={save.feedback} onSubmit={submit}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="task-title">Task</FieldLabel>
                  <Input
                    autoFocus
                    defaultValue={task?.title}
                    id="task-title"
                    name="title"
                    required
                  />
                </Field>
                <FieldGroup className="grid gap-5 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="task-list">List</FieldLabel>
                    <NativeSelect
                      disabled={lists.isPending || joined}
                      id="task-list"
                      name="listId"
                      onChange={(event) => {
                        setListId(event.target.value);
                        setProjectId("");
                      }}
                      required
                      value={listId}
                    >
                      <NativeSelectOption value="">Select a List</NativeSelectOption>
                      {activeLists.map((list) => (
                        <NativeSelectOption key={list.id} value={list.id}>
                          {list.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    {unscoped &&
                    lists.isSuccess &&
                    preferences.data?.preferences.defaultCaptureListId &&
                    captureList?.kind === "inbox" &&
                    captureList.id === listId &&
                    captureList.id !== preferences.data.preferences.defaultCaptureListId ? (
                      <FieldDescription>
                        Your default list is unavailable. This task will go to Inbox.
                      </FieldDescription>
                    ) : null}
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="task-project">Project</FieldLabel>
                    <NativeSelect
                      disabled={!listId || projects.isPending || joined}
                      id="task-project"
                      name="projectId"
                      onChange={(event) => setProjectId(event.target.value)}
                      value={projectId}
                    >
                      <NativeSelectOption value="">No Project</NativeSelectOption>
                      {availableProjects.map((project) => (
                        <NativeSelectOption key={project.id} value={project.id}>
                          {project.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                </FieldGroup>
                <ActiveReminderField
                  kind="task"
                  ownerId={user.id}
                  {...(task ? { value: task.activeReminder ?? false } : {})}
                />
                <FieldGroup className="grid gap-5 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="task-due-at">
                      {desktop ? "Due date" : "Deadline"}
                    </FieldLabel>
                    <Input
                      defaultValue={defaultDue}
                      required={desktop && !task}
                      id="task-due-at"
                      name="dueAt"
                      type="datetime-local"
                    />
                  </Field>
                  {plansThisTask && (
                    <Field>
                      <FieldLabel htmlFor="task-scheduled-at">Reserved time</FieldLabel>
                      <Input
                        defaultValue={toDateTimeLocal(
                          shownTask?.scheduledAt,
                          user.planningTimezone,
                        )}
                        id="task-scheduled-at"
                        name="scheduledAt"
                        type="datetime-local"
                      />
                    </Field>
                  )}
                </FieldGroup>
                <details
                  className="rounded-lg border border-border px-3 py-2"
                  open={task ? true : undefined}
                >
                  <summary className="cursor-pointer text-sm font-medium">More details</summary>
                  <FieldGroup className="mt-4">
                    <Field>
                      <FieldLabel htmlFor="task-why">Why it matters</FieldLabel>
                      <Textarea defaultValue={task?.why ?? ""} id="task-why" name="why" rows={2} />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="task-notes">Notes</FieldLabel>
                      <Textarea
                        defaultValue={task?.notes ?? ""}
                        id="task-notes"
                        name="notes"
                        rows={3}
                      />
                    </Field>
                    <FieldGroup className="grid gap-5 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="task-priority">Priority</FieldLabel>
                        <NativeSelect
                          defaultValue={task?.priority ?? "medium"}
                          id="task-priority"
                          name="priority"
                        >
                          <NativeSelectOption value="low">Low</NativeSelectOption>
                          <NativeSelectOption value="medium">Medium</NativeSelectOption>
                          <NativeSelectOption value="high">High</NativeSelectOption>
                        </NativeSelect>
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="task-estimate">Estimate in minutes</FieldLabel>
                        <Input
                          defaultValue={task?.estimateMinutes ?? ""}
                          id="task-estimate"
                          max={24 * 60}
                          min={5}
                          name="estimateMinutes"
                          step={5}
                          type="number"
                        />
                      </Field>
                    </FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="task-tags">Tags</FieldLabel>
                      <Input
                        defaultValue={task?.tags.join(", ") ?? ""}
                        id="task-tags"
                        name="tags"
                        placeholder="Planning, home"
                      />
                      <FieldDescription>Separate tags with commas.</FieldDescription>
                    </Field>
                  </FieldGroup>
                </details>
              </FieldGroup>
              <MutationFeedback feedback={confirmMove.feedback} />
            </FeedbackForm>
            {task ? (
              <div className="flex flex-col gap-4 pb-4">
                <details className="rounded-lg border border-border px-3 py-2">
                  <summary className="cursor-pointer text-sm font-medium">Record details</summary>
                  <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <dt>Source</dt>
                    <dd>{task.source.provider}</dd>
                    <dt>Revision</dt>
                    <dd>{(shownTask ?? task).revision}</dd>
                    <dt>Created</dt>
                    <dd>{new Date(task.createdAt).toLocaleString()}</dd>
                    <dt>Updated</dt>
                    <dd>{new Date((shownTask ?? task).updatedAt).toLocaleString()}</dd>
                  </dl>
                </details>
                <fieldset aria-label="Task lifecycle actions" className="flex flex-wrap gap-2">
                  {(shownTask ?? task).deletedAt ? (
                    <Button
                      disabled={pending}
                      onClick={() => transition.mutate("restore")}
                      variant="outline"
                    >
                      Restore task
                    </Button>
                  ) : (
                    <>
                      {(shownTask ?? task).lifecycle === "open" ? (
                        <>
                          <Button disabled={pending} onClick={() => void completeTask()}>
                            Complete task
                          </Button>
                          <Button
                            disabled={pending}
                            onClick={() => transition.mutate("cancel")}
                            variant="outline"
                          >
                            Cancel task
                          </Button>
                        </>
                      ) : (
                        <Button
                          disabled={pending}
                          onClick={() => transition.mutate("reopen")}
                          variant="outline"
                        >
                          Reopen task
                        </Button>
                      )}
                      <Button
                        disabled={pending}
                        onClick={() => transition.mutate("trash")}
                        variant="destructive"
                      >
                        Move to Trash
                      </Button>
                    </>
                  )}
                </fieldset>
              </div>
            ) : null}
          </ResponsiveDialogBody>
          <EditorFooter className={task ? "mt-5 p-0" : "mt-5"}>
            <Button onClick={close} type="button" variant="outline">
              Cancel
            </Button>
            <Button
              disabled={pending || !listId || lists.isError || projects.isError}
              type="submit"
              form={formId}
            >
              {save.isPending ? "Saving…" : task ? "Save changes" : "Create task"}
            </Button>
          </EditorFooter>
        </EditorContent>
      </EditorRoot>

      {pendingMove ? (
        <Dialog
          open
          onOpenChange={(open) => !open && !confirmMove.isPending && setPendingMove(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {reviewingRelease
                  ? "Move task and remove assignment?"
                  : "Move Task without its Project?"}
              </DialogTitle>
              <DialogDescription>
                {reviewingRelease
                  ? "Leaving this project removes the assignment and releases any time the assignee reserved. Save your other edits separately after the move."
                  : "This List change will detach the Task from its current Project. The Task will remain open in the selected List."}
              </DialogDescription>
            </DialogHeader>
            <ResponsiveDialogBody>
              <MutationFeedback feedback={confirmMove.feedback} />
            </ResponsiveDialogBody>
            <DialogFooter>
              <Button
                disabled={confirmMove.isPending}
                onClick={() => {
                  const persistedTask = currentTask ?? task;
                  if (persistedTask) {
                    setListId(persistedTask.listId);
                    setProjectId(persistedTask.projectId ?? "");
                  }
                  setPendingMove(null);
                }}
                type="button"
                variant="outline"
              >
                Keep current placement
              </Button>
              <Button disabled={confirmMove.isPending} onClick={() => confirmMove.mutate()}>
                {reviewingRelease ? "Move task only" : "Move and detach Project"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

function nullable(value: FormDataEntryValue | null): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

function toDateTimeLocal(value: string | null | undefined, timeZone: string) {
  if (!value) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      day: "2-digit",
      hour: "2-digit",
      hour12: false,
      minute: "2-digit",
      month: "2-digit",
      timeZone,
      year: "numeric",
    })
      .formatToParts(new Date(value))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${String(Number(parts.hour) % 24).padStart(2, "0")}:${parts.minute}`;
}

function dateTimeLocalToIso(value: string, timeZone: string): string {
  const [dateValue, timeValue] = value.split("T");
  const date = parseLocalDate(dateValue as string);
  const [hour, minute] = (timeValue as string).split(":").map(Number);
  return localDateTimeToUtc(
    date,
    (hour as number) * 60 + (minute as number),
    timeZone,
  ).toISOString();
}

function taskActionResult(action: "cancel" | "reopen" | "restore" | "trash") {
  return {
    cancel: "Task cancelled.",
    reopen: "Task reopened.",
    restore: "Task restored.",
    trash: "Task moved to Trash.",
  }[action];
}
