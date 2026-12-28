import type { TaskWorkspaceItem } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { type HeaderTrailing, useWorkspaceHeader } from "../../components/header-page";
import { PictureScreen } from "../../components/picture-screen";
import { RoundButton } from "../../components/round-button";
import type { RowAction } from "../../components/row-action-button";
import { MoreCircle } from "../../components/workspace-bar";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme } from "../../theme";
import { useLooks } from "../appearance/data";
import { standardColor } from "../appearance/look-colors";
import { containerLook } from "../appearance/record-icon";
import { useAuth } from "../auth/context";
import { NotesAbout } from "../notes/about";
import { AvatarStack } from "../sharing/avatars";
import { usePeople, useSharedProject } from "../sharing/data";
import { useContainerActions } from "./container-actions";
import { projectAcceptsNewWork } from "./container-directory";
import { allPages, isOpen, itemKey, useTaskApi, useTaskResources } from "./data";
import { goalDay } from "./goal-logic";
import { useItemActions } from "./item-actions";
import { projectSky } from "./list-presentation";
import { CheckCircle, PageRow, RowGroup } from "./page-parts";
import { ProjectRoad, roadHeight } from "./project-path";
import { useLocalDay } from "./today-data";
import { dueWords, type LocalDay } from "./today-items";
import { openItem, useCompleteItem } from "./todo-screen";
import { State } from "./ui";

/** Who has it and when: "Sam · due Jan 9", or the day it was finished. */
function taskLine(item: TaskWorkspaceItem, day: LocalDay, person: string | undefined) {
  const { completedAt } = item.record;
  const when =
    !isOpen(item) && completedAt
      ? new Intl.DateTimeFormat("en-US", {
          timeZone: day.timeZone,
          // A weekday names one day only within the last week.
          ...(Date.parse(day.to) - Date.parse(completedAt) < 7 * 86_400_000
            ? { weekday: "long" }
            : { month: "short", day: "numeric" }),
        }).format(new Date(completedAt))
      : dueWords(item.record.dueAt, day, !person);
  return [person, when].filter(Boolean).join(" · ") || undefined;
}

