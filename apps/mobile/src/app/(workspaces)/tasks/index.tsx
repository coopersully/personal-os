import { HabitsLeft } from "../../../features/tasks/habits-left";
import { TaskListScreen } from "../../../features/tasks/task-list";
export default function Page() {
  return (
    <TaskListScreen
      title="To-do"
      scope={{ view: "all", sort: "auto", status: "open", group: "none" }}
      initialFilters={{ due: "today" }}
      lead={<HabitsLeft />}
      today
    />
  );
}
