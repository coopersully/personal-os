import { ApiClientError } from "@personal-os/api-client";
import {
  createTaskListInputSchema,
  createTaskProjectInputSchema,
  type TaskList,
  type TaskProject,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { leaveTo } from "../../navigation/leave-to";
import { entityDictionary } from "../../product/entities";
import { useTheme } from "../../theme";
import { useLooks, useNewColor, useRecordLook } from "../appearance/data";
import { LookButton } from "../appearance/look-editor";
import { LookChoices, LookPatch, LookPreview } from "../appearance/look-fields";
import { containerLook, lookIcon } from "../appearance/record-icon";
import { CreatePage, MoreLine, SurfaceInput } from "./create-page";
import { ChoiceRow, DateRow } from "./create-rows";
import { useTaskAction, useTaskApi, useTaskResources } from "./data";
import { useToday } from "./goal-data";
import { PageRow, Patch, RowGroup } from "./page-parts";
import { useTemplates } from "./template-data";

const words = {
  project: {
    name: "Move apartments",
    description: "Everything for the new place",
    color: "#b8480b",
  },
  list: { name: "Want to read", description: "Books people told me about", color: "#7928ff" },
};
const onlyMe = "";
const someoneNew = "someone";

/** A new list or project on iPhone, with a preview that is exactly what you will get. */
export function NewContainer({ kind }: { kind: "list" | "project" }) {
  const t = useTheme();
  const api = useTaskApi();
  const action = useTaskAction();
  const today = useToday();
  const resources = useTaskResources();
  const look = useRecordLook(kind === "list" ? "task_list" : "task_project", undefined);
  const templates = useTemplates({ enabled: kind === "project", optional: true });
  const friends = useQuery({
    queryKey: ["tasks", "friends"],
    meta: { scopedReadFeedback: true },
    enabled: kind === "project",
    queryFn: async () => (await api.listFriends()).friends,
  });
  const [idempotencyKey] = useState(randomUUID);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState<string | null>(null);
  const [share, setShare] = useState(onlyMe);
  const [why, setWhy] = useState("");
  const [chosenList, setChosenList] = useState<string>();
  const [more, setMore] = useState(false);
  // A save that may have reached the server is only ever sent again as it was.
  const [unsure, setUnsure] = useState(false);
  const lists = (resources.lists.data ?? []).filter(
    (row) => row.availability === "active" && !row.deletedAt,
  );
  const listId = chosenList ?? (lists.find((row) => row.kind === "inbox") ?? lists[0])?.id;
  const people = Array.isArray(friends.data) ? friends.data : [];
  const friend = people.find((person) => person.userId === share);
  const dirty = !!(name || description || why || targetDate || share || look.drafted);
  const leave = useDirtyDismiss(dirty, action.pending);
  const example = words[kind];
  const looks = useLooks();
  const others: (TaskList | TaskProject)[] | undefined = resources[`${kind}s`].data;
  const fresh = useNewColor(
    example.color,
    others?.map(
      (row) =>
        containerLook(kind, row, looks(kind === "list" ? "task_list" : "task_project", row.id))
          .color ?? "",
    ),
  );
  const color = look.look.color ?? fresh;
  const { icon } = entityDictionary[kind];
  const locked = unsure || action.pending;

  const create = async (): Promise<TaskList | TaskProject> => {
    if (kind === "list")
      return api.createTaskList(
        createTaskListInputSchema.parse({
          name,
          description: description.trim() || null,
          idempotencyKey,
        }),
      );
    return api.createTaskProject(
      createTaskProjectInputSchema.parse({
        name,
        notes: description.trim() || null,
        why: why.trim() || null,
        targetDate,
        listId,
        idempotencyKey,
      }),
    );
  };
  const save = () =>
    void action.run(
      "Creating…",
      async () => {
        const record = await create();
        // What was shown is what is kept, chosen or not.
        await look.saveFor(record.id, { color });
        if (!friend) return { record, invited: null };
        // The project stands even when the invite doesn't go out.
        const invited = await api.inviteFriendToProject(record.id, friend.userId).then(
          () => true,
          () => false,
        );
        return { record, invited };
      },
      ({ record }) => {
        leave();
        if (share === someoneNew)
          router.replace({ pathname: "/project-share", params: { id: record.id } });
        else leaveTo("/tasks/projects");
      },
      (error) => {
        if (
          !(error instanceof ApiClientError
            ? error.status < 500
            : (error as Error).name === "ZodError")
        )
          setUnsure(true);
      },
      ({ record, invited }) =>
        invited === false
          ? {
              message: `${record.name} created, but ${friend?.displayName} wasn’t invited. Share it from the project.`,
              error: true,
            }
          : {
              message: invited
                ? `${record.name} created · Invite sent to ${friend?.displayName}`
                : `${record.name} created`,
            },
    );
  return (
    <CreatePage
      title={`New ${kind}`}
      onClose={() => leaveTo("/tasks/projects")}
      action={{
        label: unsure ? "Try again" : `Create ${kind}`,
        disabled: !name.trim() || action.pending || (kind === "project" && !listId),
        onPress: save,
      }}
    >
      <View pointerEvents={locked ? "none" : "auto"} style={{ gap: 14 }}>
        <LookPreview
          color={color}
          icon={
            <LookButton
              record={look}
              name={name}
              fallback={icon}
              shape={kind === "list" ? "round" : "square"}
              standard={{ color }}
              disabled={locked}
            >
              <LookPatch
                round={kind === "list"}
                color={color}
                icon={lookIcon(look.look, name, icon)}
              />
            </LookButton>
          }
        >
          <TextInput
            accessibilityLabel="Name"
            placeholder={example.name}
            placeholderTextColor={t.secondary}
            value={name}
            onChangeText={setName}
            autoFocus
            multiline
            submitBehavior="blurAndSubmit"
            scrollEnabled={false}
            maxLength={kind === "list" ? 120 : 240}
            maxFontSizeMultiplier={1.6}
            style={{
              color: t.ink,
              fontSize: 24,
              fontWeight: "700",
              letterSpacing: -0.4,
              padding: 0,
            }}
          />
        </LookPreview>
        <SurfaceInput
          label="Description"
          placeholder={example.description}
          value={description}
          onChangeText={setDescription}
          maxLength={kind === "list" ? 2000 : 10000}
        />
        <LookChoices record={look} name={name} fallback={icon} color={fresh} disabled={locked} />
        {kind === "project" && (
          <>
            <RowGroup>
              <DateRow
                label="Finish by"
                icon="flag"
                value={targetDate}
                today={today}
                onChange={setTargetDate}
              />
              <ChoiceRow
                label="Share with"
                icon="people"
                value={share}
                options={[
                  { value: onlyMe, label: "Only me" },
                  ...people.map((person) => ({
                    value: person.userId,
                    label: person.displayName,
                  })),
                  { value: someoneNew, label: "Someone new" },
                ]}
                onChange={setShare}
              />
            </RowGroup>
            {!more && <MoreLine onPress={() => setMore(true)} />}
            {more && (
              <>
                <SurfaceInput
                  label="Why it matters"
                  placeholder="More light, and a shorter way to work"
                  value={why}
                  onChangeText={setWhy}
                  maxLength={10000}
                />
                <RowGroup>
                  {lists.length > 1 && listId && (
                    <ChoiceRow
                      label="List"
                      icon="views"
                      value={listId}
                      options={lists.map((row) => ({ value: row.id, label: row.name }))}
                      onChange={setChosenList}
                    />
                  )}
                  {!!templates.data?.length && (
                    <PageRow
                      title="Start from a template"
                      leading={<Patch icon="project" color="#55555c" />}
                      onPress={() => router.replace("/task-templates")}
                    />
                  )}
                </RowGroup>
              </>
            )}
          </>
        )}
      </View>
    </CreatePage>
  );
}
