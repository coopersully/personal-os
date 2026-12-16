import type { TaskListIcon } from "@personal-os/domain";
import { collectionIconOptions } from "@/components/collection-icons";
import { type Icon, ListTodoIcon } from "@/components/icons";

export const taskListIconOptions: ReadonlyArray<{
  icon: Icon;
  label: string;
  value: TaskListIcon;
}> = collectionIconOptions;

const taskListIcons = Object.fromEntries(
  taskListIconOptions.map((option) => [option.value, option.icon]),
) as Record<TaskListIcon, Icon>;

export function getTaskListIcon(icon?: TaskListIcon | null): Icon {
  return icon ? (taskListIcons[icon] ?? ListTodoIcon) : ListTodoIcon;
}
