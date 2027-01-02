import type { TaskList, TaskProject } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { useWorkspaceHeader } from "../../components/header-page";
import { HoldPressable } from "../../components/hold-pressable";
import { Icon, type IconName } from "../../components/icons";
import type { RowAction } from "../../components/row-action-button";
import { RowPressable } from "../../components/row-pressable";
import { Screen } from "../../components/screen";
import { tabular, useTheme, withAlpha, workspaceColor } from "../../theme";
import { useLooks } from "../appearance/data";
import { containerLook, RecordIcon } from "../appearance/record-icon";
import { useAuth } from "../auth/context";
import { progressAction } from "../progress/data";
import { namesLine, useSharedProject, useSharedProjects } from "../sharing/data";
import { useBrowseFacts } from "./browse-data";
import { containerHold, useContainerActions } from "./container-actions";
import {
  containerDirectory,
  type ProjectStatus,
  projectAcceptsNewWork,
  projectEmptyMessage,
  projectStatuses,
} from "./container-directory";
import { useTaskResources, useTaskSearch } from "./data";
import { useGoals } from "./goal-data";
import { useHabits } from "./habit-data";
import { listTint } from "./list-presentation";
import {
  browseScopes,
  containerScope,
  type TaskScope,
  useItemCounts,
  useProjectProgress,
} from "./navigation-counts";
import {
  chipWrap,
  PageChip,
  PageRow,
  PageTitle,
  Patch,
  RowGroup,
  SectionTitle,
} from "./page-parts";
import { goalLabels, habitPace } from "./picture-logic";
import { itemCount, partitionPinned } from "./presentation";
import { ProjectPath } from "./project-path";
import { TaskListScreen } from "./task-list";
import { State } from "./ui";

/** Inbox and anything without a color of its own. */
const plainColors = { inbox: "#202024", someday: "#55555c" };

const openTasks = (title: string, scope: TaskScope) =>
  router.push({ pathname: "/task-browser", params: { title, ...scope } });

/** Lists and projects, pinned ones first, reread when the person comes back to the page. */
function useDirectory(mode: "lists" | "projects", status?: ProjectStatus) {
  const { search } = useTaskSearch();
  const { lists, projects, settings } = useTaskResources();
  const client = useQueryClient();
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current)
        for (const key of ["count", "lists", "projects"])
          void client.refetchQueries({ queryKey: ["tasks", key], type: "active" });
      seen.current = true;
    }, [client]),
  );
  const rows = containerDirectory({
    mode,
    status,
    search,
    sort: settings.data?.preferences.taskContainerSort,
    lists: lists.data ?? [],
    projects: projects.data ?? [],
  });
  const { pinned, directory } = partitionPinned(rows, settings.data?.preferences);
  const failed = (lists.isError && !lists.data) || (projects.isError && !projects.data);
  return {
    search,
    records: [...pinned, ...directory].map(({ record }) => record),
    loading: lists.isPending || projects.isPending,
    retry: failed
      ? () => {
          void lists.refetch();
          void projects.refetch();
        }
      : undefined,
  };
}

