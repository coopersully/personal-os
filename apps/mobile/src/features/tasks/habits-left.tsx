import type { TrackedHabit } from "@personal-os/domain";
import { router } from "expo-router";
import { View } from "react-native";
import { NavigationRow } from "../../components/forms/form-rows";
import { spacing } from "../../theme";
import { useHabits } from "./habit-data";
import { habitToday } from "./habit-logic";
import { Group } from "./ui";

/** Habits still short of this week's target with nothing logged today. */
export function habitsLeft(habits: readonly TrackedHabit[]) {
  return habits.filter((habit) => {
    const today = habitToday(habit);
    return (
      !habit.archived &&
      !habit.paused &&
      habit.week.completed < habit.daysPerWeek &&
      !!today &&
      !today.entries.length
    );
  });
}

/** To-do's way into Habits, shown only while one is left today. */
export function HabitsLeft() {
  const left = habitsLeft(useHabits().data?.habits ?? []);
  const [only] = left;
  if (!only) return null;
  return (
    <View style={{ marginBottom: spacing.lg }}>
      <Group>
        <NavigationRow
          label={
            left.length === 1
              ? `Habit left today: ${only.name}`
              : `${left.length} habits left today`
          }
          icon="refresh"
          onPress={() => router.navigate("/tasks/habits")}
        />
      </Group>
    </View>
  );
}
