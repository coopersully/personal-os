import type { Goal, GoalLink } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/context";
import { useTaskAction, useTaskApi } from "./data";

/** Pass `optional` where goals are a detail of another record, so a failed read stays quiet. */
export function useGoals({ optional = false } = {}) {
  const api = useTaskApi();
  return useQuery({
    queryKey: ["tasks", "goals"],
    queryFn: () => api.listGoals(),
    meta: optional ? { scopedReadFeedback: true } : undefined,
  });
}

/** Money goals stay Finance records. Without Finance access the read fails and shows nothing. */
export function useMoneyGoals() {
  const api = useTaskApi();
  return useQuery({
    queryKey: ["tasks", "money-goals"],
    queryFn: async () =>
      (await api.listFinanceGoals()).data.filter((goal) => goal.status !== "removed"),
    // Finances is optional here, so its refusal is not an error in Tasks.
    meta: { scopedReadFeedback: true },
  });
}

export function useGoalActions() {
  const api = useTaskApi();
  const client = useQueryClient();
  const action = useTaskAction();
  // Settings keeps its own copy of the same goals.
  const settle = () => void client.invalidateQueries({ queryKey: ["personal-goals"] });
  const run: typeof action.run = async (...args) => {
    const done = await action.run(...args);
    settle();
    return done;
  };
  const link = (goal: Goal, target: Pick<GoalLink, "kind" | "targetId">, title: string) =>
    run(
      "Connecting…",
      () => api.linkGoal(goal.id, { kind: target.kind, targetId: target.targetId }),
      undefined,
      undefined,
      () => ({ message: `${title} connected` }),
      () => api.unlinkGoal(goal.id, { kind: target.kind, targetId: target.targetId }),
    );
  const unlink = (goal: Goal, target: GoalLink) =>
    run(
      "Disconnecting…",
      () => api.unlinkGoal(goal.id, { kind: target.kind, targetId: target.targetId }),
      undefined,
      undefined,
      () => ({ message: `${target.title} disconnected` }),
      () => api.linkGoal(goal.id, { kind: target.kind, targetId: target.targetId }),
    );
  return { pending: action.pending, run, link, unlink };
}

/** Today in the person's planning zone, as YYYY-MM-DD. */
export function useToday() {
  const { state } = useAuth();
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: state.user?.planningTimezone ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
