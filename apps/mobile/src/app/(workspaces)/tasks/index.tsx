import { useReminderImport } from "../../../features/tasks/reminder-import";
import { TaskListScreen } from "../../../features/tasks/task-list";
import { TasksUpkeepStatus } from "../../../features/tasks/upkeep";
export default function Page() {
  useReminderImport();
  return (
    <TaskListScreen
      title="to-do"
      scope={{ view: "all", sort: "auto", status: "open", group: "none" }}
      initialFilters={{ due: "today" }}
      status={<TasksUpkeepStatus />}
    />
  );
}
