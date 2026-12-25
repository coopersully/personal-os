import type { TaskList, TaskProject } from "@personal-os/domain";
import { router } from "expo-router";
import type { RowAction } from "../../components/row-action-button";
import { useTaskAction, useTaskApi, useTaskResources } from "./data";

/** The same actions on a list's or project's row, with the one used most first. */
export function containerHold(actions: readonly RowAction[]): RowAction[] {
  return [...actions].sort((a, b) => Number(b.id === "pin") - Number(a.id === "pin"));
}

/** Edit and pin, for the "…" menu of an opened list or project. */
export function useContainerActions(
  kind: "list" | "project",
  record: TaskList | TaskProject | undefined,
): RowAction[] {
  const api = useTaskApi();
  const action = useTaskAction();
  const { settings } = useTaskResources();
  if (!record) return [];
  const key = kind === "list" ? "pinnedListIds" : "pinnedProjectIds";
  const pins = settings.data?.preferences[key] ?? [];
  const pinned = pins.includes(record.id);
  const inbox = "kind" in record && record.kind === "inbox";
  return [
    ...(inbox
      ? []
      : [
          {
            id: "edit",
            label: `Edit ${kind}`,
            icon: "settings" as const,
            onPress: () =>
              router.push({ pathname: "/task-container", params: { kind, id: record.id } }),
          },
        ]),
    {
      id: "pin",
      label: pinned ? "Unpin" : "Keep at the top",
      icon: "pin",
      disabled: action.pending || !settings.data,
      onPress: () =>
        void action.run(
          "Updating pin…",
          () =>
            api.updateWorkspaceSettings("tasks", {
              expectedRevision: settings.data?.revision ?? 0,
              preferences: {
                [key]: pinned ? pins.filter((id) => id !== record.id) : [...pins, record.id],
              },
            }),
          undefined,
          undefined,
          () => ({ message: `${record.name} ${pinned ? "unpinned" : "pinned"}` }),
        ),
    },
  ];
}
