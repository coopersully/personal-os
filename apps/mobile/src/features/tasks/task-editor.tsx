import { ApiClientError, isConflict } from "@personal-os/api-client";
import {
  staleTaskDestinationRecovery,
  type TaskDestination,
  taskDetailQueryOptions,
} from "@personal-os/client-features/tasks";
import {
  type CreateTaskInput,
  createReminderInputSchema,
  createTaskInputSchema,
  type Reminder,
  type Task,
  type TaskEditScope,
  type TaskMovePreview,
  type TaskWorkspaceItem,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { AppToaster } from "../../components/app-toaster";
import { editorDismissOptions, editorOppositeActionsOptions } from "../../components/editor-header";
import { MoreOptions } from "../../components/forms/more-options";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { useUnsavedWarning } from "../../components/forms/use-unsaved-warning";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { NotesAbout } from "../notes/about";
import { SharedTaskSection } from "../sharing/assign";
import { useSharedProject } from "../sharing/data";
import { type CaptureSuggestion, captureSuggestions, titleWithoutHint } from "./capture-review";
import { CaptureSuggestions } from "./capture-suggestions";
import { useContainerOption } from "./container-options";
import {
  actWithUndo,
  errorMessage,
  type ItemAction,
  useTaskAction,
  useTaskApi,
  useTaskResources,
} from "./data";
import { DateField } from "./date-field";
import { leaveTaskEditor, taskEditorDestination } from "./editor-return";
import { FocusPanel } from "./focus-panel";
import { FormSave, FormSaveSpace } from "./form-save";
import { useDraftField } from "./form-state";
import { TaskGoalLine } from "./goal-line";
import { skipFeedback } from "./item-actions";
import { loadTrashedRecord } from "./logic";
import { RecordIdentity } from "./record-identity";
import {
  checkRepeat,
  type RepeatDraft,
  repeatDraftFrom,
  repeatStart,
  sameRepeat,
} from "./repeat-draft";
import { RepeatField, RepeatScopeField } from "./repeat-field";
import { SearchableChoice } from "./searchable-choice";
import { TagsField } from "./tags-field";
import { useTaskCompletion } from "./task-completion";
import { useTaskFocus } from "./task-focus";
import { useTaskQueryScope } from "./task-query";
import { Action, Choice, confirm, Field, FormBody, Section, State } from "./ui";
import { WhenField } from "./when-field";

type TaskEditorParams = {
  id?: string;
  kind?: string;
  listId?: string;
  projectId?: string;
  readOnly?: string;
  deleted?: string;
  /** What the small New task sheet had filled in before More. */
  title?: string;
  workDay?: string;
  dueAt?: string;
  estimate?: string;
  /** Destination origin written by `taskEditorRoute`: `from=today`, `list`, `project`. */
  from?: string;
  list?: string;
  project?: string;
};
export function TaskEditorScreen() {
  const params = useLocalSearchParams<TaskEditorParams>();
  return <TaskEditorRecord key={`${params.kind}:${params.id}:${params.deleted}`} params={params} />;
}
export function TaskEditorRecord({
  params,
  close,
}: {
  params: TaskEditorParams;
  close?: () => void;
}) {
  const t = useTheme();
  const api = useTaskApi();
  const kind = params.kind === "reminder" ? "reminder" : "task";
  const recordIdentity = `${kind}:${params.id ?? "new"}`;
  const [openedRecord, setOpenedRecord] = useState<string | null>(null);
  const taskScope = useTaskQueryScope();
  // Live Task reads use the shared account/server-scoped contract; trash and reminders
  // keep their local reads until their own contracts move.
  const sharedTask = kind === "task" && params.deleted !== "1";
  const taskRead = taskDetailQueryOptions({
    client: api,
    currentScope: taskScope.currentScope,
    scope: taskScope.scope,
    taskId: sharedTask ? params.id : null,
  });
  const record = useQuery<Task | Reminder, Error, Task | Reminder, readonly unknown[]>({
    queryKey: sharedTask ? taskRead.queryKey : ["tasks", "detail", kind, params.id, params.deleted],
    enabled: sharedTask ? taskRead.enabled : !!params.id,
    staleTime: 0,
    refetchOnMount: "always",
    meta: { scopedReadFeedback: true },
    queryFn: async () => {
      if (sharedTask) return taskRead.queryFn();
      if (params.deleted === "1") return loadTrashedRecord(api, kind, params.id as string);
      return api.getReminder(params.id as string);
    },
  });
  useEffect(() => {
    if (record.isFetchedAfterMount && record.isSuccess) setOpenedRecord(recordIdentity);
  }, [record.isFetchedAfterMount, record.isSuccess, recordIdentity]);
  const destination = taskEditorDestination(params);
  const leave = (href?: string) =>
    leaveTaskEditor(router, destination, href ? { close, href } : { close });
  // This read owns its one failure toast. A deleted, unknown or no-longer-accessible record
  // recovers to where it was opened from; any other failure keeps the retry state.
  const loadStatus = record.error instanceof ApiClientError ? record.error.status : undefined;
  const recovery =
    destination && record.isError && params.deleted !== "1"
      ? staleTaskDestinationRecovery(destination, loadStatus)
      : null;
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  const reported = useRef(0);
  useEffect(() => {
    if (!record.isError || record.errorUpdatedAt === reported.current) return;
    reported.current = record.errorUpdatedAt;
    if (!recovery) return void actionToast(errorMessage(record.error)).error();
    actionToast(recovery.notice).error();
    leaveRef.current(recovery.href);
  }, [record.isError, record.errorUpdatedAt, record.error, recovery]);
  if (params.id && (openedRecord !== recordIdentity || !record.data))
    return (
      <>
        <Stack.Screen
          options={{
            ...(close ? { headerShown: true } : {}),
            title: `${kind === "task" ? "Task" : "Reminder"} details`,
            ...editorOppositeActionsOptions("Record actions", [], t),
            ...editorDismissOptions({ label: "Close", onPress: () => leave() }),
          }}
        />
        <State
          loading={record.isPending || record.isFetching}
          retry={record.isError && !recovery ? () => void record.refetch() : undefined}
        />
        <AppToaster editor />
      </>
    );
  return (
    <TaskEditor
      key={`${kind}:${params.id ?? "new"}`}
      kind={kind}
      initial={record.data}
      params={params}
      destination={destination}
      close={close}
      refresh={() => void record.refetch()}
    />
  );
}
function TaskEditor({
  kind,
  initial,
  params,
  destination,
  refresh,
  close,
}: {
  kind: "task" | "reminder";
  initial?: Task | Reminder;
  params: TaskEditorParams;
  destination: TaskDestination | null;
  refresh: () => void;
  close?: (() => void) | undefined;
}) {
  const api = useTaskApi();
  const t = useTheme();
  const resources = useTaskResources();
  const action = useTaskAction();
  const completion = useTaskCompletion({ origin: destination?.origin ?? { view: "tasks" } });
  const busy = action.pending || completion.pending;
  const [persisted, setPersisted] = useState(initial);
  const task = kind === "task" ? (persisted as Task | undefined) : undefined;
  const [edited, setEdited] = useState(!initial && !!params.title);
  const permitDismiss = useDirtyDismiss(edited, busy);
  useUnsavedWarning(edited || busy);
  const markEdited = () => setEdited(true);
  const [title, setTitle] = useDraftField(initial?.title ?? params.title ?? "", markEdited);
  const [notes, setNotes] = useDraftField(initial?.notes ?? "", markEdited);
  const [priority, setPriority] = useDraftField(initial?.priority ?? "medium", markEdited);
  const [dueAt, setDueAt] = useDraftField(initial?.dueAt ?? params.dueAt ?? null, markEdited);
  const [dueValid, setDueValid] = useState(true);
  const [reservedValid, setReservedValid] = useState(true);
  const [scheduledAt, setScheduledAt, initializeScheduledAt] = useDraftField(
    task?.scheduledAt ?? null,
    markEdited,
  );
  const [why, setWhy] = useDraftField(task?.why ?? "", markEdited);
  const [workDay, setWorkDay, initializeWorkDay] = useDraftField<string | null>(
    task?.workDay ?? params.workDay ?? null,
    markEdited,
  );
  const [estimate, setEstimate, initializeEstimate] = useDraftField(
    task?.estimateMinutes?.toString() ?? params.estimate ?? "",
    markEdited,
  );
  const [addedTags, setTags] = useDraftField<string[]>(task?.tags ?? [], markEdited);
  // A tag still in its field when the task is saved is one the person meant to add.
  const [typedTag, setTypedTag] = useDraftField("", markEdited);
  const tags = typedTag && !addedTags.includes(typedTag) ? [...addedTags, typedTag] : addedTags;
  const { state: authState } = useAuth();
  const timezone = authState.user?.planningTimezone;
  const [repeat, setRepeat] = useDraftField<RepeatDraft>(
    repeatDraftFrom(task?.recurrence),
    markEdited,
  );
  const [applyTo, setApplyTo] = useState<TaskEditScope>("occurrence");
  const repeatContext =
    kind === "task" && timezone && dueValid
      ? { dueAt, existing: task?.recurrence, now: new Date(), timeZone: timezone, workDay }
      : null;
  const checkedRepeat = repeatContext && checkRepeat(repeat, repeatContext);
  const repeatRule = checkedRepeat?.rule ?? null;
  const repeatProblem = checkedRepeat?.state === "invalid" ? checkedRepeat.problem : null;
  const [listId, setListId, initializeListId] = useDraftField(
    task?.listId ?? params.listId ?? "",
    markEdited,
  );
  const [projectId, setProjectId, initializeProjectId] = useDraftField(
    task?.projectId ?? params.projectId ?? "",
    markEdited,
  );
  // The details later occurrences share. A work day and reserved time never carry over.
  const detailsEdited =
    !!task &&
    (title !== task.title ||
      (notes.trim() || null) !== task.notes ||
      priority !== task.priority ||
      dueAt !== task.dueAt ||
      (why.trim() || null) !== task.why ||
      (estimate.trim() ? Number(estimate) : null) !== task.estimateMinutes ||
      tags.join("\n") !== task.tags.join("\n"));
  const [uncertain, setUncertain] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [move, setMove] = useState<TaskMovePreview | null>(null);
  const [movedSeparately, setMovedSeparately] = useState(false);
  const reviewingRelease =
    !!move?.detachedProjectId &&
    !!task?.assigneeUserId &&
    task.assigneeUserId !== authState.user?.id;
  const [mutationId] = useState(randomUUID);
  const frozen = useRef<ReturnType<typeof createTaskInputSchema.parse> | null>(null);
  const containerOption = useContainerOption();
  // A list with no open projects has nothing to choose, so the row stays out of the way.
  const hasProjects = (resources.projects.data ?? []).some(
    (row) =>
      row.listId === listId &&
      row.availability === "active" &&
      row.lifecycle === "open" &&
      !row.deletedAt,
  );
  const deleted = params.deleted === "1" || !!task?.deletedAt;
  // A Project someone shared with you lives in their nohmi, so its List and Project are never
  // in your own directory. While you are a member, its tasks stay writable and stay put.
  const sharedProject = useSharedProject(
    kind === "task" ? (task ? task.projectId : params.projectId) : null,
  );
  const joined = sharedProject?.access === "member";
  // Only the assignee (or the owner, for an unassigned task) plans a shared task into a day.
  const plansThisTask = task?.assigneeUserId ? task.assigneeUserId === authState.user?.id : !joined;
  const ownerList = task && resources.lists.data?.find((row) => row.id === task.listId);
  const ownerProject = task?.projectId
    ? resources.projects.data?.find((row) => row.id === task.projectId)
    : undefined;
  const readOnly =
    params.readOnly === "1" ||
    (!!task &&
      !deleted &&
      !joined &&
      (ownerList?.availability !== "active" ||
        !!ownerList.deletedAt ||
        (!!task.projectId &&
          (ownerProject?.availability !== "active" ||
            ownerProject.lifecycle !== "open" ||
            !!ownerProject.deletedAt))));
  const writable = !readOnly && !deleted;
  const focusScope = useTaskQueryScope();
  const [choosingFocus, setChoosingFocus] = useState(false);
  const focus = useTaskFocus({
    task: task && !deleted ? task : undefined,
    scope: focusScope.scope,
    currentScope: focusScope.currentScope,
    updateEstimate: (current, minutes) =>
      api.updateTask(current.id, { estimateMinutes: minutes, expectedRevision: current.revision }),
    onTaskUpdated: (updated) => {
      setPersisted(updated);
      initializeEstimate(updated.estimateMinutes?.toString() ?? "");
    },
  });
  useEffect(() => {
    if (listId || !resources.lists.data || !resources.settings.data) return;
    const project = resources.projects.data?.find((row) => row.id === projectId);
    const preferred = resources.settings.data.preferences.defaultCaptureListId;
    const list =
      resources.lists.data.find((row) => row.id === preferred && row.availability === "active") ??
      resources.lists.data.find((row) => row.kind === "inbox");
    initializeListId(project?.listId ?? list?.id ?? "");
  }, [
    listId,
    projectId,
    resources.lists.data,
    resources.projects.data,
    resources.settings.data,
    initializeListId,
  ]);
  // Only a brand-new Task reads its title for dates, a length and a List.
  const [dismissedHints, setDismissedHints] = useState<ReadonlySet<string>>(() => new Set());
  const suggestions =
    !persisted && kind === "task" && timezone
      ? captureSuggestions(title, {
          now: new Date(),
          timeZone: timezone,
          lists: resources.lists.data ?? [],
          dismissed: dismissedHints,
        }).filter((suggestion) => suggestion.change.field !== "listId" || !projectId)
      : [];
  const applySuggestion = ({ change, hint }: CaptureSuggestion) => {
    if (change.field === "dueAt") setDueAt(change.value);
    else if (change.field === "workDay") setWorkDay(change.value);
    else if (change.field === "estimate") setEstimate(change.value);
    else setListId(change.value);
    setTitle(titleWithoutHint(title, hint));
  };
  const fields = () => ({
    title,
    notes: notes.trim() || null,
    priority,
    dueAt,
    timezone: dueAt || scheduledAt ? timezone : null,
  });
  const taskFields = () => ({
    ...fields(),
    scheduledAt,
    workDay,
    recurrence: repeatRule,
    why: why.trim() || null,
    estimateMinutes: estimate.trim() ? Number(estimate) : null,
    tags,
  });
  // The create schema fills omitted fields with null. Strip hidden timing after parsing.
  const changes = ({
    listId: _list,
    projectId: _project,
    lifecycle: _life,
    idempotencyKey: _key,
    scheduledAt,
    dueAt,
    timezone,
    workDay: plannedDay,
    recurrence,
    ...content
  }: CreateTaskInput) => {
    // Send a repeat only when it changed, so a save never rewrites one an agent set.
    const repeats = sameRepeat(recurrence, task?.recurrence)
      ? {}
      : { recurrence: recurrence ?? null };
    // Only an edited repeating task has later ones to include or leave alone.
    const reach = task?.recurrence && detailsEdited ? { applyTo } : {};
    // The work day is the planner's own, like reserved time; others never send it.
    const day =
      plansThisTask && plannedDay !== (task?.workDay ?? null) ? { workDay: plannedDay } : {};
    if (movedSeparately && scheduledAt === task?.scheduledAt && dueAt === task.dueAt)
      return { ...content, ...day, ...repeats, ...reach };
    return {
      ...content,
      ...day,
      ...repeats,
      ...reach,
      ...(plansThisTask ? { scheduledAt } : {}),
      ...(plansThisTask || dueAt !== task?.dueAt ? { dueAt, timezone } : {}),
    };
  };
  const handleError = (error: unknown) => {
    if (isConflict(error)) setConflict(true);
    if (
      !persisted &&
      (!(error instanceof ApiClientError) || error.status >= 500) &&
      !(error instanceof Error && error.name === "ZodError")
    )
      setUncertain(true);
  };
  const finish = () => {
    permitDismiss();
    leaveTaskEditor(router, destination, { close });
  };
  /** What to correct before anything is sent. Nothing is uncertain, so the form stays open. */
  const refusal = () => {
    if (!timezone) return "Your account time zone is unavailable. Reopen nohmi to refresh it.";
    if (kind === "reminder") return null;
    if (repeatProblem) return repeatProblem;
    return createTaskInputSchema.shape.estimateMinutes.safeParse(taskFields().estimateMinutes)
      .success
      ? null
      : "Estimate needs a whole number of minutes from 5 to 1,440.";
  };
  const invalidTime = !dueValid || (plansThisTask && !reservedValid);
  const save = () => {
    if (invalidTime) return;
    const refused = refusal();
    if (refused) return void actionToast(refused).error();
    void action.run(
      "Saving…",
      async () => {
        if (kind === "reminder") {
          const values = createReminderInputSchema.parse(fields());
          return persisted
            ? api.updateReminder(persisted.id, {
                ...values,
                expectedUpdatedAt: persisted.updatedAt,
              })
            : api.createReminder(values);
        }
        const values = createTaskInputSchema.parse({
          ...taskFields(),
          listId: listId || undefined,
          projectId: projectId || undefined,
          lifecycle: "open",
          idempotencyKey: mutationId,
        });
        if (!task) {
          if (!uncertain) frozen.current = values;
          return api.createTask(frozen.current ?? values);
        }
        if (task.listId !== listId || (task.projectId ?? "") !== projectId) {
          const preview = await api.previewTaskMove(task.id, {
            destinationListId: listId,
            destinationProjectId: projectId || null,
            expectedRevision: task.revision,
          });
          setMove(preview);
          return null;
        }
        return api.updateTask(task.id, { ...changes(values), expectedRevision: task.revision });
      },
      (result) => {
        if (result) finish();
      },
      handleError,
      (result) => ({ message: result ? "Saved" : "Review the move before saving" }),
    );
  };
  const commitMove = () => {
    if (invalidTime) return;
    const refused = refusal();
    if (refused) return void actionToast(refused).error();
    void action.run(
      "Moving task…",
      async () => {
        if (!task || !move) throw new Error("Refresh the move preview.");
        const moved = await api.moveTask(task.id, {
          destinationListId: move.destinationListId,
          destinationProjectId: move.destinationProjectId,
          expectedRevision: task.revision,
          previewToken: move.previewToken,
        });
        setPersisted(moved);
        setMove(null);
        if (reviewingRelease) {
          // The assignment change is committed. Keep content local until a separate Save.
          initializeListId(moved.listId);
          initializeProjectId(moved.projectId ?? "");
          initializeScheduledAt(moved.scheduledAt);
          initializeWorkDay(moved.workDay ?? null);
          setMovedSeparately(true);
          return null;
        }
        const parsed = createTaskInputSchema.parse({ ...taskFields(), lifecycle: "open" });
        return api.updateTask(moved.id, { ...changes(parsed), expectedRevision: moved.revision });
      },
      (result) => {
        if (result) finish();
      },
      handleError,
      (result) => ({ message: result ? "Saved" : "Task moved. Edits still in draft" }),
    );
  };
  const completeTask = async (current: Task) => {
    const result = await completion.complete(current);
    if (!result) return;
    if (result.kind === "completed" || result.kind === "missing") finish();
    else if (result.kind === "conflict") {
      // Show the authoritative record; the draft stays until the person reloads it.
      setPersisted(result.task);
      setConflict(true);
    } else if (result.kind === "not_applied") setPersisted(result.task);
  };
  /** Skipping is reversible, so it acts at once and offers Undo. */
  const skipOccurrence = (current: Task) =>
    void action.run(
      "Skipping…",
      () => api.skipTask(current.id, { expectedRevision: current.revision }),
      finish,
      handleError,
      skipFeedback,
      ({ task: skipped }) => api.reopenTask(skipped.id, { expectedRevision: skipped.revision }),
    );
  const transition = (operation: ItemAction) => {
    if (!persisted) return;
    // Each of these leaves the editor, and none of them saves what was typed first.
    const unsaved = edited ? "Unsaved edits will be lost." : "";
    const start = (act: () => void) =>
      unsaved ? confirm("Discard changes?", unsaved, act) : act();
    if (operation === "complete" && task && !deleted && !readOnly) {
      start(() => void completeTask(task));
      return;
    }
    const item = {
      kind,
      record: persisted,
      deletedAt: deleted ? persisted.updatedAt : null,
      readOnly,
      relevantAt: persisted.dueAt,
      groupKey: "none",
    } as TaskWorkspaceItem;
    const run = () =>
      void action.run(
        "Updating…",
        () => actWithUndo(api, item, operation),
        finish,
        handleError,
        () => ({
          message:
            operation === "trash"
              ? "Moved to Trash"
              : operation === "complete"
                ? "Completed"
                : operation === "cancel"
                  ? "Task cancelled"
                  : "Updated",
        }),
        (result) => result.undo(),
      );
    if (operation === "trash" || operation === "cancel")
      confirm(
        operation === "trash" ? "Move to Trash?" : "Cancel task?",
        [
          operation === "trash"
            ? "You can restore this item from Trash."
            : "You can reopen it from History.",
          unsaved,
        ]
          .filter(Boolean)
          .join(" "),
        run,
        true,
      );
    else start(run);
  };
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          ...(close ? { headerShown: true } : {}),
          title: persisted ? `${kind === "task" ? "Task" : "Reminder"} details` : `New ${kind}`,
          gestureEnabled: false,
          ...editorDismissOptions({
            label: edited ? "Cancel" : "Close",
            disabled: busy,
            onPress: () =>
              edited
                ? confirm("Discard changes?", "Unsaved edits will be lost.", finish)
                : finish(),
          }),
          ...editorOppositeActionsOptions(
            "Record actions",
            // A trashed record offers Restore in the page, with its name.
            !persisted || deleted
              ? []
              : [
                  {
                    id: "complete",
                    label: (task ? task.lifecycle !== "open" : !!persisted.completedAt)
                      ? "Reopen"
                      : "Complete",
                    icon: "check",
                    disabled: busy || readOnly || conflict,
                    onPress: () =>
                      transition(
                        (task ? task.lifecycle !== "open" : !!persisted.completedAt)
                          ? "reopen"
                          : "complete",
                      ),
                  },
                  ...(task?.lifecycle === "open" && !focus.timer
                    ? [
                        {
                          id: "focus",
                          label: "Start focus",
                          icon: "clock" as const,
                          disabled: busy || readOnly || conflict,
                          onPress: () => setChoosingFocus(true),
                        },
                      ]
                    : []),
                  ...(task?.lifecycle === "open" && task.recurrence
                    ? [
                        {
                          id: "skip",
                          label: "Skip this one",
                          icon: "calendar" as const,
                          disabled: busy || readOnly || conflict || edited,
                          onPress: () => skipOccurrence(task),
                        },
                      ]
                    : []),
                  ...(task?.lifecycle === "open"
                    ? [
                        {
                          id: "cancel",
                          destructive: true,
                          label: "Cancel task",
                          icon: "cancel" as const,
                          disabled: busy || readOnly || conflict,
                          onPress: () => transition("cancel"),
                        },
                      ]
                    : []),
                  {
                    id: "trash",
                    label: "Move to Trash",
                    icon: "trash",
                    destructive: true,
                    disabled: busy || readOnly || conflict,
                    onPress: () => transition("trash"),
                  },
                ],
            t,
          ),
        }}
      />
      <FormBody>
        {task && !deleted && (
          <FocusPanel
            focus={focus}
            estimateMinutes={task.estimateMinutes}
            choosing={choosingFocus && task.lifecycle === "open" && !readOnly}
            onChoose={setChoosingFocus}
            disabled={busy || conflict}
          />
        )}
        {(resources.lists.isError || resources.projects.isError || resources.settings.isError) && (
          <Action
            label="Retry task organization"
            onPress={() => {
              void resources.lists.refetch();
              void resources.projects.refetch();
              void resources.settings.refetch();
            }}
          />
        )}
        {deleted && (
          <Section>
            <State empty={`This ${kind} is in Trash. Restore it to make changes.`} />
            <Action
              label="Restore"
              disabled={busy || readOnly || conflict}
              onPress={() => transition("restore")}
            />
          </Section>
        )}
        <View
          pointerEvents={writable && !busy && !uncertain ? "auto" : "none"}
          style={deleted ? { opacity: 0.6 } : undefined}
        >
          <RecordIdentity
            icon={<Icon name={kind === "task" ? "check" : "clock"} color={t.ink} size={28} />}
            title={title}
            onTitleChange={setTitle}
            description={notes}
            onDescriptionChange={setNotes}
            placeholder={kind === "task" ? "Plan meals for the week" : "Water the balcony plants"}
            autoFocus={!persisted}
            readOnly={!writable}
            descriptionPlaceholder={
              persisted
                ? "Add a description"
                : kind === "task"
                  ? "Choose three dinners and make a grocery list."
                  : "Check the soil and water each pot if it feels dry."
            }
          />
          <CaptureSuggestions
            suggestions={suggestions}
            onUse={applySuggestion}
            onDismiss={(suggestion) =>
              setDismissedHints((current) => new Set([...current, suggestion.key]))
            }
            disabled={busy}
          />
          {kind === "reminder" && (
            <Section>
              <DateField
                due
                label="Remind me"
                value={dueAt}
                onChange={setDueAt}
                onValidityChange={setDueValid}
              />
            </Section>
          )}
          {kind === "task" && (
            <Section>
              {plansThisTask && (
                <WhenField value={workDay} onChange={setWorkDay} disabled={busy || readOnly} />
              )}
              {joined && sharedProject ? (
                <SearchableChoice
                  entity="project"
                  label="Project"
                  value={sharedProject.id}
                  options={[
                    {
                      value: sharedProject.id,
                      label: `${sharedProject.name} · shared by ${sharedProject.owner.displayName}`,
                    },
                  ]}
                  onChange={() => {}}
                  disabled
                />
              ) : (
                <>
                  <SearchableChoice
                    entity="list"
                    label="List"
                    value={listId}
                    options={(resources.lists.data ?? [])
                      .filter((row) => !row.deletedAt && row.availability === "active")
                      .map((row) => containerOption("list", row))}
                    onChange={(value) => {
                      // Confirm would still move it to the destination that was reviewed.
                      setMove(null);
                      setListId(value);
                      setProjectId("");
                    }}
                  />

                  {(!!projectId || hasProjects) && (
                    <SearchableChoice
                      entity="project"
                      label="Project"
                      value={projectId}
                      options={[
                        { value: "", label: "None" },
                        ...(resources.projects.data ?? [])
                          .filter(
                            (row) =>
                              row.listId === listId &&
                              row.availability === "active" &&
                              row.lifecycle === "open" &&
                              !row.deletedAt,
                          )
                          .map((row) => containerOption("project", row)),
                      ]}
                      onChange={(value) => {
                        setMove(null);
                        setProjectId(value);
                      }}
                    />
                  )}
                </>
              )}
            </Section>
          )}
          {task && sharedProject && !deleted && (
            <SharedTaskSection
              task={task}
              project={sharedProject}
              disabled={busy || readOnly}
              onChange={(assigned) => {
                if (move) setMove(null);
                setPersisted(assigned);
                initializeScheduledAt(assigned.scheduledAt);
                initializeWorkDay(assigned.workDay ?? null);
              }}
              onError={handleError}
            />
          )}
          <MoreOptions
            open={
              !!(dueAt && kind === "task") ||
              priority !== "medium" ||
              !!scheduledAt ||
              !!estimate ||
              !!why ||
              tags.length > 0 ||
              !!task?.recurrence
            }
          >
            <Section>
              {kind === "task" && (
                <DateField
                  due
                  label="Due by"
                  value={dueAt}
                  onChange={setDueAt}
                  onValidityChange={setDueValid}
                />
              )}
              {task?.deadlineNeedsReview && dueAt && repeatRule && !readOnly && (
                <Text style={{ color: t.secondary }}>
                  Check the due time for future repeats. This older series may have shifted when the
                  clocks changed.
                </Text>
              )}
              <Choice
                label="Priority"
                value={priority}
                options={[
                  { value: "low", label: "Low" },
                  { value: "medium", label: "Medium" },
                  { value: "high", label: "High" },
                ]}
                onChange={(value) => setPriority(value as typeof priority)}
              />
            </Section>
            {kind === "task" && (
              <Section title="Schedule">
                {plansThisTask && (
                  <DateField
                    label="Reserved time"
                    value={scheduledAt}
                    onChange={setScheduledAt}
                    onValidityChange={setReservedValid}
                  />
                )}
                <RepeatField
                  draft={repeat}
                  rule={repeatRule}
                  problem={repeatProblem}
                  startsOn={repeatContext && repeatStart(repeatContext)}
                  onChange={setRepeat}
                  disabled={busy || readOnly}
                />
                {task?.recurrence && repeatRule && detailsEdited && (
                  <RepeatScopeField
                    value={applyTo}
                    onChange={setApplyTo}
                    disabled={busy || readOnly}
                  />
                )}
                <Field
                  label="Estimate (minutes)"
                  value={estimate}
                  onChangeText={setEstimate}
                  keyboardType="number-pad"
                  placeholder="30"
                />
              </Section>
            )}
            {kind === "task" && (
              <Section title="Details">
                <TagsField value={addedTags} onChange={setTags} onDraft={setTypedTag} />
                <Field
                  label="Why it matters"
                  placeholder="Make weeknight dinners less stressful"
                  value={why}
                  onChangeText={setWhy}
                  multiline
                  maxLength={10000}
                />
              </Section>
            )}
            {!persisted && (
              <Section>
                <Choice
                  label="Item type"
                  pair
                  value={kind}
                  options={[
                    { value: "task", label: "Task" },
                    { value: "reminder", label: "Reminder" },
                  ]}
                  disabled={action.pending || uncertain}
                  onChange={(value) =>
                    confirm("Change item type?", "The current draft will be discarded.", () => {
                      permitDismiss();
                      router.replace({ pathname: "/task-editor", params: { kind: value } });
                    })
                  }
                />
              </Section>
            )}
          </MoreOptions>
          {task && kind === "task" && !deleted && <TaskGoalLine task={task} disabled={busy} />}
          {task && kind === "task" && !deleted && (
            <NotesAbout record={{ kind: "task", id: task.id }} />
          )}
        </View>
        {resources.lists.isError && kind === "task" && (
          <Action label="Retry lists" onPress={() => void resources.lists.refetch()} />
        )}
        {resources.projects.isError && kind === "task" && (
          <Action label="Retry projects" onPress={() => void resources.projects.refetch()} />
        )}
        {uncertain && (
          <Section title="Recovery">
            <Action
              label={
                kind === "task"
                  ? "Retry the same task creation"
                  : "Review reminders before creating again"
              }
              disabled={action.pending}
              onPress={
                kind === "task"
                  ? save
                  : () => {
                      permitDismiss();
                      router.replace({
                        pathname: "/task-browser",
                        params: { kind: "reminder", view: "all", title: "Reminders" },
                      });
                    }
              }
            />
          </Section>
        )}
        {conflict && (
          <Action
            label="Reload current record (discard draft)"
            onPress={() =>
              confirm("Reload current record?", "Your draft will be discarded.", () => {
                refresh();
                finish();
              })
            }
          />
        )}
        {move && (
          <Section title="Move preview">
            <Text style={{ color: t.ink, padding: 12 }}>
              {reviewingRelease
                ? "Leaving this project removes the assignment and releases any time the assignee reserved. Save your other edits separately after the move."
                : move.detachedProjectId
                  ? "This move detaches the task from its current project."
                  : "Move this task to the chosen list and project?"}
            </Text>
            <Action
              label={reviewingRelease ? "Move task only" : "Confirm move and save"}
              disabled={action.pending || invalidTime}
              onPress={commitMove}
            />
            <Action label="Cancel move" disabled={action.pending} onPress={() => setMove(null)} />
          </Section>
        )}
      </FormBody>
      {writable && <FormSaveSpace always />}
      {writable && (
        <FormSave
          label={persisted ? "Save changes" : `Add ${kind}`}
          disabled={
            !edited ||
            !!repeatProblem ||
            invalidTime ||
            reviewingRelease ||
            busy ||
            conflict ||
            (uncertain && kind === "reminder") ||
            !title.trim() ||
            (kind === "task" && !listId)
          }
          onPress={save}
        />
      )}
      <AppToaster editor />
    </View>
  );
}
