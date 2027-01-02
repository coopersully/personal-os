import { selectTaskContainers, type TaskList, type TaskProject } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { type Href, router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { FlatList, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { PageProblems } from "../../components/feedback-places";
import { FilterChip } from "../../components/filter-chip";
import { useHeaderRoom } from "../../components/header-room";
import { Icon, type IconName } from "../../components/icons";
import { dragDismissMode } from "../../components/keyboard-dismiss";
import {
  PageRefreshIndicator,
  PageRefreshMark,
  usePageRefresh,
} from "../../components/page-refresh";
import { RowPressable } from "../../components/row-pressable";
import { SettingLabel, SettingValue } from "../../components/settings-row-content";
import { useShellSidebar, useShellTitle } from "../../components/shell-title";
import { useWorkspaceListPadding } from "../../components/workspace-clearance";
import { useWorkspaceHeaderInset } from "../../components/workspace-header-inset";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { openProgress } from "../progress/data";
import { SharedProjectsSection } from "../sharing/invites";
import {
  type ContainerRow,
  containerDirectory,
  type ProjectStatus,
  projectEmptyMessage,
  projectStatusCounts,
  projectStatuses,
} from "./container-directory";
import { ListRow, PinnedContainers, ProjectRow } from "./container-rows";
import { useTaskAction, useTaskApi, useTaskResources, useTaskSearch } from "./data";
import {
  browserScopeHref,
  browseScopes,
  containerScope,
  type TaskScope,
  useItemCounts,
} from "./navigation-counts";
import { itemCount, partitionPinned } from "./presentation";
import { TasksDecisions } from "./task-decisions";
import { TaskListScreen } from "./task-list";
import { Group, Heading, NavigationRow, SearchField, State, styles } from "./ui";

const headings = {
  views: "Browse",
  lists: "Lists",
  projects: "Projects",
  archive: "Archive",
} as const;
/** What a pull rereads on a Tasks page. */
const taskReads = ["tasks"];
export function TasksHub({
  mode,
  browser,
}: {
  mode: "views" | "lists" | "projects" | "archive";
  browser?: {
    params: URLSearchParams;
    onStatus: (status: string) => void;
    open: (kind: "list" | "project", record: TaskProject | TaskList) => void;
  };
}) {
  const t = useTheme();
  const titled = useShellTitle();
  const _sidebar = useShellSidebar();
  const headerInset = useWorkspaceHeaderInset();
  const room = useHeaderRoom();
  const refresh = usePageRefresh(taskReads);
  const bottom = useWorkspaceListPadding();
  const api = useTaskApi();
  const resources = useTaskResources();
  const action = useTaskAction();
  const { search, setSearch } = useTaskSearch();
  const lists = resources.lists.data ?? [];
  const projects = resources.projects.data ?? [];
  const preferences = resources.settings.data?.preferences;
  const [nativeStatus, setNativeStatus] = useState<ProjectStatus>("active");
  const status = (browser?.params.get("containerStatus") as ProjectStatus) || nativeStatus;
  const setStatus = (value: ProjectStatus) =>
    browser ? browser.onStatus(value) : setNativeStatus(value);
  const filtered =
    mode === "views"
      ? []
      : browser
        ? selectTaskContainers(mode, lists, projects, browser.params).map(
            (record): ContainerRow =>
              "listId" in record ? { kind: "project", record } : { kind: "list", record },
          )
        : containerDirectory({
            mode,
            status,
            search,
            sort: preferences?.taskContainerSort,
            lists,
            projects,
          });
  // Counts are facts about loaded data; a pending or failed read shows the bare label, not "0".
  const statusCounts =
    resources.lists.data && resources.projects.data ? projectStatusCounts(lists, projects) : null;
  const { pinned: pinnedRows, directory: directoryRows } = partitionPinned(
    filtered,
    mode === "archive" ? undefined : preferences,
  );
  const go = (title: string, scope: TaskScope) => {
    const address = Platform.OS === "web" && browserScopeHref(scope);
    if (address) router.push(address as Href);
    else router.push({ pathname: "/task-browser", params: { title, ...scope } });
  };
  // A row opens and counts one scope, so its count is the total of the list it opens (before
  // any search narrows that list).
  const scopeOf = (row: ContainerRow) => containerScope(row, mode === "archive");
  const openContainer = (kind: "list" | "project", record: TaskList | TaskProject) =>
    browser
      ? browser.open(kind, record)
      : go(record.name, scopeOf({ kind, record } as ContainerRow));
  const pin = (kind: "list" | "project", id: string) => {
    if (!resources.settings.data) return;
    const key = kind === "list" ? "pinnedListIds" : "pinnedProjectIds";
    const values = resources.settings.data.preferences[key];
    void action.run(
      "Updating pin…",
      () =>
        api.updateWorkspaceSettings("tasks", {
          expectedRevision: resources.settings.data?.revision ?? 0,
          preferences: {
            [key]: values.includes(id) ? values.filter((value) => value !== id) : [...values, id],
          },
        }),
      undefined,
      undefined,
      () => ({
        message: `${kind === "list" ? "List" : "Project"} ${values.includes(id) ? "unpinned" : "pinned"}`,
      }),
    );
  };
  const browse: { label: string; icon: IconName; view: keyof typeof browseScopes }[] = [
    // The browser's To-do opens on the Inbox, so today's tasks need a way in.
    ...(Platform.OS === "web"
      ? [{ label: "Today", icon: "today" as const, view: "today" as const }]
      : []),
    { label: "All tasks & reminders", icon: "views", view: "all" },
    { label: "Upcoming", icon: "clock", view: "upcoming" },
    { label: "Scheduled", icon: "calendar", view: "scheduled" },
    { label: "Reminders", icon: "attention", view: "reminders" },
    { label: "Tasks", icon: "tasks", view: "tasks" },
    { label: "Trash", icon: "trash", view: "trash" },
    { label: "History", icon: "history", view: "history" },
  ];
  const searching = mode === "views" && !!search.trim();
  // Browse reads its seven totals here; a list or project row reads its own, so a long
  // directory asks only for the rows it has drawn.
  const totals = useItemCounts(
    mode === "views" && !searching ? browse.map(({ view }) => browseScopes[view]) : [],
  );
  // Coming back to a directory re-reads the counts on screen, and the lists and projects the
  // Archive count is taken from, so they follow changes made elsewhere. The first focus is the
  // mount, whose reads are already under way.
  const client = useQueryClient();
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current)
        for (const key of ["count", "lists", "projects"])
          void client.refetchQueries({ queryKey: ["tasks", key], type: "active" });
      focused.current = true;
    }, [client]),
  );
  const links: {
    label: string;
    icon: IconName;
    count?: number;
    unit?: string;
    press: () => void;
  }[] = [
    ...browse.map(({ label, icon, view }, index) => ({
      label,
      icon,
      count: totals[index],
      press: () => go(label, browseScopes[view]),
    })),
    {
      label: "Archive",
      icon: "archive",
      // Archive lists containers, so it counts them, and only once both directories are read.
      unit: "container",
      count:
        resources.lists.data && resources.projects.data
          ? containerDirectory({ mode: "archive", search: "", lists, projects }).length
          : undefined,
      press: () => router.push({ pathname: "/task-containers", params: { mode: "archive" } }),
    },
  ];
  const loading =
    resources.lists.isPending || resources.projects.isPending || resources.settings.isPending;
  const failed =
    resources.lists.isError || resources.projects.isError || resources.settings.isError;
  if (searching) return <TaskListScreen title="Search" scope={{ view: "all" }} />;
  return (
    <View collapsable={false} style={{ flex: 1, backgroundColor: t.canvas, ...room.up }}>
      <FlatList
        style={room.clear}
        {...room.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={dragDismissMode()}
        contentContainerStyle={{
          padding: spacing.page,
          paddingTop: headerInset + room.top + spacing.page,
          paddingBottom: bottom,
        }}
        refreshControl={<PageRefreshIndicator refresh={refresh} offset={headerInset + room.top} />}
        data={directoryRows}
        keyExtractor={(item) => `${item.kind}:${item.record.id}`}
        ListHeaderComponent={
          <>
            <PageRefreshMark refreshing={refresh.refreshing} top={-spacing.page} />
            <PageProblems />
            {titled && mode !== "archive" ? null : <Heading>{headings[mode]}</Heading>}
            {mode === "archive" && (
              <SearchField
                accessibilityLabel="Search Archive"
                placeholder="Search Archive"
                placeholderTextColor={t.secondary}
                value={search}
                onChangeText={setSearch}
              />
            )}

            {mode === "views" && (
              <>
                <View style={{ gap: spacing.md, marginBottom: spacing.lg }}>
                  <TasksDecisions />
                </View>
                <View style={{ marginBottom: spacing.xl }}>
                  <Group>
                    <NavigationRow
                      label="Plan your week"
                      icon="calendar"
                      onPress={() => router.push("/tasks/plan")}
                    />
                    <NavigationRow
                      label="Habits"
                      icon="refresh"
                      onPress={() => router.navigate("/tasks/habits")}
                    />
                    <NavigationRow
                      label="Goals"
                      icon="target"
                      onPress={() => router.navigate("/tasks/goals")}
                    />
                    <NavigationRow
                      label="Progress"
                      icon="history"
                      onPress={() => openProgress("tasks")}
                    />
                  </Group>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{
                    flexGrow: 1,
                    gap: spacing.md,
                    paddingBottom: spacing.xl,
                  }}
                >
                  {links
                    .filter((link) => ["Upcoming", "History"].includes(link.label))
                    .map((link) => (
                      <Pressable
                        key={link.label}
                        accessibilityRole="button"
                        accessibilityLabel={link.label}
                        accessibilityValue={
                          link.count === undefined ? undefined : { text: itemCount(link.count) }
                          // Only Upcoming and History are cards, and both count items.
                        }
                        onPress={link.press}
                        style={({ pressed }) => ({
                          // On a phone the two cards reach the edge that the rows below reach.
                          flexGrow: 1,
                          flexBasis: 160,
                          maxWidth: 240,
                          minHeight: 104,
                          padding: spacing.lg,
                          gap: spacing.md,
                          borderRadius: radius.panel,
                          backgroundColor: t.surface,
                          opacity: pressed ? 0.6 : 1,
                        })}
                      >
                        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                          <Icon name={link.icon} size={24} color={workspaceColor(t, "tasks")} />
                          {link.count !== undefined && (
                            <Text style={{ color: t.secondary, fontSize: 17 }}>
                              {link.count.toLocaleString("en-US")}
                            </Text>
                          )}
                        </View>
                        <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>
                          {link.label}
                        </Text>
                        <Text style={{ color: t.secondary, fontSize: 13 }}>
                          {link.label === "Upcoming"
                            ? "Due or planned after today"
                            : link.label === "Scheduled"
                              ? "Tasks with reserved time"
                              : "Completed & cancelled"}
                        </Text>
                      </Pressable>
                    ))}
                </ScrollView>
                {[
                  {
                    title: "Task views",
                    labels: ["Today", "All tasks & reminders", "Tasks", "Reminders", "Scheduled"],
                  },
                  { title: "Storage", labels: ["Archive", "Trash"] },
                ].map((group) => (
                  <View key={group.title} style={{ marginBottom: spacing.xl }}>
                    <Text
                      accessibilityRole="header"
                      style={{
                        color: t.secondary,
                        fontSize: 13,
                        marginHorizontal: spacing.lg,
                        marginBottom: spacing.sm,
                      }}
                    >
                      {group.title}
                    </Text>
                    <Group>
                      {group.labels.map((label) => {
                        const link = links.find((item) => item.label === label);
                        return link ? <CountRow key={label} {...link} /> : null;
                      })}
                    </Group>
                  </View>
                ))}
                <SharedProjectsSection />
                <Text
                  accessibilityRole="header"
                  style={{
                    color: t.secondary,
                    fontSize: 13,
                    marginHorizontal: spacing.lg,
                    marginBottom: spacing.sm,
                  }}
                >
                  Preferences
                </Text>
                <Group>
                  <NavigationRow
                    label="Task preferences"
                    icon="settings"
                    onPress={() => router.push("/task-preferences")}
                  />
                </Group>
              </>
            )}
            {mode === "projects" && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: spacing.sm, paddingBottom: spacing.lg }}
              >
                {projectStatuses.map(({ value, label }) => (
                  <FilterChip
                    key={value}
                    label={statusCounts ? `${label} · ${statusCounts[value]}` : label}
                    selected={status === value}
                    color={workspaceColor(t, "tasks")}
                    onPress={() => setStatus(value)}
                  />
                ))}
              </ScrollView>
            )}
            {mode === "projects" && status === "active" && !browser && <SharedProjectsSection />}
            {(mode === "lists" || mode === "projects") && (
              <PinnedContainers
                kind={mode === "lists" ? "list" : "project"}
                items={pinnedRows.map(({ record }) => record)}
                disabled={action.pending || !preferences}
                onPin={(record) => pin(mode === "lists" ? "list" : "project", record.id)}
                onEdit={(record) =>
                  router.push({
                    pathname: "/task-container",
                    params: { kind: mode === "lists" ? "list" : "project", id: record.id },
                  })
                }
                loading={resources.settings.isPending}
                onRetry={
                  resources.settings.isError
                    ? () => {
                        void resources.settings.refetch();
                      }
                    : undefined
                }
                onOpen={(record) => openContainer(mode === "lists" ? "list" : "project", record)}
                scopeOf={(record) =>
                  scopeOf({ kind: mode === "lists" ? "list" : "project", record } as ContainerRow)
                }
              />
            )}
          </>
        }
        ListEmptyComponent={
          mode === "views" || (pinnedRows.length > 0 && directoryRows.length === 0) ? undefined : (
            <State
              loading={loading}
              retry={
                failed
                  ? () => {
                      void resources.lists.refetch();
                      void resources.projects.refetch();
                      void resources.settings.refetch();
                    }
                  : undefined
              }
              empty={
                mode === "projects"
                  ? projectEmptyMessage(status, search)
                  : mode === "archive"
                    ? search.trim()
                      ? "Nothing in Archive matches."
                      : "Archive is empty."
                    : "No matching lists."
              }
            />
          )
        }
        renderItem={({ item: { kind, record }, index }) => {
          const pinned = (
            kind === "list" ? preferences?.pinnedListIds : preferences?.pinnedProjectIds
          )?.includes(record.id);
          const props = {
            first: index === 0,
            last: index === directoryRows.length - 1,
            pinned: !!pinned,
            scope: scopeOf({ kind, record } as ContainerRow),
            disabled: action.pending || !preferences || mode === "archive",
            onOpen: () => openContainer(kind, record),
            onPin: () => pin(kind, record.id),
            onEdit: () =>
              router.push({ pathname: "/task-container", params: { kind, id: record.id } }),
          };
          return kind === "list" ? (
            <ListRow {...props} record={record as TaskList} />
          ) : (
            <ProjectRow
              {...props}
              record={record as TaskProject}
              listName={lists.find((list) => list.id === (record as TaskProject).listId)?.name}
            />
          );
        }}
      />
    </View>
  );
}
/**
 * A Browse destination with its item count before the chevron. The count is the row's value,
 * so a screen reader hears "Trash, 2 items" while the label stays the destination's name.
 */
function CountRow({
  label,
  icon,
  count,
  unit,
  press,
}: {
  label: string;
  icon: IconName;
  count?: number;
  /** What the count counts when it is not items: Archive counts containers. */
  unit?: string;
  press: () => void;
}) {
  const t = useTheme();
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={count === undefined ? undefined : { text: itemCount(count, unit) }}
      onPress={press}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} color={t.secondary} size={22} />
      <SettingLabel>{label}</SettingLabel>
      {count !== undefined && <SettingValue>{count.toLocaleString("en-US")}</SettingValue>}
      <Chevron />
    </RowPressable>
  );
}
