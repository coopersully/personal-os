import { WorkspaceTabs } from "../../../components/workspace-tabs";
import { useTasksUpkeep } from "../../../features/tasks/upkeep";

/** Tasks follows Mail: the Decisions tab exists only while a Tasks agent is registered. */
export default function Layout() {
  const upkeep = useTasksUpkeep();
  return <WorkspaceTabs workspace="tasks" hidden={upkeep.installed ? [] : ["review"]} />;
}