/** A project opened on iPhone: its own color as the sky, and how far along the road it is. */
export function ProjectScreen({
  projectId,
  listId,
  title,
  docked = false,
  onArrange,
}: {
  projectId: string;
  listId?: string | undefined;
  title: string;
  /** Inside the Tasks workspace, under its header and above its bar. */
  docked?: boolean;
  /** Opens the full list, where tasks are searched, selected, sorted and filtered. */
  onArrange: () => void;
}) {
  const t = useTheme();
  const api = useTaskApi();
  const day = useLocalDay();
  const me = useAuth().state.user?.id;
  const { lists, projects } = useTaskResources();
  const shared = useSharedProject(projectId);
  const people = usePeople();
  const { complete, pending } = useCompleteItem({ view: "project", projectId });
  const itemActions = useItemActions(complete, pending);
  const project = projects.data?.find((row) => row.id === projectId);
  const list = lists.data?.find((row) => row.id === project?.listId);
  const editing = useContainerActions("project", project);
  const looks = useLooks();
  const query = useQuery({
    queryKey: ["tasks", "project-items", projectId],
    queryFn: () =>
      allPages<TaskWorkspaceItem>((cursor) =>
        api.listTaskWorkspace({
          view: "all",
          kind: "task",
          status: "open_and_completed",
          projectId,
          listId,
          limit: 100,
          cursor,
        }),
      ),
  });
  const items = query.data ?? [];
  const open = items.filter(isOpen);
  const finished = items
    .filter((item) => !isOpen(item))
    .sort((a, b) => (b.record.completedAt ?? "").localeCompare(a.record.completedAt ?? ""));
  const writable =
    shared?.access === "member" || !!(project && list && projectAcceptsNewWork(project, list));
  const name = project?.name ?? shared?.name ?? title;
  const targetDate = project?.targetDate ?? shared?.targetDate;
  const look = project && containerLook("project", project, looks("task_project", projectId));
  const share = () => router.push({ pathname: "/project-share", params: { id: projectId } });
  const failed = query.isError && !query.data;
  const actions = [
    ...(shared || (writable && project)
      ? [{ id: "share", label: "Share", icon: "people" as const, onPress: share }]
      : []),
    ...editing,
    {
      id: "arrange",
      label: "Search, select and sort",
      icon: "search" as const,
      onPress: onArrange,
    },
  ];
  // Names help only when more than one person can have a task.
  const person = (item: TaskWorkspaceItem) => {
    if (!shared || item.kind !== "task") return undefined;
    const id = item.record.assigneeUserId;
    if (!id) return undefined;
    return id === me ? "You" : people.get(id)?.displayName.split(" ")[0];
  };
  const description = project?.why || project?.notes || shared?.notes;
  const trailing = shared
    ? (tone: { ink: string; fill: string }) => (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="People in this project"
            onPress={share}
          >
            <AvatarStack people={shared.members} max={3} size={32} />
          </Pressable>
          <MoreCircle tone={tone} label={`Actions for ${name}`} actions={actions} />
        </View>
      )
    : undefined;
  const page = (
    <View style={{ flex: 1 }}>
      {docked && <DockedHeader menu={actions} trailing={trailing} />}
      <PictureScreen
        tabBar={docked}
        refreshScope={["tasks"]}
        picture={{
          palette: {
            ...projectSky(look?.color ?? standardColor(projectId), t.tasks),
            ink: "#ffffff",
            dark: true,
          },
          title: name,
          detail:
            [
              items.length
                ? `${finished.length} of ${items.length} done.`
                : query.data && "No tasks yet.",
              targetDate && `Finish by ${goalDay(targetDate, day.date)}.`,
            ]
              .filter(Boolean)
              .join(" ") || undefined,
          art: items.length > 0 && <ProjectRoad share={finished.length / items.length} />,
          artHeight: roadHeight,
        }}
      >
        {!!description && (
          <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>{description}</Text>
        )}
        {!items.length && (
          <State
            loading={query.isPending}
            retry={failed ? () => void query.refetch() : undefined}
            empty="Add the first step, and the road starts here."
          />
        )}
        {items.length > 0 && (
          <RowGroup>
            {[...open, ...finished].map((item) => {
              const done = !isOpen(item);
              const line = taskLine(item, day, person(item));
              return (
                <PageRow
                  key={itemKey(item)}
                  title={item.record.title}
                  done={done}
                  detail={line}
                  accessibilityLabel={`Open task: ${item.record.title}`}
                  accessibilityValue={[done ? "Done" : undefined, line].filter(Boolean).join(", ")}
                  onPress={() => openItem(item)}
                  {...itemActions(item)}
                  check={
                    <CheckCircle
                      label={`${done ? "Reopen" : "Complete"} ${item.record.title}`}
                      checked={done}
                      disabled={pending || item.readOnly}
                      onPress={() => complete(item)}
                    />
                  }
                />
              );
            })}
          </RowGroup>
        )}
        {/* Someone else's project is not a record of this person's own to write about. */}
        {project && <NotesAbout record={{ kind: "project", id: projectId }} />}
        {/* The last task ends above the round button. The bar's own page already leaves that room. */}
        {writable && !docked && <View testID="add-space" style={{ height: 72 }} />}
      </PictureScreen>
      {writable && (
        <RoundButton
          icon="add"
          workspace="tasks"
          label="Add task"
          onPress={() =>
            router.push({
              pathname: "/task-new",
              params: { projectId, listId: project?.listId ?? shared?.listId },
            })
          }
        />
      )}
    </View>
  );
  if (docked) return page;
  return (
    <WorkspaceChrome
      detail={{ title: "", menu: actions, trailing, onBack: () => leaveTo("/tasks/projects") }}
    >
      {page}
    </WorkspaceChrome>
  );
}

/** The workspace's header, turned into this project's: Back, and who it is shared with. */
function DockedHeader({ menu, trailing }: { menu: RowAction[]; trailing: HeaderTrailing }) {
  useWorkspaceHeader({
    menu,
    detail: { title: "", onBack: () => leaveTo("/tasks/projects"), trailing },
  });
  return null;
}