/** A project ends, so it is a big card with a path to a flag, the next step and a date. */
export function ProjectsPage() {
  const [status, setStatus] = useState<ProjectStatus>("active");
  const { records, loading, retry, search } = useDirectory("projects", status);
  const shared = useSharedProjects();
  useWorkspaceHeader({
    menu: [
      ...projectStatuses
        .filter(({ value }) => value !== status)
        .map(
          ({ value, label }): RowAction => ({
            id: value,
            label: `${label} projects`,
            icon: value === "completed" ? "check" : value === "cancelled" ? "cancel" : "project",
            onPress: () => setStatus(value),
          }),
        ),
      {
        id: "templates",
        label: "Templates",
        icon: "views",
        onPress: () => router.push("/task-templates"),
      },
    ],
  });
  // A project someone shared with you is theirs, so it isn't in your own directory.
  const term = search.trim().toLocaleLowerCase();
  const joined = (shared.data ?? [])
    .filter(
      (project) =>
        project.access === "member" &&
        status !== "completed" &&
        status !== "cancelled" &&
        project.name.toLocaleLowerCase().includes(term),
    )
    .map(
      (project) =>
        ({
          ...project,
          why: null,
          lifecycle: "open",
          availability: "active",
        }) as unknown as TaskProject,
    );
  const all = [...(records as TaskProject[]), ...joined];
  return (
    <Screen chrome tabBar refreshScope={["tasks"]}>
      <View style={{ gap: 12 }}>
        <PageTitle
          title={
            status === "active"
              ? "Projects"
              : `${projectStatuses.find(({ value }) => value === status)?.label} projects`
          }
        />
        {all.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
        {!all.length && (
          <State loading={loading} retry={retry} empty={projectEmptyMessage(status, search)} />
        )}
      </View>
    </Screen>
  );
}

function ProjectCard({ project }: { project: TaskProject }) {
  const t = useTheme();
  const large = useWindowDimensions().fontScale > 1.4;
  const me = useAuth().state.user?.id;
  const look = containerLook("project", project, useLooks()("task_project", project.id));
  const color = listTint(look.color, t.dark, workspaceColor(t, "tasks"));
  const progress = useProjectProgress(project);
  const shared = useSharedProject(project.id);
  const goals = useGoals({ optional: true });
  // A project someone shared with you is theirs to edit and pin.
  const { projects, lists } = useTaskResources();
  const mine = projects.data?.find(({ id }) => id === project.id);
  const list = lists.data?.find(({ id }) => id === mine?.listId);
  const [pin, ...edit] = containerHold(useContainerActions("project", mine));
  const hold: RowAction[] = [
    ...(pin ? [pin] : []),
    ...(shared || (mine && list && projectAcceptsNewWork(mine, list))
      ? [
          {
            id: "share",
            label: "Share",
            icon: "people" as const,
            onPress: () => router.push({ pathname: "/project-share", params: { id: project.id } }),
          },
        ]
      : []),
    ...edit,
  ];
  const others = (shared?.members ?? []).filter((member) => member.userId !== me);
  const goal = goals.data?.find(
    ({ status, links }) =>
      status === "active" &&
      links.some((link) => link.kind === "project" && link.targetId === project.id),
  );
  // One line says the most telling thing: who it is with, the goal it moves, or what it is.
  const about = others.length
    ? `With ${namesLine(others.map(({ displayName }) => displayName.split(" ")[0] ?? displayName))}`
    : goal
      ? `Goal: ${goal.measure ? goalLabels(goal).top : goal.title}`
      : project.why || project.notes;
  const done =
    project.lifecycle === "open"
      ? progress && (progress.total ? `${progress.done} of ${progress.total}` : "No tasks yet")
      : project.lifecycle === "completed"
        ? "Completed"
        : "Cancelled";
  const by =
    project.targetDate &&
    new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(
      new Date(`${project.targetDate}T12:00:00Z`),
    );
  const facts = [done, by].filter(Boolean).join(" · ");
  return (
    <HoldPressable
      hold={hold}
      name={project.name}
      accessibilityRole="button"
      accessibilityLabel={`Open ${project.name}`}
      accessibilityValue={{ text: [about, facts].filter(Boolean).join(", ") }}
      accessibilityHint={progress?.next ? `Next: ${progress.next}` : undefined}
      onPress={() =>
        router.push({
          pathname: "/tasks/project",
          params: {
            title: project.name,
            ...containerScope({ kind: "project", record: project }, false),
          },
        })
      }
      style={({ pressed }) => ({
        borderRadius: 24,
        borderCurve: "continuous",
        paddingHorizontal: 18,
        paddingTop: 16,
        paddingBottom: 14,
        backgroundColor: withAlpha(color, t.dark ? 0.2 : 0.13),
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 6 }}>
        <RecordIcon icon={look.icon} color={color} size={48} solid />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            maxFontSizeMultiplier={1.6}
            style={{ color: t.ink, fontSize: 19, fontWeight: "700" }}
          >
            {project.name}
          </Text>
          {!!about && (
            <Text
              numberOfLines={large ? 2 : 1}
              maxFontSizeMultiplier={1.6}
              style={{ color: t.secondary, fontSize: 14 }}
            >
              {about}
            </Text>
          )}
        </View>
      </View>
      {!!progress?.total && (
        <ProjectPath
          testID={`project-progress-${project.id}`}
          done={progress.done}
          total={progress.total}
          color={color}
        />
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, rowGap: 2, marginTop: 4 }}>
        <Text
          numberOfLines={large ? 2 : 1}
          maxFontSizeMultiplier={1.6}
          style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140, color: t.ink, fontSize: 14 }}
        >
          {progress?.next ? `Next: ${progress.next}` : ""}
        </Text>
        <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 14, ...tabular }}>
          {facts}
        </Text>
      </View>
    </HoldPressable>
  );
}

