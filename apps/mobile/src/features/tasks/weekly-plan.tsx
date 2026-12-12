import { useState } from "react";
import { Text } from "react-native";
import { useTheme } from "../../theme";
import { WorkspaceDecisions } from "../decisions/finance-decisions";
import { ManualPlan } from "./manual-plan";
import { useTasksUpkeep } from "./upkeep";

/**
 * This week's plan. With a Tasks agent: its proposals one card at a time, each a task and a free
 * slot; swipe right to reserve the time, left to skip, both with Undo. Without one: the same
 * week planned by hand, a day to tap for each candidate task.
 */
export function WeeklyPlan() {
  const t = useTheme();
  const upkeep = useTasksUpkeep();
  const [empty, setEmpty] = useState(false);
  if (upkeep.isError)
    return <Text style={{ color: t.secondary }}>Tasks are unavailable right now.</Text>;
  if (upkeep.isPending) return <Text style={{ color: t.secondary }}>Loading plan…</Text>;
  if (!upkeep.installed)
    return (
      <>
        <ManualPlan />
      </>
    );
  return (
    <>
      <Text style={{ color: t.secondary, fontSize: 14 }}>
        One suggestion at a time. Swipe right to reserve the time, left to skip.
      </Text>
      <WorkspaceDecisions workspace="tasks" scheduleOnly onEmptyChange={setEmpty} />
      {empty && <Text style={{ color: t.secondary }}>Nothing left to plan.</Text>}
    </>
  );
}
