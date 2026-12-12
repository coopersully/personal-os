import { Screen } from "../../components/screen";
import { WeeklyPlan } from "../../features/tasks/weekly-plan";
export default function PlanThisWeek() {
  return (
    <Screen chrome>
      <WeeklyPlan />
    </Screen>
  );
}
