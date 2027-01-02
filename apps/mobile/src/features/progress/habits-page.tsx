import { habitFloor, habitProgressWords, type ProgressHabit } from "@personal-os/domain";
import { Text, View } from "react-native";
import { Action } from "../../components/forms/form-rows";
import { Arrive } from "../../components/motion";
import { Placeholder } from "../../components/placeholder";
import { useTheme, withAlpha, workspaceColor } from "../../theme";
import { Patch } from "../tasks/page-parts";
import { useWorkspaceProgress } from "./data";
import { ProgressSubpage } from "./frame";
import { habitWeeksWords } from "./pictures";

const barHeight = 40;

/** One habit's twelve weeks. A bar fills toward its target and turns solid at a good week. */
function HabitWeeks({ habit, periods }: { habit: ProgressHabit; periods: readonly string[] }) {
  const t = useTheme();
  const color = workspaceColor(t, "tasks");
  const target = habit.weeks.findLast((week) => week !== null)?.target ?? 1;
  const floor = habitFloor(target);
  return (
    <Arrive>
      <View
        accessible
        accessibilityLabel={habitWeeksWords(habit, periods)}
        style={{
          gap: 12,
          padding: 16,
          borderRadius: 20,
          borderCurve: "continuous",
          backgroundColor: t.surface,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Patch round icon={habit.kind === "ritual" ? "today" : "refresh"} color={color} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              maxFontSizeMultiplier={1.6}
              style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}
            >
              {habit.name}
            </Text>
            <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 13 }}>
              {habit.paused
                ? "Paused"
                : floor === target
                  ? `${target} a week`
                  : `Good week ${floor}, great week ${target}`}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 5 }}>
          {habit.weeks.map((week, index) => (
            <View
              key={periods[index]}
              style={{
                flex: 1,
                height: barHeight,
                borderRadius: 6,
                overflow: "hidden",
                justifyContent: "flex-end",
                backgroundColor: week ? withAlpha(color, 0.16) : "transparent",
              }}
            >
              {!!week?.done && (
                <View
                  style={{
                    height: Math.min(1, week.done / week.target) * barHeight,
                    backgroundColor: color,
                    opacity: week.done >= habitFloor(week.target) ? 1 : 0.5,
                  }}
                />
              )}
            </View>
          ))}
        </View>
      </View>
    </Arrive>
  );
}

export function HabitProgressPage() {
  const query = useWorkspaceProgress("tasks");
  const { habits, periods = [] } = query.data ?? {};
  return (
    <ProgressSubpage
      title="Habits and rituals"
      parent="/tasks/progress"
      heading={query.data ? habitProgressWords(habits ?? []) : "Habits and rituals"}
      detail="Each bar is a week. It’s solid at a good week and full at a great one."
    >
      {query.isPending && <Placeholder label="Loading your habits" shape="card" />}
      {query.isError && !query.data && (
        <Action label="Try again" onPress={() => void query.refetch()} />
      )}
      {habits?.map((habit) => (
        <HabitWeeks key={habit.id} habit={habit} periods={periods} />
      ))}
    </ProgressSubpage>
  );
}
