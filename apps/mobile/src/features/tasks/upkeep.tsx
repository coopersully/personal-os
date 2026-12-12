import type { AutomationHostSchedule } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { Text } from "react-native";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";

/** Owner-scoped, like every other read, so an account switch never shows another's agent. */
export const tasksUpkeepKey = (owner: string | undefined) => ["tasks", owner, "upkeep"] as const;

/** Whether a Tasks agent is registered: one active Tasks host. */
export function tasksUpkeepInstalled(schedules: readonly AutomationHostSchedule[] | undefined) {
  return schedules?.some((schedule) => schedule.state === "active") === true;
}

/**
 * The registered Tasks hosts. Tasks works fully without one; every agent surface in Tasks
 * (Decisions, the upkeep status line, Tasks chat) reads this before it shows.
 */
export function useTasksUpkeep(poll = false) {
  const { session, state } = useAuth();
  const signedIn = state.status === "signedIn";
  const query = useQuery({
    queryKey: tasksUpkeepKey(state.user?.id),
    queryFn: () => session.api().getTasksHostSetup(),
    enabled: signedIn,
    refetchInterval: poll ? 5000 : 60_000,
    meta: { scopedReadFeedback: true },
  });
  return { ...query, installed: !query.isError && tasksUpkeepInstalled(query.data?.schedules) };
}

export const lastCheck = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** One plain line of state under the to-do heading, shown only once a Tasks agent exists. */
export function TasksUpkeepStatus() {
  const t = useTheme();
  const upkeep = useTasksUpkeep();
  if (!upkeep.installed) return null;
  const active = upkeep.data?.schedules
    .filter((schedule) => schedule.state === "active")
    .sort((a, b) => (b.lastObservedAt ?? "").localeCompare(a.lastObservedAt ?? ""))[0];
  return (
    <Text
      testID="tasks-upkeep-status"
      style={{ color: t.secondary, fontSize: 13, marginBottom: spacing.md }}
    >
      {active?.lastObservedAt
        ? `Upkeep · last check ${lastCheck(active.lastObservedAt)}`
        : "Upkeep · waiting for the first check"}
    </Text>
  );
}
