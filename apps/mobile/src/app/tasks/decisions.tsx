import { Redirect } from "expo-router";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { useTasksUpkeep } from "../../features/tasks/upkeep";

/** Tasks decisions exist only once a Tasks agent is registered; before that, Tasks opens. */
export default function TasksDecisionsRoute() {
  const upkeep = useTasksUpkeep();
  if (upkeep.isPending) return null;
  if (!upkeep.installed) return <Redirect href="/tasks" />;
  return <WorkspaceDecisions workspace="tasks" list />;
}
