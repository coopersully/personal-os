import type { TextMessage, WeekPlan } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { weekLoad, weekOffers, weekRange, weekTitle } from "../tasks/week-load";
import { WeekCard } from "../tasks/week-picture";

/**
 * The agent message that a week plan belongs to: its first one since it prepared the plan, while
 * some of the plan still waits for an answer. Null when the plan came from the person.
 */
export function weekReplyId(
  messages: readonly Pick<TextMessage, "id" | "direction" | "occurredAt">[],
  plan: WeekPlan | undefined,
) {
  if (plan?.prepared?.by !== "agent" || plan.skipped || !weekOffers(plan).length) return null;
  const since = Date.parse(plan.prepared.at);
  return (
    messages.find(
      (message) => message.direction === "outbound" && Date.parse(message.occurredAt) >= since,
    )?.id ?? null
  );
}

/** The person's week plan, for the coordinator's conversation on iPhone. */
export function useWeekPlan(enabled: boolean) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  return useQuery({
    queryKey: ["tasks", "week-plan", owner],
    queryFn: () => session.api().getWeekPlan(),
    enabled: enabled && !!owner,
    staleTime: 60_000,
  }).data;
}

/** The plan as a drawing in the conversation, with the two usual answers under it. */
export function WeekReply({
  plan,
  onReply,
}: {
  plan: WeekPlan;
  onReply: ((text: string) => void) | undefined;
}) {
  const { session, state } = useAuth();
  const events = useQuery({
    queryKey: ["tasks", "week-events", state.user?.id, plan.weekOf, plan.timezone],
    queryFn: () => session.api().listEvents(weekRange(plan)),
    enabled: plan.calendarReady,
    staleTime: 60_000,
  });
  // Without the calendar the towers would say the week is empty.
  if (!events.data) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: plan.timezone }).format(new Date());
  return (
    <View style={{ gap: 12 }}>
      <WeekCard days={weekLoad(plan, events.data)} title={`${weekTitle(plan, today)}.`} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <QuickReply label="Start" onPress={() => router.push("/tasks/plan")} />
        {onReply && (
          <QuickReply label="Remind me tomorrow" onPress={() => onReply("Remind me tomorrow")} />
        )}
      </View>
    </View>
  );
}

export function QuickReply({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({
        minHeight: 32,
        borderRadius: 16,
        paddingHorizontal: 12,
        paddingVertical: 6,
        justifyContent: "center",
        backgroundColor: t.surface,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ color: t.ink, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}