/** A list never ends, so it is a slim row with a round icon and a count. */
export function ListsPage() {
  const t = useTheme();
  const { records, loading, retry, search } = useDirectory("lists");
  const lists = records as TaskList[];
  const inbox = lists.find((list) => list.kind === "inbox");
  const others = lists.filter((list) => list !== inbox);
  const searching = !!search.trim();
  useWorkspaceHeader({
    menu: [
      {
        id: "archive",
        label: "Archive",
        icon: "archive",
        onPress: () => router.push({ pathname: "/task-containers", params: { mode: "archive" } }),
      },
    ],
  });
  return (
    <Screen chrome tabBar refreshScope={["tasks"]}>
      <View style={{ gap: 12 }}>
        <PageTitle title="Lists" />
        {inbox && (
          <RowGroup>
            <CountRow
              title={inbox.name}
              detail="From Siri, Mail and quick add"
              scope={containerScope({ kind: "list", record: inbox }, false)}
              leading={<Patch round icon="inbox" color={plainColors.inbox} />}
            />
          </RowGroup>
        )}
        {others.length > 0 && (
          <RowGroup>
            {others.map((list) => (
              <ListPageRow key={list.id} list={list} />
            ))}
          </RowGroup>
        )}
        {!lists.length && <State loading={loading} retry={retry} empty="No matching lists." />}
        {!searching && lists.length > 0 && (
          <RowGroup>
            <CountRow
              title="Someday"
              detail="Things with no date yet"
              scope={browseScopes.undated}
              leading={<Patch round icon="moon" color={t.dark ? "#6b6b73" : plainColors.someday} />}
            />
          </RowGroup>
        )}
      </View>
    </Screen>
  );
}

function ListPageRow({ list }: { list: TaskList }) {
  const t = useTheme();
  const look = containerLook("list", list, useLooks()("task_list", list.id));
  const hold = containerHold(useContainerActions("list", list));
  return (
    <CountRow
      title={list.name}
      hold={hold}
      scope={containerScope({ kind: "list", record: list }, false)}
      leading={
        <Patch
          round
          icon={look.icon}
          color={listTint(look.color, t.dark, workspaceColor(t, "tasks"))}
        />
      }
    />
  );
}

function CountRow({
  title,
  detail,
  scope,
  leading,
  hold,
}: {
  title: string;
  detail?: string;
  scope: TaskScope;
  leading: React.ReactNode;
  hold?: readonly RowAction[];
}) {
  const [count] = useItemCounts([scope]);
  return (
    <PageRow
      title={title}
      detail={detail}
      leading={leading}
      value={count?.toLocaleString("en-US")}
      accessibilityLabel={`Open ${title}`}
      accessibilityValue={count === undefined ? undefined : itemCount(count)}
      hold={hold}
      onPress={() => openTasks(title, scope)}
    />
  );
}

type Tile = {
  label: string;
  icon: IconName;
  color: string;
  /** One true thing, or undefined while it is unread. */
  fact?: string | undefined;
  press: () => void;
};

/** For a list with nothing going: empty, all paused, or over. */
function idle<T>(records: readonly T[], over: (record: T) => boolean) {
  if (!records.length) return "None yet";
  return records.every(over) ? "None active" : "All paused";
}

