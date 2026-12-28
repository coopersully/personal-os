import type { HabitDay, TrackedHabit } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useTaskAction, useTaskApi } from "./data";

/** Pass `optional` where habits are a detail of another page, so a failed read stays quiet. */
export function useHabits({ optional = false } = {}) {
  const api = useTaskApi();
  return useQuery({
    queryKey: ["tasks", "habits"],
    queryFn: () => api.listHabits(),
    meta: optional ? { scopedReadFeedback: true } : undefined,
  });
}

/** Open timers and stopped ones still waiting for an answer. Nothing here is logged yet. */
export function useHabitTimers(enabled: boolean) {
  const api = useTaskApi();
  return useQuery({
    queryKey: ["tasks", "habit-timers"],
    enabled,
    // The elapsed time is only as good as the last read, so a reopened page reads it again.
    staleTime: 0,
    queryFn: () => api.listTrackerSessions(),
  });
}

/** Logging and its inverse. Both leave one toast, and both can be undone from it. */
export function useHabitLog() {
  const api = useTaskApi();
  const action = useTaskAction();
  const trash = (entry: { id: string; revision: number }) =>
    api.trashObservation({
      id: entry.id,
      requestId: randomUUID(),
      expectedRevision: entry.revision,
    });
  const log = (habit: TrackedHabit, day: HabitDay, value: true | number, done?: () => void) => {
    const entryId = randomUUID();
    const known = new Set(day.entries.map((entry) => entry.id));
    return action.run(
      "Logging…",
      () => api.checkInHabit(habit.id, { entryId, date: day.date, value }),
      done,
      undefined,
      () => ({ message: `${habit.name} logged` }),
      async (saved) => {
        // The day may also hold an entry another device added since this page was read.
        const entry = saved.week.days
          .find((item) => item.date === day.date)
          ?.entries.find((item) => !known.has(item.id) && item.value === value);
        if (entry) await trash(entry);
      },
    );
  };
  const remove = (habit: TrackedHabit, entry: HabitDay["entries"][number]) =>
    action.run(
      "Removing…",
      () => trash(entry),
      undefined,
      undefined,
      () => ({ message: `${habit.name} entry removed` }),
      ({ observation }) =>
        api.restoreObservation({
          id: observation.id,
          requestId: randomUUID(),
          expectedRevision: observation.revision,
        }),
    );
  return { pending: action.pending, log, remove };
}
