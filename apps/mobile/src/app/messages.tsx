import { Redirect, useLocalSearchParams } from "expo-router";
import { ManagerConversation } from "../features/manager/conversation";
import { useTasksUpkeep } from "../features/tasks/upkeep";

function TasksConversation() {
  const upkeep = useTasksUpkeep();
  if (upkeep.isPending) return null;
  if (!upkeep.installed) return <Redirect href="/tasks" />;
  return <ManagerConversation />;
}

// Browser dispatch canonicalizes /tasks/messages before the legacy route can run.
export default function Messages() {
  const { workspace } = useLocalSearchParams();
  const tasks = Array.isArray(workspace) ? workspace.includes("tasks") : workspace === "tasks";
  return tasks ? <TasksConversation /> : <ManagerConversation />;
}
