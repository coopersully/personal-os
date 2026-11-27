import {
  getDefaultWorkspacePreferences,
  type TaskWorkspaceQuery,
  taskDirectoryRecordPath,
  taskRowDetailsPreferenceSchema,
  workspaceFilterKeys,
  workspacePath,
} from "@personal-os/domain";
import { useRendererLocation, useRendererNavigate } from "@personal-os/web/expo-host";
import { useEffect } from "react";
import { View } from "react-native";
import { TaskSearchProvider, useTaskResources } from "./data";
import { TasksHub } from "./hub";
import { TaskEditorRecord } from "./task-editor";
import { TaskListScreen } from "./task-list";
import { State } from "./ui";
import { detailScope } from "./web-route";

export function BrowserTaskWorkspace() {
  const { pathname, search } = useRendererLocation(),
    navigate = useRendererNavigate();
  const { params, kind, selected, directory, project, list, view, query } = detailScope(
    pathname,
    search,
  );
  const resources = useTaskResources();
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
  function url(edit: (next: URLSearchParams) => void, replace = false) {
    const p = new URLSearchParams(params);
    edit(p);
    navigate(workspacePath(p), { replace });
  }
  const canonical = new URLSearchParams(params);
  if (!view && !directory && resources.lists.isSuccess && resources.projects.isSuccess) {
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
  if (listRecord || projectRecord || query.projectId || query.listId) {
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
  ) : !view && !listRecord && !projectRecord ? (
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
      browser={{
        details,
        defaultStatus: container && defaults.showCompletedTasks ? "open_and_completed" : undefined,
        open: (item) =>
          url((p) => {
            p.delete("task");
            p.delete("reminder");
            p.set(item.kind, item.record.id);
          }),
        setFilters: (next) =>
          url((p) => {
            for (const k of [...workspaceFilterKeys, "sort", "group"] as const) {
              if (next[k] !== undefined && next[k] !== "") p.set(k, String(next[k]));
              else p.delete(k);
            }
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