/** Browse: what is not a list or a project, as six tiles, and the tags in use. */
export function BrowsePage() {
  const { search } = useTaskSearch();
  // The counts wait for the saved preferences, so the page has to read them.
  useTaskResources();
  const facts = useBrowseFacts();
  const [undated] = useItemCounts([browseScopes.undated]);
  const habits = useHabits({ optional: true });
  const goals = useGoals({ optional: true });
  const pace = habits.data && habitPace(habits.data.habits);
  const going = goals.data?.filter((goal) => goal.status === "active").length;
  const link = (id: string, label: string, icon: IconName, onPress: () => void): RowAction => ({
    id,
    label,
    icon,
    onPress,
  });
  useWorkspaceHeader({
    menu: [
      link("plan", "Plan your week", "calendar", () => router.push("/tasks/plan")),
      progressAction("tasks"),
      link("all", "All tasks and reminders", "views", () =>
        openTasks("All tasks and reminders", browseScopes.all),
      ),
      link("scheduled", "Scheduled", "clock", () => openTasks("Scheduled", browseScopes.scheduled)),
      link("reminders", "Reminders", "attention", () =>
        openTasks("Reminders", browseScopes.reminders),
      ),
      link("archive", "Archive", "archive", () =>
        router.push({ pathname: "/task-containers", params: { mode: "archive" } }),
      ),
      link("trash", "Trash", "trash", () => openTasks("Trash", browseScopes.trash)),
    ],
  });
  if (search.trim()) return <TaskListScreen title="Search" scope={{ view: "all" }} />;
  const tiles: Tile[] = [
    {
      label: "Habits",
      icon: "refresh",
      color: "#007f3d",
      fact:
        pace &&
        (pace.going
          ? pace.onTrack
            ? `${pace.onTrack} of ${pace.going} on track`
            : `${pace.left} left this week`
          : idle(habits.data?.habits ?? [], (habit) => habit.archived)),
      press: () => router.navigate("/tasks/habits"),
    },
    {
      label: "Goals",
      icon: "flag",
      color: "#a06a00",
      fact:
        going === undefined
          ? undefined
          : going
            ? `${going} going`
            : idle(goals.data ?? [], (goal) => goal.status === "completed"),
      press: () => router.navigate("/tasks/goals"),
    },
    {
      label: "Upcoming",
      icon: "calendar",
      color: "#005be6",
      fact: facts.upcoming,
      press: () => openTasks("Upcoming", browseScopes.upcoming),
    },
    {
      label: "No date",
      icon: "clock",
      color: "#7928ff",
      fact:
        undated === undefined
          ? undefined
          : undated
            ? `${undated.toLocaleString("en-US")} to sort`
            : "All sorted",
      press: () => openTasks("No date", browseScopes.undated),
    },
    {
      label: "Rituals",
      icon: "today",
      color: "#b8480b",
      fact: facts.rituals,
      press: () => router.push("/settings/rituals"),
    },
    {
      label: "Done",
      icon: "save",
      color: "#0b7a86",
      fact: facts.done,
      press: () => openTasks("Done", browseScopes.history),
    },
  ];
  return (
    <Screen chrome tabBar refreshScope={["tasks"]}>
      <View style={{ gap: 12 }}>
        <PageTitle title="Browse" />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {tiles.map((tile) => (
            <BrowseTile key={tile.label} {...tile} />
          ))}
        </View>
        {facts.tags.length > 0 && (
          <>
            <SectionTitle title="Tags" />
            <View style={chipWrap}>
              {facts.tags.map((tag) => (
                <PageChip
                  key={tag}
                  label={tag}
                  accessibilityLabel={`Tasks tagged ${tag}`}
                  onPress={() => openTasks(tag, { view: "all", kind: "task", tag })}
                />
              ))}
            </View>
          </>
        )}
      </View>
    </Screen>
  );
}

function BrowseTile({ label, icon, color, fact, press }: Tile) {
  const t = useTheme();
  // Accessibility text sizes need the whole width for one word.
  const large = useWindowDimensions().fontScale > 1.4;
  const tint = listTint(color, t.dark, color);
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={fact ? { text: fact } : undefined}
      onPress={press}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: large ? "100%" : "45%",
        minHeight: 112,
        padding: 14,
        gap: 12,
        justifyContent: "space-between",
        borderRadius: 22,
        borderCurve: "continuous",
        backgroundColor: withAlpha(tint, t.dark ? 0.2 : 0.14),
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Icon name={icon} size={26} color={tint} />
      <View>
        <Text maxFontSizeMultiplier={1.6} style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
          {label}
        </Text>
        {/* The line keeps its height, so a tile doesn't grow when its fact arrives. */}
        <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 14 }}>
          {fact ?? " "}
        </Text>
      </View>
    </RowPressable>
  );
}
