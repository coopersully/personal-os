import { localDateAt } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import { useTasksUpkeep } from "../tasks/upkeep";

/** Sunday, the default planning day; 0 is Sunday. */
export const PLANNING_WEEKDAY = 0;

export function isPlanningDay(now: Date, timezone: string, weekday = PLANNING_WEEKDAY) {
  const today = localDateAt(now, timezone);
  return new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay() === weekday;
}

/**
 * The weekly planning card. On the planning day it rests on Today and opens only when the
 * person taps it. With a registered Tasks agent it opens the agent's proposals; without one it
 * opens the same week planned by hand. Letting the day pass changes nothing and nothing follows
 * up about it.
 */
export function WeeklyPlanningCard({ now, timezone }: { now: Date; timezone: string }) {
  const t = useTheme();
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const upkeep = useTasksUpkeep();
  const planningDay = isPlanningDay(now, timezone);
  // Shares the Tasks decision queue's cache, so answering a card updates this count.
  const proposals = useQuery({
    queryKey: ["decisions", owner, "tasks"],
    queryFn: () => session.api().listScheduleProposals("tasks"),
    enabled: !!owner && upkeep.installed && planningDay,
    refetchInterval: 15_000,
    meta: { scopedReadFeedback: true },
  });
  if (!planningDay || upkeep.isPending) return null;
  const count = proposals.data?.length ?? 0;
  const accent = workspaceColor(t, "tasks");
  const manual = !upkeep.installed;
  const line = manual
    ? "Pick a day for anything you want to do this week."
    : proposals.isError
      ? "Suggestions are unavailable right now."
      : proposals.isPending
        ? "Loading suggestions…"
        : count
          ? `Your Tasks agent suggested ${count === 1 ? "a time" : `times`} for ${count} ${count === 1 ? "task" : "tasks"}.`
          : "No suggestions right now.";
  return (
    <View
      testID="weekly-planning"
      style={{
        backgroundColor: t.surface,
        borderRadius: radius.panel,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        gap: spacing.xs,
      }}
    >
      <Text accessibilityRole="header" style={{ color: accent, fontSize: 14, fontWeight: "600" }}>
        Plan this week
      </Text>
      <Text style={{ color: t.secondary, fontSize: 14 }}>{line}</Text>
      {(manual || count > 0) && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Review this week’s plan"
          onPress={() => router.push("/tasks/plan")}
          style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
        >
          <Text style={{ color: accent, fontWeight: "600" }}>Review</Text>
        </Pressable>
      )}
    </View>
  );
}
