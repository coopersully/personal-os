import type {
  TaskList,
  TasksWorkspacePreferences,
  TaskWorkspaceItem,
  TaskWorkspaceQuery,
} from "@personal-os/domain";
import { useInfiniteQuery } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { FlatList, Platform, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { editorActionsOptions } from "../../components/editor-header";
import { PageProblems } from "../../components/feedback-places";
import { FloatingAdd } from "../../components/floating-add";
import { useHeaderRoom } from "../../components/header-room";
import { dragDismissMode } from "../../components/keyboard-dismiss";
import { Modal } from "../../components/modal";
import {
  PageRefreshIndicator,
  PageRefreshMark,
  usePageRefresh,
} from "../../components/page-refresh";
import { hasPictures } from "../../components/picture-chrome";
import { isReadFailureOwned } from "../../components/read-feedback-scope";
import { RoundButton } from "../../components/round-button";
import { SheetHeader } from "../../components/sheet-header";
import { useWorkspaceListPadding } from "../../components/workspace-clearance";
import { useWorkspaceHeaderInset } from "../../components/workspace-header-inset";
import { useShownInterval } from "../../navigation/shown";
import { entityDictionary } from "../../product/entities";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { usePeople, useSharedProject, useSharedProjectNames } from "../sharing/data";
import { ProjectShareBar } from "../sharing/project-bar";
import { ActiveFilters } from "./active-filters";
import { useContainerActions } from "./container-actions";
import { projectAcceptsNewWork, projectDisplayNames } from "./container-directory";
import { useContainerOption } from "./container-options";
import {
  actWithUndo,
  errorMessage,
  type ItemAction,
  isOpen,
  itemKey,
  uniqueItems,
  useTaskAction,
  useTaskApi,
  useTaskResources,
  useTaskSearch,
} from "./data";
import { DateField } from "./date-field";
import {
  type DateShortcut,
  dateShortcuts,
  identifyShortcut,
  shortcutBounds,
} from "./date-shortcuts";
import { useItemActions } from "./item-actions";
import { viewStatus } from "./navigation-counts";
import { OptionsMenu } from "./options-menu";
import { PageTitle } from "./page-parts";
import { formatTargetDate, itemCount } from "./presentation";
import { SearchableChoice } from "./searchable-choice";
import { useTaskCompletion } from "./task-completion";
import { TaskRow } from "./task-row";
import {
  Action,
  Choice,
  confirm,
  Field,
  FormBody,
  Heading,
  SearchField,
  Section,
  State,
  styles,
} from "./ui";
import { buildViewOptions, taskOptionLabel } from "./view-options";

/** What a pull rereads on a Tasks page. */
const taskReads = ["tasks"];
export function TaskListScreen({
  title,
  scope,
  standalone = false,
  initialFilters = {},
  lead,
  browser,
}: {
  title: string;
  scope: Partial<TaskWorkspaceQuery>;
  standalone?: boolean;
  initialFilters?: Partial<TaskWorkspaceQuery>;
  /** Shown between the title and the list, except while searching. */
  lead?: ReactNode;
  browser?: {
    setFilters: (filters: Partial<TaskWorkspaceQuery>) => void;
    open: (item: TaskWorkspaceItem, index: number) => void;
    /**
     * The row a record was opened from, taken once when the list is shown again, so keyboard
     * focus returns to it, or to the row now in its place when the record left the list.
     */
    takeFocusReturn?: () => { key: string; index: number } | null;
    details?: TasksWorkspacePreferences["taskRowDetails"] | undefined;
    defaultStatus?: TaskWorkspaceQuery["status"];
  };
}) {
  const t = useTheme();
  const headerInset = useWorkspaceHeaderInset();
  const room = useHeaderRoom();
  const refresh = usePageRefresh(taskReads);
  const bottom = useWorkspaceListPadding();
  const api = useTaskApi();
  const { state } = useAuth();
  const timeZone = state.user?.planningTimezone ?? "UTC";
  const resources = useTaskResources();
  const { search, setSearch } = useTaskSearch();
  const [debounced, setDebounced] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const [localFilters, setLocalFilters] = useState<Partial<TaskWorkspaceQuery>>(initialFilters);
  const filters = browser ? initialFilters : localFilters;
  function setFilters(
    update:
      | Partial<TaskWorkspaceQuery>
      | ((previous: Partial<TaskWorkspaceQuery>) => Partial<TaskWorkspaceQuery>),
  ) {
    if (browser) browser.setFilters(typeof update === "function" ? update(filters) : update);
    else setLocalFilters(update);
  }
  const [showFilters, setShowFilters] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const action = useTaskAction();
  // One task's completion follows the shared contract from the container it was listed in;
  // reminders, reopening and multi-select keep the revision-guarded batch with Undo.
  const completion = useTaskCompletion({
    origin: scope.projectId
      ? {
          view: "project",
          projectId: scope.projectId,
          ...(scope.listId ? { listId: scope.listId } : {}),
        }
      : scope.listId
        ? { view: "list", listId: scope.listId }
        : { view: "tasks" },
  });
  const preferences = resources.settings.data?.preferences;
  const lifecycleView = scope.view === "history" || scope.view === "trash";
  // "Include archived in search" widens a search to finished items, and to items in archived
  // Lists and archived or finished Projects, unless the destination or the person has already chosen a status.
  const widenSearch =
    !!debounced &&
    !!preferences?.includeArchivedInSearch &&
    !lifecycleView &&
    !scope.status &&
    !filters.status;
  const query = {
    ...scope,
    sort: scope.sort ?? preferences?.taskSort ?? "default",
    group: scope.group ?? preferences?.taskGroup ?? "none",
    status:
      scope.status ??
      (browser
        ? browser.defaultStatus
        : widenSearch
          ? ("all" as const)
          : viewStatus(scope, preferences?.showCompletedTasks)),
    ...filters,
    // The field keeps the space someone has just typed. A tag never ends with one.
    ...(filters.tag ? { tag: filters.tag.trim() } : {}),
    // Lists and projects only hold tasks; narrowing by one never returns reminders.
    ...(filters.listId || filters.projectId ? { kind: "task" as const } : {}),
    ...(debounced ? { query: debounced } : {}),
  };
  // A list or project browser keeps its own scope, and reminders have no container.
  const containerFilters = !scope.listId && !scope.projectId && scope.kind !== "reminder";
  const containerOption = useContainerOption();
  const scopeRecord = scope.projectId
    ? resources.projects.data?.find((row) => row.id === scope.projectId)
    : resources.lists.data?.find((row) => row.id === scope.listId);
  const listChoices = (resources.lists.data ?? []).filter(
    (row) => !row.deletedAt && row.availability === "active",
  );
  const projectChoices = (resources.projects.data ?? []).filter(
    (row) =>
      !row.deletedAt &&
      row.availability === "active" &&
      listChoices.some((list) => list.id === row.listId) &&
      (!filters.listId || row.listId === filters.listId),
  );
  // Choices are offered only once both reads have answered, never from a partial directory.
  const containersReady = !!resources.lists.data && !!resources.projects.data;
  const directoryError = resources.lists.isError || resources.projects.isError;
  const containersFailed = !containersReady && directoryError;
  // A refresh that fails over a directory already read keeps those choices usable and offers
  // the retry; the query cache reports each failed read as one Sonner error.
  // A selection that is no longer offered stays in its row, named as its chip names it.
  // The row and its chip name a selection from this one place: the record's name when the
  // directory has it (archived and trashed included), otherwise "Unavailable".
  const selectedList = resources.lists.data?.find((row) => row.id === filters.listId);
  const projectNames = projectDisplayNames(
    resources.lists.data ?? [],
    resources.projects.data ?? [],
  );
  const selectedProject = resources.projects.data?.find((row) => row.id === filters.projectId);
  const selectedNames = {
    listId: filters.listId ? (selectedList?.name ?? "Unavailable") : undefined,
    projectId: filters.projectId
      ? (projectNames.get(filters.projectId) ?? "Unavailable")
      : undefined,
  };
  // A selection that is not on offer, or cannot be read, still appears as the row's value.
  const currentChoice = (key: "listId" | "projectId", offered: { id: string }[]) => {
    const value = filters[key];
    const label = selectedNames[key];
    return value && label && !offered.some((row) => row.id === value)
      ? [{ value, label, plain: true }]
      : [];
  };
  const anyContainer = (label: string) => ({
    value: "",
    label: containersFailed ? "Unavailable" : label,
    plain: true,
  });
  const dueShortcut = identifyShortcut(
    { after: filters.dueAfter, before: filters.dueBefore },
    timeZone,
  );
  const menuChoices = buildViewOptions(query, scope);
  const scopedProject = resources.projects.data?.find((row) => row.id === scope.projectId);
  const scopedList = resources.lists.data?.find((row) => row.id === scopedProject?.listId);
  // A Project someone shared with you lives in their nohmi, so it is never in your own
  // directory; while you are a member it accepts new work.
  const sharedProject = useSharedProject(scope.projectId);
  const joinedProject = sharedProject?.access === "member" ? sharedProject : undefined;
  const people = usePeople();
  // Until the project and its list are known, capture stays hidden rather than offered wrongly.
  const closedProject =
    !!scope.projectId &&
    !joinedProject &&
    !(scopedProject && scopedList && projectAcceptsNewWork(scopedProject, scopedList));
  // An archived List, opened from the archive, is read-only like a closed Project.
  const closedList =
    !!scope.listId &&
    !scope.projectId &&
    !resources.lists.data?.some(
      (row) => row.id === scope.listId && row.availability === "active" && !row.deletedAt,
    );
  const identity = JSON.stringify(query);
  // biome-ignore lint/correctness/useExhaustiveDependencies: selection belongs to this exact query scope.
  useEffect(() => {
    setSelected([]);
  }, [identity]);
  const page = useInfiniteQuery({
    queryKey: ["tasks", "workspace", query],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.listTaskWorkspace({ ...query, cursor: pageParam, limit: 30 }),
    refetchInterval: useShownInterval(query.sort === "auto" ? 60_000 : false),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  // Outside a list or project the server leaves archived containers out of every status but
  // Archived, so a widened search reads them separately and lists them after the other matches.
  const searchArchived =
    widenSearch && !query.listId && !query.projectId && query.kind !== "reminder";
  const archivedQuery = { ...query, status: "archived" as const };
  const archivedPage = useInfiniteQuery({
    queryKey: ["tasks", "workspace", archivedQuery],
    enabled: searchArchived,
    // Reported below, so two failed reads of one search raise one Sonner error, not two.
    meta: { scopedReadFeedback: true },
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.listTaskWorkspace({ ...archivedQuery, cursor: pageParam, limit: 30 }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const archivedFailed = searchArchived && archivedPage.isError;
  // Seeded from the cache so a remount does not report a failure that was already reported.
  const reportedArchivedError = useRef(archivedPage.errorUpdatedAt);
  const { errorUpdatedAt: archivedErrorAt, error: archivedError } = archivedPage;
  const mainSettled = !page.isFetching;
  const mainFailed = page.isError;
  useEffect(() => {
    // Once the main read settles: its own failure already raised the error for this search.
    if (!archivedFailed || !mainSettled || reportedArchivedError.current === archivedErrorAt)
      return;
    reportedArchivedError.current = archivedErrorAt;
    if (!mainFailed && !isReadFailureOwned(archivedError))
      actionToast(errorMessage(archivedError)).error();
  }, [archivedFailed, mainSettled, mainFailed, archivedErrorAt, archivedError]);
  const matches = uniqueItems(page.data?.pages.flatMap((result) => result.items) ?? []);
  // Archived matches follow the complete set of other matches, never interleave with a page.
  const archivedMatches =
    searchArchived && page.data && !page.hasNextPage
      ? uniqueItems(archivedPage.data?.pages.flatMap((result) => result.items) ?? []).filter(
          (item) => !matches.some((match) => itemKey(match) === itemKey(item)),
        )
      : [];
  const items = [...matches, ...archivedMatches];
  // A selected item the loaded results no longer list leaves the selection, so a stale key
  // can neither count toward the limit of 100 nor hide the way to cancel.
  const listed = items.map(itemKey).join("\n");
  const settled = !!page.data;
  useEffect(() => {
    if (!settled) return;
    const keys = new Set(listed.split("\n"));
    setSelected((current) =>
      current.every((key) => keys.has(key)) ? current : current.filter((key) => keys.has(key)),
    );
  }, [listed, settled]);
  const openRows = useRef(new Map<string, { focus?: () => void }>());
  const takeFocusReturn = browser?.takeFocusReturn;
  useEffect(() => {
    if (!settled || Platform.OS !== "web" || !takeFocusReturn) return;
    const target = takeFocusReturn();
    if (!target) return;
    const keys = listed.split("\n").filter(Boolean);
    const key = keys.includes(target.key)
      ? target.key
      : keys[Math.min(target.index, keys.length - 1)];
    if (key) openRows.current.get(key)?.focus?.();
  }, [settled, takeFocusReturn, listed]);
  const archivedStart = archivedMatches.length ? matches.length : -1;
  const total =
    page.data && (!searchArchived || archivedPage.data || archivedFailed)
      ? page.data.pages[0].total + (searchArchived ? (archivedPage.data?.pages[0].total ?? 0) : 0)
      : null;
  const more = page.hasNextPage
    ? page
    : searchArchived && archivedPage.hasNextPage
      ? archivedPage
      : null;
  const listNames = new Map((resources.lists.data ?? []).map((row) => [row.id, row.name]));
  // A task assigned to you from someone else's Project names that Project, not their List.
  const sharedNames = useSharedProjectNames();
  const without = (current: Partial<TaskWorkspaceQuery>, keys: (keyof TaskWorkspaceQuery)[]) => {
    const next = { ...current };
    for (const key of keys) delete next[key];
    return next;
  };
  const updateFilter = (key: keyof TaskWorkspaceQuery, value: string) =>
    setFilters((current) => ({
      // A due state such as Overdue or No due date replaces a due-date range, and a range
      // picked by hand replaces a due state, as on the web.
      ...(key === "due" && value && value !== "any"
        ? without(current, ["dueAfter", "dueBefore"])
        : (key === "dueAfter" || key === "dueBefore") && value
          ? without(current, ["due"])
          : current),
      [key]: value || undefined,
    }));
  const chooseContainer = (key: "listId" | "projectId", value: string) =>
    setFilters((current) => ({
      // A project from another list is dropped, one in the chosen list stays; a container
      // makes the Type filter moot.
      ...without(current, [
        key,
        ...(key === "listId" && !(value && selectedProject?.listId === value)
          ? (["projectId"] as const)
          : []),
        ...(value ? (["kind"] as const) : []),
      ]),
      ...(value ? { [key]: value } : {}),
    }));
  const chooseDueShortcut = (shortcut: DateShortcut) => {
    const { after, before } = shortcutBounds(shortcut, timeZone);
    setFilters((current) => ({
      // A shortcut is a whole-day range; it replaces a due state it would contradict.
      ...without(current, [
        "dueAfter",
        "dueBefore",
        ...(shortcut === "any" ? [] : (["due"] as const)),
      ]),
      ...(after && before ? { dueAfter: after, dueBefore: before } : {}),
    }));
  };
  const reminders = scope.kind === "reminder";
  const addLabel = reminders ? "Add reminder" : "Add task";
  const add = () =>
    router.push({
      pathname: hasPictures && !reminders ? "/task-new" : "/task-editor",
      params: {
        kind: reminders ? "reminder" : "task",
        listId: scope.listId ?? joinedProject?.listId,
        projectId: scope.projectId,
      },
    });
  const edit = (item: TaskWorkspaceItem, index: number) =>
    browser
      ? browser.open(item, index)
      : router.push({
          pathname: "/task-editor",
          params: {
            id: item.record.id,
            kind: item.kind,
            readOnly: item.readOnly ? "1" : "0",
            deleted: item.deletedAt ? "1" : "0",
          },
        });
  const perform = (records: TaskWorkspaceItem[], operation: ItemAction) => {
    const [single] = records;
    if (operation === "complete" && records.length === 1 && single?.kind === "task") {
      void completion.complete(single.record).then((result) => {
        if (result?.kind === "completed")
          setSelected((current) => current.filter((key) => key !== itemKey(single)));
      });
      return;
    }
    const outcome = {
      complete: "completed",
      reopen: "reopened",
      cancel: "cancelled",
      trash: "moved to Trash",
      restore: "restored",
    }[operation];
    const execute = () =>
      void action.run(
        "Updating…",
        async () => {
          const failed: string[] = [];
          const receipts: Awaited<ReturnType<typeof actWithUndo>>[] = [];
          for (const item of records) {
            try {
              receipts.push(await actWithUndo(api, item, operation));
            } catch {
              failed.push(itemKey(item));
            }
          }
          if (!receipts.length) throw new Error("No updates confirmed");
          return { failed, receipts };
        },
        ({ failed }) => setSelected(failed),
        undefined,
        ({ failed }) => ({
          message: failed.length
            ? `${records.length - failed.length} ${outcome}; ${failed.length} not confirmed. Refresh before retrying.`
            : `${records.length} ${outcome}`,
          error: failed.length > 0,
        }),
        async ({ receipts }) => {
          const results = await Promise.allSettled(receipts.map((receipt) => receipt.undo()));
          if (results.some((result) => result.status === "rejected"))
            throw new Error("Undo not confirmed");
        },
      );
    if (operation === "trash")
      confirm(
        "Move to Trash?",
        `${records.length} item${records.length === 1 ? "" : "s"}. You can restore them from Trash.`,
        execute,
        true,
      );
    else execute();
  };
  const itemActions = useItemActions(
    (item) => perform([item], "complete"),
    action.pending || completion.pending,
  );
  // The selection is what is still listed: a refresh that drops a row drops it from the count
  // and the actions together.
  const selectedItems = items.filter((item) => selected.includes(itemKey(item)));
  // Select all takes the loaded items that can change, up to the selection limit of 100; a
  // read-only item would block each action.
  const selectable = items
    .filter((item) => !item.readOnly)
    .slice(0, 100)
    .map(itemKey);
  const allSelected =
    selectedItems.length === selectable.length && selectable.every((key) => selected.includes(key));
  const canAct = selectedItems.length > 0 && selectedItems.every((item) => !item.readOnly);
  const optionsMenu = (
    <OptionsMenu
      choices={menuChoices}
      onChange={updateFilter}
      onAdvanced={() => setShowFilters(true)}
      onReset={() => {
        setFilters(browser ? {} : initialFilters);
        setSearch("");
      }}
    />
  );
  // On iPhone a pushed list keeps its tools in the header's "…", so the page is only its rows.
  const inHeader = hasPictures && standalone;
  const containerActions = useContainerActions(
    "list",
    scope.projectId ? undefined : (scopeRecord as TaskList | undefined),
  );
  const summary = (
    <Text style={{ color: t.secondary, marginRight: "auto" }}>
      {total === null ? "" : itemCount(total)}
      {` · ${menuChoices.find((choice) => choice.key === "sort")?.options.find((option) => option.value === query.sort)?.label ?? "Recommended"}`}
      {query.group && query.group !== "none"
        ? ` · Grouped by ${taskOptionLabel(query.group).toLowerCase()}`
        : ""}
    </Text>
  );
  const plainHeader = (
    <>
      {inHeader ? (
        <View style={{ marginBottom: spacing.md }}>
          <PageTitle title={title} />
        </View>
      ) : (
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            justifyContent: "space-between",
            marginBottom: spacing.md,
          }}
        >
          <View style={{ flex: 1 }}>
            <Heading
              compact
              icon={
                scope.projectId
                  ? scopeRecord
                    ? containerOption("project", scopeRecord).icon
                    : entityDictionary.project.icon
                  : scope.listId
                    ? scopeRecord
                      ? containerOption("list", scopeRecord).icon
                      : entityDictionary.list.icon
                    : undefined
              }
            >
              {title}
            </Heading>
          </View>
          <View>{optionsMenu}</View>
        </View>
      )}
      {!search.trim() && lead}
      {scope.projectId && (
        <ProjectShareBar projectId={scope.projectId} canShare={!closedProject && !!scopedProject} />
      )}
      {scopedProject && (scopedProject.why || scopedProject.targetDate) && (
        <View style={{ gap: spacing.xs, marginBottom: spacing.md }}>
          {!!scopedProject.why && (
            <Text numberOfLines={3} style={{ color: t.secondary, fontSize: 15 }}>
              {scopedProject.why}
            </Text>
          )}
          {!!scopedProject.targetDate && (
            <Text style={{ color: t.secondary, fontSize: 13 }}>
              Target {formatTargetDate(scopedProject.targetDate)}
            </Text>
          )}
        </View>
      )}
      <ActiveFilters
        filters={filters}
        choices={menuChoices}
        search={search}
        names={selectedNames}
        onRemove={(keys) => setFilters((current) => without(current, keys))}
        onClearSearch={() => setSearch("")}
        onClear={() => {
          setFilters({});
          setSearch("");
        }}
      />
      {standalone && (!inHeader || findOpen || !!search) && (
        <SearchField
          autoFocus={inHeader}
          accessibilityLabel="Search tasks"
          placeholder="Search tasks"
          placeholderTextColor={t.secondary}
          value={search}
          onChangeText={setSearch}
        />
      )}
      {!inHeader && <View style={[styles.toolbar, { marginBottom: spacing.md }]}>{summary}</View>}
      {selectedItems.length > 0 && (
        <Section>
          <View style={styles.toolbar}>
            <Text style={{ color: t.ink, padding: 12 }}>{selectedItems.length} selected</Text>
            <Action label="Cancel" onPress={() => setSelected([])} />
            {selectable.length > 0 && !allSelected && (
              <Action
                label="Select all"
                disabled={action.pending || completion.pending}
                onPress={() => setSelected(selectable)}
              />
            )}
            {canAct && (
              <>
                {selectedItems.every((item) => !item.deletedAt && isOpen(item)) && (
                  <Action
                    label="Complete"
                    disabled={action.pending || completion.pending}
                    onPress={() => perform(selectedItems, "complete")}
                  />
                )}
                {selectedItems.every((item) => !item.deletedAt && !isOpen(item)) && (
                  <Action
                    label="Reopen"
                    disabled={action.pending || completion.pending}
                    onPress={() => perform(selectedItems, "reopen")}
                  />
                )}
                {selectedItems.every((item) => !!item.deletedAt) ? (
                  <Action
                    label="Restore"
                    disabled={action.pending || completion.pending}
                    onPress={() => perform(selectedItems, "restore")}
                  />
                ) : (
                  selectedItems.every((item) => !item.deletedAt) && (
                    <Action
                      label="Trash"
                      destructive
                      disabled={action.pending || completion.pending}
                      onPress={() => perform(selectedItems, "trash")}
                    />
                  )
                )}
              </>
            )}
          </View>
        </Section>
      )}
    </>
  );
  return (
    <View collapsable={false} style={{ flex: 1, backgroundColor: t.canvas, ...room.up }}>
      {inHeader && (
        <Stack.Screen
          options={{
            title: "",
            ...editorActionsOptions(
              `Actions for ${title}`,
              [
                {
                  id: "search",
                  label: "Search",
                  icon: "search",
                  onPress: () => setFindOpen(true),
                },
                {
                  id: "arrange",
                  label: "Sort and filter",
                  icon: "views",
                  onPress: () => setShowFilters(true),
                },
                ...(selectable.length > 0 && !selectedItems.length
                  ? [
                      {
                        id: "select",
                        label: "Select all",
                        icon: "check" as const,
                        onPress: () => setSelected(selectable),
                      },
                    ]
                  : []),
                ...containerActions,
              ],
              t,
            ),
          }}
        />
      )}
      <FlatList
        style={room.clear}
        data={items}
        keyExtractor={itemKey}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={dragDismissMode()}
        {...room.scroll}
        contentContainerStyle={{
          paddingHorizontal: spacing.page,
          paddingTop: headerInset + room.top + spacing.page,
          paddingBottom: bottom,
        }}
        refreshControl={<PageRefreshIndicator refresh={refresh} offset={headerInset + room.top} />}
        ListHeaderComponent={
          <View>
            <PageRefreshMark refreshing={refresh.refreshing} top={-spacing.page} />
            <PageProblems />
            {plainHeader}
          </View>
        }
        ListEmptyComponent={
          <State
            loading={page.isPending || (searchArchived && archivedPage.isPending)}
            retry={
              page.isError || archivedFailed
                ? () => {
                    if (page.isError) void page.refetch();
                    if (archivedFailed) void archivedPage.refetch();
                  }
                : undefined
            }
            empty={
              debounced || Object.keys(filters).length
                ? "No matches. Adjust your filters or search."
                : scope.view === "trash"
                  ? "Trash is empty."
                  : "Nothing needs you here."
            }
          />
        }
        renderItem={({ item, index }) => {
          const marked = selected.includes(itemKey(item));
          const done = !isOpen(item);
          const groupTitle =
            query.group === "list"
              ? resources.lists.data?.find((list) => list.id === item.groupKey)?.name
              : query.group === "project"
                ? projectNames.get(item.groupKey)
                : item.groupKey;
          const toggle = () =>
            setSelected((keys) =>
              keys.includes(itemKey(item))
                ? keys.filter((key) => key !== itemKey(item))
                : keys.length < 100
                  ? [...keys, itemKey(item)]
                  : keys,
            );
          // A group or the archived section starts a new rounded block of rows.
          const starts = (at: number) =>
            at === 0 ||
            at === archivedStart ||
            (query.group !== "none" && items[at - 1].groupKey !== items[at].groupKey);
          const task = item.kind === "task" ? item.record : null;
          return (
            <View>
              {index === archivedStart && (
                <Text
                  accessibilityRole="header"
                  style={{ color: t.secondary, marginTop: 16, marginBottom: 8 }}
                >
                  In archived or finished lists and projects
                </Text>
              )}
              {query.group !== "none" && starts(index) && (
                <Text
                  accessibilityRole="header"
                  style={{ color: t.secondary, marginTop: 16, marginBottom: 8 }}
                >
                  {groupTitle === "none" || !groupTitle
                    ? query.group === "deadline"
                      ? "No due date"
                      : "Ungrouped"
                    : groupTitle}
                </Text>
              )}
              <TaskRow
                item={item}
                details={browser?.details ?? preferences?.taskRowDetails}
                list={task && !query.listId ? listNames.get(task.listId) : undefined}
                project={
                  task?.projectId && !query.projectId
                    ? (projectNames.get(task.projectId) ?? sharedNames.get(task.projectId))
                    : undefined
                }
                assignee={task?.assigneeUserId ? people.get(task.assigneeUserId) : undefined}
                marked={marked}
                selecting={selectedItems.length > 0}
                pending={action.pending || completion.pending}
                first={starts(index)}
                last={index === items.length - 1 || starts(index + 1)}
                onSelect={toggle}
                onOpen={() => edit(item, index)}
                {...itemActions(item, toggle)}
                openRef={(row) => {
                  if (row) openRows.current.set(itemKey(item), row);
                  else openRows.current.delete(itemKey(item));
                }}
                onComplete={() => perform([item], done ? "reopen" : "complete")}
              />
            </View>
          );
        }}
        ListFooterComponent={
          // Ordinary matches page first; a failed archived read never hides their Load more.
          more && (page.hasNextPage || !archivedFailed) ? (
            <Action
              label={more.isFetchingNextPage ? "Loading…" : "Load more"}
              disabled={more.isFetchingNextPage}
              onPress={() => void more.fetchNextPage()}
            />
          ) : archivedFailed && items.length > 0 ? (
            // Other matches are showing, so the unread archived matches get their own retry.
            <Action
              label="Retry loading archived matches"
              disabled={archivedPage.isFetching}
              onPress={() => void archivedPage.refetch()}
            />
          ) : undefined
        }
      />
      <Modal
        visible={showFilters}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowFilters(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }}>
          <SheetHeader
            title={inHeader ? "Sort and filter" : "Filters"}
            label="Done"
            onClose={() => setShowFilters(false)}
          />
          <FormBody>
            {inHeader && (
              <Section title="Arrange">
                {menuChoices
                  .filter((choice) => choice.section === "presentation")
                  .map((choice) => (
                    <Choice
                      key={choice.key}
                      label={choice.label}
                      value={choice.value}
                      options={choice.options}
                      onChange={(value) => updateFilter(choice.key, value)}
                    />
                  ))}
              </Section>
            )}
            <Section title="Match items">
              {menuChoices
                .filter((choice) => choice.section === "filter")
                .map((choice) => (
                  <Choice
                    key={choice.key}
                    label={choice.label}
                    value={choice.value}
                    options={choice.options}
                    onChange={(value) => updateFilter(choice.key, value)}
                  />
                ))}
              {containerFilters && (
                <>
                  <SearchableChoice
                    entity="list"
                    label="List"
                    disabled={!containersReady || query.kind === "reminder"}
                    value={filters.listId ?? ""}
                    options={[
                      anyContainer("Any list"),
                      ...listChoices.map((row) => containerOption("list", row)),
                      ...currentChoice("listId", listChoices),
                    ]}
                    onChange={(value) => chooseContainer("listId", value)}
                  />
                  <SearchableChoice
                    entity="project"
                    label="Project"
                    disabled={!containersReady || query.kind === "reminder"}
                    value={filters.projectId ?? ""}
                    options={[
                      anyContainer("Any project"),
                      ...projectChoices.map((row) => ({
                        ...containerOption("project", row),
                        label: projectNames.get(row.id) ?? row.name,
                      })),
                      ...currentChoice("projectId", projectChoices),
                    ]}
                    onChange={(value) => chooseContainer("projectId", value)}
                  />
                  {directoryError && (
                    <Action
                      label="Retry loading lists and projects"
                      onPress={() => {
                        if (resources.lists.isError) void resources.lists.refetch();
                        if (resources.projects.isError) void resources.projects.refetch();
                      }}
                    />
                  )}
                </>
              )}
            </Section>
            <Section title="Dates & tags">
              <Field
                label="Tag"
                placeholder="errands"
                value={filters.tag ?? ""}
                onChangeText={(value) => updateFilter("tag", value.trimStart())}
                autoCapitalize="none"
              />
              <Choice
                label="Due within"
                value={dueShortcut}
                options={[
                  ...dateShortcuts,
                  ...(dueShortcut === "custom" ? [{ value: "custom", label: "Custom range" }] : []),
                ]}
                onChange={(value) => {
                  if (value !== "custom") chooseDueShortcut(value as DateShortcut);
                }}
              />
              <DateField
                label="Due after"
                value={filters.dueAfter ?? null}
                onChange={(value) => updateFilter("dueAfter", value ?? "")}
              />
              <DateField
                label="Due before"
                value={filters.dueBefore ?? null}
                onChange={(value) => updateFilter("dueBefore", value ?? "")}
              />
              <DateField
                label="Reserved after"
                value={filters.scheduledAfter ?? null}
                onChange={(value) => updateFilter("scheduledAfter", value ?? "")}
              />
              <DateField
                label="Reserved before"
                value={filters.scheduledBefore ?? null}
                onChange={(value) => updateFilter("scheduledBefore", value ?? "")}
              />
              <Action
                label="Reset filters"
                onPress={() =>
                  setFilters((current) => ({ sort: current.sort, group: current.group }))
                }
              />
            </Section>
            {query.sort !== "auto" && (
              <Section title="View preferences">
                <Action
                  disabled={!resources.settings.data || action.pending}
                  label="Save sort and grouping as defaults"
                  onPress={() => {
                    const sort = query.sort;
                    if (sort === "auto") return;
                    void action.run("Saving preferences…", () =>
                      api.updateWorkspaceSettings("tasks", {
                        expectedRevision: resources.settings.data?.revision ?? 0,
                        preferences: { taskSort: sort, taskGroup: query.group },
                      }),
                    );
                  }}
                />
              </Section>
            )}
          </FormBody>
        </SafeAreaView>
      </Modal>
      {standalone &&
        scope.view !== "history" &&
        scope.view !== "trash" &&
        !closedProject &&
        !closedList &&
        // Beside the browser's bottom bar this one rests above its fade.
        (inHeader || Platform.OS === "web" ? (
          <RoundButton icon="add" workspace="tasks" label={addLabel} onPress={add} />
        ) : (
          <FloatingAdd workspace="tasks" label={addLabel} onPress={add} />
        ))}
    </View>
  );
}
