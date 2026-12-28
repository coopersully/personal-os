import type { TrackedHabit } from "@personal-os/domain";
import { habitToday } from "./habit-logic";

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
