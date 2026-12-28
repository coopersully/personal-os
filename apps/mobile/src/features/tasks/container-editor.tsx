import { ApiClientError, isConflict } from "@personal-os/api-client";
import {
  createTaskListInputSchema,
  createTaskProjectInputSchema,
  type TaskList,
  type TaskOrganizationConflict,
  type TaskProject,
  type TaskProjectMovePreview,
  taskOrganizationConflictSchema,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { AppToaster } from "../../components/app-toaster";
import { editorDismissOptions, editorOppositeActionsOptions } from "../../components/editor-header";
import { MoreOptions } from "../../components/forms/more-options";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { useUnsavedWarning } from "../../components/forms/use-unsaved-warning";
import { hasPictures } from "../../components/picture-chrome";
import { wordLabel } from "../../presentation-words";
import { entityDictionary } from "../../product/entities";
import { useTheme } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { LookButton } from "../appearance/look-editor";
import { containerLook } from "../appearance/record-icon";
import { takenName, useTaskAction, useTaskApi, useTaskResources } from "./data";
import { DateField } from "./date-field";
import { FormSave, FormSaveSpace } from "./form-save";
import { useDraftField } from "./form-state";
import { NewContainer } from "./new-container";
import { RecordIdentity } from "./record-identity";
import { SearchableChoice } from "./searchable-choice";
import { useTemplates } from "./template-data";
import { Action, confirm, Field, FormBody, NavigationRow, Section, State } from "./ui";
export function ContainerEditorScreen() {
  const params = useLocalSearchParams<{ id?: string; kind?: string }>();
  if (!params.id && hasPictures)
    return <NewContainer kind={params.kind === "project" ? "project" : "list"} />;
  return <ContainerEditorRecord key={`${params.kind}:${params.id}`} params={params} />;
}
function ContainerEditorRecord({ params }: { params: { id?: string; kind?: string } }) {
  const t = useTheme();
  const api = useTaskApi();
  const kind = params.kind === "project" ? "project" : "list";
  const recordIdentity = `${kind}:${params.id ?? "new"}`;
  const [openedRecord, setOpenedRecord] = useState<string | null>(null);
  const query = useQuery<TaskList | TaskProject>({
    queryKey: ["tasks", "container", kind, params.id],
    enabled: !!params.id,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: () =>
      kind === "list"
        ? api.getTaskList(params.id as string)
        : api.getTaskProject(params.id as string),
  });
  useEffect(() => {
    if (query.isFetchedAfterMount && query.isSuccess) setOpenedRecord(recordIdentity);
  }, [query.isFetchedAfterMount, query.isSuccess, recordIdentity]);
  if (params.id && (openedRecord !== recordIdentity || !query.data))
    return (
      <>
        <Stack.Screen
          options={{
            title: `${kind} details`,
            ...editorOppositeActionsOptions("Record actions", [], t),
            ...editorDismissOptions({ label: "Close", onPress: () => router.back() }),
          }}
        />
        <State
          loading={query.isPending || query.isFetching}
          retry={query.isError ? () => void query.refetch() : undefined}
        />
        <AppToaster editor />
      </>
    );
  return <ContainerForm key={`${kind}:${params.id ?? "new"}`} kind={kind} initial={query.data} />;
}
const count = (total: number, one: string) => `${total} ${one}${total === 1 ? "" : "s"}`;

function ContainerForm({
  kind,
  initial: loaded,
}: {
  kind: "list" | "project";
  initial?: TaskList | TaskProject;
}) {
  const api = useTaskApi();
  const resources = useTaskResources();
  const action = useTaskAction();
  const t = useTheme();
  // Keep the revision paired with the draft even when the query refreshes.
  const [initial] = useState(loaded);
  const list = kind === "list" ? (initial as TaskList | undefined) : undefined;
  const project = kind === "project" ? (initial as TaskProject | undefined) : undefined;
  const [edited, setEdited] = useState(false);
  const permitDismiss = useDirtyDismiss(edited, action.pending);
  useUnsavedWarning(edited || action.pending);
  const leave = () => {
    permitDismiss();
    router.back();
  };
  const markEdited = () => setEdited(true);
  const [name, setName] = useDraftField(initial?.name ?? "", markEdited);
  const [notes, setNotes] = useDraftField(project?.notes ?? list?.description ?? "", markEdited);
  const [why, setWhy] = useDraftField(project?.why ?? "", markEdited);
  const [target, setTarget] = useDraftField(project?.targetDate ?? null, markEdited);
  const look = useRecordLook(list || kind === "list" ? "task_list" : "task_project", initial?.id);
  const [listId, setListId, initializeListId] = useDraftField(project?.listId ?? "", markEdited);
  const [destination, setDestination] = useState("");
  const [destinationProject, setDestinationProject] = useState("");
  const [preview, setPreview] = useState<TaskProjectMovePreview | null>(null);
  const chooseDestination = (value: string) => {
    setDestination(value);
    setDestinationProject("");
    // The move that was reviewed goes to the list chosen before.
    setPreview(null);
  };
  const [conflict, setConflict] = useState<TaskOrganizationConflict | null>(null);
  const [stale, setStale] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [key] = useState(randomUUID);
  const templates = useTemplates({ enabled: kind === "project" && !initial, optional: true });
  const active = (resources.lists.data ?? []).filter(
    (row) => row.availability === "active" && !row.deletedAt,
  );
  const available = initial?.availability !== "archived" && !initial?.deletedAt;
  useEffect(() => {
    if (!listId && active.length)
      initializeListId(active.find((row) => row.kind === "inbox")?.id ?? active[0].id);
  }, [active, listId, initializeListId]);
  const fail = (error: unknown) => {
    // Another name is all it takes, so the draft can still be saved.
    if (takenName(error)) return;
    if (isConflict(error)) {
      const parsed = taskOrganizationConflictSchema.safeParse(error.details);
      if (parsed.success) {
        // The choices this opens are the answer.
        setConflict(parsed.data);
        return true;
      }
      setStale(true);
    } else if (
      !initial &&
      (!(error instanceof ApiClientError) || error.status >= 500) &&
      !(error instanceof Error && error.name === "ZodError")
    )
      setUncertain(true);
  };
  /** The icon and color chosen for a new record are kept once it has an id. */
  const withLook = async <T extends { id: string }>(create: Promise<T>) => {
    const record = await create;
    await look.saveFor(record.id);
    return record;
  };
  const save = () =>
    void action.run(
      "Saving…",
      async () => {
        if (kind === "list") {
          const values = createTaskListInputSchema.parse({
            name,
            description: notes.trim() || null,
            idempotencyKey: key,
          });
          return list
            ? api.updateTaskList(list.id, {
                name: values.name,
                description: values.description,
                expectedRevision: list.revision,
              })
            : withLook(api.createTaskList(values));
        }
        const values = createTaskProjectInputSchema.parse({
          name,
          notes: notes.trim() || null,
          why: why.trim() || null,
          targetDate: target,
          listId,
          idempotencyKey: key,
        });
        return project
          ? api.updateTaskProject(project.id, {
              name: values.name,
              notes: values.notes,
              why: values.why,
              targetDate: values.targetDate,
              expectedRevision: project.revision,
            })
          : withLook(api.createTaskProject(values));
      },
      leave,
      fail,
    );
  const saveAsTemplate = () => {
    if (!project) return;
    void action.run(
      "Saving template…",
      () => api.saveTaskTemplate({ id: randomUUID(), projectId: project.id }),
      undefined,
      undefined,
      (template) => ({ message: `${template.name} saved as a template`, unseen: true }),
      (template) =>
        api.updateTaskTemplate(template.id, {
          deleted: true,
          expectedRevision: template.revision,
        }),
    );
  };
  const lifecycle = (operation: "archive" | "cancel" | "complete", resolution?: string) =>
    void action.run(
      "Updating…",
      async () => {
        if (!initial) throw new Error("Save the container first.");
        if (list)
          return api.archiveTaskList(list.id, {
            expectedRevision: list.revision,
            ...(resolution
              ? {
                  resolution: resolution as "move_active_contents" | "archive_contents_together",
                  destinationListId:
                    resolution === "move_active_contents" ? destination : undefined,
                }
              : {}),
          });
        if (operation === "archive")
          return api.archiveTaskProject(initial.id, { expectedRevision: initial.revision });
        if (operation === "cancel")
          return api.cancelTaskProject(initial.id, { expectedRevision: initial.revision });
        return api.completeTaskProject(initial.id, {
          expectedRevision: initial.revision,
          ...(resolution
            ? {
                resolution: resolution as
                  | "complete_open_tasks"
                  | "cancel_open_tasks"
                  | "move_open_tasks",
                destinationListId: resolution === "move_open_tasks" ? destination : undefined,
                destinationProjectId: destinationProject || undefined,
              }
            : {}),
        });
      },
      leave,
      fail,
    );
  // Each of these leaves the editor, and none of them saves what was typed first.
  const unsaved = edited ? "Unsaved edits will be lost." : "";
  const warn = (message: string) => [message, unsaved].filter(Boolean).join(" ");
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: `${initial ? "Edit" : "New"} ${kind}`,
          gestureEnabled: false,
          ...editorDismissOptions({
            label: edited ? "Cancel" : "Close",
            disabled: action.pending,
            onPress: () =>
              edited
                ? confirm("Discard draft?", "Unsaved changes will be lost.", leave, true)
                : leave(),
          }),
          ...editorOppositeActionsOptions(
            "Record actions",
            !(initial && available)
              ? []
              : [
                  ...(project
                    ? [
                        {
                          id: "template",
                          label: "Save as template",
                          icon: "views" as const,
                          // The template is read from the saved Project, never from a draft.
                          disabled: action.pending || stale || edited,
                          onPress: saveAsTemplate,
                        },
                        {
                          id: "complete",
                          label: "Complete project",
                          icon: "check" as const,
                          disabled: action.pending || stale,
                          onPress: () =>
                            unsaved
                              ? confirm("Discard changes?", unsaved, () => lifecycle("complete"))
                              : lifecycle("complete"),
                        },
                        {
                          id: "cancel",
                          label: "Cancel project",
                          icon: "cancel" as const,
                          destructive: true,
                          disabled: action.pending || stale,
                          onPress: () =>
                            confirm(
                              "Cancel project?",
                              warn(
                                "This changes the project lifecycle. The server will check its contents.",
                              ),
                              () => lifecycle("cancel"),
                              true,
                            ),
                        },
                      ]
                    : []),
                  ...(list?.kind !== "inbox"
                    ? [
                        {
                          id: "archive",
                          label: "Archive",
                          icon: "archive" as const,
                          destructive: true,
                          disabled: action.pending || stale,
                          onPress: () =>
                            confirm(
                              "Archive this container?",
                              warn(
                                "Its contents may become read-only. You’ll choose how to handle active contents next.",
                              ),
                              () => lifecycle("archive"),
                              true,
                            ),
                        },
                      ]
                    : []),
                ],
            t,
          ),
        }}
      />
      <FormBody>
        <View pointerEvents={available && !action.pending && !uncertain ? "auto" : "none"}>
          <RecordIdentity
            title={name}
            onTitleChange={setName}
            description={notes}
            onDescriptionChange={setNotes}
            placeholder={kind === "list" ? "Home & errands" : "Plant a balcony garden"}
            descriptionPlaceholder={
              kind === "list"
                ? "Repairs, shopping, and small jobs around the house."
                : "Choose herbs, buy pots, and plant before spring."
            }
            autoFocus={!initial}
            icon={
              <LookButton
                record={look}
                name={name}
                fallback={entityDictionary[kind].icon}
                shape={kind === "list" ? "round" : "square"}
                standard={
                  initial &&
                  containerLook(kind, initial, { icon: null, color: null, description: null })
                }
                disabled={!available || action.pending || list?.kind === "inbox"}
              />
            }
          />
          {!!templates.data?.length && (
            <Section>
              <NavigationRow
                label="Start from a template"
                icon="views"
                disabled={edited}
                onPress={() => {
                  permitDismiss();
                  router.replace("/task-templates");
                }}
              />
            </Section>
          )}
          {kind === "project" && (
            <Section>
              {!project && (
                <SearchableChoice
                  entity="list"
                  label="List"
                  value={listId}
                  options={active.map((row) => ({ value: row.id, label: row.name }))}
                  onChange={setListId}
                />
              )}
              <DateField label="Target date" dateOnly value={target} onChange={setTarget} />
            </Section>
          )}

          {kind === "project" && (
            <MoreOptions open={!!why}>
              <Section>
                <Field
                  label="Why it matters"
                  placeholder="Grow fresh herbs for cooking"
                  value={why}
                  onChangeText={setWhy}
                  multiline
                  maxLength={10000}
                />
              </Section>
            </MoreOptions>
          )}
        </View>
        {project && available && (
          <Section title="Move project">
            {project && (
              <>
                <SearchableChoice
                  entity="list"
                  label="Move to list"
                  value={destination}
                  options={active
                    .filter((row) => row.id !== project.listId)
                    .map((row) => ({ value: row.id, label: row.name }))}
                  onChange={chooseDestination}
                />
                <Action
                  label="Preview project move"
                  disabled={!destination || action.pending || stale}
                  onPress={() =>
                    void action.run(
                      "Checking move…",
                      () =>
                        api.previewTaskProjectMove(project.id, {
                          destinationListId: destination,
                          expectedRevision: project.revision,
                        }),
                      setPreview,
                      fail,
                      () => ({ message: "Review the move before confirming" }),
                    )
                  }
                />
              </>
            )}
          </Section>
        )}
        {preview && project && (
          <Section title="Move preview">
            <Text style={{ color: t.ink, padding: 12 }}>
              {count(preview.affectedTaskCount, "task")} will move with this project.
            </Text>
            <Action
              label="Confirm move"
              disabled={action.pending}
              onPress={() =>
                void action.run(
                  "Moving…",
                  () =>
                    api.moveTaskProject(project.id, {
                      destinationListId: preview.destinationListId,
                      expectedRevision: project.revision,
                      previewToken: preview.previewToken,
                    }),
                  leave,
                  fail,
                )
              }
            />
            <Action label="Cancel move" onPress={() => setPreview(null)} />
          </Section>
        )}
        {conflict && (
          <Section title="What happens to its tasks?">
            <Text style={{ color: t.ink, padding: 12 }}>
              {[
                conflict.openContentCounts.tasks &&
                  count(conflict.openContentCounts.tasks, "open task"),
                conflict.openContentCounts.projects &&
                  count(conflict.openContentCounts.projects, "open project"),
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            <SearchableChoice
              entity="list"
              label="Destination list"
              value={destination}
              options={active
                .filter((row) => row.id !== initial?.id)
                .map((row) => ({ value: row.id, label: row.name }))}
              onChange={chooseDestination}
            />
            {project && (
              <SearchableChoice
                entity="project"
                label="Destination project"
                value={destinationProject}
                options={[
                  { value: "", label: "None" },
                  ...(resources.projects.data ?? [])
                    .filter(
                      (row) =>
                        row.id !== project.id &&
                        row.listId === destination &&
                        row.lifecycle === "open" &&
                        row.availability === "active",
                    )
                    .map((row) => ({ value: row.id, label: row.name })),
                ]}
                onChange={setDestinationProject}
              />
            )}
            {conflict.resolutions
              .filter((value) => value !== "cancel" && value !== "keep_project_open")
              .map((value) => (
                <Action
                  key={value}
                  label={wordLabel(value)}
                  disabled={action.pending || (value.startsWith("move_") && !destination)}
                  onPress={() =>
                    confirm(
                      "Apply to its open tasks?",
                      wordLabel(value),
                      () => lifecycle(list ? "archive" : "complete", value),
                      true,
                    )
                  }
                />
              ))}
            <Action label="Keep unchanged" onPress={() => setConflict(null)} />
          </Section>
        )}
        {stale && <Action label="Close and reopen to load current version" onPress={leave} />}
        {uncertain && (
          <Action label={`Check your ${kind}s before adding it again`} onPress={leave} />
        )}
        {!available && (
          <Text style={{ color: t.secondary }}>This {kind} is archived and read-only.</Text>
        )}
      </FormBody>
      {available && <FormSaveSpace always />}
      {available && (
        <FormSave
          label={initial ? "Save changes" : `Add ${kind}`}
          disabled={
            !edited ||
            action.pending ||
            !name.trim() ||
            stale ||
            (!listId && kind === "project") ||
            uncertain
          }
          onPress={save}
        />
      )}
      <AppToaster editor />
    </View>
  );
}
