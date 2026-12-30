import type { Goal } from "@personal-os/domain";
import type { RowAction } from "../../components/row-action-button";
import { useTaskApi } from "./data";
import type { useGoalActions } from "./goal-data";
import { confirm } from "./ui";

/** Finish, pause, pick up again or delete a goal: the same menu on its page and on its row. */
export function useGoalMenu(
  goal: Goal | undefined,
  {
    action,
    disabled = action.pending,
    done,
  }: {
    action: ReturnType<typeof useGoalActions>;
    disabled?: boolean;
    /** The goal's own page closes once the change is saved. */
    done?: () => void;
  },
): RowAction[] {
  const api = useTaskApi();
  if (!goal) return [];
  const setStatus = (status: Goal["status"], message: string) =>
    void action.run(
      "Saving…",
      () => api.updateGoal(goal.id, { expectedUpdatedAt: goal.updatedAt, status }),
      done,
      undefined,
      () => ({ message }),
      (saved) =>
        api.updateGoal(goal.id, { expectedUpdatedAt: saved.updatedAt, status: goal.status }),
    );
  const remove = () =>
    confirm(
      "Delete this goal?",
      "Its projects, habits and tasks stay. This can’t be undone.",
      () =>
        void action.run(
          "Deleting…",
          () => api.deleteGoal(goal.id, goal.updatedAt),
          done,
          undefined,
          () => ({ message: "Goal deleted" }),
        ),
      true,
    );
  return [
    ...(goal.status === "active"
      ? [
          {
            id: "complete",
            label: "Mark complete",
            icon: "check" as const,
            disabled,
            onPress: () => setStatus("completed", "Goal completed"),
          },
          {
            id: "pause",
            label: "Pause goal",
            icon: "clock" as const,
            disabled,
            onPress: () => setStatus("paused", "Goal paused"),
          },
        ]
      : [
          {
            id: "resume",
            label: "Make active",
            icon: "refresh" as const,
            disabled,
            onPress: () => setStatus("active", "Goal active again"),
          },
        ]),
    {
      id: "delete",
      label: "Delete goal",
      icon: "trash",
      destructive: true,
      disabled,
      onPress: remove,
    },
  ];
}
