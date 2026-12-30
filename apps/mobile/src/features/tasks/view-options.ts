import {
  type TaskWorkspaceQuery,
  taskGroupPreferenceSchema,
  taskSortPreferenceSchema,
} from "@personal-os/domain";
import type { OptionsMenuProps } from "./options-menu";

const labels: Record<string, string> = {
  auto: "Auto",
  today: "Today & overdue",
  default: "Recommended",
  open_and_completed: "Open & completed",
  date: "Planning date",
  deadline: "Due date",
  reserved: "Reserved time",
  newest: "Newest first",
  oldest: "Oldest first",
  title: "Title (A–Z)",
  estimate: "Estimated duration",
  dated: "Has a due date",
  none: "None",
  any: "Any",
  all: "All",
};
export const taskOptionLabel = (value: string) =>
  labels[value] ?? value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const options = (values: readonly string[]) =>
  values.map((value) => ({ value, label: taskOptionLabel(value) }));
export const taskSortOptions = options(taskSortPreferenceSchema.options);
export const taskGroupOptions = options(taskGroupPreferenceSchema.options);

export function buildViewOptions(
  query: Partial<TaskWorkspaceQuery>,
  scope: Partial<TaskWorkspaceQuery> = {},
): OptionsMenuProps["choices"] {
  return [
    ...(scope.view === "all" && !scope.listId && !scope.projectId
      ? [
          {
            key: "view" as const,
            label: "When",
            value: query.view ?? "all",
            section: "filter" as const,
            options: [
              { value: "all", label: "Any date" },
              { value: "today", label: "Today & overdue" },
              { value: "upcoming", label: "After today" },
            ],
          },
        ]
      : []),
    ...(!query.listId && !query.projectId && !scope.kind
      ? [
          {
            key: "kind" as const,
            label: "Type",
            value: query.kind ?? "all",
            section: "filter" as const,
            options: [
              { value: "all", label: "Tasks & reminders" },
              { value: "task", label: "Tasks" },
              { value: "reminder", label: "Reminders" },
            ],
          },
        ]
      : []),
    {
      key: "status",
      label: "Status",
      value: query.status ?? "",
      section: "filter",
      options: [
        { value: "", label: "View default" },
        ...options(["all", "open", "open_and_completed", "completed", "cancelled", "archived"]),
      ],
    },
    {
      key: "priority",
      label: "Priority",
      value: query.priority ?? "",
      section: "filter",
      options: [{ value: "", label: "Any" }, ...options(["high", "medium", "low"])],
    },
    {
      key: "due",
      label: "Due",
      value: query.due ?? "any",
      section: "filter",
      options: options(["any", "today", "overdue", "dated", "none"]),
    },
    {
      key: "reserved",
      label: "Reserved time",
      value: query.reserved ?? "any",
      section: "filter",
      options: options(["any", "scheduled", "none"]),
    },
    {
      key: "sort",
      label: "Sort by",
      value: query.sort ?? "default",
      section: "presentation",
      options: [...options(["auto"]), ...taskSortOptions],
    },
    {
      key: "group",
      label: "Group by",
      value: query.group ?? "none",
      section: "presentation",
      options: taskGroupOptions,
    },
  ];
}
