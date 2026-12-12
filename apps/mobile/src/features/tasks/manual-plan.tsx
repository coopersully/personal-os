import {
  addLocalDays,
  localDateAt,
  localDateTimeToUtc,
  type Task,
  type TaskWorkspaceItem,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import { useTaskAction, useTaskApi } from "./data";

/** A day chosen by hand reserves the task for that morning. */
export const MANUAL_PLAN_MINUTE = 9 * 60;
const dayLabel = (date: { year: number; month: number; day: number }) =>
  new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(date.year, date.month - 1, date.day, 12)),
  );

/**
 * Weekly planning by hand, for a person without a Tasks agent: this week's candidate tasks
 * (open and not yet reserved), each with the next seven days to tap. A tap reserves that day;
 * the Sonner result offers Undo. Leaving the list alone changes nothing.
 */
export function ManualPlan({ now = new Date() }: { now?: Date }) {
  const t = useTheme();
  const api = useTaskApi();
  const { state } = useAuth();
  const owner = state.user?.id;
  const timezone = state.user?.planningTimezone ?? "UTC";
  const action = useTaskAction();
  const today = localDateAt(now, timezone);
  const first =
    localDateTimeToUtc(today, MANUAL_PLAN_MINUTE, timezone) <= now ? addLocalDays(today, 1) : today;
  const until = localDateTimeToUtc(addLocalDays(first, 7), 0, timezone).toISOString();
  const candidates = useQuery({
    queryKey: ["tasks", owner, "plan-candidates", until],
    enabled: !!owner,
    queryFn: () =>
      api.listTaskWorkspace({
        view: "all",
        kind: "task",
        status: "open",
        reserved: "none",
        sort: "auto",
        limit: 50,
        dueBefore: until,
      }),
    meta: { scopedReadFeedback: true },
  });
  const days = Array.from({ length: 7 }, (_, offset) => addLocalDays(first, offset));
  const accent = workspaceColor(t, "tasks");
  function plan(item: TaskWorkspaceItem, day: (typeof days)[number]) {
    const task = item.record as Task;
    const label = dayLabel(day);
    void action.run(
      "Planning task…",
      () =>
        api.updateTask(task.id, {
          scheduledAt: localDateTimeToUtc(day, MANUAL_PLAN_MINUTE, timezone).toISOString(),
          expectedRevision: task.revision,
        }),
      undefined,
      undefined,
      () => ({ message: `Planned for ${label}` }),
      (updated) =>
        api.updateTask(task.id, {
          scheduledAt: task.scheduledAt,
          expectedRevision: updated.revision,
        }),
    );
  }
  const items = (candidates.data?.items ?? []).filter((item) => !item.readOnly);
  return (
    <View style={{ gap: spacing.md }}>
      <Text style={{ color: t.secondary, fontSize: 14 }}>
        Choose a morning to reserve 9 AM. Check your calendar for conflicts.
      </Text>
      {candidates.isError ? (
        <Text style={{ color: t.secondary }}>Tasks are unavailable right now.</Text>
      ) : candidates.isPending ? (
        <Text style={{ color: t.secondary }}>Loading tasks…</Text>
      ) : !items.length ? (
        <Text style={{ color: t.secondary }}>Nothing left to plan.</Text>
      ) : (
        items.map((item) => (
          <View
            key={item.record.id}
            accessibilityLabel={item.record.title}
            style={{
              gap: spacing.sm,
              padding: spacing.md,
              borderRadius: 16,
              backgroundColor: t.surface,
            }}
          >
            <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>
              {item.record.title}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
              {days.map((day) => (
                <Pressable
                  key={`${day.year}-${day.month}-${day.day}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Plan ${item.record.title} for ${dayLabel(day)}`}
                  disabled={action.pending}
                  onPress={() => plan(item, day)}
                  style={{
                    minHeight: 36,
                    minWidth: 44,
                    paddingHorizontal: spacing.sm,
                    borderRadius: 18,
                    alignItems: "center",
                    justifyContent: "center",
                    borderWidth: 1,
                    borderColor: accent,
                  }}
                >
                  <Text style={{ color: accent, fontSize: 13, fontWeight: "600" }}>
                    {dayLabel(day)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))
      )}
    </View>
  );
}
