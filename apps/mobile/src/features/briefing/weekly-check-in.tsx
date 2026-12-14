import { ApiClientError } from "@personal-os/api-client";
import { addLocalDays, localDateToIso, parseLocalDate } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";

const notice = actionToast("Create follow-up");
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
    const id = notice.loading("Creating follow-up…");
    try {
      const { task } = await session.api().acceptWeeklyFollowUp(review.periodStart, kind);
      await client.invalidateQueries({ queryKey: ["tasks"] });
      notice.success("Follow-up ready", {
        id,
        action: {
          label: "Open",
          onClick: () =>
            router.push({ pathname: "/task-editor", params: { kind: "task", id: task.id } }),
        },
      });
    } catch {
      notice.error("Couldn’t create the follow-up. Try again.", { id });
    } finally {
      setSaving(false);
    }
  }
  const muted = { color: t.secondary, fontSize: 13, lineHeight: 19 };
  const heading = { color: t.ink, fontSize: 14, fontWeight: "600" as const };
  const date = (value: string) =>
    new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" }).format(
      new Date(value + "T12:00:00Z"),
    );
  function goalRow(key: string, label: string, value: string) {
    return (
      <View
        key={key}
        style={{
          flexDirection: "row",
          gap: spacing.sm,
          alignItems: "baseline",
          paddingVertical: spacing.xs,
        }}
      >
        <Text style={{ ...muted, flex: 1, color: t.ink }}>{label}</Text>
        <Text style={{ ...muted, fontVariant: ["tabular-nums"] }}>{value}</Text>
      </View>
    );
  }
  return (
    <View style={{ marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: t.line }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? "Close weekly check-in" : "Weekly check-in"}
        aria-expanded={open}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setOpen(!open);
          setWeek(undefined);
        }}
        style={{ minHeight: 44, flexDirection: "row", gap: spacing.sm, alignItems: "center" }}
      >
        <Icon name="calendar" size={16} color={t.secondary} />
        <Text style={{ ...heading, flex: 1 }}>Weekly check-in</Text>
        <View style={{ transform: [{ rotate: open ? "-90deg" : "90deg" }] }}>
          <Icon name="chevron" size={14} color={t.secondary} />
        </View>
      </Pressable>
      {open && (
        <View style={{ gap: spacing.md, paddingBottom: spacing.xs }}>
          {review && (
            <>
              <Text accessibilityRole="header" style={{ ...heading, fontSize: 16 }}>
                {date(review.periodStart)} – {date(review.periodEnd)}
              </Text>
              {(["tasks", "reminders"] as const).map((kind) => {
                const group = review[kind];
                return (
                  <View key={kind} style={{ gap: 2 }}>
                    <Text style={heading}>{kind === "tasks" ? "Tasks" : "Reminders"}</Text>
                    <Text style={muted}>
                      {group
                        ? `${group.completedByEnd} of ${group.due} due items finished by week’s end. ${group.completedDuringWeek} total completed that week.`
                        : "Unavailable"}
                    </Text>
                    {group && review.saved && group.due > group.completedByEnd && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={"Create follow-up for unfinished " + kind}
                        disabled={saving}
                        onPress={() => void carryForward(kind)}
                        style={{
                          alignSelf: "flex-start",
                          minHeight: 44,
                          alignItems: "center",
                          flexDirection: "row",
                          gap: spacing.xs,
                        }}
                      >
                        <Icon name="add" size={14} color={t.ink} />
                        <Text style={heading}>Create follow-up</Text>
                      </Pressable>
                    )}
                  </View>
                );
              })}
              <View>
                <Text style={heading}>Goal progress</Text>
                <Text style={muted}>
                  As of{" "}
                  {new Intl.DateTimeFormat(undefined, {
                    dateStyle: "medium",
                    timeZone: review.timezone,
                  }).format(new Date(review.observedAt))}
                </Text>
                {review.goals?.map((goal) => goalRow(goal.id, goal.title, goal.progress + "%"))}
                {!review.goals?.length && (
                  <Text style={muted}>
                    {review.goals ? "No active personal goals." : "Personal goals unavailable."}
                  </Text>
                )}
              </View>
              <View>
                <Text style={heading}>Financial goals</Text>
                {review.financeGoals?.map((goal) =>
                  goalRow(
                    goal.id,
                    goal.name,
                    goal.targetAmount > 0
                      ? Math.round((100 * goal.currentAmount) / goal.targetAmount) + "% of target"
                      : "No target set",
                  ),
                )}
                {!review.financeGoals?.length && (
                  <Text style={muted}>
                    {review.financeGoals
                      ? "No active financial goals."
                      : "Financial goals unavailable."}
                  </Text>
                )}
              </View>
            </>
          )}
          {query.isPending && <Text style={muted}>Loading check-in…</Text>}
          {query.isError && (
            <Text style={muted}>
              {query.error instanceof ApiClientError && query.error.status === 404
                ? "No saved check-in for this week."
                : "Weekly check-in unavailable."}
            </Text>
          )}
          {(review || week) && (
            <View
              style={{
                minHeight: 44,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: spacing.sm,
                flexWrap: "wrap",
                borderTopWidth: 1,
                borderTopColor: t.line,
              }}
            >
              {review && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous week"
                  onPress={() =>
                    setWeek(localDateToIso(addLocalDays(parseLocalDate(review.periodStart), -7)))
                  }
                  style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4 }}
                >
                  <View style={{ transform: [{ rotate: "180deg" }] }}>
                    <Icon name="chevron" size={14} color={t.secondary} />
                  </View>
                  <Text style={muted}>Previous week</Text>
                </Pressable>
              )}
              {week && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setWeek(undefined)}
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <Text style={heading}>Latest week</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
}
