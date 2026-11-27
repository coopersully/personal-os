import { ApiClientError } from "@personal-os/api-client";
import { addLocalDays, localDateToIso, parseLocalDate } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { toast } from "sonner-native";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
export function WeeklyCheckIn() {
  const t = useTheme();
  const { session, state } = useAuth();
  const [open, setOpen] = useState(false);
  const [week, setWeek] = useState<string>();
  const query = useQuery({
    queryKey: ["today", state.user?.id, "weekly", week ?? "latest"],
    enabled: open && !!state.user?.id,
    queryFn: () => session.api().getWeeklyReview(week),
    retry: false,
  });
  const review = query.data;
  const client = useQueryClient();
  const [saving, setSaving] = useState(false);
  async function carryForward(kind: "tasks" | "reminders") {
    if (!review || saving) return;
    setSaving(true);
    const id = toast.loading("Creating follow-up…");
    try {
      const { task } = await session.api().acceptWeeklyFollowUp(review.periodStart, kind);
      await client.invalidateQueries({ queryKey: ["tasks"] });
      toast.success("Follow-up ready", {
        id,
        action: {
          label: "Open",
          onClick: () =>
            router.push({ pathname: "/task-editor", params: { kind: "task", id: task.id } }),
        },
      });
    } catch {
      toast.error("Couldn’t create the follow-up. Try again.", { id });
    } finally {
      setSaving(false);
    }
  }
  const button = (text: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      onPress={action}
      style={{ minHeight: 44, justifyContent: "center" }}
    >
      <Text style={{ color: t.ink, fontWeight: "600" }}>{text}</Text>
    </Pressable>
  );
  const line = (value: string) => (
    <Text key={value} style={{ color: t.secondary }}>
      {value}
    </Text>
  );
  return (
    <View style={{ gap: spacing.sm }}>
      {button(open ? "Close weekly check-in" : "Weekly check-in", () => {
        setOpen(!open);
        setWeek(undefined);
      })}
      {open && (
        <View
          style={{
            backgroundColor: t.surface,
            padding: spacing.md,
            borderRadius: 12,
            gap: spacing.sm,
          }}
        >
          {review && (
            <>
              <Text
                accessibilityRole="header"
                style={{ color: t.ink, fontSize: 18, fontWeight: "600" }}
              >
                {review.periodStart} – {review.periodEnd}
              </Text>
              {(["tasks", "reminders"] as const).map((kind) => {
                const group = review[kind];
                return line(
                  group
                    ? group.completedByEnd +
                        " of " +
                        group.due +
                        " " +
                        kind +
                        " due completed by week’s end · " +
                        group.completedDuringWeek +
                        " completed that week"
                    : kind + " unavailable",
                );
              })}
              {line(
                "Goal progress as of " +
                  new Intl.DateTimeFormat(undefined, {
                    dateStyle: "medium",
                    timeZone: review.timezone,
                  }).format(new Date(review.observedAt)),
              )}
              {review.goals?.map((goal) => line(goal.title + " · " + goal.progress + "%"))}
              {!review.goals?.length &&
                line(review.goals ? "No active personal goals." : "Personal goals unavailable.")}
              {review.financeGoals?.map((goal) =>
                line(
                  goal.name +
                    " · " +
                    (goal.targetAmount > 0
                      ? Math.round((100 * goal.currentAmount) / goal.targetAmount) + "% of target"
                      : "No target set"),
                ),
              )}
              {!review.financeGoals?.length &&
                line(
                  review.financeGoals
                    ? "No active financial goals."
                    : "Financial goals unavailable.",
                )}
              {(["tasks", "reminders"] as const).map((kind) => {
                const group = review[kind];
                return (
                  group &&
                  group.due > group.completedByEnd && (
                    <Pressable
                      key={kind}
                      accessibilityRole="button"
                      disabled={saving}
                      onPress={() => void carryForward(kind)}
                      style={{ minHeight: 44, justifyContent: "center" }}
                    >
                      <Text style={{ color: t.ink, fontWeight: "600" }}>
                        Create follow-up for unfinished {kind}
                      </Text>
                    </Pressable>
                  )
                );
              })}
              {button("Previous week", () =>
                setWeek(localDateToIso(addLocalDays(parseLocalDate(review.periodStart), -7))),
              )}
            </>
          )}
          {query.isPending && line("Loading check-in…")}
          {query.isError &&
            line(
              query.error instanceof ApiClientError && query.error.status === 404
                ? "No saved check-in for this week."
                : "Weekly check-in unavailable.",
            )}
          {week && button("Latest week", () => setWeek(undefined))}
        </View>
      )}
    </View>
  );
}
