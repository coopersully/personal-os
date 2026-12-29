import type { Goal, GoalLink } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useState } from "react";
import { useAuth } from "../auth/context";
import { conflictingGoal, useGoalCreation } from "../goals/conflict";
import { useTaskAction, useTaskApi } from "./data";
import { type GoalDraft, goalDraft, goalEdits, newGoal } from "./goal-logic";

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

/** Both Tasks editors keep the reviewed revision until the person chooses another one. */
export function useGoalEditor(goal?: Goal) {
  const api = useTaskApi();
  const [newId] = useState(randomUUID);
  const [opened, setOpened] = useState(goal);
  const [latest, setLatest] = useState<Goal>();
  const { intent, create } = useGoalCreation(setLatest);

  async function save(draft: GoalDraft) {
    try {
      if (!opened) return await create(api, newGoal(newId, draft));
      const edits = goalEdits(opened, draft);
      if (!Object.keys(edits).length) return opened;
      return await api.updateGoal(opened.id, { ...edits, expectedUpdatedAt: opened.updatedAt });
    } catch (error) {
      const saved = await conflictingGoal(error, opened?.id ?? newId, () => api.listGoals());
      if (saved) setLatest(saved);
      throw error;
    }
  }

  function review(saved: Goal, keep: boolean, draft: GoalDraft) {
    // A lost create response can hide later edits. Reapply only the fields changed since submission.
    const baseline = opened ?? { ...saved, ...intent.current };
    const edits = keep ? goalEdits(baseline, draft) : {};
    setOpened(saved);
    setLatest(undefined);
    return goalDraft({ ...saved, ...edits });
  }
  return { opened, latest, review, save };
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
  // A parent replaces the previous one. Unlinking loses it, and relinking can overwrite a newer parent.
  const link = (goal: Goal, target: Pick<GoalLink, "kind" | "targetId">, title: string) =>
    run(
      "Connecting…",
      () => api.linkGoal(goal.id, { kind: target.kind, targetId: target.targetId }),
      undefined,
      undefined,
      () => ({ message: `${title} connected` }),
      target.kind === "parent"
        ? undefined
        : () => api.unlinkGoal(goal.id, { kind: target.kind, targetId: target.targetId }),
    );
  const unlink = (goal: Goal, target: GoalLink) =>
    run(
      "Disconnecting…",
      () => api.unlinkGoal(goal.id, { kind: target.kind, targetId: target.targetId }),
      undefined,
      undefined,
      () => ({ message: `${target.title} disconnected` }),
      target.kind === "parent"
        ? undefined
        : () => api.linkGoal(goal.id, { kind: target.kind, targetId: target.targetId }),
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
