import type { TrackedHabit } from "@personal-os/domain";
import { router } from "expo-router";
import type { RowAction } from "../../components/row-action-button";
import { useTaskAction, useTaskApi } from "./data";
import type { useHabitLog } from "./habit-data";
import { habitToday } from "./habit-logic";

/** What holding a habit does: log or undo today, pause it, or archive it. */
export function useHabitMenu(
  habit: TrackedHabit,
  entries: ReturnType<typeof useHabitLog>,
): RowAction[] {
  const api = useTaskApi();
  const action = useTaskAction();
  const disabled = action.pending || entries.pending;
  const today = habitToday(habit);
  const [entry] = today?.entries ?? [];
  const change = (patch: { paused?: boolean; archived?: boolean }, message: string) =>
    void action.run(
      "Saving…",
      () => api.updateHabit(habit.id, { expectedRevision: habit.revision, ...patch }),
      undefined,
      undefined,
      () => ({ message }),
      (saved) =>
        api.updateHabit(saved.id, {
          expectedRevision: saved.revision,
          ...(patch.archived ? { archived: false } : { paused: habit.paused }),
        }),
    );
  return [
    ...(today && !habit.paused
      ? [
          entry
            ? {
                id: "undo",
                label: "Undo today",
                icon: "cancel" as const,
                disabled,
                onPress: () => void entries.remove(habit, entry),
              }
            : {
                id: "log",
                label: "Log today",
                icon: "check" as const,
                disabled,
                // An amount needs a number, so it opens the habit instead of guessing one.
                onPress: () =>
                  habit.kind === "yes_no"
                    ? void entries.log(habit, today, true)
                    : router.push({ pathname: "/task-habit", params: { id: habit.id } }),
              },
        ]
      : []),
    {
      id: "pause",
      label: habit.paused ? "Resume habit" : "Pause habit",
      icon: habit.paused ? "refresh" : "clock",
      disabled,
      onPress: () =>
        change({ paused: !habit.paused }, habit.paused ? "Habit resumed" : "Habit paused"),
    },
    {
      id: "archive",
      label: "Archive habit",
      icon: "archive",
      disabled,
      onPress: () => change({ archived: true }, "Habit archived"),
    },
  ];
}
