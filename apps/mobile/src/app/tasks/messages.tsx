import { Redirect } from "expo-router";
import { LegacyMessagesRedirect } from "../../features/manager/legacy-messages";
import { useTasksUpkeep } from "../../features/tasks/upkeep";

/**
 * Legacy bookmark (inventory W-15): the manager conversation scoped to tasks. With no Tasks
 * agent registered there is no Tasks chat, so the bookmark opens Tasks instead.
 */
export default function TasksMessagesRoute() {
  const upkeep = useTasksUpkeep();
  if (upkeep.isPending) return null;
  if (!upkeep.installed) return <Redirect href="/tasks" />;
  return <LegacyMessagesRedirect workspace="tasks" />;
}
