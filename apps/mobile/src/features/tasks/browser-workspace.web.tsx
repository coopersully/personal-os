import {
  getDefaultWorkspacePreferences,
  type TaskWorkspaceQuery,
  taskDirectoryRecordPath,
  taskRowDetailsPreferenceSchema,
  workspaceFilterKeys,
  workspacePath,
} from "@personal-os/domain";
import { useRendererLocation, useRendererNavigate } from "@personal-os/web/expo-host";
import { useCallback, useEffect, useRef } from "react";
import { View } from "react-native";
import { TaskSearchProvider, useTaskResources } from "./data";
import { TasksHub } from "./hub";
import { itemKey } from "./logic";
import { TaskEditorRecord } from "./task-editor";
import { TaskListScreen } from "./task-list";
import { State } from "./ui";
import { TasksUpkeepStatus } from "./upkeep";
import { detailScope } from "./web-route";

export function BrowserTaskWorkspace() {
  const { pathname, search } = useRendererLocation(),
    navigate = useRendererNavigate();
  const { params, kind, selected, directory, archived, project, list, view, query } = detailScope(
    pathname,
    search,
  );
  const resources = useTaskResources();
  // The row a record opened from; the list takes it back when the record closes.
  const focusReturn = useRef<{ key: string; index: number } | null>(null);
  const takeFocusReturn = useCallback(() => {
    const target = focusReturn.current;
    focusReturn.current = null;
    return target;
  }, []);
  const inbox = resources.lists.data?.find((r) => r.kind === "inbox");
  const projectRecord = resources.projects.data?.find(
    (r) =>
      r.id === project &&
      (view ||
        (!r.deletedAt &&
          r.availability === "active" &&
          r.lifecycle === "open" &&
          resources.lists.data?.some(
            (l) => l.id === r.listId && l.availability === "active" && !l.deletedAt,
          ))),
  );
  const listRecord = resources.lists.data?.find(
    (r) =>
      r.id === (projectRecord?.listId ?? list ?? (!view ? inbox?.id : null)) &&
      (view || (!r.deletedAt && r.availability === "active")),
  );
  // An archived List, or an archived or finished Project (or one in an archived List), opens
  // read-only; any other record behind an archive link recovers to the archive directory.
  const archivedRecord =
    archived === "list"
      ? resources.lists.data?.find(
          (r) => r.id === list && !r.deletedAt && r.availability === "archived",
        )
      : archived === "project"
        ? resources.projects.data?.find((r) => {
            const owner = resources.lists.data?.find((l) => l.id === r.listId);
            return (
              r.id === project &&
              !r.deletedAt &&
              !owner?.deletedAt &&
              (r.availability === "archived" ||
                r.lifecycle !== "open" ||
                owner?.availability === "archived")
            );
          })
        : undefined;
  function url(edit: (next: URLSearchParams) => void, replace = false) {
    const p = new URLSearchParams(params);
    edit(p);
    navigate(workspacePath(p), { replace });
  }
  let canonical = new URLSearchParams(params);
  const loaded = resources.lists.isSuccess && resources.projects.isSuccess;
  if (archived && loaded && !archivedRecord) canonical = new URLSearchParams({ archive: "all" });
  else if (archived) {
    // A project link names its project only; the owning list is derived, as on the web.
    if (archived === "project") canonical.delete("list");
  } else if (!view && !directory && loaded) {
    if (projectRecord) canonical.set("list", projectRecord.listId);
    else if (project) canonical.delete("project");
    if (!projectRecord && (!listRecord || listRecord.kind === "inbox")) canonical.delete("list");
  }
  const destination = workspacePath(canonical);
  useEffect(() => {
    if (destination !== pathname + search) navigate(destination, { replace: true });
  }, [destination, pathname, search, navigate]);
  const defaults = resources.settings.data?.preferences ?? getDefaultWorkspacePreferences("tasks");
  const filters: Partial<TaskWorkspaceQuery> = {};
  for (const k of [...workspaceFilterKeys, "sort", "group"] as const) {
    if (params.has(k) && query[k] !== undefined) Object.assign(filters, { [k]: query[k] });
  }
  const detail = params.get("details");
  const details =
    detail === null
      ? undefined
      : taskRowDetailsPreferenceSchema.safeParse(detail === "none" ? [] : detail.split(",")).data;
  const directoryParams = new URLSearchParams(params);
  if (!directoryParams.has("containerSort"))
    directoryParams.set("containerSort", defaults.taskContainerSort);
  const scope: Partial<TaskWorkspaceQuery> = { view: query.view ?? "all" };
  if (query.kind === "reminder") scope.kind = "reminder";
  if (archivedRecord) {
    // Every lifecycle, as the archive page listed it; rows arrive read-only from the server.
    scope.kind = "task";
    scope.status = "all";
    if ("listId" in archivedRecord) scope.projectId = archivedRecord.id;
    else scope.listId = archivedRecord.id;
  } else if (listRecord || projectRecord || query.projectId || query.listId) {
    scope.kind = "task";
    scope.listId = projectRecord?.listId ?? listRecord?.id ?? query.listId;
    scope.projectId = projectRecord?.id ?? query.projectId;
  }
  const container = !view || (view === "all" && !!(list || project));
  const visible = selected ? (
    <TaskEditorRecord
      key={kind + selected}
      params={{ id: selected, kind, ...(view === "trash" ? { deleted: "1" } : {}) }}
      close={() =>
        url((p) => {
          p.delete("task");
          p.delete("reminder");
        }, true)
      }
    />
  ) : directory ? (
    <TasksHub
      mode={directory}
      browser={{
        params: directoryParams,
        onStatus: (s) => url((p) => p.set("containerStatus", s)),
        open: (_type, record) =>
          navigate(
            taskDirectoryRecordPath(
              record,
              "listId" in record
                ? resources.lists.data?.find((r) => r.id === record.listId)
                : record,
            ),
          ),
      }}
    />
  ) : archived && !archivedRecord ? (
    <State
      loading={resources.lists.isPending || resources.projects.isPending}
      empty="Archive unavailable."
      retry={() => {
        void resources.lists.refetch();
        void resources.projects.refetch();
      }}
    />
  ) : !archived && !view && !listRecord && !projectRecord ? (
    <State
      loading={resources.lists.isPending || resources.projects.isPending}
      empty="Inbox unavailable."
      retry={() => {
        void resources.lists.refetch();
        void resources.projects.refetch();
      }}
    />
  ) : (
    <TaskListScreen
      standalone
      title={
        archivedRecord?.name ??
        projectRecord?.name ??
        listRecord?.name ??
        (query.kind === "reminder"
          ? "Reminders"
          : view === "all"
            ? "All tasks & reminders"
            : (view ?? "Inbox"))
      }
      scope={scope}
      initialFilters={filters}
      status={
        !archived && !project && !list && (!view || view === "today") ? (
          <TasksUpkeepStatus />
        ) : undefined
      }
      browser={{
        details,
        defaultStatus: container && defaults.showCompletedTasks ? "open_and_completed" : undefined,
        takeFocusReturn,
        open: (item, index) => {
          focusReturn.current = { key: itemKey(item), index };
          url((p) => {
            p.delete("task");
            p.delete("reminder");
            p.set(item.kind, item.record.id);
          });
        },
        setFilters: (next) =>
          url((p) => {
            for (const k of [...workspaceFilterKeys, "sort", "group"] as const) {
              if (next[k] !== undefined && next[k] !== "") p.set(k, String(next[k]));
              else p.delete(k);
            }
            // An archived container's scope is the URL's own; filters never move it.
            if (archived) return;
            if (next.listId) p.set("list", next.listId);
            if (next.projectId) p.set("project", next.projectId);
          }, true),
      }}
    />
  );
  return (
    <TaskSearchProvider
      value={{
        search: params.get("q") ?? "",
        setSearch: (value) =>
          url((p) => {
            if (value) p.set("q", value);
            else p.delete("q");
          }, true),
      }}
    >
      <View style={{ flex: 1, minHeight: 0 }}>{visible}</View>
    </TaskSearchProvider>
  );
}
