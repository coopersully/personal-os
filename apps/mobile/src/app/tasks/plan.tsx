import { useState } from "react";
import { Text } from "react-native";
import { Screen } from "../../components/screen";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { ManualPlan } from "../../features/tasks/manual-plan";
import { useTasksUpkeep } from "../../features/tasks/upkeep";
import { useTheme } from "../../theme";

/**
 * This week's plan. With a Tasks agent: its proposals one card at a time, each a task and a free
 * slot; swipe right to reserve the time, left to skip, both with Undo. Without one: the same
 * week planned by hand, a day to tap for each candidate task.
 */
export default function PlanThisWeek() {
  const t = useTheme();
  const upkeep = useTasksUpkeep();
  const [empty, setEmpty] = useState(false);
  if (upkeep.isPending) return null;
  if (!upkeep.installed)
    return (
      <Screen chrome>
        <ManualPlan />
      </Screen>
    );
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
