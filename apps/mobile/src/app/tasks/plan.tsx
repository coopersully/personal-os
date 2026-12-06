import { Redirect } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { Screen } from "../../components/screen";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { useTasksUpkeep } from "../../features/tasks/upkeep";
import { useTheme } from "../../theme";

/**
 * This week's plan: the Tasks agent's proposals one card at a time, each a task and a free
 * slot. Swipe right to reserve the time, left to skip; both offer Undo. Without a registered
 * Tasks agent there is nothing to plan, so Tasks opens instead.
 */
export default function PlanThisWeek() {
  const t = useTheme();
  const upkeep = useTasksUpkeep();
  const [empty, setEmpty] = useState(false);
  if (upkeep.isPending) return null;
  if (!upkeep.installed) return <Redirect href="/tasks" />;
  return (
    <Screen chrome>
      <Text style={{ color: t.secondary, fontSize: 14 }}>
        One suggestion at a time. Swipe right to reserve the time, left to skip.
      </Text>
      <WorkspaceDecisions workspace="tasks" onEmptyChange={setEmpty} />
      {empty && <Text style={{ color: t.secondary }}>Nothing left to plan.</Text>}
    </Screen>
  );
}
