import { LegacyMessagesRedirect } from "../../features/manager/legacy-messages";

/** Legacy bookmark (inventory W-15): the manager conversation scoped to tasks. */
export default function TasksMessagesRoute() {
  return <LegacyMessagesRedirect workspace="tasks" />;
}
