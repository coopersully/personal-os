import type {
  CreateHabitInput,
  HabitCheckInInput,
  HabitList,
  HabitSuggestionAnswer,
  TrackedHabit,
  UpdateHabitInput,
} from "@personal-os/domain";

export function createHabitsApiClient(
  request: <T>(path: string, init?: RequestInit) => Promise<T>,
) {
  const send = <T>(method: string, path: string, body: unknown) =>
    request<T>(path, { method, body: JSON.stringify(body) });
  const habit = (id: string) => `/v1/habits/${encodeURIComponent(id)}`;
  return {
    listHabits: () => request<HabitList>("/v1/habits"),
    createHabit: async (input: CreateHabitInput) =>
      (await send<{ habit: TrackedHabit }>("POST", "/v1/habits", input)).habit,
    updateHabit: async (id: string, input: UpdateHabitInput) =>
      (await send<{ habit: TrackedHabit }>("PATCH", habit(id), input)).habit,
    checkInHabit: async (id: string, input: HabitCheckInInput) =>
      (await send<{ habit: TrackedHabit }>("POST", `${habit(id)}/check-ins`, input)).habit,
    answerHabitSuggestion: (id: string, input: HabitSuggestionAnswer) =>
      send<{ status: "accepted" | "dismissed"; taskId: string | null }>(
        "POST",
        `${habit(id)}/suggestion`,
        input,
      ),
    undoHabitSuggestion: (id: string, weekStart: string) =>
      send<void>("POST", `${habit(id)}/suggestion/undo`, { weekStart }),
  };
}
